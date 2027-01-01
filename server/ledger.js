// Passport domain logic: canonical payloads, transaction lifecycle, verification and decision support.
import crypto from 'node:crypto';
import { hashObject, sha256 } from './canonical.js';
import { toBytes32 } from './chain.js';

export const newId = (prefix) => `${prefix}-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
export const newSalt = () => crypto.randomBytes(16).toString('hex');

export const identityPayload = (p) => ({ schema: 'orbit.identity.v1', passportId: p.id, assetId: p.assetId, product: p.product, createdAt: p.createdAt, salt: p.salt });

/** With `store`, file hashes are recalculated from the bytes on disk. That is what exposes a changed document. */
export const recordPayload = (p, r, store) => ({
  schema: 'orbit.record.v1', passportId: p.id, recordId: r.id, type: r.type, previousRecordId: r.previousId, createdAt: r.createdAt, data: r.data,
  files: r.files.map((f) => {
    const bytes = store && store.readFile(f.id);
    return { name: f.name, mime: f.mime, size: store ? (bytes ? bytes.length : 0) : f.size, sha256: store ? (bytes ? sha256(bytes) : 'MISSING') : f.sha256 };
  }),
  salt: r.salt,
});

export function createLedger({ store, chain }) {
  let queue = Promise.resolve();
  const queued = new Set();

  // One transaction at a time: avoids nonce collisions and makes duplicate submission impossible.
  function enqueue(passport, record) {
    const key = record ? record.id : passport.id;
    const target = record || passport;
    if (queued.has(key) || target.anchor.status === 'confirmed') return queue;
    queued.add(key);
    queue = queue.then(() => submit(passport, record)).finally(() => queued.delete(key));
    return queue;
  }

  async function submit(passport, record) {
    const anchor = (record || passport).anchor;
    const set = (patch) => { Object.assign(anchor, patch, { updatedAt: new Date().toISOString() }); store.save(); };
    try {
      if (!chain.configured) return set({ status: 'failed', error: 'Blockchain is not configured on this server.' });
      // A record can only follow a registered passport.
      if (record && !(await chain.read(passport.id))) return set({ status: 'failed', error: 'Passport identity is not registered yet. Retry.' });
      const hash = anchor.hash;
      const { chainId, contractAddress } = await chain.info();
      const confirm = async (txInfo) => {
        const onChain = await chain.read(passport.id, record?.id);
        if (!onChain || onChain.hash !== hash) return set({ status: 'failed', error: 'The chain holds a different commitment for this item.' });
        set({ status: 'confirmed', error: undefined, chainId, contractAddress, timestamp: onChain.timestamp, ...txInfo });
      };
      // Retry safety: already on-chain, or already broadcast and still waiting.
      if (await chain.read(passport.id, record?.id)) return await confirm(anchor.txHash ? {} : await chain.findTx(passport.id, record?.id));
      if (anchor.txHash && !(await chain.receipt(anchor.txHash)) && (await chain.transaction(anchor.txHash))) {
        return set({ status: 'pending', error: 'Still waiting for the network. Retry later to re-check.' });
      }
      const tx = await chain.send(passport.id, record, hash);
      set({ status: 'pending', txHash: tx.hash, error: undefined, chainId, contractAddress });
      const receipt = await chain.wait(tx.hash);
      if (!receipt || receipt.status !== 1) return set({ status: 'failed', error: 'Transaction reverted.' });
      await confirm({ txHash: tx.hash, blockNumber: receipt.blockNumber });
    } catch (err) {
      console.error('[ledger]', record?.id || passport.id, err.shortMessage || err.message);
      set({ status: anchor.txHash && err.code === 'TIMEOUT' ? 'pending' : 'failed', error: String(err.shortMessage || err.message).slice(0, 200) });
    }
  }

  function addRecord(passport, type, data, files = [], idempotencyKey) {
    const previous = passport.records.filter((r) => r.type === type).at(-1);
    const record = { id: newId('REC'), type, previousId: previous?.id || null, createdAt: new Date().toISOString(), data, files, salt: newSalt(), idempotencyKey, anchor: { status: 'pending' } };
    record.anchor.hash = hashObject(recordPayload(passport, record));
    passport.records.push(record);
    store.save();
    enqueue(passport, record);
    return record;
  }

  const enqueueAll = (p) => { enqueue(p); p.records.forEach((r) => enqueue(p, r)); return queue; };

  async function check(passport, record) {
    const computed = hashObject(record ? recordPayload(passport, record, store) : identityPayload(passport));
    const anchor = (record || passport).anchor;
    if (!chain.configured) return { status: 'unverifiable', computed, detail: 'Blockchain is not configured.' };
    try {
      const onChain = await chain.read(passport.id, record?.id);
      if (!onChain) {
        return anchor.status === 'confirmed'
          ? { status: 'unverifiable', computed, detail: 'Previously confirmed, but not found on the configured contract.' }
          : { status: 'not_registered', computed, detail: `Transaction ${anchor.status}.` };
      }
      return { status: onChain.hash === computed ? 'matched' : 'mismatch', computed, onChain: onChain.hash, timestamp: onChain.timestamp };
    } catch (err) {
      console.error('[verify]', err.shortMessage || err.message);
      return { status: 'unverifiable', computed, detail: 'Could not reach the blockchain.' };
    }
  }

  async function verify(passport) {
    const identity = await check(passport);
    const records = [];
    for (const r of passport.records) records.push({ id: r.id, type: r.type, ...(await check(passport, r)) });
    // Records committed on-chain but removed from the database.
    let missing = 0;
    if (chain.configured && identity.status !== 'unverifiable') {
      try {
        const known = new Set(passport.records.map((r) => toBytes32(r.id)));
        missing = (await chain.history(passport.id)).filter((id) => !known.has(id)).length;
      } catch { /* per-record results already report reachability */ }
    }
    const all = [identity, ...records];
    const overall = missing || all.some((c) => c.status === 'mismatch') ? 'mismatch' : all.every((c) => c.status === 'matched') ? 'matched' : 'incomplete';
    return { overall, identity, records, missing, checkedAt: new Date().toISOString() };
  }

  return { addRecord, enqueue, enqueueAll, verify, idle: () => queue };
}

/** Transparent rules over the recorded evidence. Never a claim of safety or authenticity. */
export function decisionSupport(passport, v) {
  const of = (t) => passport.records.filter((r) => r.type === t);
  const matched = (t) => of(t).filter((r) => v.records.find((c) => c.id === r.id)?.status === 'matched').length;
  const condition = of('condition').at(-1)?.data.condition || 'Unknown';
  const research = of('research').at(-1)?.data;
  const recallHits = research?.checks.find((c) => c.id === 'recalls')?.results.length || 0;
  const repairs = of('repair').length;
  const bad = v.overall === 'mismatch';
  const facts = [
    `Condition (user-reported): ${condition}`,
    `Invoices with matching integrity: ${matched('invoice')} of ${of('invoice').length}`,
    `Repair records with matching integrity: ${matched('repair')} of ${repairs}`,
    `Ownership entries: ${of('ownership').length}`,
    research ? `Web research ${research.searchedAt.slice(0, 10)}: ${recallHits} recall/safety result(s) to review` : 'No manufacturer research recorded',
  ];
  const warn = 'Some records no longer match their blockchain commitment. Resolve this before relying on them.';
  return {
    facts,
    advice: [
      { action: 'Buy', verdict: bad ? 'Do not rely on records' : !matched('invoice') || !research ? 'Not enough evidence' : recallHits ? 'Check recalls first' : 'Inspect, then decide',
        why: bad ? warn : 'Ask for the original invoice, confirm the serial number and test the item in person.' },
      { action: 'Repair', verdict: condition === 'Needs repair' ? 'Get a quote' : 'No repair need recorded',
        why: condition === 'Needs repair' ? 'Check warranty coverage, then compare the quote with resale value.' : `${repairs} repair(s) on record.` },
      { action: 'Resell', verdict: bad ? 'Fix record problems first' : condition === 'Needs repair' ? 'Disclose the fault' : matched('invoice') ? 'Records ready to share' : 'Add the purchase invoice',
        why: bad ? warn : 'Buyers can scan the QR code to check the history.' },
      { action: 'Recover / recycle', verdict: condition === 'Needs repair' && repairs >= 3 ? 'Worth considering' : 'Not indicated',
        why: condition === 'Needs repair' && repairs >= 3 ? 'Repeated repairs and still faulty. Look for trade-in or certified e-waste take-back.' : 'Based only on recorded condition and repair count.' },
    ],
    note: 'Nothing here has been independently confirmed by a manufacturer or authority. A matching hash only shows a record is unchanged since registration.',
  };
}
