export type ObjectStatus = 'ACTIVE' | 'LOST' | 'CLAIM_PENDING' | 'TRANSFERRED' | 'RECOVERED';

export type EventType = 
  | 'MINTED' 
  | 'OWNERSHIP_TRANSFERRED' 
  | 'REPAIR_RECORDED' 
  | 'MAINTENANCE' 
  | 'STATUS_LOST' 
  | 'STATUS_FOUND_CLAIM' 
  | 'HANDOVER_CONFIRMED' 
  | 'REWARD_RELEASED' 
  | 'CERTIFIED_INSPECTION';

export interface TimelineEvent {
  id: string;
  type: EventType;
  timestamp: string; // ISO string
  blockNumber: number;
  txHash: string;
  actorAddress: string;
  actorName?: string;
  title: string;
  description: string;
  metadata?: {
    serviceCenter?: string;
    invoiceHash?: string;
    componentsReplaced?: string[];
    costEth?: string;
    recipientAddress?: string;
    rewardEth?: string;
    finderAddress?: string;
    claimLocation?: string;
    handshakeCode?: string;
    verificationNotes?: string;
  };
}

export interface PhysicalObject {
  id: string;               // e.g. "orbit-7821"
  orbitId: string;          // e.g. "ORBIT #7821"
  name: string;             // e.g. "Leica M11 Rangefinder Black Paint"
  category: 'Cameras & Optics' | 'Watches & Luxury' | 'Bicycles & Mobility' | 'Computing & Laptops' | 'Audio & Instruments' | 'Hardware Gear';
  brand: string;
  model: string;
  serialNumber: string;     // Physical serial number
  serialHash: string;       // SHA-256 fingerprint for tamper-check
  manufactureYear: number;
  condition: 'Pristine' | 'Excellent' | 'Good' | 'Fair';
  description: string;
  imageUrl: string;
  registeredAt: string;
  currentOwnerAddress: string;
  currentOwnerName: string;
  status: ObjectStatus;
  
  // Escrow & Recovery details
  recoveryRewardEth: string; // e.g. "0.08"
  escrowLocked: boolean;
  lostDate?: string;
  lostLocation?: string;
  lostInstructions?: string;
  
  // Active Claim (if any)
  activeClaim?: {
    claimId: string;
    finderAddress: string;
    finderContactRelay: string;
    foundDate: string;
    foundLocation: string;
    finderNotes: string;
    handshakeCode: string;
    status: 'PENDING_VERIFICATION' | 'CONFIRMED' | 'RESOLVED';
  };

  timeline: TimelineEvent[];

  // On-Chain Cryptographic Integrity & Hash Commitment
  passportHash?: string;         // Keccak-256 hash of canonical passport data (0x...)
  contractAddress?: string;      // ORBITPassport.sol contract address on Sepolia
  tokenId?: number;              // On-chain NFT / Passport token ID
  hashTransactionHash?: string;  // Tx hash of the commitment on Sepolia
  mintTransactionHash?: string;  // Tx hash of the initial ERC-721 mint on Sepolia
  blockchainStatus?: 'CONFIRMED' | 'UNCOMMITTED' | 'FAILED' | 'PENDING';
  chainId?: number;              // e.g. 11155111 (Sepolia)
  network?: string;              // "Sepolia"
  onChainVerified?: boolean;     // Verified match against on-chain smart contract
  lastVerifiedAt?: string;       // Timestamp of last on-chain verification check
}

export interface PersonaWallet {
  address: string;
  name: string;
  role: 'Collector / Owner' | 'Prospective Buyer' | 'Certified Service Lab' | 'Good Samaritan Finder';
  balanceEth: number;
  avatar: string;
  verifiedBadge?: boolean;
  email?: string;
  username?: string;
}

export type MarketplaceListingStatus =
  | 'AVAILABLE'
  | 'CONNECTION_REQUESTED'
  | 'NEGOTIATING'
  | 'PRICE_AGREED'
  | 'SOLD'
  | 'WITHDRAWN';

export interface MarketplaceListing {
  id: string;
  objectId: string;
  orbitId?: string;
  sellerAddress: string;
  sellerName: string;
  sellerVerified?: boolean;
  sellerUid?: string;
  priceEth: string;
  agreedPriceEth?: string;
  agreedBuyerAddress?: string;
  agreedBuyerName?: string;
  agreedOfferId?: string;
  listedAt: string;
  updatedAt?: string;
  status: MarketplaceListingStatus | 'ACTIVE' | 'CANCELLED';
  soldToAddress?: string;
  soldToName?: string;
  soldAt?: string;
  saleTxHash?: string;
  activeConnectionCount?: number;
}

