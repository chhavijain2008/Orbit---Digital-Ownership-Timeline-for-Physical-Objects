// All blockchain access for lifecycle commitments. The signing key never leaves the server.
import fs from 'node:fs';
import { ethers } from 'ethers';
import { sha256 } from './canonical.js';

const artifact = JSON.parse(fs.readFileSync(new URL('./registryArtifact.json', import.meta.url), 'utf8'));
export const RECORD_TYPES = { invoice: 1, repair: 2, condition: 3, ownership: 4, research: 5 };
export const toBytes32 = (id) => sha256(String(id));
const NETWORKS = {
  11155111: { name: 'Ethereum Sepolia', explorer: 'https://sepolia.etherscan.io' },
  80002: { name: 'Polygon Amoy', explorer: 'https://amoy.polygonscan.com' },
  31337: { name: 'Local development chain (not public)', explorer: '' },
};

export function createChain({ rpcUrl, privateKey, address, confirmations = 1 }) {
  if (!rpcUrl || !privateKey || !ethers.isAddress(address || '')) return { configured: false };
  const provider = new ethers.JsonRpcProvider(rpcUrl, undefined, { cacheTimeout: -1 });
  provider.pollingInterval = 1000;
  const wallet = new ethers.Wallet(privateKey, provider);
  const contract = new ethers.Contract(address, artifact.abi, wallet);
  let chainId;

  const api = {
    configured: true,
    address,
    async info() {
      if (!chainId) chainId = Number((await provider.getNetwork()).chainId);
      return { chainId, ...(NETWORKS[chainId] || { name: `Chain ${chainId}`, explorer: '' }), contractAddress: address };
    },
    /** What the chain holds for an item. recordId omitted = the passport identity itself. */
    async read(passportId, recordId) {
      await api.info();
      if ((await provider.getCode(address)) === '0x') throw new Error('Registry contract not found at the configured address');
      if (!recordId) {
        const p = await contract.getProductDetails(toBytes32(passportId));
        return p.registeredAt === 0n ? null : { hash: p.identityHash, timestamp: Number(p.registeredAt), actor: p.registrar };
      }
      const r = await contract.getRecord(toBytes32(recordId));
      if (r.timestamp === 0n || r.passportId !== toBytes32(passportId)) return null;
      return { hash: r.recordHash, timestamp: Number(r.timestamp), actor: r.actor, type: Number(r.recordType) };
    },
    async history(passportId) {
      return [...(await contract.getProductHistory(toBytes32(passportId)))];
    },
    async send(passportId, record, hash) {
      const pid = toBytes32(passportId);
      if (!record) return contract.registerProduct(pid, hash);
      if (record.type === 'ownership') return contract.addOwnershipTransfer(pid, toBytes32(record.id), hash);
      return contract.addRecord(pid, toBytes32(record.id), RECORD_TYPES[record.type], hash);
    },
    /** Recover a transaction hash from contract events (e.g. after a crash between send and save). */
    async findTx(passportId, recordId) {
      try {
        const filter = recordId
          ? contract.filters.RecordAdded(toBytes32(passportId), toBytes32(recordId))
          : contract.filters.ProductRegistered(toBytes32(passportId));
        const latest = await provider.getBlockNumber();
        const [log] = await contract.queryFilter(filter, Math.max(0, latest - 40000), latest);
        return log ? { txHash: log.transactionHash, blockNumber: log.blockNumber } : {};
      } catch { return {}; }
    },
    wait: (txHash) => provider.waitForTransaction(txHash, confirmations, 120000),
    receipt: (txHash) => provider.getTransactionReceipt(txHash),
    transaction: (txHash) => provider.getTransaction(txHash),
  };
  return api;
}
