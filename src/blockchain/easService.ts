import { Contract, ethers } from 'ethers';
import {
  DEFAULT_SEPOLIA_RPC,
  SEPOLIA_CHAIN_ID,
  classifyError,
  getReadOnlyProvider,
  getReadySigner,
} from './wallet';

// Official Ethereum Attestation Service (EAS) Sepolia deployments
export const EAS_SEPOLIA_ADDRESS = '0xC2679fBD37d54388Ce493F1DB75320D236e1815e';
export const EAS_SCHEMA_REGISTRY_SEPOLIA = '0x0a7E2Ff54e76B8E665947E106B5F0c8b92241362';
export const ORBIT_REPAIR_SCHEMA_STRING =
  'string objectId,address serviceCenter,string repairDescription,string componentsReplaced,uint64 repairTimestamp,bool providerVerified,string authenticityStatus';

const EAS_ABI = [
  'function attest((bytes32 schema, (address recipient, uint64 expirationTime, bool revocable, bytes32 refUID, bytes data, uint256 value) data) request) payable returns (bytes32)',
  'function getAttestation(bytes32 uid) view returns ((bytes32 uid, bytes32 schema, uint64 time, uint64 expirationTime, uint64 revocationTime, bytes32 refUID, address recipient, address attester, bool revocable, bytes data))',
];

export interface EasConfigStatus {
  easAddress: string;
  schemaRegistryAddress: string;
  schemaUid: string;
  schemaDefinition: string;
  isOnChainEnabled: boolean;
  chainId: number;
  rpcUrl: string;
}

export function getEasConfig(): EasConfigStatus {
  const schemaUid = ((import.meta as any).env?.VITE_EAS_SCHEMA_UID || '').trim();
  const isValidBytes32 = /^0x[a-fA-F0-9]{64}$/.test(schemaUid);
  return {
    easAddress: EAS_SEPOLIA_ADDRESS,
    schemaRegistryAddress: EAS_SCHEMA_REGISTRY_SEPOLIA,
    schemaUid: isValidBytes32 ? schemaUid : '',
    schemaDefinition: ORBIT_REPAIR_SCHEMA_STRING,
    isOnChainEnabled: isValidBytes32,
    chainId: SEPOLIA_CHAIN_ID,
    rpcUrl: DEFAULT_SEPOLIA_RPC,
  };
}

export function encodeRepairAttestationData(params: {
  objectId: string;
  serviceCenterAddress: string;
  repairDescription: string;
  componentsReplaced: string[];
  repairDate: string;
  providerVerified: boolean;
  authenticityStatus: string;
}): string {
  const coder = ethers.AbiCoder.defaultAbiCoder();
  const repairTimestamp = Number.isFinite(Date.parse(params.repairDate))
    ? Math.floor(Date.parse(params.repairDate) / 1000)
    : Math.floor(Date.now() / 1000);

  return coder.encode(
    ['string', 'address', 'string', 'string', 'uint64', 'bool', 'string'],
    [
      params.objectId,
      ethers.getAddress(params.serviceCenterAddress),
      params.repairDescription,
      params.componentsReplaced.join(', '),
      BigInt(repairTimestamp),
      Boolean(params.providerVerified),
      params.authenticityStatus,
    ]
  );
}

