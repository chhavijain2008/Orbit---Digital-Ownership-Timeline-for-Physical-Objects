import { Contract, ethers } from 'ethers';
import artifact from './ORBITReputationSBTArtifact.json';
import { classifyError, getReadOnlyProvider, getReadySigner } from './wallet';

export function getReputationSbtAddress(): string {
  const addr = ((import.meta as any).env?.VITE_ORBIT_REPUTATION_SBT_ADDRESS || '').trim();
  return ethers.isAddress(addr) ? ethers.getAddress(addr) : '';
}

export function isReputationSbtConfigured(): boolean {
  return Boolean(getReputationSbtAddress());
}

export async function issueCredentialOnChain(params: {
  recipientAddress: string;
  credentialType: string;
  evidenceHash: string;
  issuerAddress?: string;
}): Promise<{ tokenId: number; txHash: string; contractAddress: string }> {
  const contractAddress = getReputationSbtAddress();
  if (!contractAddress) {
    throw new Error('VITE_ORBIT_REPUTATION_SBT_ADDRESS is not configured.');
  }
  const { signer } = await getReadySigner(params.issuerAddress);
  const contract = new Contract(contractAddress, artifact.abi, signer);
  const evidenceHashStr = /^0x[a-fA-F0-9]{64}$/.test(params.evidenceHash)
    ? params.evidenceHash
    : ethers.keccak256(ethers.toUtf8Bytes(params.evidenceHash));

  try {
    const tx = await contract.issueCredential(
      ethers.getAddress(params.recipientAddress),
      params.credentialType,
      evidenceHashStr
    );
    const receipt = await tx.wait(1);
    let tokenId = 0;
    for (const log of receipt.logs || []) {
      if (log.address?.toLowerCase() !== contractAddress.toLowerCase()) continue;
      try {
        const parsed = contract.interface.parseLog(log);
        if (parsed?.name === 'CredentialIssued') {
          tokenId = Number(parsed.args.tokenId);
          break;
        }
      } catch {
        // unrelated log
      }
    }
    if (!tokenId) {
      const tokenIdBig = await contract.getTokenIdForHolder(
        ethers.getAddress(params.recipientAddress),
        params.credentialType
      );
      tokenId = Number(tokenIdBig);
    }
    return {
      tokenId,
      txHash: receipt.hash,
      contractAddress,
    };
  } catch (err) {
    throw classifyError(err, 'Issuing Soulbound Credential');
  }
}

export async function isAuthorizedIssuerOnChain(address: string): Promise<boolean> {
  const contractAddress = getReputationSbtAddress();
  if (!contractAddress || !ethers.isAddress(address)) return false;
  try {
    const contract = new Contract(contractAddress, artifact.abi, getReadOnlyProvider());
    const normalized = ethers.getAddress(address);
    const [authorized, owner] = await Promise.all([
      contract.authorizedIssuers(normalized),
      contract.owner(),
    ]);
    return Boolean(authorized || String(owner).toLowerCase() === normalized.toLowerCase());
  } catch {
    return false;
  }
}

export async function updateCredentialStatusOnChain(params: {
  action: 'suspend' | 'reinstate' | 'revoke';
  tokenId: number;
  reason: string;
  issuerAddress?: string;
}): Promise<{ txHash: string }> {
  const contractAddress = getReputationSbtAddress();
  if (!contractAddress) {
    throw new Error('VITE_ORBIT_REPUTATION_SBT_ADDRESS is not configured.');
  }
  const { signer } = await getReadySigner(params.issuerAddress);
  const contract = new Contract(contractAddress, artifact.abi, signer);

  try {
    let tx;
    if (params.action === 'suspend') {
      tx = await contract.suspendCredential(params.tokenId, params.reason);
    } else if (params.action === 'reinstate') {
      tx = await contract.reinstateCredential(params.tokenId, params.reason);
    } else {
      tx = await contract.revokeCredential(params.tokenId, params.reason);
    }
    const receipt = await tx.wait(1);
    return { txHash: receipt.hash };
  } catch (err) {
    throw classifyError(err, `Updating Soulbound Credential (${params.action})`);
  }
}

export async function isCredentialLockedOnChain(tokenId: number): Promise<boolean> {
  const contractAddress = getReputationSbtAddress();
  if (!contractAddress) return true;
  const contract = new Contract(contractAddress, artifact.abi, getReadOnlyProvider());
  return Boolean(await contract.locked(tokenId));
}
