import crypto from 'node:crypto';
import express from 'express';
import QRCode from 'qrcode';
import { hashObject, sha256 } from './canonical.js';
import { createLedger, decisionSupport, identityPayload, newId, newSalt } from './ledger.js';

const CONDITIONS = ['New', 'Pristine', 'Excellent', 'Good', 'Fair', 'Needs repair', 'Repaired', 'Refurbished'];
const MAX_FILE = 5 * 1024 * 1024;

const fail = (status, message) => Object.assign(new Error(message), { status });
const text = (v, max = 200) => (typeof v === 'string' ? v.replace(/[<>\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max) : '');
const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(v)) ? v : '');
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && !(Array.isArray(v) && !v.length)));
const sameHash = (a, b) => Boolean(a && b) && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function sniff(buf) {
  const hex = buf.subarray(0, 12).toString('hex');
  if (hex.startsWith('25504446')) return 'application/pdf';
  if (hex.startsWith('89504e47')) return 'image/png';
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  if (hex.startsWith('52494646') && hex.slice(16) === '57454250') return 'image/webp';
  return null;
}

function decodeFile(f) {
  const buf = Buffer.from(String(f?.contentBase64 || ''), 'base64');
  if (!buf.length || buf.length > MAX_FILE) throw fail(400, 'Each file must be between 1 byte and 5 MB.');
  return buf;
}

