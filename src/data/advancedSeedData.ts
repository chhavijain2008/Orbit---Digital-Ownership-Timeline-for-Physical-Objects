import {
  AuthorizedProvider,
  ConditionAssessment,
  CredentialHistoryEvent,
  MaintenanceRecord,
  MaintenanceSchedule,
  MultiSigProposal,
  MultiSigVaultConfig,
  ObjectWarranty,
  RepairAttestation,
  SoulboundCredential,
  SoulboundCredentialType,
} from '../types/orbit';
import { ethers } from 'ethers';

const DAY_MS = 86_400_000;
const isoDaysFromNow = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();
const dateDaysFromNow = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

export const DEMO_ADDRESSES = {
  MARISSA: '0x71C92a3Fe5b11a91e57c6691C2De083884e82B91',
  BOB: '0x3a9F68B1502fCd41372E9Eb9e0B88c27912f7410',
  TECHFIX: '0x892aF0182C9E45f3408aD3683aBbc2d11d08316c',
  CHARLIE: '0x5d4C198a28793BeE376Fe0eC053B250a87163351',
  ORBIT_ISSUER: '0x9F1C2a7B4d8E0312c56789aBcDeF0123456789aB',
};

export interface CredentialDefinition {
  type: SoulboundCredentialType;
  title: string;
  description: string;
  eligibilityCriteria: string;
  issuerOnly: string;
}

export const CREDENTIAL_DEFINITIONS: CredentialDefinition[] = [
  {
    type: 'VERIFIED_OWNER',
    title: 'Verified Owner',
    description: 'Confirmed custodian with at least one registered ORBIT physical passport and clean provenance history.',
    eligibilityCriteria: 'Own ≥ 1 registered physical passport on ORBIT with verified ownership record.',
    issuerOnly: 'ORBIT Protocol Authority',
  },
  {
    type: 'TRUSTED_SELLER',
    title: 'Trusted Seller',
    description: 'Marketplace seller with completed transfers or listings backed by tamper-checked passports.',
    eligibilityCriteria: 'Complete ≥ 1 verified ownership transfer or hold an active verified passport listing.',
    issuerOnly: 'ORBIT Protocol Authority',
  },
  {
    type: 'VERIFIED_REPAIR_PARTNER',
    title: 'Verified Repair Partner',
    description: 'Accredited service lab, repair centre, or manufacturer permitted to issue verified repair records.',
    eligibilityCriteria: 'Listed in the Authorized Providers registry with active certification ID.',
    issuerOnly: 'ORBIT Protocol Authority',
  },
  {
    type: 'AUTHENTICITY_CONTRIBUTOR',
    title: 'Authenticity Contributor',
    description: 'Specialist or lab that has submitted verified repair or authenticity attestations for physical items.',
    eligibilityCriteria: 'Submit ≥ 1 repair or authenticity attestation marked AUTHENTIC or REPAIRED_VERIFIED.',
    issuerOnly: 'ORBIT Protocol Authority / Lab Council',
  },
  {
    type: 'RESPONSIBLE_OBJECT_HANDLER',
    title: 'Responsible Object Handler',
    description: 'Owner who actively maintains warranty coverage and completes scheduled care on registered objects.',
    eligibilityCriteria: 'Have ≥ 1 active warranty record and ≥ 1 completed maintenance record.',
    issuerOnly: 'ORBIT Protocol Authority',
  },
  {
    type: 'RELIABLE_RECOVERY_CONTRIBUTOR',
    title: 'Reliable Recovery Contributor',
    description: 'Community finder who safely scanned, claimed, and returned a reported lost object.',
    eligibilityCriteria: 'Complete ≥ 1 verified lost-object handover or hold an active finder recovery event.',
    issuerOnly: 'ORBIT Protocol Authority',
  },
];