export function normalizeListingStatus(
  status: MarketplaceListing['status']
): MarketplaceListingStatus {
  if (status === 'ACTIVE') return 'AVAILABLE';
  if (status === 'CANCELLED') return 'WITHDRAWN';
  return status;
}

export type ConnectionStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED';

export interface MarketplaceConnection {
  id: string;
  listingId: string;
  objectId: string;
  orbitId: string;
  objectName: string;
  objectImageUrl: string;
  listedPriceEth: string;
  buyerAddress: string;
  buyerName: string;
  buyerVerified?: boolean;
  buyerUid?: string;
  sellerAddress: string;
  sellerName: string;
  sellerVerified?: boolean;
  sellerUid?: string;
  introMessage?: string;
  status: ConnectionStatus;
  conversationId?: string;
  createdAt: string;
  updatedAt: string;
  respondedAt?: string;
}

export type OfferStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'COUNTEROFFER_RECEIVED'
  | 'WITHDRAWN'
  | 'EXPIRED';

export interface MarketplaceConversation {
  id: string;
  connectionId: string;
  listingId: string;
  objectId: string;
  orbitId: string;
  objectName: string;
  objectImageUrl: string;
  listedPriceEth: string;
  buyerAddress: string;
  buyerName: string;
  sellerAddress: string;
  sellerName: string;
  status: 'ACTIVE' | 'PRICE_AGREED' | 'COMPLETED' | 'CLOSED';
  agreedPriceEth?: string;
  agreedOfferId?: string;
  latestOfferId?: string;
  latestOfferAmountEth?: string;
  latestOfferStatus?: OfferStatus;
  latestOfferByRole?: 'BUYER' | 'SELLER';
  lastMessageText?: string;
  lastMessageAt?: string;
  lastMessageSenderAddress?: string;
  unreadByBuyer: number;
  unreadBySeller: number;
  createdAt: string;
  updatedAt: string;
}

export type MessageKind = 'TEXT' | 'OFFER_EVENT' | 'SYSTEM';
export type MessageDeliveryStatus = 'SENDING' | 'SENT' | 'DELIVERED' | 'READ';

export interface MarketplaceMessage {
  id: string;
  conversationId: string;
  listingId: string;
  senderAddress: string;
  senderName: string;
  senderRole: 'BUYER' | 'SELLER' | 'SYSTEM';
  kind: MessageKind;
  text: string;
  offerId?: string;
  offerAmountEth?: string;
  offerStatus?: OfferStatus;
  status: MessageDeliveryStatus;
  createdAt: string;
  readAt?: string;
}

export interface MarketplaceOffer {
  id: string;
  conversationId: string;
  connectionId: string;
  listingId: string;
  objectId: string;
  buyerAddress: string;
  buyerName: string;
  sellerAddress: string;
  sellerName: string;
  proposedByAddress: string;
  proposedByRole: 'BUYER' | 'SELLER';
  amountEth: string;
  listedPriceEth: string;
  note?: string;
  status: OfferStatus;
  parentOfferId?: string;
  roundNumber: number;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  respondedAt?: string;
  respondedByAddress?: string;
}

export type NotificationType =
  | 'CONNECTION_REQUESTED'
  | 'CONNECTION_ACCEPTED'
  | 'CONNECTION_DECLINED'
  | 'NEW_MESSAGE'
  | 'OFFER_SUBMITTED'
  | 'OFFER_ACCEPTED'
  | 'OFFER_REJECTED'
  | 'COUNTEROFFER_RECEIVED'
  | 'OFFER_WITHDRAWN'
  | 'LISTING_STATUS_CHANGED';

export interface MarketplaceNotification {
  id: string;
  recipientAddress: string;
  actorAddress: string;
  actorName: string;
  type: NotificationType;
  title: string;
  message: string;
  listingId: string;
  objectId: string;
  conversationId?: string;
  connectionId?: string;
  offerId?: string;
  read: boolean;
  createdAt: string;
}

export interface FilterState {
  search: string;
  category: string;
  status: string;
  onlyMyObjects: boolean;
}

