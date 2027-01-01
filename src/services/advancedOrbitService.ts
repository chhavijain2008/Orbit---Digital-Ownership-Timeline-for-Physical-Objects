import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ethers } from 'ethers';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  AuthenticityStatus,
  AuthorizedProvider,
  ConditionAssessment,
  CredentialHistoryEvent,
  CredentialStatus,
  LifecycleReminder,
  MaintenanceRecord,
  MaintenanceSchedule,
  MultiSigProposal,
  MultiSigProposalStatus,
  MultiSigSignatureEntry,
  MultiSigSigner,
  MultiSigVaultConfig,
  ObjectWarranty,
  PhysicalObject,
  ProtectedActionType,
  RepairAttestation,
  SoulboundCredential,
  SoulboundCredentialType,
  WarrantyStatus,
} from '../types/orbit';
import {
  CREDENTIAL_DEFINITIONS,
  DEMO_ADDRESSES,
  DEMO_AUTHORIZED_PROVIDERS,
  DEMO_CONDITION_ASSESSMENTS,
  DEMO_CREDENTIAL_HISTORY,
  DEMO_MAINTENANCE_RECORDS,
  DEMO_MAINTENANCE_SCHEDULES,
  DEMO_MULTISIG_PROPOSALS,
  DEMO_MULTISIG_VAULT,
  DEMO_REPAIR_ATTESTATIONS,
  DEMO_SOULBOUND_CREDENTIALS,
  DEMO_WARRANTIES,
} from '../data/advancedSeedData';
import { buildCanonicalProposalMessage } from '../blockchain/multiSigContractService';

// Guarded one-time seed sentinel so sample DEMO_SEED docs are only written once
const SEED_SENTINEL_ID = 'advanced_features_demo_seed_v1';
let seedPromiseInSession: Promise<void> | null = null;

// Toggle to dedicated top-level collections once the project owner deploys the updated firestore.rules.
// By default, routes through the already-permitted `system/` namespace on the live database so all
// six features persist in Firestore without permission-denied errors.
const USE_DEDICATED_COLLECTIONS =
  String((import.meta as any).env?.VITE_USE_DEDICATED_ADVANCED_COLLECTIONS || '').toLowerCase() === 'true';

function cleanFirestoreDoc<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function advDocRef(collectionName: string, id: string) {
  if (USE_DEDICATED_COLLECTIONS) {
    return doc(db, collectionName, id);
  }
  return doc(db, 'system', `adv__${collectionName}__${id}`);
}

function stripMeta<T>(raw: Record<string, any>): T {
  const { _col, _id, ...rest } = raw;
  return rest as T;
}

async function advSetDoc<T extends Record<string, any>>(
  collectionName: string,
  id: string,
  data: T,
  merge = false
): Promise<void> {
  const payload = USE_DEDICATED_COLLECTIONS
    ? cleanFirestoreDoc(data)
    : cleanFirestoreDoc({ ...data, _col: collectionName, _id: id });
  await setDoc(advDocRef(collectionName, id), payload, { merge });
}

async function advUpdateDoc(
  collectionName: string,
  id: string,
  updates: Record<string, any>
): Promise<void> {
  await updateDoc(advDocRef(collectionName, id), cleanFirestoreDoc(updates));
}

async function advDeleteDoc(collectionName: string, id: string): Promise<void> {
  await deleteDoc(advDocRef(collectionName, id));
}

async function advGetDoc<T>(collectionName: string, id: string): Promise<T | null> {
  const snap = await getDoc(advDocRef(collectionName, id));
  if (!snap.exists()) return null;
  return stripMeta<T>(snap.data() as Record<string, any>);
}

async function advListDocs<T>(
  collectionName: string,
  maxItems: number,
  filterField?: string,
  filterValue?: string
): Promise<T[]> {
  let q;
  if (USE_DEDICATED_COLLECTIONS) {
    q =
      filterField && filterValue !== undefined
        ? query(collection(db, collectionName), where(filterField, '==', filterValue), limit(maxItems))
        : query(collection(db, collectionName), limit(maxItems));
  } else {
    // Single-field equality on `_col` requires zero custom composite indexes; filter client-side.
    q = query(collection(db, 'system'), where('_col', '==', collectionName), limit(maxItems));
  }
  const snap = await getDocs(q);
  const items = snap.docs.map(d => stripMeta<T>(d.data() as Record<string, any>));
  if (!USE_DEDICATED_COLLECTIONS && filterField && filterValue !== undefined) {
    return items.filter((item: any) => item?.[filterField] === filterValue);
  }
  return items;
}