// =============================================================================
// Feature 1 — DEMO_SEED Authorized Repair Providers & Attestations
// =============================================================================
export const DEMO_AUTHORIZED_PROVIDERS: AuthorizedProvider[] = [
  {
    address: DEMO_ADDRESSES.TECHFIX,
    name: 'TechFix Pro Labs (Wetzlar)',
    providerType: 'REPAIR_CENTER',
    verified: true,
    verifiedBy: 'ORBIT Protocol Authority (DEMO_SEED)',
    certificationId: 'CERT-TFP-2026-0142',
    createdAt: '2025-01-15T09:00:00Z',
  },
  {
    address: '0xA4B2c9D1e8F765432109876543210fEdCbA98765',
    name: 'Sony Authorized Optical Service',
    providerType: 'MANUFACTURER',
    verified: true,
    verifiedBy: 'ORBIT Protocol Authority (DEMO_SEED)',
    certificationId: 'OEM-SONY-PRO-8831',
    createdAt: '2024-11-02T09:00:00Z',
  },
  {
    address: '0xB7C3d8E2f1A098765432101234567890AbCdEf12',
    name: 'Chronos Certified Watchmakers',
    providerType: 'INSPECTION_LAB',
    verified: true,
    verifiedBy: 'ORBIT Protocol Authority (DEMO_SEED)',
    certificationId: 'HORO-LAB-4410',
    createdAt: '2025-02-20T11:30:00Z',
  },
];

const demoAttestationPayloadDigest = ethers.keccak256(
  ethers.toUtf8Bytes('DEMO_SEED|orbit-7821|2025-04-18|Lens Repaired & Optical Calibration|REPAIRED_VERIFIED')
);

export const DEMO_REPAIR_ATTESTATIONS: RepairAttestation[] = [
  {
    id: 'att-demo-7821-1',
    objectId: 'orbit-7821',
    orbitId: 'ORBIT #7821',
    serviceCenterAddress: DEMO_ADDRESSES.TECHFIX,
    serviceCenterName: 'TechFix Pro Labs (Wetzlar)',
    providerType: 'REPAIR_CENTER',
    providerVerified: true,
    repairDate: '2025-04-18',
    title: 'Lens Repaired & Optical Calibration',
    description:
      'Authorized laboratory repair: Front element weather seal replaced, aperture ribbon swapped, and ultrasonic optical alignment calibrated to factory spec.',
    componentsReplaced: ['Front Element Seal', 'Aperture Ribbon'],
    authenticityStatus: 'REPAIRED_VERIFIED',
    encodedPayloadDigest: demoAttestationPayloadDigest,
    easUid: '',
    chainId: 11155111,
    verificationMode: 'DEMO_SEED',
    notes: 'Sample DEMO_SEED record. Configure VITE_EAS_SCHEMA_UID on Sepolia to issue live EAS attestations.',
    createdAt: '2025-04-18T16:15:00Z',
  },
];

