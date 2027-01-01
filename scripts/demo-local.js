// One command: local chain + contract deployment + ORBIT server. No wallet or faucet needed.
import 'dotenv/config';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { ethers } from 'ethers';

const RPC = 'http://127.0.0.1:8545';
// Hardhat's publicly known development key. Worthless outside a local chain.
const KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const provider = new ethers.JsonRpcProvider(RPC, 31337, { staticNetwork: true, cacheTimeout: -1 });
const up = () => fetch(RPC, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' }).then((r) => r.ok, () => false);

if (await up()) throw new Error('Port 8545 is already in use. Stop the other chain first.');
const node = spawn(process.execPath, ['node_modules/hardhat/internal/cli/bootstrap.js', 'node'], { stdio: 'ignore' });
process.on('exit', () => node.kill());
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit());
for (let i = 0; !(await up()); i++) { if (i > 60) throw new Error('Local chain did not start'); await new Promise((r) => setTimeout(r, 500)); }

const { abi, bytecode } = JSON.parse(fs.readFileSync('server/registryArtifact.json', 'utf8'));
const contract = await new ethers.ContractFactory(abi, bytecode, new ethers.Wallet(KEY, provider)).deploy();
await contract.waitForDeployment();
provider.destroy();
// The local chain is wiped on every restart, so each run gets its own database folder.
Object.assign(process.env, { LIFECYCLE_RPC_URL: RPC, LIFECYCLE_PRIVATE_KEY: KEY, LIFECYCLE_CONTRACT_ADDRESS: await contract.getAddress(), ORBIT_DATA_DIR: `.orbit-data/local-${Date.now()}`, ORBIT_DEMO_TOOLS: 'true' });
await import('../server.js');