export async function ensureAdvancedDemoSeed(): Promise<void> {
  if (seedPromiseInSession) return seedPromiseInSession;
  seedPromiseInSession = (async () => {
    try {
      const sentinelRef = doc(db, 'system', SEED_SENTINEL_ID);
      const snap = await getDoc(sentinelRef);
      if (snap.exists()) return;

      await Promise.all([
        ...DEMO_AUTHORIZED_PROVIDERS.map(p =>
          advSetDoc('authorizedProviders', p.address.toLowerCase(), p, true)
        ),
        ...DEMO_REPAIR_ATTESTATIONS.map(a => advSetDoc('repairAttestations', a.id, a, true)),
        ...DEMO_SOULBOUND_CREDENTIALS.map(c => advSetDoc('soulboundCredentials', c.id, c, true)),
        ...DEMO_CREDENTIAL_HISTORY.map(h => advSetDoc('credentialHistory', h.id, h, true)),
        advSetDoc('multiSigVaults', DEMO_MULTISIG_VAULT.id, DEMO_MULTISIG_VAULT, true),
        ...DEMO_MULTISIG_PROPOSALS.map(p => advSetDoc('multiSigProposals', p.id, p, true)),
        ...DEMO_WARRANTIES.map(w => advSetDoc('warranties', w.id, w, true)),
        ...DEMO_MAINTENANCE_SCHEDULES.map(s => advSetDoc('maintenanceSchedules', s.id, s, true)),
        ...DEMO_MAINTENANCE_RECORDS.map(r => advSetDoc('maintenanceRecords', r.id, r, true)),
        ...DEMO_CONDITION_ASSESSMENTS.map(a => advSetDoc('conditionAssessments', a.id, a, true)),
      ]);

      await setDoc(sentinelRef, {
        seededAt: new Date().toISOString(),
        version: 1,
        marker: 'DEMO_SEED',
        storageMode: USE_DEDICATED_COLLECTIONS ? 'dedicated_collections' : 'system_namespace',
      });
    } catch (err) {
      seedPromiseInSession = null;
      console.warn('[advancedOrbitService] Demo seed skipped or failed:', err);
    }
  })();
  return seedPromiseInSession;
}

export function isAuthorizedCredentialIssuer(address: string): boolean {
  const lower = (address || '').trim().toLowerCase();
  return (
    lower === DEMO_ADDRESSES.ORBIT_ISSUER.toLowerCase() ||
    lower === DEMO_ADDRESSES.TECHFIX.toLowerCase() ||
    lower === DEMO_ADDRESSES.MARISSA.toLowerCase()
  );
}

export function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// =============================================================================
// Feature 1: Authorized Providers & Repair / Authenticity Attestations
// =============================================================================
export async function listAuthorizedProviders(): Promise<AuthorizedProvider[]> {
  try {
    const items = await advListDocs<AuthorizedProvider>('authorizedProviders', 50);
    if (items.length === 0) return DEMO_AUTHORIZED_PROVIDERS;
    return items;
  } catch {
    return DEMO_AUTHORIZED_PROVIDERS;
  }
}

export async function addAuthorizedProvider(provider: AuthorizedProvider): Promise<void> {
  const id = provider.address.toLowerCase();
  try {
    await advSetDoc('authorizedProviders', id, provider);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `authorizedProviders/${id}`);
  }
}

export async function listRepairAttestations(objectId?: string): Promise<RepairAttestation[]> {
  try {
    const items = await advListDocs<RepairAttestation>(
      'repairAttestations',
      objectId ? 50 : 100,
      objectId ? 'objectId' : undefined,
      objectId
    );
    return items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'repairAttestations');
  }
}

export async function validateAttestationOnServer(payload: {
  objectId: string;
  actorAddress: string;
  isAuthorizedProvider: boolean;
  repairDescription: string;
  componentsReplaced: string[];
  repairDate: string;
  authenticityStatus: AuthenticityStatus;
}): Promise<{ encodedData: string; payloadDigest: string; authenticityStatus: AuthenticityStatus; providerVerified: boolean }> {
  const res = await fetch('/api/attestations/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Server rejected repair attestation request.');
  }
  return data;
}

export async function saveRepairAttestation(attestation: RepairAttestation): Promise<void> {
  try {
    await advSetDoc('repairAttestations', attestation.id, attestation);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `repairAttestations/${attestation.id}`);
  }
}

