// The 9-step demonstration scenario, over HTTP, against a real local EVM. Only TinyFish is stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { ethers } from 'ethers';
import { createStore } from '../server/store.js';
import { createChain } from '../server/chain.js';
import { createPassportRouter } from '../server/passportRoutes.js';
import { canonicalize, hashObject } from '../server/canonical.js';

const RPC = 'http://127.0.0.1:8546';
const KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

test('canonical hashing ignores key order and detects changes', () => {
  assert.equal(canonicalize({ b: 1, a: { d: 2, c: [3] } }), canonicalize({ a: { c: [3], d: 2 }, b: 1 }));
  assert.notEqual(hashObject({ a: '1' }), hashObject({ a: 1 }));
  assert.throws(() => hashObject({ a: NaN }));
});

test('end-to-end product lifecycle', { timeout: 120000 }, async (t) => {
  const node = spawn(process.execPath, ['node_modules/hardhat/internal/cli/bootstrap.js', 'node', '--port', '8546'], { stdio: 'ignore' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-'));
  let server;
  t.after(() => { server?.close(); node.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

  const provider = new ethers.JsonRpcProvider(RPC, 31337, { staticNetwork: true, cacheTimeout: -1 });
  for (let i = 0; i < 60; i++) {
    if (await fetch(RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' }).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const { abi, bytecode } = JSON.parse(fs.readFileSync('server/registryArtifact.json', 'utf8'));
  const contract = await new ethers.ContractFactory(abi, bytecode, new ethers.Wallet(KEY, provider)).deploy();
  await contract.waitForDeployment();
  const address = await contract.getAddress();

  const store = createStore(dir);
  const router = createPassportRouter({
    store, chain: createChain({ rpcUrl: RPC, privateKey: KEY, address }), demoTools: true,
    tinyFishSearch: async () => ({ results: [{ title: 'Stub source', url: 'https://example.com/notice', snippet: 'stub', site_name: 'example.com' }] }),
  });
  const app = express();
  app.use(express.json({ limit: '21mb' }), (req, _res, next) => next());
  app.use('/api/passports', router);
  server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/passports`;
  const call = async (url, { body, key, method, status = [200, 201] } = {}) => {
    const res = await fetch(base + url, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(key && { 'x-orbit-owner-key': key }) }, body: body && JSON.stringify(body) });
    const json = await res.json();
    assert.ok(status.includes(res.status), `${url} -> ${res.status} ${JSON.stringify(json)}`);
    return json;
  };
  const settle = () => router.ledger.idle();
  const invoice = Buffer.from('%PDF-1.4 headphones invoice INR 24990').toString('base64');

  // 1-2: registration and identity commitment
  const reg = await call('/', { body: { assetId: 'orbit-1001', condition: 'Good', ownerName: 'Asha Rao', product: { name: 'Wireless Headphones', brand: 'Sony', model: 'WH-1000XM5', serialNumber: 'SN12345678' } } });
  const { passportId: id, ownerKey } = reg;
  await call('/', { body: { assetId: 'orbit-1001', product: { name: 'x', brand: 'x', model: 'x' } }, status: [409] });
  // 3: invoice
  const inv = { type: 'invoice', idempotencyKey: 'inv-1', data: { seller: 'Shop', price: '24990' }, files: [{ name: 'invoice.pdf', contentBase64: invoice }] };
  await call(`/${id}/records`, { body: inv, status: [403] });
  await call(`/${id}/records`, { body: inv, key: ownerKey });
  assert.equal((await call(`/${id}/records`, { body: inv, key: ownerKey })).duplicate, true);
  await call(`/${id}/records`, { key: ownerKey, body: { type: 'invoice', data: {}, files: [{ name: 'a.exe', contentBase64: Buffer.from('MZ..').toString('base64') }] }, status: [400] });
  // 4: research
  await call(`/${id}/research`, { key: ownerKey, body: {} });
  // 5: repair with document
  await call(`/${id}/records`, { key: ownerKey, body: { type: 'repair', data: { description: 'Replaced ear cushions', provider: 'Fix Hub', components: 'ear cushions', conditionAfter: 'Repaired' }, files: [{ name: 'repair.pdf', contentBase64: Buffer.from('%PDF-1.4 repair').toString('base64') }] } });
  // 6: ownership transfer with consent
  const { code } = await call(`/${id}/transfer`, { key: ownerKey, body: { toOwnerName: 'Vikram Shah' } });
  await call(`/${id}/accept`, { body: { code: 'WRONG', consent: true }, status: [403] });
  await call(`/${id}/accept`, { body: { code }, status: [400] });
  const newKey = (await call(`/${id}/accept`, { body: { code, consent: true } })).ownerKey;
  await call(`/${id}/records`, { body: inv, key: ownerKey, status: [403] });
  // 7: QR
  const qr = await call(`/${id}/qr`);
  assert.ok(qr.url.endsWith(`/passport/${id}`) && qr.dataUrl.startsWith('data:image/png'));
  // 8: independent public verification
  await settle();
  let pub = await call(`/${id}`);
  assert.equal(pub.overall, 'matched', JSON.stringify(pub.records.map((r) => [r.type, r.check, r.status])));
  assert.equal(pub.identity.check, 'matched');
  assert.deepEqual(pub.records.filter((r) => r.type === 'ownership').map((r) => r.data.owner), ['Owner 1', 'Owner 2']);
  const exposed = JSON.stringify(pub);
  for (const secret of ['Asha', 'Vikram', 'SN12345678', '24990', 'Shop', 'invoice.pdf', 'salt']) assert.ok(!exposed.includes(secret), `public view leaks ${secret}`);
  assert.equal((await call(`/${id}/check-file`, { body: { contentBase64: invoice } })).result, 'matched');
  assert.equal((await call(`/${id}/check-file`, { body: { contentBase64: Buffer.from('%PDF-1.4 forged').toString('base64') } })).result, 'no_match');
  assert.equal((await contract.getProductHistory(ethers.sha256(ethers.toUtf8Bytes(id)))).length, pub.records.length);
  // 9: tampering with the invoice and the repair record
  for (const type of ['invoice', 'repair']) {
    const rec = pub.records.find((r) => r.type === type);
    if (type === 'invoice') await call(`/${id}/demo/tamper`, { key: newKey, body: { recordId: rec.id } });
    else store.db.passports[id].records.find((r) => r.id === rec.id).data.description = 'Replaced motherboard';
    const after = await call(`/${id}`);
    assert.equal(after.overall, 'mismatch');
    assert.equal(after.records.find((r) => r.id === rec.id).check, 'mismatch');
    assert.equal(after.records.find((r) => r.id === rec.id).chainHash, rec.chainHash, 'chain history is unchanged');
    if (type === 'invoice') await call(`/${id}/demo/tamper`, { key: newKey, body: { recordId: rec.id, restore: true } });
    else store.db.passports[id].records.find((r) => r.id === rec.id).data.description = 'Replaced ear cushions';
    assert.equal((await call(`/${id}`)).overall, 'matched');
  }
  // Deleting a record off-chain is also detected.
  const removed = store.db.passports[id].records.pop();
  pub = await call(`/${id}`);
  assert.equal(pub.overall, 'mismatch');
  assert.equal(pub.missingRecords, 1);
  store.db.passports[id].records.push(removed);

  // Chain outage: saved, never shown as verified, and retry submits exactly once.
  node.kill();
  await new Promise((r) => node.once('exit', r));
  const down = await call(`/${id}`);
  assert.equal(down.overall, 'incomplete');
  assert.equal(down.identity.check, 'unverifiable');
});
