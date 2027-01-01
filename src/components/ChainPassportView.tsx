import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, HelpCircle, ShieldCheck } from 'lucide-react';
import { api, createPassport, downloadFile, fileToBase64, findPassportId, ownerKey, type Anchor, type Check, type Passport, type PassportRecord } from '../services/passportApi';
import type { PhysicalObject } from '../types/orbit';

const card = 'rounded-2xl border border-pink-500/20 bg-[#180622]/80 p-4 sm:p-5';
const input = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500';
const primary = 'rounded-xl bg-gradient-to-r from-[#d94680] to-[#be2b65] px-4 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer';
const ghost = 'rounded-lg border border-pink-500/30 px-3 py-1.5 text-[11px] font-bold text-slate-200 hover:border-pink-400 cursor-pointer';
const CONDITIONS = ['New', 'Good', 'Fair', 'Needs repair', 'Repaired', 'Refurbished'];
const LABELS = { invoice: 'Purchase invoice', repair: 'Repair / service', condition: 'Condition', ownership: 'Ownership', research: 'Manufacturer research' };

const BADGE: Record<Check, [string, string, React.ElementType]> = {
  matched: ['Integrity matched', 'text-emerald-300 border-emerald-500/40 bg-emerald-950/40', CheckCircle2],
  mismatch: ['CHANGED since registration', 'text-rose-200 border-rose-500/60 bg-rose-950/60', AlertTriangle],
  not_registered: ['Not yet registered', 'text-amber-200 border-amber-500/40 bg-amber-950/40', Clock],
  unverifiable: ['Could not verify', 'text-slate-300 border-slate-600 bg-slate-900', HelpCircle],
};
const Badge = ({ check }: { check: Check }) => {
  const [label, cls, Icon] = BADGE[check];
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${cls}`}><Icon className="h-3 w-3" />{label}</span>;
};

const Proof = ({ a }: { a: Anchor }) => (
  <details className="mt-2 text-[11px] text-slate-400">
    <summary className="cursor-pointer">Blockchain proof · {a.status}</summary>
    <div className="mt-1 space-y-1 break-all font-mono">
      {a.txHash ? <div>Transaction: {a.txHash}</div> : <div>No transaction yet.</div>}
      <div>Fingerprint now: {a.computedHash}</div>
      {a.chainHash && <div>On blockchain: {a.chainHash}</div>}
      {a.timestamp && <div>Registered: {new Date(a.timestamp * 1000).toLocaleString()}</div>}
      {a.explorerUrl && <a href={a.explorerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-pink-400">View on block explorer <ExternalLink className="h-3 w-3" /></a>}
      {a.error && <div className="text-amber-300">{a.error}</div>}
    </div>
  </details>
);

function RecordBody({ r }: { r: PassportRecord }) {
  if (r.type === 'research') {
    return (
      <div className="space-y-2">
        <p className="text-[11px] text-slate-400">Searched {new Date(r.data.searchedAt).toLocaleString()}. {r.data.disclaimer}</p>
        {r.data.checks?.map((c: any) => (
          <details key={c.id}>
            <summary className="cursor-pointer text-xs text-slate-200">{c.label} ({c.results.length})</summary>
            <ul className="mt-1 space-y-1 pl-3">{c.results.map((s: any) => (
              <li key={s.url} className="text-[11px]"><a className="text-pink-400 break-all" href={/^https?:\/\//i.test(s.url) ? s.url : undefined} target="_blank" rel="noreferrer">{s.title}</a><div className="text-slate-400">{s.snippet}</div></li>
            ))}</ul>
          </details>
        ))}
      </div>
    );
  }
  return (
    <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
      {Object.entries(r.data).filter(([k]) => !/wallet/i.test(k)).map(([k, v]) => (
        <div key={k}><dt className="inline text-slate-500 capitalize">{k.replace(/([A-Z])/g, ' $1').toLowerCase()}: </dt><dd className="inline text-slate-200">{Array.isArray(v) ? v.join(', ') : String(v)}</dd></div>
      ))}
    </dl>
  );
}

/** One view for both the owner (inside ORBIT) and anyone scanning the QR code. */
export function ChainPassportView({ object, passportId }: { object?: PhysicalObject; passportId?: string }) {
  const [id, setId] = useState(passportId || '');
  const [p, setP] = useState<Passport | null>(null);
  const [cfg, setCfg] = useState<any>(null);
  const [qr, setQr] = useState<{ url: string; dataUrl: string } | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const owner = Boolean(p?.isOwner);

  const load = useCallback(async (pid: string) => {
    const data = await api<Passport>(`/${pid}`, { id: pid });
    setP(data);
    return data;
  }, []);

  const run = async (fn: () => Promise<unknown>, done = '') => {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); setNotice(done); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  useEffect(() => {
    setP(null); setQr(null);
    run(async () => {
      setCfg(await api('/config'));
      const pid = passportId || (object ? await findPassportId(object.id) : '');
      setId(pid || '');
      if (pid) { await load(pid); setQr(await api(`/${pid}/qr`)); }
    });
  }, [passportId, object?.id]);

  // Poll while transactions are waiting to be confirmed.
  const pending = p ? [p.identity, ...p.records].some((a) => a.status === 'pending') : false;
  useEffect(() => {
    if (!pending || !id) return;
    const timer = setTimeout(() => load(id).catch((e) => setError(e.message)), 4000);
    return () => clearTimeout(timer);
  }, [p, pending, id, load]);

  const submit = (fn: (f: FormData, form: HTMLFormElement) => Promise<unknown>, done: string) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    run(async () => { await fn(new FormData(form), form); form.reset(); await load(id); }, done);
  };
  const addRecord = (type: string) => submit(async (f, form) => {
    const file = f.get('file') as File | null;
    const files = file?.size ? [{ name: file.name, contentBase64: await fileToBase64(file) }] : [];
    form.dataset.key ||= crypto.randomUUID?.() || String(Date.now()); // same key on retry = no duplicate
    await api(`/${id}/records`, { id, body: { type, files, idempotencyKey: form.dataset.key, data: Object.fromEntries([...f].filter(([k]) => k !== 'file')) } });
    delete form.dataset.key;
  }, 'Saved. Registering on the blockchain…');

  const wrap = (children: React.ReactNode) => (
    <div className="mx-auto w-full max-w-5xl space-y-4 px-4 sm:px-6 mb-8 text-slate-200">
      {error && <div role="alert" className="rounded-xl border border-rose-500/50 bg-rose-950/40 p-3 text-xs text-rose-200">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs text-emerald-200">{notice}</div>}
      {children}
    </div>
  );

  if (!p) {
    return wrap(
      <div className={card}>
        {busy ? <p className="text-xs">Loading passport…</p> : object && !id ? (
          <>
            <h3 className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-4 w-4 text-pink-400" />Register a blockchain passport</h3>
            <p className="my-2 text-xs text-slate-400">Product details stay in ORBIT. Only a fingerprint goes on the blockchain, so later changes can be detected. Registering does not prove the product is genuine.</p>
            <button className={primary} disabled={!cfg?.configured} onClick={() => run(async () => { const pid = await createPassport(object); setId(pid); await load(pid); setQr(await api(`/${pid}/qr`)); }, 'Passport created.')}>Register passport</button>
            {cfg && !cfg.configured && <p className="mt-2 text-xs text-amber-300">Blockchain is not configured on this server. Run “npm run demo” or set the LIFECYCLE_ variables.</p>}
          </>
        ) : <p className="text-xs">Passport not available.</p>}
      </div>,
    );
  }

  const headline = {
    matched: ['All registered records match their blockchain fingerprints', 'border-emerald-500/50 bg-emerald-950/30'],
    mismatch: ['Warning: records were changed or removed after registration', 'border-rose-500 bg-rose-950/50'],
    incomplete: ['Verification incomplete: some records are not confirmed', 'border-amber-500/50 bg-amber-950/30'],
  }[p.overall];
  const has = (t: string) => p.records.filter((r) => r.type === t);
  const allMatch = (t: string) => has(t).length > 0 && has(t).every((r) => r.check === 'matched');
  const summary: [string, string][] = [
    ['Passport registered', p.identity.status === 'confirmed' ? 'Yes' : 'Not yet'],
    ['Product identity', BADGE[p.identity.check][0]],
    ...(['invoice', 'repair', 'research'] as const).map((t): [string, string] => [LABELS[t], !has(t).length ? 'None recorded' : allMatch(t) ? 'Integrity matched' : 'Needs attention']),
    ['Ownership history', `${has('ownership').length} entr${has('ownership').length === 1 ? 'y' : 'ies'}`],
  ];

  return wrap(
    <>
      <div className={`rounded-2xl border p-4 ${headline[1]}`}>
        <h3 className="text-sm font-bold">{headline[0]}</h3>
        {p.missingRecords > 0 && <p className="text-xs text-rose-200">{p.missingRecords} record(s) on the blockchain are missing from ORBIT.</p>}
        <p className="mt-1 text-[11px] text-slate-400">A match means “unchanged since registration”. It does not prove authenticity, a genuine seller, or that a claim is true.</p>
        <div className="mt-3 grid gap-1 text-xs sm:grid-cols-2">{summary.map(([k, v]) => <div key={k}><span className="text-slate-500">{k}: </span>{v}</div>)}</div>
      </div>

      <div className={`${card} flex flex-col gap-4 sm:flex-row`}>
        <div className="flex-1">
          <h3 className="text-sm font-bold">{p.product.brand} {p.product.name}</h3>
          <p className="text-[11px] font-mono text-slate-400">{p.passportId}</p>
          <p className="mt-1 text-xs text-slate-300">Model {p.product.model}{p.product.serialNumber && ` · Serial ${p.product.serialNumber}`}</p>
          <p className="text-[11px] text-slate-500">Provided by the registering user · {p.network?.name || 'Blockchain unavailable'}</p>
          <div className="mt-2"><Badge check={p.identity.check} /></div>
          <Proof a={p.identity} />
        </div>
        {qr && <figure className="text-center"><img src={qr.dataUrl} alt="QR code for this passport" className="mx-auto h-36 w-36 rounded-lg bg-white p-1" /><figcaption className="mt-1 max-w-44 break-all text-[10px] text-slate-400"><a href={qr.url} target="_blank" rel="noreferrer">{qr.url}</a></figcaption></figure>}
      </div>

      <div className="flex flex-wrap gap-2">
        <button className={ghost} disabled={busy} onClick={() => run(() => load(id))}>Verify again</button>
        {owner && <button className={ghost} disabled={busy} onClick={() => run(async () => { await api(`/${id}/retry`, { id, method: 'POST' }); setTimeout(() => load(id), 1500); }, 'Retrying unfinished registrations…')}>Retry unfinished</button>}
      </div>

      {!p.isOwner && (
        <form className={`${card} flex gap-2`} onSubmit={submit(async (f) => ownerKey.set(id, String(f.get('key')).trim()), 'Key saved on this device.')}>
          <input name="key" required className={input} placeholder="Owner access key (to add records)" /><button className={primary}>Unlock</button>
        </form>
      )}

      {owner && (
        <div className="grid gap-4 md:grid-cols-2">
          <form className={`${card} space-y-2`} onSubmit={addRecord('invoice')}>
            <h4 className="text-xs font-bold">Add purchase invoice</h4>
            <input name="file" type="file" required accept=".pdf,image/png,image/jpeg,image/webp" className={input} />
            <input name="purchaseDate" type="date" className={input} /><input name="seller" placeholder="Seller (private)" className={input} /><input name="price" placeholder="Price (private)" className={input} />
            <button className={primary} disabled={busy}>Save invoice</button>
          </form>
          <form className={`${card} space-y-2`} onSubmit={addRecord('repair')}>
            <h4 className="text-xs font-bold">Add repair or service</h4>
            <input name="date" type="date" className={input} /><input name="provider" placeholder="Service provider" className={input} />
            <input name="description" required placeholder="What was done?" className={input} /><input name="components" placeholder="Parts replaced (comma separated)" className={input} />
            <input name="cost" placeholder="Cost (private)" className={input} /><input name="file" type="file" accept=".pdf,image/png,image/jpeg,image/webp" className={input} />
            <select name="conditionAfter" className={input} defaultValue=""><option value="">Condition unchanged</option>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select>
            <button className={primary} disabled={busy}>Save repair</button>
          </form>
          <form className={`${card} space-y-2`} onSubmit={addRecord('condition')}>
            <h4 className="text-xs font-bold">Update condition</h4>
            <select name="condition" className={input}>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select>
            <input name="note" placeholder="Note (private)" className={input} />
            <button className={primary} disabled={busy}>Save condition</button>
          </form>
          <div className={`${card} space-y-2`}>
            <h4 className="text-xs font-bold">Manufacturer research (TinyFish)</h4>
            <p className="text-[11px] text-slate-400">Searches recalls, warranty, defects, specifications and authenticity guidance, then fingerprints the snapshot.</p>
            <button className={primary} disabled={busy || !cfg?.researchConfigured} onClick={() => run(async () => { await api(`/${id}/research`, { id, method: 'POST' }); await load(id); }, 'Research saved.')}>{busy ? 'Working…' : 'Run and record research'}</button>
            {!cfg?.researchConfigured && <p className="text-[11px] text-amber-300">Add TINYFISH_API_KEY to the server to enable this.</p>}
          </div>
          <form className={`${card} space-y-2 md:col-span-2`} onSubmit={submit(async (f) => {
            const out = await api(`/${id}/transfer`, { id, body: { toOwnerName: f.get('to') } });
            window.prompt('Give this one-time transfer code to the new owner. It expires in 48 hours.', out.code);
          }, 'Transfer offered. Ownership changes when the new owner accepts.')}>
            <h4 className="text-xs font-bold">Sell or transfer</h4>
            {p.transfer && <p className="text-[11px] text-amber-300">Waiting for {p.transfer.to} to accept.</p>}
            <div className="flex gap-2"><input name="to" required placeholder="New owner's name" className={input} /><button className={primary} disabled={busy}>Create code</button></div>
          </form>
        </div>
      )}

      {!p.isOwner && p.transfer && (
        <form className={`${card} space-y-2`} onSubmit={submit(async (f) => {
          const out = await api(`/${id}/accept`, { id, body: { code: f.get('code'), consent: f.get('consent') === 'on' } });
          ownerKey.set(id, out.ownerKey);
        }, 'You are now the recorded owner.')}>
          <h4 className="text-xs font-bold">Accept ownership</h4>
          <input name="code" required placeholder="Transfer code" className={input} />
          <label className="flex gap-2 text-xs"><input name="consent" type="checkbox" required />I agree to be recorded as the new owner.</label>
          <button className={primary} disabled={busy}>Accept</button>
        </form>
      )}

      <div className="space-y-3">
        <h3 className="text-sm font-bold">History</h3>
        {p.records.map((r) => (
          <article key={r.id} className={`${card} ${r.check === 'mismatch' ? '!border-rose-500' : ''}`}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold">{LABELS[r.type]} <span className="font-normal text-slate-500">{new Date(r.createdAt).toLocaleDateString()}</span></h4>
              <Badge check={r.check} />
            </div>
            <RecordBody r={r} />
            <p className="mt-1 text-[10px] text-slate-500">{r.source}</p>
            {r.files.map((f) => (
              <div key={f.sha256} className="mt-1 flex items-center gap-2 text-[11px]">
                <span className={f.intact ? 'text-slate-300' : 'text-rose-300'}>{f.name} · {f.intact ? 'file unchanged' : 'FILE CHANGED OR MISSING'}</span>
                {owner && f.id && <button className={ghost} onClick={() => run(() => downloadFile(id, f.id!, f.name))}>Download</button>}
              </div>
            ))}
            {owner && cfg?.demoTools && (r.type === 'invoice' || r.type === 'repair') && (
              <div className="mt-2 flex gap-2">
                <button className={ghost} onClick={() => run(async () => { await api(`/${id}/demo/tamper`, { id, body: { recordId: r.id } }); await load(id); }, 'Demo: the off-chain copy was altered. The blockchain was not touched.')}>Demo: alter this record</button>
                <button className={ghost} onClick={() => run(async () => { await api(`/${id}/demo/tamper`, { id, body: { recordId: r.id, restore: true } }); await load(id); }, 'Original restored.')}>Restore</button>
              </div>
            )}
            <Proof a={r} />
          </article>
        ))}
      </div>

      <form className={`${card} space-y-2`} onSubmit={(e) => {
        e.preventDefault();
        const file = new FormData(e.currentTarget).get('file') as File;
        run(async () => {
          const out = await api(`/${id}/check-file`, { body: { contentBase64: await fileToBase64(file) } });
          if (out.result !== 'matched') throw new Error(out.result === 'no_match' ? 'This file does NOT match any document registered for this product.' : 'This file is registered, but its record currently fails verification.');
          setNotice('This file is identical to a registered document.');
        }, 'This file is identical to a registered document.');
      }}>
        <h4 className="text-xs font-bold">Have a copy of an invoice? Check it</h4>
        <div className="flex gap-2"><input name="file" type="file" required className={input} /><button className={primary} disabled={busy}>Check</button></div>
      </form>

      <div className={card}>
        <h3 className="text-sm font-bold">Lifecycle decision support</h3>
        <ul className="my-2 list-disc pl-4 text-xs text-slate-300">{p.insights.facts.map((f) => <li key={f}>{f}</li>)}</ul>
        <div className="grid gap-2 sm:grid-cols-2">{p.insights.advice.map((a) => (
          <div key={a.action} className="rounded-xl border border-slate-800 bg-black/30 p-3"><div className="text-[10px] uppercase text-slate-500">{a.action}</div><div className="text-xs font-bold">{a.verdict}</div><p className="text-[11px] text-slate-400">{a.why}</p></div>
        ))}</div>
        <p className="mt-2 text-[11px] text-slate-500">{p.insights.note}</p>
      </div>
    </>,
  );
}