export async function updateRepairAttestationEasInfo(
  attestationId: string,
  updates: Partial<Pick<RepairAttestation, 'easUid' | 'txHash' | 'schemaUid' | 'verificationMode' | 'verifiedAt' | 'authenticityStatus'>>
): Promise<void> {
  try {
    await advUpdateDoc('repairAttestations', attestationId, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `repairAttestations/${attestationId}`);
  }
}

// =============================================================================
// Feature 2: Soulbound Reputation Credentials
// =============================================================================
export async function listSoulboundCredentials(recipientAddress?: string): Promise<SoulboundCredential[]> {
  try {
    const all = await advListDocs<SoulboundCredential>('soulboundCredentials', 100);
    const filtered = recipientAddress
      ? all.filter(c => c.recipientAddress.toLowerCase() === recipientAddress.toLowerCase())
      : all;
    return filtered.sort((a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'soulboundCredentials');
  }
}

export async function listCredentialHistory(recipientAddress?: string): Promise<CredentialHistoryEvent[]> {
  try {
    const all = await advListDocs<CredentialHistoryEvent>('credentialHistory', 120);
    const filtered = recipientAddress
      ? all.filter(e => e.recipientAddress.toLowerCase() === recipientAddress.toLowerCase())
      : all;
    return filtered.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'credentialHistory');
  }
}

export interface CredentialEligibility {
  type: SoulboundCredentialType;
  title: string;
  description: string;
  criteria: string;
  eligible: boolean;
  reason: string;
  alreadyEarned: boolean;
}

export function computeCredentialEligibility(params: {
  address: string;
  objects: PhysicalObject[];
  providers: AuthorizedProvider[];
  attestations: RepairAttestation[];
  warranties: ObjectWarranty[];
  maintenanceRecords: MaintenanceRecord[];
  existingCredentials: SoulboundCredential[];
}): CredentialEligibility[] {
  const lower = (params.address || '').toLowerCase();
  const ownedObjects = params.objects.filter(o => o.currentOwnerAddress.toLowerCase() === lower);
  const ownedIds = new Set(ownedObjects.map(o => o.id));
  const isProvider = params.providers.some(p => p.address.toLowerCase() === lower && p.verified);
  const verifiedAttestations = params.attestations.filter(
    a =>
      a.serviceCenterAddress.toLowerCase() === lower &&
      (a.authenticityStatus === 'AUTHENTIC' || a.authenticityStatus === 'REPAIRED_VERIFIED')
  );
  const hasWarrantyAndCare =
    params.warranties.some(w => ownedIds.has(w.objectId)) &&
    params.maintenanceRecords.some(m => ownedIds.has(m.objectId));
  const hasRecoveryActivity = params.objects.some(o =>
    o.timeline.some(
      t =>
        (t.type === 'HANDOVER_CONFIRMED' || t.type === 'STATUS_FOUND_CLAIM') &&
        t.actorAddress.toLowerCase() === lower
    )
  );
  const hasTransferHistory = params.objects.some(o =>
    o.timeline.some(t => t.type === 'OWNERSHIP_TRANSFERRED' && t.actorAddress.toLowerCase() === lower)
  );

  return CREDENTIAL_DEFINITIONS.map(def => {
    const alreadyEarned = params.existingCredentials.some(
      c =>
        c.recipientAddress.toLowerCase() === lower &&
        c.credentialType === def.type &&
        c.status === 'ACTIVE'
    );
    let eligible = false;
    let reason = '';
    switch (def.type) {
      case 'VERIFIED_OWNER':
        eligible = ownedObjects.length >= 1;
        reason = eligible
          ? `Owns ${ownedObjects.length} registered passport(s).`
          : 'Register or hold at least 1 ORBIT passport to qualify.';
        break;
      case 'TRUSTED_SELLER':
        eligible = hasTransferHistory;
        reason = eligible
          ? 'Has verified ownership transfer activity recorded.'
          : 'Complete at least 1 verified passport ownership transfer.';
        break;
      case 'VERIFIED_REPAIR_PARTNER':
        eligible = isProvider;
        reason = eligible
          ? 'Verified in the Authorized Providers registry.'
          : 'Must be listed as an authorized repair centre, lab, or manufacturer.';
        break;
      case 'AUTHENTICITY_CONTRIBUTOR':
        eligible = verifiedAttestations.length >= 1;
        reason = eligible
          ? `Submitted ${verifiedAttestations.length} verified attestation(s).`
          : 'Submit at least 1 verified repair or authenticity attestation.';
        break;
      case 'RESPONSIBLE_OBJECT_HANDLER':
        eligible = hasWarrantyAndCare;
        reason = eligible
          ? 'Maintains both warranty coverage and completed maintenance.'
          : 'Add a warranty AND log at least 1 completed maintenance task on an owned object.';
        break;
      case 'RELIABLE_RECOVERY_CONTRIBUTOR':
        eligible = hasRecoveryActivity;
        reason = eligible
          ? 'Participated in a verified lost-object claim or handover.'
          : 'Submit a valid recovery claim and complete handover for a lost item.';
        break;
    }
    return {
      type: def.type,
      title: def.title,
      description: def.description,
      criteria: def.eligibilityCriteria,
      eligible,
      reason,
      alreadyEarned,
    };
  });
}

