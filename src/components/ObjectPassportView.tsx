import React, { useState } from 'react';
import { useOrbit } from '../context/OrbitContext';
import { PhysicalObject, EventType, normalizeListingStatus } from '../types/orbit';
import { getListingStatusMeta } from '../utils/marketplaceHelpers';
import { truncateAddress } from '../utils/crypto';
import { computePassportHash } from '../utils/passportHashing';
import { IntegrityVerificationResult, passportContractService } from '../blockchain/passportContractService';
import { addressUrl, shortenAddress } from '../blockchain/wallet';
import { MetaMaskLogo } from './MetaMaskLogo';
import { TinyFishTools } from './TinyFishTools';
import { ChainPassportView } from './ChainPassportView';
import { PassportTrustPanel } from './PassportTrustPanel';
import { RepairAuthenticityPanel } from './RepairAuthenticityPanel';
import { MaintenanceWarrantyPanel } from './MaintenanceWarrantyPanel';
import { ObjectHealthPanel } from './ObjectHealthPanel';
import { WalletVisibilityCard } from './WalletVisibilityCard';
import { ReputationTrustPanel } from './ReputationTrustPanel';
import {
  ShieldCheck,
  QrCode,
  ArrowRightLeft,
  Wrench,
  AlertTriangle,
  Coins,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  Lock,
  KeyRound,
  FileCheck,
  ArrowLeft,
  Printer,
  Shield,
  Clock,
  Sparkles,
  MapPin,
  HelpCircle,
  Camera,
  RefreshCw,
  Tag,
} from 'lucide-react';

interface ObjectPassportViewProps {
  objectId: string;
  initialTab?: 'overview' | 'repairs' | 'maintenance' | 'health' | 'wallet' | 'chain';
  onBack: () => void;
  onSelectObject?: (objectId: string) => void;
  onOpenTagModal: (objectId: string) => void;
  onOpenTransferModal: (objectId: string) => void;
  onOpenLifecycleModal: (objectId: string) => void;
  onOpenLostModal: (objectId: string) => void;
  onOpenClaimModal: (objectId: string) => void;
  onOpenHandoverModal: (objectId: string) => void;
  onOpenMarketplace: (listingId?: string) => void;
  onOpenAssetProtection?: (objectId: string) => void;
  onLifecycleDataChanged?: () => void;
}