export function createPassportRouter({ store, chain, pinata = null, tinyFishSearch, walletFromRequest = () => null, publicBaseUrl = '', demoTools = false }) {
  const ledger = createLedger({ store, chain });
  const router = express.Router();
  const all = () => Object.values(store.db.passports);
  const hits = new Map();
  const limit = (name, max) => (req, _res, next) => {
    const key = `${name}:${req.ip}`;
    const now = Date.now();
    const b = hits.get(key)?.start > now - 60000 ? hits.get(key) : { start: now, n: 0 };
    hits.set(key, b);
    next(++b.n > max ? fail(429, 'Too many requests. Please wait a minute.') : undefined);
  };
  const h = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
  const load = (req) => {
    const p = store.db.passports[String(req.params.id).toUpperCase()];
    if (!p) throw fail(404, 'No passport found with this ID.');
    return p;
  };
  const isOwner = (req, p) => {
    const key = req.get('x-orbit-owner-key');
    const wallet = walletFromRequest(req);
    return sameHash(key && sha256(key), p.ownerKeyHash) || Boolean(wallet && p.ownerWallet === wallet.toLowerCase());
  };
  const owned = (req) => {
    const p = load(req);
    if (!isOwner(req, p)) throw fail(403, 'Only the current owner can do this. Enter the owner access key.');
    return p;
  };
  const issueKey = (p, req) => {
    const key = crypto.randomBytes(24).toString('base64url');
    p.ownerKeyHash = sha256(key);
    p.ownerWallet = walletFromRequest(req)?.toLowerCase() || null;
    return key;
  };

  async function view(req, p) {
    const owner = isOwner(req, p);
    const v = await ledger.verify(p);
    const { serialNumber, ...product } = p.product;
    const info = chain.configured ? await chain.info().catch(() => null) : null;
    const anchorView = (a) => ({ status: a.status, txHash: a.txHash, blockNumber: a.blockNumber, timestamp: a.timestamp, error: owner ? a.error : undefined,
      explorerUrl: info?.explorer && a.txHash ? `${info.explorer}/tx/${a.txHash}` : '' });
    let ownerNo = 0;
    const records = p.records.map((r) => {
      let data = r.data;
      if (r.type === 'ownership') ownerNo += 1;
      if (!owner) {
        // Public view: no names, prices, sellers or private notes.
        const allow = { invoice: ['purchaseDate'], repair: ['date', 'provider', 'description', 'components'], condition: ['condition', 'date'], ownership: ['event', 'date'], research: ['searchedAt', 'checks', 'disclaimer'] }[r.type];
        data = Object.fromEntries(Object.entries(r.data).filter(([k]) => allow.includes(k)));
        if (r.type === 'ownership') data.owner = `Owner ${ownerNo}`;
      }
      const c = v.records.find((x) => x.id === r.id);
      return {
        id: r.id, type: r.type, createdAt: r.createdAt, data, ...anchorView(r.anchor), check: c.status, computedHash: c.computed, chainHash: c.onChain,
        source: r.type === 'research' ? 'External web sources (not independently confirmed)' : 'Provided by user (not independently confirmed)',
        files: r.files.map((f) => ({ id: owner ? f.id : undefined, name: owner ? f.name : 'Private document', mime: f.mime, sha256: f.sha256,
          intact: sha256(store.readFile(f.id) || '') === f.sha256, ipfsCid: f.ipfs?.cid || null, ipfsGatewayUrl: f.ipfs?.gatewayUrl || null })),
      };
    });
    return {
      passportId: p.id, assetId: p.assetId, createdAt: p.createdAt, isOwner: owner,
      product: { ...product, serialNumber: owner || !serialNumber ? serialNumber : `••••${serialNumber.slice(-4)}` },
      identity: { ...anchorView(p.anchor), check: v.identity.status, computedHash: v.identity.computed, chainHash: v.identity.onChain },
      records, overall: v.overall, missingRecords: v.missing, checkedAt: v.checkedAt,
      network: info, insights: decisionSupport(p, v),
      transfer: owner && p.transfer ? { to: p.transfer.to, expiresAt: p.transfer.expiresAt } : p.transfer ? { pending: true } : null,
    };
  }

  router.get('/config', h(async (_req, res) => {
    const info = chain.configured ? await chain.info().catch(() => null) : null;
    res.json({ configured: chain.configured, reachable: Boolean(info), network: info, publicBaseUrl, demoTools: demoTools && info?.chainId === 31337, researchConfigured: Boolean(process.env.TINYFISH_API_KEY), ipfsConfigured: Boolean(pinata?.configured) });
  }));

  router.get('/by-asset/:assetId', h(async (req, res) => {
    const p = all().find((x) => x.assetId === req.params.assetId);
    res.json({ passportId: p?.id || null });
  }));

  router.post('/', limit('register', 10), h(async (req, res) => {
    const b = req.body || {};
    const product = compact({
      name: text(b.product?.name), brand: text(b.product?.brand, 100), manufacturer: text(b.product?.manufacturer, 100), model: text(b.product?.model, 120),
      category: text(b.product?.category, 100), serialNumber: text(b.product?.serialNumber, 100), manufactureYear: Number(b.product?.manufactureYear) || undefined,
      specifications: text(b.product?.specifications, 1000), description: text(b.product?.description, 1000),
    });
    const assetId = text(b.assetId, 80);
    if (!assetId || !product.name || !product.brand || !product.model) throw fail(400, 'Product name, brand and model are required.');
    const existing = all().find((x) => x.assetId === assetId);
    if (existing) throw fail(409, `This product already has a passport (${existing.id}).`);
    const p = { id: newId('ORB'), assetId, createdAt: new Date().toISOString(), product, salt: newSalt(), records: [], anchor: { status: 'pending' } };
    p.anchor.hash = hashObject(identityPayload(p));
    const ownerKey = issueKey(p, req);
    store.db.passports[p.id] = p;
    store.save();
    ledger.enqueue(p);
    const date = p.createdAt.slice(0, 10);
    ledger.addRecord(p, 'ownership', compact({ event: 'First registered owner in ORBIT', date, ownerName: text(b.ownerName, 100) }));
    if (CONDITIONS.includes(b.condition)) ledger.addRecord(p, 'condition', { condition: b.condition, date });
    res.status(201).json({ passportId: p.id, ownerKey, passport: await view(req, p) });
  }));

  router.get('/:id', h(async (req, res) => res.json(await view(req, load(req)))));

  router.get('/:id/qr', h(async (req, res) => {
    const p = load(req);
    const base = publicBaseUrl || `${req.protocol}://${req.get('host')}`;
    const url = `${base.replace(/\/$/, '')}/passport/${p.id}`;
    res.json({ url, dataUrl: await QRCode.toDataURL(url, { width: 320, margin: 1 }) });
  }));

  router.post('/:id/records', limit('record', 30), h(async (req, res) => {
    const p = owned(req);
    const b = req.body || {};
    const key = text(b.idempotencyKey, 80) || undefined;
    const dup = key && p.records.find((r) => r.idempotencyKey === key);
    if (dup) return res.json({ recordId: dup.id, duplicate: true });
    const d = b.data || {};
    const date = day(d.date || d.purchaseDate) || new Date().toISOString().slice(0, 10);
    const rawFiles = Array.isArray(b.files) ? b.files.slice(0, 3) : [];
    let data;
    if (b.type === 'invoice') {
      if (!rawFiles.length) throw fail(400, 'Attach the invoice file.');
      data = compact({ purchaseDate: date, seller: text(d.seller, 150), price: text(d.price, 40), invoiceNumber: text(d.invoiceNumber, 60) });
    } else if (b.type === 'repair') {
      data = compact({ date, provider: text(d.provider, 150), description: text(d.description, 1000), cost: text(d.cost, 40),
        components: (Array.isArray(d.components) ? d.components : String(d.components || '').split(',')).map((c) => text(c, 80)).filter(Boolean).slice(0, 20) });
      if (!data.description) throw fail(400, 'Describe the repair or service.');
    } else if (b.type === 'condition') {
      if (!CONDITIONS.includes(d.condition)) throw fail(400, `Condition must be one of: ${CONDITIONS.join(', ')}.`);
      data = compact({ condition: d.condition, date, note: text(d.note, 500) });
    } else throw fail(400, 'Record type must be invoice, repair or condition.');
    const decoded = rawFiles.map((f) => {
      const buf = decodeFile(f);
      const mime = sniff(buf);
      if (!mime) throw fail(400, 'Only PDF, PNG, JPEG and WebP files are accepted.');
      return { buf, meta: { id: newId('FILE'), name: text(f.name, 120) || 'document', mime, size: buf.length, sha256: sha256(buf) } };
    });
    // Pin encrypted copies before committing the record. The original remains in private local
    // storage for fast authenticated downloads and integrity checks.
    if (pinata?.configured) {
      for (const item of decoded) {
        item.meta.ipfs = await pinata.pinPrivateFile(item.buf, { name: item.meta.name, mime: item.meta.mime, passportId: p.id, recordType: b.type });
      }
    }
    decoded.forEach(({ buf, meta }) => store.writeFile(meta.id, buf));
    const record = ledger.addRecord(p, b.type, data, decoded.map((x) => x.meta), key);
    if (b.type === 'repair' && CONDITIONS.includes(d.conditionAfter)) ledger.addRecord(p, 'condition', { condition: d.conditionAfter, date });
    res.status(201).json({ recordId: record.id });
  }));

  // Research is run by the server, so the snapshot is what TinyFish returned rather than what a browser claims.
  router.post('/:id/research', limit('research', 4), h(async (req, res) => {
    const p = owned(req);
    const identity = [p.product.brand, p.product.model, p.product.name].join(' ');
    const plan = [
      ['recalls', 'Recalls & safety notices', 'product recall safety notice official manufacturer'],
      ['warranty', 'Warranty information', 'official warranty coverage'],
      ['defects', 'Reported defects', 'known issues common defects reliability'],
      ['specs', 'Manufacturer & specifications', 'official manufacturer specifications'],
      ['authenticity', 'Authenticity guidance', 'official authenticity verification counterfeit warning'],
    ];
    const checks = await Promise.all(plan.map(async ([id, label, q]) => {
      const out = await tinyFishSearch({ query: `${identity} ${q}`, purpose: `Find ${label.toLowerCase()} for this exact product model. Prefer official sources.` });
      return { id, label, results: out.results.map((r) => compact({ title: r.title, url: r.url, snippet: r.snippet, site: r.site_name })) };
    }));
    const record = ledger.addRecord(p, 'research', { searchedAt: new Date().toISOString(), provider: 'TinyFish Search', checks,
      disclaimer: 'Web search signals. Not confirmed to apply to this serial number.' });
    res.status(201).json({ recordId: record.id });
  }));

  router.post('/:id/retry', limit('retry', 10), h(async (req, res) => {
    ledger.enqueueAll(owned(req));
    res.json({ ok: true });
  }));

  // Ownership transfer needs both sides: the owner offers, the recipient accepts with a one-time code.
  router.post('/:id/transfer', limit('transfer', 10), h(async (req, res) => {
    const p = owned(req);
    const to = text(req.body?.toOwnerName, 100);
    if (!to) throw fail(400, "Enter the new owner's name.");
    const code = crypto.randomBytes(6).toString('hex').toUpperCase();
    p.transfer = { to, codeHash: sha256(code), tries: 0, expiresAt: new Date(Date.now() + 48 * 3600e3).toISOString() };
    store.save();
    res.status(201).json({ code, expiresAt: p.transfer.expiresAt });
  }));

  router.delete('/:id/transfer', h(async (req, res) => {
    delete owned(req).transfer;
    store.save();
    res.json({ ok: true });
  }));

  router.post('/:id/accept', limit('accept', 10), h(async (req, res) => {
    const p = load(req);
    const t = p.transfer;
    if (!t || Date.parse(t.expiresAt) < Date.now()) throw fail(400, 'There is no active transfer for this passport.');
    if (req.body?.consent !== true) throw fail(400, 'You must agree to accept ownership.');
    if (!sameHash(sha256(text(req.body?.code, 20).toUpperCase()), t.codeHash)) {
      if (++t.tries >= 5) delete p.transfer;
      store.save();
      throw fail(403, 'Incorrect transfer code.');
    }
    const previousWallet = p.ownerWallet;
    const ownerKey = issueKey(p, req); // revokes the previous owner's key
    delete p.transfer;
    ledger.addRecord(p, 'ownership', compact({ event: 'Ownership transferred', date: new Date().toISOString().slice(0, 10), ownerName: t.to,
      previousOwnerWallet: previousWallet || '', ownerWallet: p.ownerWallet || '', consent: 'Offered by previous owner, accepted by recipient' }));
    res.json({ ownerKey });
  }));

  router.get('/:id/files/:fileId', h(async (req, res) => {
    const p = owned(req);
    const f = p.records.flatMap((r) => r.files).find((x) => x.id === req.params.fileId);
    let bytes = f && store.readFile(f.id);
    if (!bytes && f?.ipfs && pinata?.configured) {
      try { bytes = await pinata.retrievePrivateFile(f); } catch (error) { throw fail(502, error.message || 'Could not retrieve the encrypted IPFS backup.'); }
    }
    if (!bytes) throw fail(404, 'File not found.');
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${f.name.replace(/[^\w. -]/g, '_')}"`, 'X-Content-Type-Options': 'nosniff' }).send(bytes);
  }));

  // Anyone holding a copy of a document can check it against the registered commitment. Nothing is stored.
  router.post('/:id/check-file', limit('check', 20), h(async (req, res) => {
    const p = load(req);
    const digest = sha256(decodeFile(req.body));
    let found = null;
    for (const r of p.records) if (r.files.some((f) => f.sha256 === digest)) found = r;
    if (!found) return res.json({ sha256: digest, result: 'no_match' });
    const v = await ledger.verify(p);
    res.json({ sha256: digest, result: v.records.find((c) => c.id === found.id).status, type: found.type, recordId: found.id });
  }));

  // Local demonstration only: alters the OFF-CHAIN copy (never the blockchain) so the mismatch can be shown.
  router.post('/:id/demo/tamper', h(async (req, res) => {
    const p = owned(req);
    if (!demoTools || !chain.configured || (await chain.info()).chainId !== 31337) throw fail(403, 'Demo tools are only available on the local chain.');
    const r = p.records.find((x) => x.id === req.body?.recordId && ['invoice', 'repair'].includes(x.type));
    if (!r) throw fail(404, 'Choose an invoice or repair record.');
    if (req.body.restore) {
      if (r.original) { r.data = r.original.data; if (r.original.bytes) store.writeFile(r.files[0].id, Buffer.from(r.original.bytes, 'base64')); delete r.original; }
    } else if (!r.original) {
      const bytes = r.files[0] && store.readFile(r.files[0].id);
      r.original = { data: structuredClone(r.data), bytes: bytes?.toString('base64') };
      if (bytes) store.writeFile(r.files[0].id, Buffer.concat([bytes, Buffer.from('\n% altered')]));
      else r.data.description = `${r.data.description} (edited later)`;
    }
    store.save();
    res.json({ ok: true });
  }));

  router.use((err, _req, res, _next) => {
    if (!err.status) console.error('[passports]', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong. Please try again.' });
  });

  // Resume anything left unfinished by a restart.
  all().forEach((p) => ledger.enqueueAll(p));
  return Object.assign(router, { ledger });
}