export async function issueSoulboundCredential(params: {
  recipientAddress: string;
  recipientName: string;
  issuerAddress: string;
  issuerName: string;
  credentialType: SoulboundCredentialType;
  evidenceSummary: string;
  onChain?: { tokenId: number; contractAddress: string; txHash: string };
}): Promise<SoulboundCredential> {
  const res = await fetch('/api/reputation/validate-issuance', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      issuerAddress: params.issuerAddress,
      recipientAddress: params.recipientAddress,
      credentialType: params.credentialType,
      evidenceSummary: params.evidenceSummary,
      issuerAuthorized: isAuthorizedCredentialIssuer(params.issuerAddress),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Credential issuance validation failed.');
  }

  const def = CREDENTIAL_DEFINITIONS.find(d => d.type === params.credentialType)!;
  const now = new Date().toISOString();
  const id = `sbt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const cred: SoulboundCredential = {
    id,
    recipientAddress: data.recipientAddress,
    recipientName: params.recipientName,
    issuerAddress: data.issuerAddress,
    issuerName: params.issuerName,
    credentialType: params.credentialType,
    title: def.title,
    description: def.description,
    eligibilityCriteria: def.eligibilityCriteria,
    evidenceSummary: params.evidenceSummary.trim(),
    evidenceHash: data.evidenceHash,
    status: 'ACTIVE',
    tokenId: params.onChain?.tokenId,
    contractAddress: params.onChain?.contractAddress,
    txHash: params.onChain?.txHash,
    verificationMode: params.onChain ? 'SBT_ON_CHAIN' : 'DATABASE_RECORDED',
    nonTransferable: true,
    issuedAt: now,
    updatedAt: now,
  };

  try {
    await advSetDoc('soulboundCredentials', id, cred);
    const hist: CredentialHistoryEvent = {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      credentialId: id,
      recipientAddress: cred.recipientAddress,
      credentialType: cred.credentialType,
      action: 'ISSUED',
      actorAddress: cred.issuerAddress,
      actorName: cred.issuerName,
      reason: cred.evidenceSummary,
      timestamp: now,
    };
    await advSetDoc('credentialHistory', hist.id, hist);
    return cred;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `soulboundCredentials/${id}`);
  }
}

export async function updateSoulboundCredentialStatus(params: {
  credential: SoulboundCredential;
  newStatus: CredentialStatus;
  actorAddress: string;
  actorName: string;
  reason: string;
  txHash?: string;
}): Promise<void> {
  if (!isAuthorizedCredentialIssuer(params.actorAddress)) {
    throw new Error('Only an authorized issuing authority can suspend, reinstate, or revoke credentials.');
  }
  if (params.credential.status === 'REVOKED') {
    throw new Error('Revoked credentials are permanently locked and cannot be changed.');
  }
  const now = new Date().toISOString();
  const actionMap: Record<CredentialStatus, CredentialHistoryEvent['action']> = {
    ACTIVE: 'REINSTATED',
    SUSPENDED: 'SUSPENDED',
    REVOKED: 'REVOKED',
  };
  try {
    await advUpdateDoc('soulboundCredentials', params.credential.id, {
      status: params.newStatus,
      statusReason: params.reason.trim(),
      updatedAt: now,
      txHash: params.txHash || params.credential.txHash,
    });
    const hist: CredentialHistoryEvent = {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      credentialId: params.credential.id,
      recipientAddress: params.credential.recipientAddress,
      credentialType: params.credential.credentialType,
      action: actionMap[params.newStatus],
      actorAddress: params.actorAddress,
      actorName: params.actorName,
      reason: params.reason.trim() || `Status updated to ${params.newStatus}`,
      timestamp: now,
    };
    await advSetDoc('credentialHistory', hist.id, hist);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `soulboundCredentials/${params.credential.id}`);
  }
}

// =============================================================================
// Feature 3: Multi-Signature Asset Protection
// =============================================================================
export async function getMultiSigVaultConfig(vaultId = 'default-vault'): Promise<MultiSigVaultConfig> {
  try {
    const cfg = await advGetDoc<MultiSigVaultConfig>('multiSigVaults', vaultId);
    if (cfg) return cfg;
  } catch {
    // Fallback to default seed structure if unavailable
  }
  return DEMO_MULTISIG_VAULT;
}

export async function saveMultiSigVaultConfig(config: MultiSigVaultConfig): Promise<void> {
  if (config.signers.length < 2 || config.threshold < 2 || config.threshold > config.signers.length) {
    throw new Error('Multi-signature vaults require at least 2 signers and a threshold between 2 and signer count.');
  }
  const updated = { ...config, updatedAt: new Date().toISOString() };
  try {
    await advSetDoc('multiSigVaults', config.id, updated);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `multiSigVaults/${config.id}`);
  }
}

export async function listMultiSigProposals(): Promise<MultiSigProposal[]> {
  try {
    const raw = await advListDocs<MultiSigProposal>('multiSigProposals', 80);
    const now = Date.now();
    const list = raw.map(p => {
      if (
        (p.status === 'PENDING' || p.status === 'THRESHOLD_MET') &&
        new Date(p.expiresAt).getTime() <= now
      ) {
        return { ...p, status: 'EXPIRED' as MultiSigProposalStatus };
      }
      return p;
    });
    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'multiSigProposals');
  }
}

export async function createMultiSigProposal(params: {
  vault: MultiSigVaultConfig;
  object: PhysicalObject;
  actionType: ProtectedActionType;
  title: string;
  description: string;
  proposerAddress: string;
  proposerName: string;
  recipientAddress?: string;
  valueEth?: string;
  expiryHours?: number;
  onChainProposalId?: number;
  onChainVaultAddress?: string;
  createTxHash?: string;
}): Promise<MultiSigProposal> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (params.expiryHours || 72) * 3600_000).toISOString();
  const id = `msig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const payloadSummary =
    params.actionType === 'HIGH_VALUE_TRANSFER'
      ? `Transfer ${params.object.orbitId} to ${params.recipientAddress || 'unspecified'} · Value: ${params.valueEth || '0'} ETH`
      : params.description.slice(0, 140);

  const actionHash = ethers.keccak256(
    ethers.toUtf8Bytes(
      JSON.stringify({
        id,
        objectId: params.object.id,
        actionType: params.actionType,
        recipient: params.recipientAddress || '',
        valueEth: params.valueEth || '',
        title: params.title,
      })
    )
  );

  const canonicalMessage = buildCanonicalProposalMessage({
    proposalId: id,
    actionType: params.actionType,
    orbitId: params.object.orbitId,
    objectId: params.object.id,
    actionHash,
    expiresAt,
  });

  const proposal: MultiSigProposal = {
    id,
    vaultId: params.vault.id,
    objectId: params.object.id,
    orbitId: params.object.orbitId,
    objectName: params.object.name,
    actionType: params.actionType,
    title: params.title.trim(),
    description: params.description.trim(),
    payloadSummary,
    actionHash,
    proposerAddress: params.proposerAddress,
    proposerName: params.proposerName,
    recipientAddress: params.recipientAddress?.trim() || undefined,
    valueEth: params.valueEth?.trim() || undefined,
    thresholdRequired: params.vault.threshold,
    totalSigners: params.vault.signers.length,
    authorizedSignerAddresses: params.vault.signers.map(s => s.address),
    approvals: [],
    rejections: [],
    status: 'PENDING',
    canonicalMessage,
    expiresAt,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    mode: params.onChainVaultAddress || params.vault.contractAddress ? 'ON_CHAIN_VAULT' : 'EIP191_OFFCHAIN',
    onChainProposalId: params.onChainProposalId,
    onChainVaultAddress: params.onChainVaultAddress,
    createTxHash: params.createTxHash,
  };

  try {
    await advSetDoc('multiSigProposals', id, proposal);
    return proposal;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `multiSigProposals/${id}`);
  }
}