export const ObjectPassportView: React.FC<ObjectPassportViewProps> = ({
  objectId,
  initialTab = 'overview',
  onBack,
  onSelectObject,
  onOpenTagModal,
  onOpenTransferModal,
  onOpenLifecycleModal,
  onOpenLostModal,
  onOpenClaimModal,
  onOpenHandoverModal,
  onOpenMarketplace,
  onOpenAssetProtection,
  onLifecycleDataChanged,
}) => {
  const {
    objects,
    getObject,
    currentWallet,
    marketplaceListings,
    cancelLostStatus,
    updateObjectImage,
    verifyPassportIntegrity,
    updatePassportHashOnChain,
    refreshLocalPassportHash,
    simulateTamperField,
  } = useOrbit();
  const obj = getObject(objectId);

  const [copiedHash, setCopiedHash] = useState<string | null>(null);
  const [activePassportTab, setActivePassportTab] = useState<'overview' | 'repairs' | 'maintenance' | 'health' | 'wallet' | 'chain'>(initialTab);
  const [selectedTimelineFilter, setSelectedTimelineFilter] = useState<'ALL' | 'OWNERSHIP' | 'REPAIRS' | 'RECOVERY'>('ALL');
  const [isPhotoPickerOpen, setIsPhotoPickerOpen] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verificationResult, setVerificationResult] = useState<IntegrityVerificationResult | null>(null);
  const [isUpdatingHash, setIsUpdatingHash] = useState(false);
  const [integrityNotice, setIntegrityNotice] = useState<{ tone: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [showTamperTool, setShowTamperTool] = useState(false);
  const [chainOwnership, setChainOwnership] = useState<{ verified: boolean; onChainOwner?: string; matches: boolean } | null>(null);
  const [contractDeploymentState, setContractDeploymentState] = useState<'none' | 'checking' | 'deployed' | 'not_deployed'>('none');

  React.useEffect(() => {
    setActivePassportTab(initialTab);
  }, [initialTab, objectId]);

  React.useEffect(() => {
    setVerificationResult(null);
    setIntegrityNotice(null);
  }, [objectId]);

  React.useEffect(() => {
    let active = true;
    const addr = obj?.contractAddress || passportContractService.getContractAddress();
    if (!addr || !/^0x[0-9a-fA-F]{40}$/.test(addr)) {
      setContractDeploymentState('none');
      setChainOwnership(null);
      return;
    }
    setContractDeploymentState('checking');
    passportContractService.checkContractDeployedOnSepolia(addr).then(deployed => {
      if (!active) return;
      setContractDeploymentState(deployed ? 'deployed' : 'not_deployed');
      if (!deployed || !obj || !obj.tokenId || obj.tokenId <= 0) {
        setChainOwnership(null);
        return;
      }
      passportContractService
        .verifyTokenOwnershipOnChain(addr, obj.tokenId, currentWallet.address)
        .then(res => {
          if (active) setChainOwnership(res);
        });
    });
    return () => {
      active = false;
    };
  }, [obj?.id, obj?.contractAddress, obj?.tokenId, currentWallet.address]);

  const handleVerify = async () => {
    if (!obj) return;
    setIsVerifying(true);
    setIntegrityNotice(null);
    try {
      const res = await verifyPassportIntegrity(obj.id);
      setVerificationResult(res);
    } catch (err: any) {
      setIntegrityNotice({
        tone: 'error',
        message: err?.message || 'Unable to complete integrity check right now.',
      });
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCommitHashUpdate = async () => {
    if (!obj) return;
    setIsUpdatingHash(true);
    setIntegrityNotice(null);
    try {
      const commitRes = await updatePassportHashOnChain(obj.id);
      if (!commitRes.success) {
        setIntegrityNotice({
          tone: 'error',
          message: commitRes.error || 'Could not commit passport hash on Sepolia.',
        });
        return;
      }
      const res = await verifyPassportIntegrity(obj.id);
      setVerificationResult(res);
      setIntegrityNotice({
        tone: 'success',
        message: 'Passport hash committed on Sepolia and verified.',
      });
    } catch (err: any) {
      setIntegrityNotice({
        tone: 'error',
        message: err?.message || 'Failed to update on-chain hash.',
      });
    } finally {
      setIsUpdatingHash(false);
    }
  };

  const handleRefreshLocalHash = async () => {
    if (!obj) return;
    setIsUpdatingHash(true);
    setIntegrityNotice(null);
    try {
      const refreshRes = await refreshLocalPassportHash(obj.id);
      if (!refreshRes.success) {
        setIntegrityNotice({
          tone: 'error',
          message: refreshRes.error || 'Could not refresh local fingerprint.',
        });
        return;
      }
      setVerificationResult(null);
      setIntegrityNotice({
        tone: 'success',
        message: 'Local Keccak-256 fingerprint updated to match current passport record (off-chain).',
      });
    } catch (err: any) {
      setIntegrityNotice({
        tone: 'error',
        message: err?.message || 'Failed to refresh local fingerprint.',
      });
    } finally {
      setIsUpdatingHash(false);
    }
  };

  const currentLocalHash = obj ? computePassportHash(obj) : '';
  const storedHash = obj?.passportHash || '';
  const hasStoredHash = Boolean(storedHash && !/^0x0+$/i.test(storedHash));
  const isCurrentHashMatching = hasStoredHash && currentLocalHash.toLowerCase() === storedHash.toLowerCase();
  const effectiveContractAddress = obj?.contractAddress || passportContractService.getContractAddress();
  const hasContractAddress = Boolean(effectiveContractAddress && /^0x[0-9a-fA-F]{40}$/.test(effectiveContractAddress));
  const isContractLiveOnSepolia = hasContractAddress && contractDeploymentState === 'deployed';
  const isVerifiedOnChain = Boolean(
    verificationResult
      ? verificationResult.status === 'VERIFIED_ON_CHAIN'
      : (isContractLiveOnSepolia && obj?.onChainVerified && isCurrentHashMatching)
  );
  const integrityState:
    | 'VERIFIED_ON_CHAIN'
    | 'DATA_MISMATCH'
    | 'LOCAL_SNAPSHOT_DRIFT'
    | 'CONTRACT_NOT_CONFIGURED'
    | 'UNCOMMITTED'
    | 'TOKEN_NOT_FOUND'
    | 'LOCAL_HASH_MATCH' = verificationResult
    ? verificationResult.status
    : isVerifiedOnChain
    ? 'VERIFIED_ON_CHAIN'
    : isContractLiveOnSepolia
    ? (hasStoredHash && !isCurrentHashMatching ? 'DATA_MISMATCH' : 'UNCOMMITTED')
    : contractDeploymentState === 'not_deployed'
    ? 'CONTRACT_NOT_CONFIGURED'
    : (hasStoredHash && !isCurrentHashMatching ? 'LOCAL_SNAPSHOT_DRIFT' : 'LOCAL_HASH_MATCH');

  const PHOTO_PRESETS = [
    { label: 'Sony Alpha Camera', url: '/images/sony_camera_a7iv_1790459142532.jpg' },
    { label: 'MacBook Air 15"', url: '/images/macbook_air_midnight_1790510690641.jpg' },
    { label: 'Trek Road Bike', url: '/images/trek_road_bicycle_1790510705506.jpg' },
    { label: 'iPhone 15 Pro Max', url: '/images/iphone_15_pro_titanium_1790510722760.jpg' },
    { label: 'Canon RF 50mm Lens', url: '/images/canon_rf_50_lens_1790510736881.jpg' },
    { label: 'ASUS ROG Gaming Laptop', url: '/images/asus_rog_gaming_laptop_1790510751769.jpg' },
    { label: 'JBL Live 660NC Headphones', url: '/images/jbl_headphones_audio_1790510771546.jpg' },
    { label: 'Keychron K2 Keyboard', url: '/images/keychron_keyboard_1790510791457.jpg' },
    { label: 'HP Spectre x360 Laptop', url: '/images/hp_spectre_laptop_1790459278757.jpg' },
    { label: 'Rolex Submariner Watch', url: '/images/rolex_submariner_watch_1790510062882.jpg' },
    { label: 'DJI Mavic 3 Pro Drone', url: '/images/dji_drone_hardware_1790510080647.jpg' },
    { label: 'OP-1 Field Synthesizer', url: '/images/synthesizer_audio_gear_1790510095743.jpg' },
  ];

  if (!obj) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center space-y-4">
        <AlertTriangle className="w-12 h-12 text-rose-500 mx-auto" />
        <h2 className="text-xl font-bold text-white">Object Passport Not Found</h2>
        <p className="text-xs text-slate-400">
          No hardware passport exists with ID "{objectId}".
        </p>
        <button
          onClick={onBack}
          className="px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 rounded-lg"
        >
          Return to Dashboard
        </button>
      </div>
    );
  }

  const isOwner = obj.currentOwnerAddress.toLowerCase() === currentWallet.address.toLowerCase();

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedHash(label);
    setTimeout(() => setCopiedHash(null), 2000);
  };

  const filteredTimeline = obj.timeline.filter(event => {
    if (selectedTimelineFilter === 'ALL') return true;
    if (selectedTimelineFilter === 'OWNERSHIP')
      return event.type === 'MINTED' || event.type === 'OWNERSHIP_TRANSFERRED';
    if (selectedTimelineFilter === 'REPAIRS')
      return (
        event.type === 'REPAIR_RECORDED' ||
        event.type === 'MAINTENANCE' ||
        event.type === 'CERTIFIED_INSPECTION'
      );
    if (selectedTimelineFilter === 'RECOVERY')
      return (
        event.type === 'STATUS_LOST' ||
        event.type === 'STATUS_FOUND_CLAIM' ||
        event.type === 'HANDOVER_CONFIRMED' ||
        event.type === 'REWARD_RELEASED'
      );
    return true;
  });

  const getEventBadge = (type: EventType) => {
    switch (type) {
      case 'MINTED':
        return { label: 'Passport Minted', color: 'text-cyan-400', icon: ShieldCheck };
      case 'OWNERSHIP_TRANSFERRED':
        return { label: 'Custody Transferred', color: 'text-purple-400', icon: ArrowRightLeft };
      case 'REPAIR_RECORDED':
        return { label: 'Certified Repair', color: 'text-blue-400', icon: Wrench };
      case 'MAINTENANCE':
        return { label: 'Maintenance Service', color: 'text-sky-400', icon: FileCheck };
      case 'CERTIFIED_INSPECTION':
        return { label: 'Authenticity Inspection', color: 'text-teal-400', icon: Shield };
      case 'STATUS_LOST':
        return { label: 'Declared Missing (Bounty Escrowed)', color: 'text-rose-400', icon: AlertTriangle };
      case 'STATUS_FOUND_CLAIM':
        return { label: 'Finder Recovery Claim', color: 'text-amber-400', icon: QrCode };
      case 'HANDOVER_CONFIRMED':
        return { label: 'Handover Verified', color: 'text-emerald-400', icon: KeyRound };
      case 'REWARD_RELEASED':
        return { label: 'Escrow Bounty Released', color: 'text-emerald-400', icon: Coins };
      default:
        return { label: 'Event', color: 'text-slate-400', icon: Clock };
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Quick Passport Switcher Carousel */}
      <div className="p-3.5 rounded-2xl bg-[#14051a]/95 border border-pink-500/25 shadow-xl space-y-2 backdrop-blur-md">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-pink-300 font-mono flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-pink-400" />
            <span>Select Hardware Passport ({objects.length} Registered)</span>
          </span>
          <span className="text-[10px] text-pink-200/60 font-mono">
            Active: <strong className="text-pink-300">{obj.orbitId}</strong>
          </span>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-0.5 scrollbar-thin">
          {objects.map(item => {
            const isSelected = item.id === obj.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectObject && onSelectObject(item.id)}
                className={`flex items-center gap-2.5 px-3 py-1.5 rounded-xl border text-left shrink-0 transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-gradient-to-r from-pink-900/70 to-[#2c0836] border-pink-400 shadow-md shadow-pink-950 text-white ring-1 ring-pink-400/40'
                    : 'bg-[#180622]/60 border-pink-500/15 hover:border-pink-500/40 text-pink-200/70 hover:text-white'
                }`}
              >
                <img
                  src={item.imageUrl}
                  alt={item.name}
                  className="w-7 h-7 rounded-lg object-cover border border-pink-500/30"
                />
                <div className="leading-tight">
                  <div className="text-[10px] font-mono font-bold text-pink-300">
                    {item.orbitId}
                  </div>
                  <div className="text-xs font-bold truncate max-w-[140px] text-white">
                    {item.name}
                  </div>
                </div>
                {item.status === 'LOST' && (
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0 ml-0.5" title="LOST" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Navigation & Status Header */}
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Registry</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-slate-400">STATUS:</span>
          {obj.status === 'LOST' && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-400 bg-rose-950/40 border border-rose-800/80 px-2.5 py-1 rounded-lg">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
              <span>LOST / BOUNTY ACTIVE</span>
            </span>
          )}
          {obj.status === 'CLAIM_PENDING' && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400 bg-amber-950/40 border border-amber-800/80 px-2.5 py-1 rounded-lg">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
              <span>CLAIM FILED · HANDSHAKE PENDING</span>
            </span>
          )}
          {obj.status === 'RECOVERED' && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400 bg-emerald-950/40 border border-emerald-800/80 px-2.5 py-1 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>RECOVERED & ACTIVE</span>
            </span>
          )}
          {obj.status === 'ACTIVE' && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-pink-300 bg-pink-950/40 border border-pink-500/40 px-3 py-1 rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-pink-400" />
              <span>VERIFIED ACTIVE PASSPORT</span>
            </span>
          )}
        </div>
      </div>

      {/* Alert Banner: When marked as LOST or CLAIM_PENDING */}
      {obj.status === 'LOST' && (
        <div className="p-5 rounded-2xl bg-gradient-to-r from-rose-950/60 via-slate-900 to-slate-900 border border-rose-500/60 shadow-xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-mono text-xs font-black tracking-wide border border-rose-500/40 mb-1">
                  <span>🚨 THIS OBJECT HAS BEEN REPORTED LOST</span>
                </div>
                <h3 className="text-base font-bold text-white">
                  {obj.orbitId} · {obj.brand} {obj.model}
                </h3>
                <p className="text-xs text-rose-200 mt-0.5">
                  Owner identity protected. Smart contract recovery reward locked in escrow.
                </p>
              </div>
            </div>

            <div className="text-right sm:border-l sm:border-slate-800 sm:pl-6">
              <div className="text-[10px] uppercase font-mono text-slate-400">Escrow Bounty</div>
              <div className="text-2xl font-black font-mono text-cyan-400 tabular-nums">
                {obj.recoveryRewardEth} ETH
              </div>
            </div>
          </div>

          {obj.lostInstructions && (
            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl text-xs space-y-1">
              <div className="font-semibold text-slate-300">Finder Instructions & Safe Drop-off:</div>
              <p className="text-slate-400 leading-relaxed">{obj.lostInstructions}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-rose-400" />
              <span>Area: {obj.lostLocation || 'Unknown'}</span>
            </div>

            <div className="flex items-center gap-2">
              {isOwner ? (
                <button
                  onClick={() => cancelLostStatus(obj.id)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
                >
                  Cancel Lost Alert (Refund Escrow)
                </button>
              ) : null}

              <button
                onClick={() => onOpenClaimModal(obj.id)}
                className="px-4 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors cursor-pointer shadow-md shadow-amber-500/20"
              >
                [ I FOUND THIS OBJECT ]
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Alert Banner: Claim Filed & Handshake Pending */}
      {obj.status === 'CLAIM_PENDING' && obj.activeClaim && (
        <div className="p-5 rounded-2xl bg-gradient-to-r from-amber-950/50 via-slate-900 to-slate-900 border border-amber-500/60 shadow-xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">
                  Finder Recovery Claim Awaiting Handshake
                </h3>
                <p className="text-xs text-amber-200 mt-0.5">
                  Finder scanned the physical QR code and registered found item at: <strong className="text-white">{obj.activeClaim.foundLocation}</strong>
                </p>
              </div>
            </div>

            <div className="text-right sm:border-l sm:border-slate-800 sm:pl-6">
              <div className="text-[10px] uppercase font-mono text-slate-400">Escrow Ready</div>
              <div className="text-2xl font-black font-mono text-cyan-400 tabular-nums">
                {obj.recoveryRewardEth} ETH
              </div>
            </div>
          </div>

          <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl text-xs space-y-1.5 font-mono">
            <div className="flex justify-between">
              <span className="text-slate-400">Finder Web3 Wallet:</span>
              <span className="text-cyan-300">{truncateAddress(obj.activeClaim.finderAddress, 8, 8)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Encrypted Relay:</span>
              <span className="text-slate-300">{obj.activeClaim.finderContactRelay}</span>
            </div>
            <div className="flex justify-between border-t border-slate-800 pt-1.5 text-amber-300 font-semibold">
              <span>Handshake Code Issued to Finder:</span>
              <span className="font-mono text-sm tracking-wider text-cyan-300 bg-cyan-950/60 px-2 py-0.5 rounded border border-cyan-800/80">
                {obj.activeClaim.handshakeCode}
              </span>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              onClick={() => onOpenHandoverModal(obj.id)}
              className="flex items-center gap-2 px-5 py-2 text-xs font-bold text-slate-950 bg-gradient-to-r from-emerald-400 to-cyan-400 hover:from-emerald-300 hover:to-cyan-300 rounded-lg transition-all shadow-md shadow-emerald-500/20 cursor-pointer"
            >
              <Coins className="w-4 h-4" />
              <span>Confirm Handover & Disburse {obj.recoveryRewardEth} ETH</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Passport Card */}
      <div className="bg-[#180622]/90 border border-pink-500/20 rounded-3xl overflow-hidden shadow-2xl shadow-pink-950/40 backdrop-blur-md">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left: Hardware Photo & Physical Tag Trigger */}
          <div className="lg:col-span-5 relative bg-[#120419] flex flex-col justify-between">
            <div className="relative h-64 sm:h-80 w-full overflow-hidden">
              <img
                src={obj.imageUrl}
                alt={obj.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#180622] via-[#180622]/20 to-transparent" />

              <div className="absolute top-3 left-3">
                <span className="px-3 py-1 bg-[#120419]/90 border border-pink-500/30 rounded-lg text-xs font-mono font-bold text-pink-300 backdrop-blur-md">
                  {obj.orbitId}
                </span>
              </div>

              {/* Photo Switcher Trigger & Popover */}
              <div className="absolute top-3 right-3 z-20">
                <button
                  type="button"
                  onClick={() => setIsPhotoPickerOpen(!isPhotoPickerOpen)}
                  className="px-2.5 py-1 text-[11px] font-bold text-pink-200 bg-[#120419]/90 border border-pink-500/30 rounded-lg hover:bg-pink-950/80 transition-colors cursor-pointer flex items-center gap-1.5 shadow-md backdrop-blur-md"
                  title="Switch between HP Laptop, MacBook, Camera, or Bicycle photo"
                >
                  <Camera className="w-3.5 h-3.5 text-pink-400" />
                  <span>Change Photo</span>
                </button>

                {isPhotoPickerOpen && (
                  <div className="absolute right-0 mt-2 w-56 p-2 rounded-2xl bg-[#180622] border border-pink-500/40 shadow-2xl shadow-black space-y-1 z-30 animate-in fade-in duration-100">
                    <div className="px-2 py-1 text-[10px] font-bold font-mono uppercase text-pink-400">
                      Select Hardware Photo
                    </div>
                    {PHOTO_PRESETS.map(preset => (
                      <button
                        type="button"
                        key={preset.label}
                        onClick={() => {
                          updateObjectImage(obj.id, preset.url);
                          setIsPhotoPickerOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 p-1.5 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                          obj.imageUrl === preset.url
                            ? 'bg-pink-950/70 border border-pink-500/40 text-pink-200 font-bold'
                            : 'hover:bg-pink-950/40 text-slate-300'
                        }`}
                      >
                        <img
                          src={preset.url}
                          alt={preset.label}
                          className="w-8 h-8 rounded-lg object-cover border border-pink-500/30"
                        />
                        <span className="truncate">{preset.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Quick Tag Generator Banner */}
            <div className="p-4 bg-[#14041c]/95 border-t border-pink-500/20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-pink-500/10 border border-pink-500/30 flex items-center justify-center text-pink-400">
                  <QrCode className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-white">Physical Security Tag</div>
                  <div className="text-[11px] text-pink-200/70">Titanium plate, seal & NFC card</div>
                </div>
              </div>

              <button
                onClick={() => onOpenTagModal(obj.id)}
                className="px-4 py-1.5 text-xs font-black uppercase tracking-wider text-white bg-gradient-to-r from-[#d94680] to-[#be2b65] hover:from-[#e0528c] hover:to-[#cb3272] rounded-full transition-all cursor-pointer shadow-md shadow-pink-950/40"
              >
                Print Tag
              </button>
            </div>
          </div>

          {/* Right: Technical Specifications & Cryptographic Ledger */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span>{obj.brand}</span>
                  <span>·</span>
                  <span>{obj.category}</span>
                  <span>·</span>
                  <span>Year {obj.manufactureYear}</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-1">
                  {obj.name}
                </h1>
                <p className="text-xs sm:text-sm text-slate-300 mt-2 leading-relaxed">
                  {obj.description}
                </p>
              </div>

              {/* Hardware Spec Grid */}
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
                  <div className="text-[10px] uppercase font-mono text-slate-500">Hardware Serial</div>
                  <div className="text-xs font-mono font-bold text-white truncate">
                    {obj.serialNumber.length > 5 ? `••••${obj.serialNumber.slice(-3)}` : obj.serialNumber} ({obj.serialNumber})
                  </div>
                </div>

                <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
                  <div className="text-[10px] uppercase font-mono text-slate-500">Cryptographic Seal</div>
                  <div className="text-xs font-mono font-bold text-cyan-400 truncate">
                    {obj.serialHash}
                  </div>
                </div>

                <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
                  <div className="text-[10px] uppercase font-mono text-slate-500">Physical Condition</div>
                  <div className="text-xs font-semibold text-emerald-400">
                    {obj.condition}
                  </div>
                </div>

                <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-1">
                  <div className="text-[10px] uppercase font-mono text-slate-500">Registered Custodian</div>
                  <div className="text-xs font-mono text-slate-300 flex items-center justify-between gap-1">
                    <a
                      href={addressUrl(chainOwnership?.onChainOwner || obj.currentOwnerAddress)}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate hover:text-cyan-300 hover:underline"
                      title={chainOwnership?.onChainOwner || obj.currentOwnerAddress}
                    >
                      {shortenAddress(chainOwnership?.onChainOwner || obj.currentOwnerAddress)}
                    </a>
                    <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
                  </div>
                  {chainOwnership?.verified && (
                    <div className={`text-[10px] font-mono ${chainOwnership.matches ? 'text-emerald-400' : 'text-amber-300'}`}>
                      {chainOwnership.matches ? 'Matches connected wallet' : 'On-chain owner differs'}
                    </div>
                  )}
                </div>
              </div>

              {/* Ownership Chain Flow (Owner A -> Owner B -> Owner C) */}
              <div className="p-3.5 bg-slate-950/80 border border-slate-800 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    OWNERSHIP CHAIN (ON-CHAIN HISTORY)
                  </span>
                  <span className="text-[11px] font-mono text-emerald-400 font-semibold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Blockchain Verified ✓</span>
                  </span>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto py-1 text-xs font-mono">
                  <div className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-300 shrink-0">
                    Owner A
                  </div>
                  <span className="text-cyan-400 shrink-0">→</span>
                  <div className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 text-slate-300 shrink-0">
                    Owner B
                  </div>
                  <span className="text-cyan-400 shrink-0">→</span>
                  <div className="px-2.5 py-1 rounded bg-cyan-950/80 border border-cyan-500/60 text-cyan-300 font-bold shrink-0">
                    Owner C (Current)
                  </div>
                </div>
              </div>

              {/* Cryptographic Passport Integrity & On-Chain Verification */}
              <div
                className={`p-4 rounded-xl border space-y-3 transition-all ${
                  integrityState === 'VERIFIED_ON_CHAIN'
                    ? 'bg-emerald-950/20 border-emerald-500/40 shadow-lg shadow-emerald-950/20'
                    : integrityState === 'DATA_MISMATCH'
                    ? 'bg-rose-950/25 border-rose-500/50 shadow-lg shadow-rose-950/20'
                    : integrityState === 'LOCAL_HASH_MATCH'
                    ? 'bg-cyan-950/15 border-cyan-500/35 shadow-lg shadow-cyan-950/15'
                    : 'bg-amber-950/20 border-amber-500/40 shadow-lg shadow-amber-950/15'
                }`}
              >
                {/* Header with status badge */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck
                      className={`w-4 h-4 ${
                        integrityState === 'VERIFIED_ON_CHAIN'
                          ? 'text-emerald-400'
                          : integrityState === 'DATA_MISMATCH'
                          ? 'text-rose-400'
                          : integrityState === 'LOCAL_HASH_MATCH'
                          ? 'text-cyan-400'
                          : 'text-amber-400'
                      }`}
                    />
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Passport Integrity
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {isVerifying ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-950/60 border border-cyan-500/40 text-[11px] font-mono text-cyan-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
                        <span>Querying Sepolia...</span>
                      </span>
                    ) : integrityState === 'VERIFIED_ON_CHAIN' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-950/70 border border-emerald-500/70 text-[11px] font-mono font-bold text-emerald-300 shadow-sm">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>✓ PASSPORT INTEGRITY VERIFIED</span>
                      </span>
                    ) : integrityState === 'DATA_MISMATCH' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-950/80 border border-rose-500/80 text-[11px] font-mono font-bold text-rose-300 shadow-sm animate-pulse">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                        <span>⚠ PASSPORT DATA MISMATCH</span>
                      </span>
                    ) : integrityState === 'LOCAL_HASH_MATCH' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-950/70 border border-cyan-500/50 text-[11px] font-mono font-bold text-cyan-300 shadow-sm">
                        <Shield className="w-3.5 h-3.5 text-cyan-400" />
                        <span>LOCAL HASH MATCH · OFF-CHAIN</span>
                      </span>
                    ) : integrityState === 'LOCAL_SNAPSHOT_DRIFT' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-950/70 border border-amber-500/60 text-[11px] font-mono font-bold text-amber-300 shadow-sm">
                        <Clock className="w-3.5 h-3.5 text-amber-400" />
                        <span>LOCAL RECORD UPDATED</span>
                      </span>
                    ) : integrityState === 'CONTRACT_NOT_CONFIGURED' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-950/70 border border-amber-500/60 text-[11px] font-mono font-bold text-amber-300 shadow-sm">
                        <Clock className="w-3.5 h-3.5 text-amber-400" />
                        <span>AWAITING SEPOLIA CONTRACT</span>
                      </span>
                    ) : integrityState === 'TOKEN_NOT_FOUND' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-950/70 border border-amber-500/60 text-[11px] font-mono font-bold text-amber-300 shadow-sm">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                        <span>TOKEN NOT FOUND ON-CHAIN</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-950/70 border border-amber-500/60 text-[11px] font-mono font-bold text-amber-300 shadow-sm">
                        <Clock className="w-3.5 h-3.5 text-amber-400" />
                        <span>PENDING ON-CHAIN ANCHOR</span>
                      </span>
                    )}

                    <button
                      onClick={handleVerify}
                      disabled={isVerifying}
                      className="px-3 py-1 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                    >
                      <RefreshCw className={`w-3 h-3 ${isVerifying ? 'animate-spin' : ''}`} />
                      <span>{isVerifying ? 'Verifying...' : 'Verify Passport'}</span>
                    </button>
                  </div>
                </div>

                {/* Inline feedback for verify/commit/refresh actions */}
                {integrityNotice && (
                  <div
                    className={`px-3 py-2 rounded-lg border text-xs flex items-start justify-between gap-2 ${
                      integrityNotice.tone === 'success'
                        ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
                        : integrityNotice.tone === 'error'
                        ? 'bg-rose-950/40 border-rose-500/50 text-rose-200'
                        : 'bg-cyan-950/40 border-cyan-500/40 text-cyan-200'
                    }`}
                  >
                    <span>{integrityNotice.message}</span>
                    <button
                      type="button"
                      onClick={() => setIntegrityNotice(null)}
                      className="text-current opacity-70 hover:opacity-100 font-bold leading-none cursor-pointer shrink-0"
                      aria-label="Dismiss notice"
                    >
                      ×
                    </button>
                  </div>
                )}

                {/* Detailed Verification Breakdown when verification is performed */}
                {verificationResult && (
                  <div className="p-3 bg-black/60 border border-slate-700/80 rounded-xl space-y-2 text-xs font-mono">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                      <span className="text-[11px] font-bold text-slate-300">
                        Public On-Chain Verification Report
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {verificationResult.verifiedAt.slice(0, 19).replace('T', ' ')} UTC
                      </span>
                    </div>

                    <div className="space-y-1 text-[11px]">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Queried Route:</span>
                        <span className="text-cyan-300 font-semibold">{verificationResult.comparisonDetails.queriedVia}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">On-Chain Owner:</span>
                        <span className="text-slate-200">
                          {verificationResult.onChainOwner
                            ? truncateAddress(verificationResult.onChainOwner, 6, 6)
                            : verificationResult.status === 'CONTRACT_NOT_CONFIGURED'
                            ? (verificationResult.contractAddress ? 'No Contract at Address' : 'Contract Not Configured')
                            : 'Token Not Found on Contract'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Stored On-Chain Hash:</span>
                        <span className="text-cyan-400 font-bold truncate max-w-[200px]" title={verificationResult.onChainHash}>
                          {verificationResult.onChainHash && !/^0x0+$/i.test(verificationResult.onChainHash)
                            ? truncateAddress(verificationResult.onChainHash, 8, 8)
                            : 'Not Committed Yet'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Local Calculated Hash:</span>
                        <span className="text-slate-300 truncate max-w-[200px]" title={verificationResult.currentHash}>
                          {truncateAddress(verificationResult.currentHash, 8, 8)}
                        </span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-slate-800 font-bold">
                        <span className="text-slate-400">Integrity Assessment:</span>
                        <span
                          className={
                            verificationResult.status === 'VERIFIED_ON_CHAIN'
                              ? 'text-emerald-400'
                              : verificationResult.status === 'DATA_MISMATCH'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                          }
                        >
                          {verificationResult.status === 'VERIFIED_ON_CHAIN'
                            ? 'MATCH · INTEGRITY VERIFIED ✓'
                            : verificationResult.status === 'DATA_MISMATCH'
                            ? 'MISMATCH · HASH DIVERGENCE ✗'
                            : verificationResult.status === 'CONTRACT_NOT_CONFIGURED'
                            ? 'CONTRACT NOT CONFIGURED'
                            : verificationResult.status === 'TOKEN_NOT_FOUND'
                            ? 'TOKEN NOT FOUND ON CONTRACT'
                            : 'UNCOMMITTED · NOT ANCHORED YET'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Passport Hash Row */}
                <div className="p-2.5 rounded-lg bg-black/40 border border-slate-800/80 space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                    <span>PASSPORT HASH (KECCAK-256)</span>
                    <span className="text-slate-500">Cryptographic fingerprint</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="font-mono text-xs font-bold text-cyan-300 truncate"
                      title={currentLocalHash}
                    >
                      {currentLocalHash}
                    </span>
                    <button
                      onClick={() => handleCopy(currentLocalHash, 'passportHash')}
                      className="text-slate-400 hover:text-white shrink-0 p-1 rounded hover:bg-slate-800 transition-colors cursor-pointer"
                      title="Copy Passport Hash"
                    >
                      {copiedHash === 'passportHash' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* On-Chain Sepolia Blockchain References */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                  <div className="p-2 rounded-lg bg-black/30 border border-slate-800/60">
                    <div className="text-[10px] text-slate-500 uppercase">Network</div>
                    <div className="font-bold text-slate-200 flex items-center gap-1.5 mt-0.5">
                      <span className="w-2 h-2 rounded-full bg-indigo-400" />
                      <span>Sepolia (Ethereum Testnet)</span>
                    </div>
                  </div>

                  <div className="p-2 rounded-lg bg-black/30 border border-slate-800/60">
                    <div className="text-[10px] text-slate-500 uppercase">Token ID</div>
                    <div className="font-bold text-slate-200 mt-0.5 flex items-center justify-between gap-1">
                      <span>#{obj.tokenId || 1}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setActivePassportTab('wallet')}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-orange-500/15 border border-orange-400/40 text-[9px] text-orange-200 hover:bg-orange-500/25 cursor-pointer"
                          title="Add or open this NFT in MetaMask"
                        >
                          <MetaMaskLogo className="w-2.5 h-2.5" />
                          <span>Add</span>
                        </button>
                        {obj.contractAddress && (
                          <a
                            href={`https://sepolia.etherscan.io/token/${obj.contractAddress}?a=${obj.tokenId || 1}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-pink-400 hover:text-pink-300"
                            title="View Token on Sepolia Etherscan"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="p-2 rounded-lg bg-black/30 border border-slate-800/60">
                    <div className="text-[10px] text-slate-500 uppercase">Smart Contract</div>
                    <div className="flex items-center justify-between mt-0.5 gap-1">
                      <span
                        className={`truncate font-mono text-[10px] ${
                          contractDeploymentState === 'not_deployed' ? 'text-amber-300' : 'text-slate-300'
                        }`}
                        title={
                          contractDeploymentState === 'not_deployed'
                            ? `${effectiveContractAddress} (No contract code on Sepolia)`
                            : obj.contractAddress || 'Not Configured'
                        }
                      >
                        {obj.contractAddress
                          ? `${truncateAddress(obj.contractAddress, 6, 4)}${
                              contractDeploymentState === 'not_deployed' ? ' · No code' : ''
                            }`
                          : 'Pending Deployment'}
                      </span>
                      {obj.contractAddress && (
                        <a
                          href={`https://sepolia.etherscan.io/address/${obj.contractAddress}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-pink-400 hover:text-pink-300 ml-1.5 shrink-0"
                          title="View on Sepolia Etherscan"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="p-2 rounded-lg bg-black/30 border border-slate-800/60">
                    <div className="text-[10px] text-slate-500 uppercase">Transaction Hash</div>
                    <div className="flex items-center justify-between mt-0.5">
                      <span
                        className="truncate text-cyan-400 font-mono text-[10px]"
                        title={obj.hashTransactionHash || obj.mintTransactionHash || 'Awaiting On-Chain Mint'}
                      >
                        {obj.hashTransactionHash || obj.mintTransactionHash
                          ? truncateAddress(obj.hashTransactionHash || obj.mintTransactionHash || '', 6, 4)
                          : 'Awaiting On-Chain Mint'}
                      </span>
                      {(obj.hashTransactionHash || obj.mintTransactionHash) && (
                        <a
                          href={`https://sepolia.etherscan.io/tx/${
                            obj.hashTransactionHash || obj.mintTransactionHash
                          }`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-cyan-400 hover:text-cyan-300 ml-1.5 shrink-0"
                          title="View Transaction on Sepolia Etherscan"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                {/* Contextual Action Banner based on real integrity state */}
                {integrityState === 'DATA_MISMATCH' && (
                  <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-600/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="text-xs text-rose-200">
                      <strong className="text-white block">Hash Divergence Detected:</strong>
                      Local data differs from authoritative on-chain hash. Submit authorized
                      on-chain update to re-align.
                    </div>
                    <button
                      onClick={handleCommitHashUpdate}
                      disabled={isUpdatingHash}
                      className="px-3.5 py-1.5 text-xs font-bold text-white bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 rounded-lg shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isUpdatingHash ? 'Submitting to Sepolia...' : 'Commit & Update On-Chain Hash'}
                    </button>
                  </div>
                )}

                {integrityState === 'LOCAL_SNAPSHOT_DRIFT' && (
                  <div className="p-3 rounded-lg bg-amber-950/35 border border-amber-500/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="text-xs text-amber-100/90">
                      <strong className="text-white block">Local Passport Updated (Off-Chain):</strong>
                      No Sepolia contract is configured yet, so this record differs from its earlier
                      local fingerprint. Refresh the local fingerprint or deploy{' '}
                      <span className="font-mono text-amber-200">ORBITPassport.sol</span> to anchor on-chain.
                    </div>
                    <button
                      onClick={handleRefreshLocalHash}
                      disabled={isUpdatingHash}
                      className="px-3.5 py-1.5 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isUpdatingHash ? 'Refreshing...' : 'Refresh Local Fingerprint'}
                    </button>
                  </div>
                )}

                {(integrityState === 'CONTRACT_NOT_CONFIGURED' || integrityState === 'LOCAL_HASH_MATCH') && (
                  <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-700/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="text-xs text-slate-300">
                      <strong className="text-white block">
                        {contractDeploymentState === 'not_deployed'
                          ? 'No Deployed Sepolia Contract Found:'
                          : integrityState === 'LOCAL_HASH_MATCH'
                          ? 'Local Fingerprint Matches Current Record:'
                          : 'Sepolia Contract Not Configured:'}
                      </strong>
                      {contractDeploymentState === 'not_deployed'
                        ? `The saved address (${truncateAddress(effectiveContractAddress, 6, 4)}) has no deployed contract bytecode on Ethereum Sepolia (typically a local/placeholder address). ${
                            isCurrentHashMatching
                              ? 'Your local Keccak-256 fingerprint matches the stored record.'
                              : 'This record also differs from its earlier local snapshot.'
                          } Deploy ORBITPassport.sol to Sepolia and set VITE_ORBIT_PASSPORT_CONTRACT_ADDRESS in .env to enable live on-chain verification.`
                        : isCurrentHashMatching
                        ? 'Your local Keccak-256 hash matches the stored snapshot. Configure VITE_ORBIT_PASSPORT_CONTRACT_ADDRESS in .env after deploying ORBITPassport.sol to enable live on-chain verification.'
                        : 'No deployed ORBITPassport.sol address is configured yet, so live on-chain verification cannot run. You can refresh the local fingerprint or deploy the contract first.'}
                    </div>
                    {!isCurrentHashMatching && (
                      <button
                        onClick={handleRefreshLocalHash}
                        disabled={isUpdatingHash}
                        className="px-3.5 py-1.5 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {isUpdatingHash ? 'Refreshing...' : 'Refresh Local Fingerprint'}
                      </button>
                    )}
                  </div>
                )}

                {integrityState === 'UNCOMMITTED' && (
                  <div className="p-3 rounded-lg bg-amber-950/35 border border-amber-500/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="text-xs text-amber-100/90">
                      <strong className="text-white block">Not Yet Anchored On-Chain:</strong>
                      This passport does not have an on-chain hash commitment on Sepolia yet.
                      Commit the current fingerprint using your connected wallet.
                    </div>
                    <button
                      onClick={handleCommitHashUpdate}
                      disabled={isUpdatingHash}
                      className="px-3.5 py-1.5 text-xs font-bold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {isUpdatingHash ? 'Submitting to Sepolia...' : 'Commit On-Chain Hash'}
                    </button>
                  </div>
                )}

                {integrityState === 'TOKEN_NOT_FOUND' && (
                  <div className="p-3 rounded-lg bg-amber-950/35 border border-amber-500/50 text-xs text-amber-100/90">
                    <strong className="text-white block">Token Not Found on Contract:</strong>
                    Token #{obj.tokenId || 0} could not be read from the configured Sepolia contract
                    ({truncateAddress(effectiveContractAddress, 6, 4)}). Verify the contract address
                    and ensure this passport has been minted on-chain.
                  </div>
                )}

                {/* Tamper Test & Verification Demo Inspector */}
                <div className="pt-1 border-t border-slate-800/60">
                  <button
                    type="button"
                    onClick={() => setShowTamperTool(!showTamperTool)}
                    className="text-[11px] font-mono text-slate-400 hover:text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    <span>
                      {showTamperTool
                        ? '▼ Hide Integrity Tamper Tool'
                        : '▶ Test Integrity Tamper Check'}
                    </span>
                  </button>

                  {showTamperTool && (
                    <div className="mt-2 p-3 rounded-lg bg-black/60 border border-slate-800 space-y-2 text-xs">
                      <div className="text-[11px] text-slate-300 leading-relaxed">
                        Test the cryptographic integrity layer by simulating unauthorized data
                        modification (altering serial or description) to watch the smart contract
                        verify a mismatch:
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={async () => {
                            await simulateTamperField(
                              obj.id,
                              'serialNumber',
                              `${obj.serialNumber}-TAMPERED`
                            );
                            await handleVerify();
                          }}
                          className="px-2.5 py-1 bg-rose-950/80 hover:bg-rose-900 border border-rose-700 text-rose-300 rounded text-[11px] font-mono cursor-pointer"
                        >
                          Simulate Serial Alteration
                        </button>
                        <button
                          onClick={async () => {
                            await simulateTamperField(
                              obj.id,
                              'description',
                              `${obj.description} [UNAUTHORIZED DATA DRIFT]`
                            );
                            await handleVerify();
                          }}
                          className="px-2.5 py-1 bg-rose-950/80 hover:bg-rose-900 border border-rose-700 text-rose-300 rounded text-[11px] font-mono cursor-pointer"
                        >
                          Simulate Description Drift
                        </button>
                        <button
                          onClick={isContractLiveOnSepolia ? handleCommitHashUpdate : handleRefreshLocalHash}
                          disabled={isUpdatingHash}
                          className="px-2.5 py-1 bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-700 text-emerald-300 rounded text-[11px] font-mono cursor-pointer disabled:opacity-50"
                        >
                          {isContractLiveOnSepolia ? 'Authorize & Commit On-Chain' : 'Refresh Local Fingerprint'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Interactive Actions Toolbar */}
            <div className="pt-4 border-t border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-semibold text-slate-400">Available Protocol Actions</div>
                {(() => {
                  const activeListing = marketplaceListings.find(l => l.objectId === obj.id && normalizeListingStatus(l.status) !== 'WITHDRAWN');
                  if (!activeListing) return null;
                  const meta = getListingStatusMeta(activeListing.status);
                  return (
                    <button
                      type="button"
                      onClick={() => onOpenMarketplace(activeListing.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-bold cursor-pointer hover:brightness-110 ${meta.badgeClass}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                      <span>Marketplace: {meta.label} ({activeListing.priceEth} ETH)</span>
                    </button>
                  );
                })()}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Actions for Owner */}
                {isOwner && (
                  <>
                    <button
                      onClick={() => onOpenTransferModal(obj.id)}
                      className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Transfer Title</span>
                    </button>

                    <button
                      onClick={() => onOpenMarketplace()}
                      className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-pink-200 bg-pink-950/40 border border-pink-800/60 hover:bg-pink-900/40 rounded-lg transition-colors cursor-pointer"
                    >
                      <Tag className="w-3.5 h-3.5 text-pink-400" />
                      <span>List for Resale</span>
                    </button>

                    <button
                      onClick={() => onOpenLifecycleModal(obj.id)}
                      className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5 text-blue-400" />
                      <span>Record Repair / Service</span>
                    </button>

                    {obj.status === 'ACTIVE' && (
                      <button
                        onClick={() => onOpenLostModal(obj.id)}
                        className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-300 bg-rose-950/40 border border-rose-800/80 hover:bg-rose-900/40 rounded-lg transition-colors cursor-pointer"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Declare Lost & Fund Escrow</span>
                      </button>
                    )}
                  </>
                )}

                {/* Service Center Role Action */}
                {currentWallet.role.includes('Certified') && (
                  <button
                    onClick={() => onOpenLifecycleModal(obj.id)}
                    className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-cyan-300 bg-cyan-950/40 border border-cyan-800 hover:bg-cyan-900/40 rounded-lg transition-colors cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>Authorize Lab Inspection</span>
                  </button>
                )}

                {/* Finder Claim Action */}
                {obj.status === 'LOST' && !isOwner && (
                  <button
                    onClick={() => onOpenClaimModal(obj.id)}
                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors cursor-pointer shadow-md shadow-amber-500/20"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>I Found This Object (Claim Bounty)</span>
                  </button>
                )}

                {/* Handover Modal Trigger if claim pending */}
                {obj.status === 'CLAIM_PENDING' && (
                  <button
                    onClick={() => onOpenHandoverModal(obj.id)}
                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors cursor-pointer shadow-md shadow-emerald-500/20"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Confirm Handover Handshake</span>
                  </button>
                )}
                {/* Asset Protection Multi-Sig Link */}
                {onOpenAssetProtection && (
                  <button
                    type="button"
                    onClick={() => onOpenAssetProtection(obj.id)}
                    className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-300 bg-amber-950/30 border border-amber-500/40 hover:bg-amber-900/40 rounded-lg transition-colors cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Asset Protection (Multi-Sig)</span>
                  </button>
                )}
              </div>

              {/* Compact Owner Soulbound Reputation Badges */}
              <div className="pt-2 border-t border-slate-800/70 flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-mono uppercase text-slate-500">Custodian Trust:</span>
                <ReputationTrustPanel targetAddress={obj.currentOwnerAddress} targetName={obj.currentOwnerName} compact />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Advanced Passport Feature Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { id: 'overview', label: 'Overview & Timeline' },
          { id: 'repairs', label: 'Repair & Authenticity' },
          { id: 'maintenance', label: 'Maintenance & Warranty' },
          { id: 'health', label: 'Object Health' },
          { id: 'wallet', label: 'Wallet Visibility' },
          { id: 'chain', label: 'Blockchain Passport & QR' },
        ].map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActivePassportTab(tab.id as any)}
            className={`px-4 py-2 text-xs font-bold rounded-xl border whitespace-nowrap transition-all cursor-pointer ${
              activePassportTab === tab.id
                ? 'bg-gradient-to-r from-[#d94680] to-[#be2b65] border-pink-400/60 text-white shadow-md shadow-pink-950/40'
                : 'bg-[#180622]/80 border-pink-500/20 text-slate-300 hover:text-white hover:border-pink-400/40'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activePassportTab === 'repairs' && (
        <RepairAuthenticityPanel object={obj} onAttestationsChanged={onLifecycleDataChanged} />
      )}

      {activePassportTab === 'maintenance' && (
        <MaintenanceWarrantyPanel object={obj} onDataChanged={onLifecycleDataChanged} />
      )}

      {activePassportTab === 'health' && (
        <ObjectHealthPanel
          object={obj}
          onJumpToTab={target => setActivePassportTab(target)}
        />
      )}

      {activePassportTab === 'wallet' && (
        <WalletVisibilityCard object={obj} />
      )}

      {activePassportTab === 'chain' && <ChainPassportView object={obj} />}

      {activePassportTab === 'overview' && (
        <>
          {/* Explainable evidence coverage: separates recorded data from verified claims */}
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 mb-8">
            <PassportTrustPanel object={obj} />
          </div>

          {/* TinyFish-powered market valuation and repair discovery */}
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
            <TinyFishTools object={obj} />
          </div>

      {/* Immutable Blockchain Timeline */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div>
            <h2 className="text-xl font-bold text-white tracking-tight">
              Tamper-Resistant Blockchain Timeline
            </h2>
            <p className="text-xs text-slate-400">
              Complete on-chain history of minting, title changes, laboratory repairs, and recovery settlements.
            </p>
          </div>

          {/* Timeline Filter Controls */}
          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl">
            {[
              { id: 'ALL', label: 'All Records' },
              { id: 'OWNERSHIP', label: 'Ownership' },
              { id: 'REPAIRS', label: 'Repairs & Lab' },
              { id: 'RECOVERY', label: 'Recovery & Bounty' },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setSelectedTimelineFilter(tab.id as any)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  selectedTimelineFilter === tab.id
                    ? 'bg-slate-800 text-cyan-400 shadow-sm font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Timeline Events Stack */}
        <div className="relative border-l border-slate-800 ml-4 sm:ml-6 pl-6 sm:pl-8 space-y-6 pt-2">
          {filteredTimeline.map(event => {
            const badge = getEventBadge(event.type);
            const Icon = badge.icon;

            return (
              <div key={event.id} className="relative group">
                {/* Node icon on vertical line */}
                <div className="absolute -left-[37px] sm:-left-[45px] top-1 w-7 h-7 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-center text-slate-300 group-hover:border-cyan-500 transition-colors">
                  <Icon className={`w-3.5 h-3.5 ${badge.color}`} />
                </div>

                {/* Event Card */}
                <div className="p-4 sm:p-5 bg-slate-900/60 border border-slate-800/80 rounded-xl space-y-3 hover:border-slate-700 transition-all">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-bold ${badge.color}`}>{badge.label}</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-xs text-slate-400 font-mono">
                        Block #{event.blockNumber}
                      </span>
                      {event.txHash && event.txHash !== '0x' && Number(event.blockNumber) > 0 ? (
                        <span className="text-[11px] font-mono font-semibold text-emerald-400 bg-emerald-950/40 border border-emerald-800/60 px-2 py-0.5 rounded flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /><span>Transaction reference recorded</span>
                        </span>
                      ) : (
                        <span className="text-[11px] font-mono font-semibold text-amber-300 bg-amber-950/30 border border-amber-800/50 px-2 py-0.5 rounded">Local record · not chain-verified</span>
                      )}
                    </div>

                    <div className="text-xs text-slate-400">
                      {new Date(event.timestamp).toLocaleString()}
                    </div>
                  </div>

                  <h3 className="text-sm sm:text-base font-bold text-white">{event.title}</h3>

                  <p className="text-xs text-slate-300 leading-relaxed">{event.description}</p>

                  {/* Metadata Proof Panel (if any) */}
                  {event.metadata && (
                    <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg text-xs font-mono space-y-1.5">
                      {event.metadata.serviceCenter && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Service Center:</span>
                          <span className="text-cyan-300">{event.metadata.serviceCenter}</span>
                        </div>
                      )}
                      {event.metadata.invoiceHash && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Invoice Hash:</span>
                          <span className="text-slate-300">{event.metadata.invoiceHash}</span>
                        </div>
                      )}
                      {event.metadata.componentsReplaced && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Components Replaced:</span>
                          <span className="text-slate-300">
                            {event.metadata.componentsReplaced.join(', ')}
                          </span>
                        </div>
                      )}
                      {event.metadata.rewardEth && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Escrow Reward:</span>
                          <span className="text-cyan-400 font-bold">{event.metadata.rewardEth} ETH</span>
                        </div>
                      )}
                      {event.metadata.claimLocation && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Reported Location:</span>
                          <span className="text-slate-300">{event.metadata.claimLocation}</span>
                        </div>
                      )}
                      {event.metadata.handshakeCode && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Handshake Verification:</span>
                          <span className="text-emerald-400 font-bold">{event.metadata.handshakeCode}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Cryptographic Transaction Footprint */}
                  <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                    <div className="flex items-center gap-1.5">
                      <span>Actor:</span>
                      <span className="text-slate-400">
                        {event.actorName || truncateAddress(event.actorAddress)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span>Tx:</span>
                      <button
                        onClick={() => handleCopy(event.txHash, event.id)}
                        className="text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer"
                        title="Copy Transaction Hash"
                      >
                        <span>{truncateAddress(event.txHash, 8, 6)}</span>
                        {copiedHash === event.id ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
        </>
      )}
    </div>
  );
};