// =============================================================================
// Feature 1: Repair & Authenticity Verification (EAS Attestations)
// =============================================================================
export type AttestationVerificationMode =
  | 'EAS_ON_CHAIN'
  | 'DATABASE_VERIFIED'
  | 'PENDING_REVIEW'
  | 'DEMO_SEED';

export type AuthenticityStatus =
  | 'AUTHENTIC'
  | 'REPAIRED_VERIFIED'
  | 'PENDING_INSPECTION'
  | 'FLAGGED';

export interface AuthorizedProvider {
  address: string;
  name: string;
  providerType: 'MANUFACTURER' | 'REPAIR_CENTER' | 'INSPECTION_LAB';
  verified: boolean;
  verifiedBy: string;
  certificationId?: string;
  createdAt: string;
}

export interface RepairAttestation {
  id: string;
  objectId: string;
  orbitId: string;
  repairRecordId?: string;
  serviceCenterAddress: string;
  serviceCenterName: string;
  providerType?: AuthorizedProvider['providerType'];
  providerVerified: boolean;
  repairDate: string; // ISO date
  title: string;
  description: string;
  componentsReplaced: string[];
  authenticityStatus: AuthenticityStatus;
  invoiceHash?: string;
  costEth?: string;
  notes?: string;
  // EAS Attestation references
  schemaUid?: string;
  easUid?: string; // 0x... real UID only when submitted on Sepolia EAS
  txHash?: string; // 0x... real Sepolia tx hash only when on-chain
  encodedPayloadDigest: string; // Keccak-256 of ABI-encoded EAS payload
  verificationMode: AttestationVerificationMode;
  chainId?: number;
  verifiedAt?: string;
  createdAt: string;
}

// =============================================================================
// Feature 2: Reputation & Trust Network (Soulbound Credentials)
// =============================================================================
export type SoulboundCredentialType =
  | 'VERIFIED_OWNER'
  | 'TRUSTED_SELLER'
  | 'VERIFIED_REPAIR_PARTNER'
  | 'AUTHENTICITY_CONTRIBUTOR'
  | 'RESPONSIBLE_OBJECT_HANDLER'
  | 'RELIABLE_RECOVERY_CONTRIBUTOR';

export type CredentialStatus = 'ACTIVE' | 'SUSPENDED' | 'REVOKED';

export interface SoulboundCredential {
  id: string;
  recipientAddress: string;
  recipientName: string;
  issuerAddress: string;
  issuerName: string;
  credentialType: SoulboundCredentialType;
  title: string;
  description: string;
  eligibilityCriteria: string;
  evidenceSummary: string;
  evidenceHash: string;
  status: CredentialStatus;
  statusReason?: string;
  tokenId?: number;
  contractAddress?: string;
  txHash?: string;
  verificationMode: 'SBT_ON_CHAIN' | 'DATABASE_RECORDED' | 'DEMO_SEED';
  nonTransferable: true;
  issuedAt: string;
  updatedAt: string;
}

export interface CredentialHistoryEvent {
  id: string;
  credentialId: string;
  recipientAddress: string;
  credentialType: SoulboundCredentialType;
  action: 'ISSUED' | 'SUSPENDED' | 'REINSTATED' | 'REVOKED';
  actorAddress: string;
  actorName: string;
  reason: string;
  timestamp: string;
}

// =============================================================================
// Feature 3: Asset Protection (Multi-Signature Approvals)
// =============================================================================
export type ProtectedActionType =
  | 'HIGH_VALUE_TRANSFER'
  | 'IDENTITY_UPDATE'
  | 'RECOVERY_ACTION'
  | 'SIGNER_CONFIG_CHANGE';

export type MultiSigProposalStatus =
  | 'PENDING'
  | 'THRESHOLD_MET'
  | 'EXECUTED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface MultiSigSigner {
  address: string;
  name: string;
  role: string;
  addedAt: string;
}

export interface MultiSigVaultConfig {
  id: string; // e.g. "default-vault" or objectId
  name: string;
  threshold: number;
  signers: MultiSigSigner[];
  highValueThresholdEth: number;
  contractAddress?: string;
  updatedAt: string;
}