// =============================================================================
// Feature 2 — DEMO_SEED Soulbound Reputation Credentials & History
// =============================================================================
export const DEMO_SOULBOUND_CREDENTIALS: SoulboundCredential[] = [
  {
    id: 'sbt-demo-marissa-owner',
    recipientAddress: DEMO_ADDRESSES.MARISSA,
    recipientName: 'Marissa Yung',
    issuerAddress: DEMO_ADDRESSES.ORBIT_ISSUER,
    issuerName: 'ORBIT Protocol Authority',
    credentialType: 'VERIFIED_OWNER',
    title: 'Verified Owner',
    description: 'Confirmed custodian with registered ORBIT hardware passports and verified provenance.',
    eligibilityCriteria: 'Own ≥ 1 registered physical passport on ORBIT.',
    evidenceSummary: 'Custodian of multiple verified passports including ORBIT #7821 (Sony A7 IV).',
    evidenceHash: ethers.keccak256(ethers.toUtf8Bytes('DEMO_SEED|VERIFIED_OWNER|MARISSA')),
    status: 'ACTIVE',
    verificationMode: 'DEMO_SEED',
    nonTransferable: true,
    issuedAt: '2025-03-01T10:00:00Z',
    updatedAt: '2025-03-01T10:00:00Z',
  },
  {
    id: 'sbt-demo-marissa-handler',
    recipientAddress: DEMO_ADDRESSES.MARISSA,
    recipientName: 'Marissa Yung',
    issuerAddress: DEMO_ADDRESSES.ORBIT_ISSUER,
    issuerName: 'ORBIT Protocol Authority',
    credentialType: 'RESPONSIBLE_OBJECT_HANDLER',
    title: 'Responsible Object Handler',
    description: 'Maintains active warranty records and scheduled care across registered objects.',
    eligibilityCriteria: 'Active warranty + completed maintenance entry.',
    evidenceSummary: 'Completed ultrasonic cleaning & maintains Sony A7 IV warranty tracking.',
    evidenceHash: ethers.keccak256(ethers.toUtf8Bytes('DEMO_SEED|RESPONSIBLE_OBJECT_HANDLER|MARISSA')),
    status: 'ACTIVE',
    verificationMode: 'DEMO_SEED',
    nonTransferable: true,
    issuedAt: '2025-06-12T14:00:00Z',
    updatedAt: '2025-06-12T14:00:00Z',
  },
  {
    id: 'sbt-demo-techfix-partner',
    recipientAddress: DEMO_ADDRESSES.TECHFIX,
    recipientName: 'TechFix Pro Labs (Wetzlar)',
    issuerAddress: DEMO_ADDRESSES.ORBIT_ISSUER,
    issuerName: 'ORBIT Protocol Authority',
    credentialType: 'VERIFIED_REPAIR_PARTNER',
    title: 'Verified Repair Partner',
    description: 'Accredited service centre authorized to record verified repairs and inspections.',
    eligibilityCriteria: 'Active entry in Authorized Providers registry (CERT-TFP-2026-0142).',
    evidenceSummary: 'Verified optical calibration & electronics servicing lab.',
    evidenceHash: ethers.keccak256(ethers.toUtf8Bytes('DEMO_SEED|VERIFIED_REPAIR_PARTNER|TECHFIX')),
    status: 'ACTIVE',
    verificationMode: 'DEMO_SEED',
    nonTransferable: true,
    issuedAt: '2025-01-20T09:00:00Z',
    updatedAt: '2025-01-20T09:00:00Z',
  },
  {
    id: 'sbt-demo-techfix-auth',
    recipientAddress: DEMO_ADDRESSES.TECHFIX,
    recipientName: 'TechFix Pro Labs (Wetzlar)',
    issuerAddress: DEMO_ADDRESSES.ORBIT_ISSUER,
    issuerName: 'ORBIT Protocol Authority',
    credentialType: 'AUTHENTICITY_CONTRIBUTOR',
    title: 'Authenticity Contributor',
    description: 'Submitted verified authenticity and repair assessments on registered objects.',
    eligibilityCriteria: '≥ 1 verified authenticity/repair attestation issued.',
    evidenceSummary: 'Attested optical repair for ORBIT #7821.',
    evidenceHash: ethers.keccak256(ethers.toUtf8Bytes('DEMO_SEED|AUTHENTICITY_CONTRIBUTOR|TECHFIX')),
    status: 'ACTIVE',
    verificationMode: 'DEMO_SEED',
    nonTransferable: true,
    issuedAt: '2025-04-20T12:00:00Z',
    updatedAt: '2025-04-20T12:00:00Z',
  },
  {
    id: 'sbt-demo-charlie-recovery',
    recipientAddress: DEMO_ADDRESSES.CHARLIE,
    recipientName: 'Charlie Davis',
    issuerAddress: DEMO_ADDRESSES.ORBIT_ISSUER,
    issuerName: 'ORBIT Protocol Authority',
    credentialType: 'RELIABLE_RECOVERY_CONTRIBUTOR',
    title: 'Reliable Recovery Contributor',
    description: 'Recognized community finder for safe return of lost ORBIT-tagged hardware.',
    eligibilityCriteria: 'Completed ≥ 1 verified lost-object handover.',
    evidenceSummary: 'Sample DEMO_SEED credential for recovery community evaluation.',
    evidenceHash: ethers.keccak256(ethers.toUtf8Bytes('DEMO_SEED|RELIABLE_RECOVERY_CONTRIBUTOR|CHARLIE')),
    status: 'ACTIVE',
    verificationMode: 'DEMO_SEED',
    nonTransferable: true,
    issuedAt: '2025-08-05T18:30:00Z',
    updatedAt: '2025-08-05T18:30:00Z',
  },
];

