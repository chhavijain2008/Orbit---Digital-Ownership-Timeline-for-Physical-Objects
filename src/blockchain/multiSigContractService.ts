import { Contract, ethers } from 'ethers';
import artifact from './ORBITMultiSigVaultArtifact.json';
import { ProtectedActionType } from '../types/orbit';
import { classifyError, getReadOnlyProvider, getReadySigner, signPersonalMessage } from './wallet';

export function getMultiSigVaultAddress(): string {
  const addr = ((import.meta as any).env?.VITE_ORBIT_MULTISIG_CONTRACT_ADDRESS || '').trim();
  return ethers.isAddress(addr) ? ethers.getAddress(addr) : '';
}

export function isMultiSigVaultConfigured(): boolean {
  return Boolean(getMultiSigVaultAddress());
}

export function buildCanonicalProposalMessage(params: {
  proposalId: string;
  actionType: ProtectedActionType;
  orbitId: string;
  objectId: string;
  actionHash: string;
  expiresAt: string;
}): string {
  return [
    'ORBIT Multi-Signature Approval',
    `Proposal ID: ${params.proposalId}`,
    `Action: ${params.actionType}`,
    `Object: ${params.orbitId} (${params.objectId})`,
    `Action Hash: ${params.actionHash}`,
    `Expires At: ${params.expiresAt}`,
  ].join('\n');
}

/**
 * Prompts the user's connected MetaMask wallet to sign a canonical EIP-191 personal_sign message
 * via the centralized EIP-6963 provider helper.
 */
export async function signProposalWithMetaMask(params: {
  message: string;
  expectedSigner?: string;
}): Promise<{ signature: string; signerAddress: string; messageDigest: string }> {
  try {
    return await signPersonalMessage(params.message, params.expectedSigner);
  } catch (err) {
    throw classifyError(err, 'Signing Multi-Sig Proposal');
  }
}

export async function isSignerOnChain(address: string): Promise<boolean> {
  const vaultAddress = getMultiSigVaultAddress();
  if (!vaultAddress || !ethers.isAddress(address)) return false;
  try {
    const vault = new Contract(vaultAddress, artifact.abi, getReadOnlyProvider());
    return Boolean(await vault.isSigner(ethers.getAddress(address)));
  } catch {
    return false;
  }
}

export async function getVaultSignersAndThreshold(): Promise<{ signers: string[]; threshold: number } | null> {
  const vaultAddress = getMultiSigVaultAddress();
  if (!vaultAddress) return null;
  try {
    const vault = new Contract(vaultAddress, artifact.abi, getReadOnlyProvider());
    const [signers, threshold] = await Promise.all([vault.getSigners(), vault.threshold()]);
    return { signers: Array.from(signers as string[]), threshold: Number(threshold) };
  } catch {
    return null;
  }
}

export async function getProposalOnChain(proposalIdOnChain: number) {
  const vaultAddress = getMultiSigVaultAddress();
  if (!vaultAddress) return null;
  try {
    const vault = new Contract(vaultAddress, artifact.abi, getReadOnlyProvider());
    const p = await vault.getProposal(BigInt(proposalIdOnChain));
    return {
      id: Number(p.id),
      assetId: String(p.assetId),
      actionType: String(p.actionType),
      actionHash: String(p.actionHash),
      proposer: String(p.proposer),
      target: String(p.target),
      valueWei: p.valueWei as bigint,
      createdAt: Number(p.createdAt),
      expiresAt: Number(p.expiresAt),
      approvals: Number(p.approvals),
      rejections: Number(p.rejections),
      status: Number(p.status), // 0 PENDING, 1 EXECUTED, 2 REJECTED, 3 CANCELLED, 4 EXPIRED
    };
  } catch {
    return null;
  }
}

/**
 * Matches ORBITMultiSigVault.sol:
 * createProposal(string assetId, string actionType, bytes32 actionHash, address target, uint256 valueWei, bytes data, uint256 ttlSeconds)
 */