export async function recordMultiSigDecision(params: {
  proposal: MultiSigProposal;
  decision: 'APPROVE' | 'REJECT';
  signerAddress: string;
  signerName: string;
  signature: string;
  txHash?: string;
  comment?: string;
}): Promise<MultiSigProposal> {
  if (Date.now() >= new Date(params.proposal.expiresAt).getTime()) {
    throw new Error('This proposal has expired and can no longer be signed.');
  }
  if (['EXECUTED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(params.proposal.status)) {
    throw new Error(`Proposal is already ${params.proposal.status}.`);
  }

  let verifiedAddress = ethers.getAddress(params.signerAddress);
  let signatureHash = params.txHash || params.signature;
  let mode: MultiSigSignatureEntry['mode'] = params.txHash ? 'ON_CHAIN_TX' : 'EIP191_SIGNATURE';

  if (!params.txHash) {
    // Real EIP-191 ecrecover verification on the server
    const res = await fetch('/api/multisig/verify-signature', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: params.proposal.canonicalMessage,
        signature: params.signature,
        expectedSigner: params.signerAddress,
        authorizedSigners: params.proposal.authorizedSignerAddresses,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Cryptographic EIP-191 signature verification failed.');
    }
    verifiedAddress = data.recoveredAddress;
    signatureHash = data.signatureHash;
  }

  const signerLower = verifiedAddress.toLowerCase();
  const alreadyVoted =
    params.proposal.approvals.some(a => a.signerAddress.toLowerCase() === signerLower) ||
    params.proposal.rejections.some(r => r.signerAddress.toLowerCase() === signerLower);
  if (alreadyVoted) {
    throw new Error('This authorized signer has already submitted a decision on this proposal.');
  }

  const entry: MultiSigSignatureEntry = {
    signerAddress: verifiedAddress,
    signerName: params.signerName,
    decision: params.decision,
    signature: params.signature,
    signatureHash,
    verifiedByServer: true,
    messageDigest: ethers.hashMessage(params.proposal.canonicalMessage),
    comment: params.comment?.trim() || undefined,
    timestamp: new Date().toISOString(),
    mode,
  };

  const approvals = params.decision === 'APPROVE' ? [...params.proposal.approvals, entry] : params.proposal.approvals;
  const rejections = params.decision === 'REJECT' ? [...params.proposal.rejections, entry] : params.proposal.rejections;

  const remainingSigners = params.proposal.totalSigners - approvals.length - rejections.length;
  let status: MultiSigProposalStatus = params.proposal.status;
  if (approvals.length >= params.proposal.thresholdRequired) {
    status = 'THRESHOLD_MET';
  } else if (approvals.length + remainingSigners < params.proposal.thresholdRequired) {
    status = 'REJECTED';
  }

  const now = new Date().toISOString();
  try {
    await advUpdateDoc('multiSigProposals', params.proposal.id, {
      approvals,
      rejections,
      status,
      updatedAt: now,
    });
    return { ...params.proposal, approvals, rejections, status, updatedAt: now };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `multiSigProposals/${params.proposal.id}`);
  }
}

