// Deploys ORBITLifecycleRegistry. Usage: LIFECYCLE_RPC_URL=... LIFECYCLE_PRIVATE_KEY=... npm run registry:deploy
import 'dotenv/config';
import fs from 'node:fs';
import { ethers } from 'ethers';

const { LIFECYCLE_RPC_URL: url, LIFECYCLE_PRIVATE_KEY: key } = process.env;
if (!url || !key) throw new Error('Set LIFECYCLE_RPC_URL and LIFECYCLE_PRIVATE_KEY in .env');
const { abi, bytecode } = JSON.parse(fs.readFileSync(new URL('../server/registryArtifact.json', import.meta.url), 'utf8'));
const wallet = new ethers.Wallet(key, new ethers.JsonRpcProvider(url));
const contract = await new ethers.ContractFactory(abi, bytecode, wallet).deploy();
console.log('Deploying... tx', contract.deploymentTransaction().hash);
await contract.waitForDeployment();
console.log(`\nAdd to .env:\nLIFECYCLE_CONTRACT_ADDRESS=${await contract.getAddress()}`);