export async function createProposalOnChain(params: {
  objectId: string;
  actionType: ProtectedActionType;
  actionHash: string;
  target?: string;
  valueWei?: bigint;
  data?: string;
  ttlSeconds: number;
}): Promise<{ txHash: string; proposalIdOnChain: number; vaultAddress: string }> {
  const vaultAddress = getMultiSigVaultAddress();
  if (!vaultAddress) {
    throw new Error('VITE_ORBIT_MULTISIG_CONTRACT_ADDRESS is not configured.');
  }
  const { signer } = await getReadySigner();
  const vault = new Contract(vaultAddress, artifact.abi, signer);

  const actionHashBytes32 = /^0x[a-fA-F0-9]{64}$/.test(params.actionHash)
    ? params.actionHash
    : ethers.keccak256(ethers.toUtf8Bytes(params.actionHash));
  const targetAddr = params.target && ethers.isAddress(params.target) ? ethers.getAddress(params.target) : ethers.ZeroAddress;
  const clampedTtl = Math.max(300, Math.min(30 * 24 * 3600, Math.floor(params.ttlSeconds)));

  try {
    const tx = await vault.createProposal(
      params.objectId,
      params.actionType,
      actionHashBytes32,
      targetAddr,
      params.valueWei ?? 0n,
      params.data || '0x',
      BigInt(clampedTtl)
    );
    const receipt = await tx.wait(1);

    let proposalIdOnChain = 0;
    for (const log of receipt.logs || []) {
      if (log.address?.toLowerCase() !== vaultAddress.toLowerCase()) continue;
      try {
        const parsed = vault.interface.parseLog(log);
        if (parsed?.name === 'ProposalCreated') {
          proposalIdOnChain = Number(parsed.args.proposalId);
          break;
        }
      } catch {
        // Ignore unrelated log
      }
    }
    if (!proposalIdOnChain) {
      const nextId = await vault.nextProposalId();
      proposalIdOnChain = Math.max(1, Number(nextId) - 1);
    }

    return { txHash: receipt.hash, proposalIdOnChain, vaultAddress };
  } catch (err) {
    throw classifyError(err, 'Creating Multi-Sig Proposal on Sepolia');
  }
}

export async function approveOrRejectOnChain(params: {
  proposalIdOnChain: number;
  decision: 'APPROVE' | 'REJECT';
}): Promise<{ txHash: string }> {
  const vaultAddress = getMultiSigVaultAddress();
  if (!vaultAddress) {
    throw new Error('VITE_ORBIT_MULTISIG_CONTRACT_ADDRESS is not configured.');
  }
  const { signer } = await getReadySigner();
  const vault = new Contract(vaultAddress, artifact.abi, signer);
  try {
    const tx =
      params.decision === 'APPROVE'
        ? await vault.approveProposal(BigInt(params.proposalIdOnChain))
        : await vault.rejectProposal(BigInt(params.proposalIdOnChain));
    const receipt = await tx.wait(1);
    return { txHash: receipt.hash };
  } catch (err) {
    throw classifyError(err, `${params.decision === 'APPROVE' ? 'Approving' : 'Rejecting'} Multi-Sig Proposal`);
  }
}

export async function cancelProposalOnChain(proposalIdOnChain: number): Promise<{ txHash: string }> {
  const vaultAddress = getMultiSigVaultAddress();
  if (!vaultAddress) {
    throw new Error('VITE_ORBIT_MULTISIG_CONTRACT_ADDRESS is not configured.');
  }
  const { signer } = await getReadySigner();
  const vault = new Contract(vaultAddress, artifact.abi, signer);
  try {
    const tx = await vault.cancelProposal(BigInt(proposalIdOnChain));
    const receipt = await tx.wait(1);
    return { txHash: receipt.hash };
  } catch (err) {
    throw classifyError(err, 'Cancelling Multi-Sig Proposal');
  }
}

export async function executeProposalOnChain(proposalIdOnChain: number): Promise<{ txHash: string }> {
  const vaultAddress = getMultiSigVaultAddress();
  if (!vaultAddress) {
    throw new Error('VITE_ORBIT_MULTISIG_CONTRACT_ADDRESS is not configured.');
  }
  const { signer } = await getReadySigner();
  const vault = new Contract(vaultAddress, artifact.abi, signer);
  try {
    const tx = await vault.executeProposal(BigInt(proposalIdOnChain));
    const receipt = await tx.wait(1);
    return { txHash: receipt.hash };
  } catch (err) {
    throw classifyError(err, 'Executing Multi-Sig Proposal');
  }
}