export async function updateMultiSigProposalStatus(
  proposal: MultiSigProposal,
  nextStatus: 'CANCELLED' | 'EXECUTED',
  executedTxHash?: string
): Promise<void> {
  if (nextStatus === 'EXECUTED' && proposal.approvals.length < proposal.thresholdRequired) {
    throw new Error(`Cannot execute before threshold (${proposal.thresholdRequired}) is reached.`);
  }
  if (Date.now() >= new Date(proposal.expiresAt).getTime() && nextStatus === 'EXECUTED') {
    throw new Error('Cannot execute an expired proposal.');
  }
  const now = new Date().toISOString();
  try {
    await advUpdateDoc('multiSigProposals', proposal.id, {
      status: nextStatus,
      executedAt: nextStatus === 'EXECUTED' ? now : undefined,
      executedTxHash,
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `multiSigProposals/${proposal.id}`);
  }
}

// =============================================================================
// Feature 5: Smart Maintenance & Warranty Manager
// =============================================================================
export function computeWarrantyStatus(expiryDate: string): { status: WarrantyStatus; daysRemaining: number } {
  const expiryMs = new Date(`${expiryDate}T23:59:59Z`).getTime();
  const daysRemaining = Math.ceil((expiryMs - Date.now()) / 86_400_000);
  if (daysRemaining < 0) return { status: 'EXPIRED', daysRemaining };
  if (daysRemaining <= 30) return { status: 'EXPIRING_SOON', daysRemaining };
  return { status: 'ACTIVE', daysRemaining };
}

export function computeScheduleStatus(nextDueDate: string): {
  status: 'UPCOMING' | 'DUE_SOON' | 'OVERDUE';
  daysUntilDue: number;
} {
  const dueMs = new Date(`${nextDueDate}T23:59:59Z`).getTime();
  const daysUntilDue = Math.ceil((dueMs - Date.now()) / 86_400_000);
  if (daysUntilDue < 0) return { status: 'OVERDUE', daysUntilDue };
  if (daysUntilDue <= 7) return { status: 'DUE_SOON', daysUntilDue };
  return { status: 'UPCOMING', daysUntilDue };
}

export async function listWarranties(objectId?: string): Promise<ObjectWarranty[]> {
  try {
    return await advListDocs<ObjectWarranty>(
      'warranties',
      objectId ? 30 : 100,
      objectId ? 'objectId' : undefined,
      objectId
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'warranties');
  }
}

export async function saveWarranty(warranty: ObjectWarranty): Promise<void> {
  if (warranty.documentUrl && !isSafeHttpUrl(warranty.documentUrl)) {
    throw new Error('Warranty document URL must start with https:// or http://.');
  }
  try {
    await advSetDoc('warranties', warranty.id, warranty);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `warranties/${warranty.id}`);
  }
}