export const DEMO_CREDENTIAL_HISTORY: CredentialHistoryEvent[] = DEMO_SOULBOUND_CREDENTIALS.map(c => ({
  id: `hist-${c.id}`,
  credentialId: c.id,
  recipientAddress: c.recipientAddress,
  credentialType: c.credentialType,
  action: 'ISSUED',
  actorAddress: c.issuerAddress,
  actorName: c.issuerName,
  reason: `Initial DEMO_SEED issuance: ${c.evidenceSummary}`,
  timestamp: c.issuedAt,
}));

// =============================================================================
// Feature 3 — DEMO_SEED Multi-Signature Vault Config & Pending Proposal
// =============================================================================
export const DEMO_MULTISIG_VAULT: MultiSigVaultConfig = {
  id: 'default-vault',
  name: 'ORBIT High-Value Asset Protection Vault',
  threshold: 2,
  highValueThresholdEth: 1.0,
  signers: [
    {
      address: DEMO_ADDRESSES.MARISSA,
      name: 'Marissa Yung',
      role: 'Primary Owner',
      addedAt: '2025-01-10T09:00:00Z',
    },
    {
      address: DEMO_ADDRESSES.BOB,
      name: 'Bob Henderson',
      role: 'Co-Guardian / Buyer Rep',
      addedAt: '2025-01-10T09:05:00Z',
    },
    {
      address: DEMO_ADDRESSES.TECHFIX,
      name: 'TechFix Pro Labs (Wetzlar)',
      role: 'Escrow / Lab Arbiter',
      addedAt: '2025-01-10T09:10:00Z',
    },
  ],
  updatedAt: '2025-01-10T09:10:00Z',
};

const demoProposalId = 'msig-demo-6204-transfer';
const demoProposalActionHash = ethers.keccak256(
  ethers.toUtf8Bytes('DEMO_SEED|HIGH_VALUE_TRANSFER|orbit-6204|2.40|0x3a9F68B1502fCd41372E9Eb9e0B88c27912f7410')
);
const demoProposalExpiresAt = isoDaysFromNow(7);
const demoCanonicalMessage = [
  'ORBIT Multi-Signature Approval',
  `Proposal ID: ${demoProposalId}`,
  'Action: HIGH_VALUE_TRANSFER',
  'Object: ORBIT #6204 (orbit-6204)',
  `Action Hash: ${demoProposalActionHash}`,
  `Expires At: ${demoProposalExpiresAt}`,
].join('\n');

export const DEMO_MULTISIG_PROPOSALS: MultiSigProposal[] = [
  {
    id: demoProposalId,
    vaultId: 'default-vault',
    objectId: 'orbit-6204',
    orbitId: 'ORBIT #6204',
    objectName: 'Rolex Submariner Date',
    actionType: 'HIGH_VALUE_TRANSFER',
    title: 'High-Value Ownership Transfer (2.40 ETH)',
    description:
      'Sample DEMO_SEED proposal demonstrating a protected high-value transfer exceeding the 1.0 ETH threshold. Requires 2-of-3 authorized signers to approve using real MetaMask signatures before execution.',
    payloadSummary: 'Transfer ORBIT #6204 to Bob Henderson (0x3a9F…7410) · Value: 2.40 ETH',
    actionHash: demoProposalActionHash,
    proposerAddress: DEMO_ADDRESSES.MARISSA,
    proposerName: 'Marissa Yung',
    recipientAddress: DEMO_ADDRESSES.BOB,
    valueEth: '2.40',
    thresholdRequired: 2,
    totalSigners: 3,
    authorizedSignerAddresses: [DEMO_ADDRESSES.MARISSA, DEMO_ADDRESSES.BOB, DEMO_ADDRESSES.TECHFIX],
    approvals: [],
    rejections: [],
    status: 'PENDING',
    canonicalMessage: demoCanonicalMessage,
    expiresAt: demoProposalExpiresAt,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    mode: 'DEMO_SEED',
  },
];