export interface MultiSigSignatureEntry {
  signerAddress: string;
  signerName: string;
  decision: 'APPROVE' | 'REJECT';
  signature: string; // Real MetaMask EIP-191 personal_sign signature or ON_CHAIN_TX ref
  signatureHash: string;
  verifiedByServer: boolean;
  messageDigest: string;
  comment?: string;
  timestamp: string;
  mode: 'EIP191_SIGNATURE' | 'ON_CHAIN_TX' | 'DEMO_SEED';
}

export interface MultiSigProposal {
  id: string;
  vaultId: string;
  objectId: string;
  orbitId: string;
  objectName: string;
  actionType: ProtectedActionType;
  title: string;
  description: string;
  payloadSummary: string;
  actionHash: string;
  proposerAddress: string;
  proposerName: string;
  recipientAddress?: string;
  valueEth?: string;
  thresholdRequired: number;
  totalSigners: number;
  authorizedSignerAddresses: string[];
  approvals: MultiSigSignatureEntry[];
  rejections: MultiSigSignatureEntry[];
  status: MultiSigProposalStatus;
  canonicalMessage: string;
  expiresAt: string;
  executedAt?: string;
  executedTxHash?: string;
  onChainProposalId?: number;
  onChainVaultAddress?: string;
  createTxHash?: string;
  createdAt: string;
  updatedAt: string;
  mode: 'ON_CHAIN_VAULT' | 'EIP191_OFFCHAIN' | 'DEMO_SEED';
}

// =============================================================================
// Feature 5: Smart Maintenance & Warranty Manager
// =============================================================================
export type WarrantyStatus = 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED';

export interface ObjectWarranty {
  id: string;
  objectId: string;
  orbitId: string;
  manufacturer: string;
  policyNumber: string;
  purchaseDate: string; // YYYY-MM-DD
  durationMonths: number;
  expiryDate: string; // YYYY-MM-DD
  coverageNotes?: string;
  documentUrl?: string;
  documentName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MaintenanceSchedule {
  id: string;
  objectId: string;
  orbitId: string;
  taskTitle: string;
  category: 'CLEANING' | 'CALIBRATION' | 'BATTERY' | 'INSPECTION' | 'SOFTWARE_FIRMWARE' | 'PARTS_SERVICE' | 'OTHER';
  recurringIntervalDays: number; // 0 = one-time
  nextDueDate: string; // YYYY-MM-DD
  lastCompletedDate?: string;
  notes?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MaintenanceRecord {
  id: string;
  objectId: string;
  orbitId: string;
  scheduleId?: string;
  taskTitle: string;
  performedBy: string;
  performedByAddress?: string;
  completedDate: string; // ISO
  notes: string;
  costEth?: string;
  linkedAttestationId?: string;
  timelineEventId?: string;
  createdAt: string;
}

export interface LifecycleReminder {
  id: string;
  objectId: string;
  orbitId: string;
  objectName: string;
  type: 'WARRANTY_EXPIRING' | 'WARRANTY_EXPIRED' | 'MAINTENANCE_DUE_SOON' | 'MAINTENANCE_OVERDUE';
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  title: string;
  message: string;
  dueDate: string;
  daysDelta: number; // negative if overdue/expired
}

// =============================================================================
// Feature 6: AI-Powered Object Condition & Health Score
// =============================================================================
export type ConditionCategory = 'Excellent' | 'Good' | 'Moderate' | 'Needs Attention' | 'Critical';

export interface ConditionAssessment {
  id: string;
  objectId: string;
  orbitId: string;
  score: number; // 0-100
  category: ConditionCategory;
  engine: 'GEMINI_VISION' | 'GEMINI_TEXT' | 'RULE_BASED' | 'DEMO_SEED';
  engineLabel: string;
  confidence: 'Low' | 'Medium' | 'High';
  usageFrequency: 'LIGHT' | 'MODERATE' | 'HEAVY' | 'PROFESSIONAL_DAILY';
  physicalIndicator: 'PRISTINE' | 'MINOR_WEAR' | 'VISIBLE_DAMAGE' | 'SEVERE_WEAR';
  reportedDefects?: string;
  photoCount: number;
  summary: string;
  observations: string[];
  breakdown: {
    physicalAppearance: number;
    wearAndAge: number;
    maintenanceCare: number;
    defectImpact: number;
  };
  recommendations: string[];
  missingInfo: string[];
  disclaimer: string;
  assessedByAddress?: string;
  onChainTxHash?: string;
  assessedAt: string;
}