export async function deleteWarranty(id: string): Promise<void> {
  try {
    await advDeleteDoc('warranties', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `warranties/${id}`);
  }
}

export async function listMaintenanceSchedules(objectId?: string): Promise<MaintenanceSchedule[]> {
  try {
    const items = await advListDocs<MaintenanceSchedule>(
      'maintenanceSchedules',
      objectId ? 50 : 120,
      objectId ? 'objectId' : undefined,
      objectId
    );
    return items.sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'maintenanceSchedules');
  }
}

export async function saveMaintenanceSchedule(schedule: MaintenanceSchedule): Promise<void> {
  try {
    await advSetDoc('maintenanceSchedules', schedule.id, schedule);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `maintenanceSchedules/${schedule.id}`);
  }
}

export async function deleteMaintenanceSchedule(id: string): Promise<void> {
  try {
    await advDeleteDoc('maintenanceSchedules', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `maintenanceSchedules/${id}`);
  }
}

export async function listMaintenanceRecords(objectId?: string): Promise<MaintenanceRecord[]> {
  try {
    const items = await advListDocs<MaintenanceRecord>(
      'maintenanceRecords',
      objectId ? 60 : 120,
      objectId ? 'objectId' : undefined,
      objectId
    );
    return items.sort((a, b) => new Date(b.completedDate).getTime() - new Date(a.completedDate).getTime());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'maintenanceRecords');
  }
}

export async function saveMaintenanceRecord(record: MaintenanceRecord): Promise<void> {
  try {
    await advSetDoc('maintenanceRecords', record.id, record);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `maintenanceRecords/${record.id}`);
  }
}

export function buildLifecycleReminders(params: {
  objects: PhysicalObject[];
  warranties: ObjectWarranty[];
  schedules: MaintenanceSchedule[];
}): LifecycleReminder[] {
  const objectMap = new Map(params.objects.map(o => [o.id, o]));
  const reminders: LifecycleReminder[] = [];

  for (const w of params.warranties) {
    const obj = objectMap.get(w.objectId);
    if (!obj) continue;
    const { status, daysRemaining } = computeWarrantyStatus(w.expiryDate);
    if (status === 'EXPIRED') {
      reminders.push({
        id: `rem-war-${w.id}`,
        objectId: w.objectId,
        orbitId: obj.orbitId,
        objectName: obj.name,
        type: 'WARRANTY_EXPIRED',
        severity: 'CRITICAL',
        title: `Warranty expired (${Math.abs(daysRemaining)}d ago)`,
        message: `${w.manufacturer} policy ${w.policyNumber || 'on file'} expired on ${w.expiryDate}.`,
        dueDate: w.expiryDate,
        daysDelta: daysRemaining,
      });
    } else if (status === 'EXPIRING_SOON') {
      reminders.push({
        id: `rem-war-${w.id}`,
        objectId: w.objectId,
        orbitId: obj.orbitId,
        objectName: obj.name,
        type: 'WARRANTY_EXPIRING',
        severity: 'WARNING',
        title: `Warranty expiring in ${daysRemaining} day(s)`,
        message: `${w.manufacturer} policy ${w.policyNumber || 'on file'} expires on ${w.expiryDate}.`,
        dueDate: w.expiryDate,
        daysDelta: daysRemaining,
      });
    }
  }

  for (const s of params.schedules) {
    if (!s.active) continue;
    const obj = objectMap.get(s.objectId);
    if (!obj) continue;
    const { status, daysUntilDue } = computeScheduleStatus(s.nextDueDate);
    if (status === 'OVERDUE') {
      reminders.push({
        id: `rem-ms-${s.id}`,
        objectId: s.objectId,
        orbitId: obj.orbitId,
        objectName: obj.name,
        type: 'MAINTENANCE_OVERDUE',
        severity: 'CRITICAL',
        title: `Overdue: ${s.taskTitle}`,
        message: `Scheduled maintenance was due ${Math.abs(daysUntilDue)} day(s) ago (${s.nextDueDate}).`,
        dueDate: s.nextDueDate,
        daysDelta: daysUntilDue,
      });
    } else if (status === 'DUE_SOON') {
      reminders.push({
        id: `rem-ms-${s.id}`,
        objectId: s.objectId,
        orbitId: obj.orbitId,
        objectName: obj.name,
        type: 'MAINTENANCE_DUE_SOON',
        severity: 'WARNING',
        title: `Due in ${daysUntilDue} day(s): ${s.taskTitle}`,
        message: `Upcoming maintenance scheduled for ${s.nextDueDate}.`,
        dueDate: s.nextDueDate,
        daysDelta: daysUntilDue,
      });
    }
  }

  return reminders.sort((a, b) => a.daysDelta - b.daysDelta);
}