export async function submitEasAttestationOnChain(params: {
  objectId: string;
  recipientAddress: string;
  serviceCenterAddress: string;
  repairDescription: string;
  componentsReplaced: string[];
  repairDate: string;
  providerVerified: boolean;
  authenticityStatus: string;
}): Promise<{ uid: string; txHash: string; schemaUid: string }> {
  const config = getEasConfig();
  if (!config.isOnChainEnabled) {
    throw new Error(
      'VITE_EAS_SCHEMA_UID is not configured. Register the ORBIT schema on Sepolia EAS SchemaRegistry first to issue live on-chain attestations.'
    );
  }

  const { signer } = await getReadySigner(params.serviceCenterAddress);
  const eas = new Contract(config.easAddress, EAS_ABI, signer);
  const encodedData = encodeRepairAttestationData(params);

  try {
    const recipient = ethers.isAddress(params.recipientAddress)
      ? ethers.getAddress(params.recipientAddress)
      : ethers.ZeroAddress;

    const tx = await eas.attest({
      schema: config.schemaUid,
      data: {
        recipient,
        expirationTime: 0n,
        revocable: true,
        refUID: ethers.ZeroHash,
        data: encodedData,
        value: 0n,
      },
    });
    const receipt = await tx.wait(1);

    // Extract UID from EAS Attested(recipient, attester, uid, schemaUID) event log
    let uid = '';
    const attestedTopic = ethers.id('Attested(address,address,bytes32,bytes32)');
    for (const log of receipt?.logs || []) {
      if (log.topics?.[0] === attestedTopic && log.data?.length >= 66) {
        uid = ethers.dataSlice(log.data, 0, 32);
        break;
      }
    }
    if (!uid) {
      throw new Error('Transaction confirmed, but EAS Attested UID was not found in receipt logs.');
    }

    return { uid, txHash: receipt.hash, schemaUid: config.schemaUid };
  } catch (err) {
    throw classifyError(err, 'Submitting EAS Attestation on Sepolia');
  }
}

export interface EasVerificationResult {
  uid: string;
  found: boolean;
  revoked: boolean;
  expired: boolean;
  attester?: string;
  recipient?: string;
  schema?: string;
  timestamp?: number;
  expirationTime?: number;
  revocationTime?: number;
  decoded?: {
    objectId: string;
    serviceCenter: string;
    repairDescription: string;
    componentsReplaced: string;
    repairTimestamp: number;
    providerVerified: boolean;
    authenticityStatus: string;
  };
  error?: string;
  explorerUrl: string;
}

export async function verifyEasAttestationByUid(uid: string): Promise<EasVerificationResult> {
  const cleanUid = uid.trim();
  const explorerUrl = `https://sepolia.easscan.org/attestation/view/${cleanUid}`;
  if (!/^0x[a-fA-F0-9]{64}$/.test(cleanUid)) {
    return {
      uid: cleanUid,
      found: false,
      revoked: false,
      expired: false,
      error: 'Invalid EAS UID format. Expected a 32-byte hex string (0x followed by 64 hex characters).',
      explorerUrl,
    };
  }

  try {
    const provider = getReadOnlyProvider();
    const eas = new Contract(EAS_SEPOLIA_ADDRESS, EAS_ABI, provider);
    const att = await eas.getAttestation(cleanUid);

    if (!att || att.uid === ethers.ZeroHash) {
      return {
        uid: cleanUid,
        found: false,
        revoked: false,
        expired: false,
        error: 'No attestation found on Sepolia EAS with this UID.',
        explorerUrl,
      };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const revTime = Number(att.revocationTime || 0n);
    const expTime = Number(att.expirationTime || 0n);
    const revoked = revTime > 0;
    const expired = expTime > 0 && expTime <= nowSec;

    let decoded: EasVerificationResult['decoded'];
    try {
      const coder = ethers.AbiCoder.defaultAbiCoder();
      const parts = coder.decode(
        ['string', 'address', 'string', 'string', 'uint64', 'bool', 'string'],
        att.data
      );
      decoded = {
        objectId: String(parts[0]),
        serviceCenter: String(parts[1]),
        repairDescription: String(parts[2]),
        componentsReplaced: String(parts[3]),
        repairTimestamp: Number(parts[4]),
        providerVerified: Boolean(parts[5]),
        authenticityStatus: String(parts[6]),
      };
    } catch {
      // Schema may differ if verifying an external EAS attestation UID
    }

    return {
      uid: cleanUid,
      found: true,
      revoked,
      expired,
      attester: String(att.attester),
      recipient: String(att.recipient),
      schema: String(att.schema),
      timestamp: Number(att.time || 0n),
      expirationTime: expTime,
      revocationTime: revTime,
      decoded,
      explorerUrl,
    };
  } catch (err: any) {
    return {
      uid: cleanUid,
      found: false,
      revoked: false,
      expired: false,
      error: err?.shortMessage || err?.message || 'Unable to query Sepolia EAS RPC.',
      explorerUrl,
    };
  }
}