// =============================================================================
// Feature 5 — DEMO_SEED Warranties, Schedules & Maintenance Records
// =============================================================================
export const DEMO_WARRANTIES: ObjectWarranty[] = [
  {
    id: 'war-demo-7821',
    objectId: 'orbit-7821',
    orbitId: 'ORBIT #7821',
    manufacturer: 'Sony Electronics',
    policyNumber: 'SNY-PRO-7821-EU',
    purchaseDate: '2024-02-10',
    durationMonths: 24,
    expiryDate: dateDaysFromNow(18), // Expiring soon to showcase intelligent reminder!
    coverageNotes: 'Covers optical sensor defects, shutter assembly, and factory calibration. Excludes liquid damage.',
    documentName: 'Sony_A7IV_Extended_Warranty.pdf',
    createdAt: '2024-02-10T10:05:00Z',
    updatedAt: '2024-02-10T10:05:00Z',
  },
  {
    id: 'war-demo-4418',
    objectId: 'orbit-4418',
    orbitId: 'ORBIT #4418',
    manufacturer: 'HP Inc.',
    policyNumber: 'HP-CARE-4418-X360',
    purchaseDate: '2024-06-01',
    durationMonths: 36,
    expiryDate: dateDaysFromNow(520),
    coverageNotes: '3-year HP Care Pack with OLED panel and battery replacement coverage.',
    createdAt: '2024-06-01T12:00:00Z',
    updatedAt: '2024-06-01T12:00:00Z',
  },
];

export const DEMO_MAINTENANCE_SCHEDULES: MaintenanceSchedule[] = [
  {
    id: 'ms-demo-7821-sensor',
    objectId: 'orbit-7821',
    orbitId: 'ORBIT #7821',
    taskTitle: 'CMOS Sensor Wet Cleaning & Dust Check',
    category: 'CLEANING',
    recurringIntervalDays: 180,
    nextDueDate: dateDaysFromNow(-4), // Overdue to showcase reminder!
    lastCompletedDate: '2025-04-18',
    notes: 'Use full-frame sensor swabs in dust-free environment before major shoots.',
    active: true,
    createdAt: '2024-03-01T09:00:00Z',
    updatedAt: '2025-04-18T16:15:00Z',
  },
  {
    id: 'ms-demo-7821-firmware',
    objectId: 'orbit-7821',
    orbitId: 'ORBIT #7821',
    taskTitle: 'Camera Body & Lens Firmware Update Check',
    category: 'SOFTWARE_FIRMWARE',
    recurringIntervalDays: 90,
    nextDueDate: dateDaysFromNow(5), // Due soon!
    notes: 'Verify latest Sony Alpha 7 IV body firmware and autofocus stability patch.',
    active: true,
    createdAt: '2024-03-01T09:05:00Z',
    updatedAt: '2025-09-01T12:00:00Z',
  },
  {
    id: 'ms-demo-4418-battery',
    objectId: 'orbit-4418',
    orbitId: 'ORBIT #4418',
    taskTitle: 'Battery Health Calibration & Thermal Vent Dusting',
    category: 'BATTERY',
    recurringIntervalDays: 180,
    nextDueDate: dateDaysFromNow(42), // Upcoming
    notes: 'Run HP Diagnostics battery check and clear fan intake vents.',
    active: true,
    createdAt: '2024-06-15T10:00:00Z',
    updatedAt: '2024-06-15T10:00:00Z',
  },
];