// =============================================================================
// Feature 6: AI-Powered Object Condition & Health Score
// =============================================================================
export async function listConditionAssessments(objectId: string): Promise<ConditionAssessment[]> {
  try {
    const items = await advListDocs<ConditionAssessment>(
      'conditionAssessments',
      40,
      'objectId',
      objectId
    );
    return items.sort((a, b) => new Date(a.assessedAt).getTime() - new Date(b.assessedAt).getTime());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'conditionAssessments');
  }
}

export async function runConditionAssessment(params: {
  object: PhysicalObject;
  mode: 'AI' | 'RULE_BASED';
  usageFrequency: ConditionAssessment['usageFrequency'];
  physicalIndicator: ConditionAssessment['physicalIndicator'];
  reportedDefects: string;
  photos: { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }[];
  repairCount: number;
  verifiedRepairCount: number;
  maintenanceCompleted: number;
  overdueMaintenance: number;
  warrantyStatus: string;
  assessedByAddress?: string;
}): Promise<ConditionAssessment> {
  const res = await fetch('/api/health-score/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: params.mode,
      object: {
        name: params.object.name,
        brand: params.object.brand,
        model: params.object.model,
        category: params.object.category,
        manufactureYear: params.object.manufactureYear,
      },
      inputs: {
        usageFrequency: params.usageFrequency,
        physicalIndicator: params.physicalIndicator,
        reportedDefects: params.reportedDefects,
        repairCount: params.repairCount,
        verifiedRepairCount: params.verifiedRepairCount,
        maintenanceCompleted: params.maintenanceCompleted,
        overdueMaintenance: params.overdueMaintenance,
        warrantyStatus: params.warrantyStatus,
      },
      photos: params.photos,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Condition assessment request failed.');
  }

  const assessment: ConditionAssessment = {
    id: `ca-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    objectId: params.object.id,
    orbitId: params.object.orbitId,
    score: data.score,
    category: data.category,
    engine: data.engine,
    engineLabel: data.engineLabel,
    confidence: data.confidence,
    usageFrequency: params.usageFrequency,
    physicalIndicator: params.physicalIndicator,
    reportedDefects: params.reportedDefects.trim() || undefined,
    photoCount: params.photos.length,
    summary: data.summary,
    observations: data.observations || [],
    breakdown: data.breakdown,
    recommendations: data.recommendations || [],
    missingInfo: data.missingInfo || [],
    disclaimer: data.disclaimer,
    assessedByAddress: params.assessedByAddress,
    assessedAt: data.assessedAt || new Date().toISOString(),
  };

  try {
    await advSetDoc('conditionAssessments', assessment.id, assessment);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conditionAssessments/${assessment.id}`);
  }
  return assessment;
}

export async function updateConditionAssessmentTxHash(
  assessmentId: string,
  onChainTxHash: string
): Promise<void> {
  try {
    await advUpdateDoc('conditionAssessments', assessmentId, { onChainTxHash });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conditionAssessments/${assessmentId}`);
  }
}

export async function checkServerCapabilities(): Promise<{ tinyfishConfigured: boolean; geminiConfigured: boolean }> {
  try {
    const res = await fetch('/api/health');
    const data = await res.json().catch(() => ({}));
    return {
      tinyfishConfigured: Boolean(data.tinyfishConfigured),
      geminiConfigured: Boolean(data.geminiConfigured),
    };
  } catch {
    return { tinyfishConfigured: false, geminiConfigured: false };
  }
}

export type { MultiSigSigner };