export const DEMO_MAINTENANCE_RECORDS: MaintenanceRecord[] = [
  {
    id: 'mr-demo-7821-1',
    objectId: 'orbit-7821',
    orbitId: 'ORBIT #7821',
    scheduleId: 'ms-demo-7821-sensor',
    taskTitle: 'Optical Calibration & Ultrasonic Cleaning',
    performedBy: 'TechFix Pro Labs (Wetzlar)',
    performedByAddress: DEMO_ADDRESSES.TECHFIX,
    completedDate: '2025-04-18T16:15:00Z',
    notes: 'Replaced front element weather seal and aperture ribbon; sensor spotless.',
    costEth: '0.04',
    linkedAttestationId: 'att-demo-7821-1',
    timelineEventId: 'evt-7821-3',
    createdAt: '2025-04-18T16:15:00Z',
  },
];

// =============================================================================
// Feature 6 — DEMO_SEED Historical Condition Assessments (for trend chart)
// =============================================================================
export const DEMO_CONDITION_ASSESSMENTS: ConditionAssessment[] = [
  {
    id: 'ca-demo-7821-1',
    objectId: 'orbit-7821',
    orbitId: 'ORBIT #7821',
    score: 82,
    category: 'Good',
    engine: 'DEMO_SEED',
    engineLabel: 'DEMO_SEED Baseline Estimate',
    confidence: 'Medium',
    usageFrequency: 'MODERATE',
    physicalIndicator: 'MINOR_WEAR',
    reportedDefects: 'Slight dust near front seal prior to servicing.',
    photoCount: 0,
    summary: 'Healthy full-frame camera body with minor optical seal wear flagged for preventive service.',
    observations: [
      'Exterior chassis in clean condition with minimal handling marks.',
      'Front element seal due for routine replacement after moderate field use.',
    ],
    breakdown: {
      physicalAppearance: 84,
      wearAndAge: 80,
      maintenanceCare: 76,
      defectImpact: 88,
    },
    recommendations: ['Schedule optical calibration and seal inspection at an authorized lab.'],
    missingInfo: ['No close-up inspection photos attached for this historical baseline.'],
    disclaimer: 'Sample DEMO_SEED baseline assessment. Run a new assessment for live evaluation.',
    assessedByAddress: DEMO_ADDRESSES.MARISSA,
    assessedAt: '2025-03-01T10:00:00Z',
  },
  {
    id: 'ca-demo-7821-2',
    objectId: 'orbit-7821',
    orbitId: 'ORBIT #7821',
    score: 90,
    category: 'Excellent',
    engine: 'DEMO_SEED',
    engineLabel: 'DEMO_SEED Post-Service Estimate',
    confidence: 'Medium',
    usageFrequency: 'MODERATE',
    physicalIndicator: 'PRISTINE',
    reportedDefects: '',
    photoCount: 0,
    summary: 'Score improved +8 points after verified lens repair, seal replacement, and factory optical calibration.',
    observations: [
      'Verified service by TechFix Pro Labs resolved previous seal wear.',
      'Active warranty tracking and maintenance schedule strengthen resale confidence.',
    ],
    breakdown: {
      physicalAppearance: 92,
      wearAndAge: 85,
      maintenanceCare: 95,
      defectImpact: 88,
    },
    recommendations: ['Keep sensor cleaning schedule current and renew warranty before expiry.'],
    missingInfo: ['No close-up inspection photos attached for this historical baseline.'],
    disclaimer: 'Sample DEMO_SEED post-service assessment. Run a new assessment for live evaluation.',
    assessedByAddress: DEMO_ADDRESSES.MARISSA,
    assessedAt: '2025-04-22T11:30:00Z',
  },
];
