import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { useOrbit } from '../context/OrbitContext';
import {
  MultiSigProposal,
  MultiSigProposalStatus,
  MultiSigVaultConfig,
  ProtectedActionType,
} from '../types/orbit';
import {
  createMultiSigProposal,
  getMultiSigVaultConfig,
  listMultiSigProposals,
  recordMultiSigDecision,
  saveMultiSigVaultConfig,
  updateMultiSigProposalStatus,
} from '../services/advancedOrbitService';
import {
  approveOrRejectOnChain,
  cancelProposalOnChain,
  createProposalOnChain,
  executeProposalOnChain,
  getMultiSigVaultAddress,
  isMultiSigVaultConfigured,
  isSignerOnChain,
  signProposalWithMetaMask,
} from '../blockchain/multiSigContractService';
import { WALLET_MESSAGES, shortenAddress, txUrl } from '../blockchain/wallet';
import { WalletRequiredNotice } from './WalletRequiredNotice';
import { truncateAddress } from '../utils/crypto';
import { ethers } from 'ethers';

interface AssetProtectionDashboardProps {
  initialObjectId?: string;
  onSelectObject?: (objectId: string) => void;
}

export const AssetProtectionDashboard: React.FC<AssetProtectionDashboardProps> = ({
  initialObjectId,
  onSelectObject,
}) => {
  const { objects, currentWallet, personas, walletStatus, isConnected, setTxState } = useOrbit();
  const vaultAddress = getMultiSigVaultAddress();
  const vaultLive = isMultiSigVaultConfigured();
  const [connectedIsOnChainSigner, setConnectedIsOnChainSigner] = useState(false);

  const [vault, setVault] = useState<MultiSigVaultConfig | null>(null);
  const [proposals, setProposals] = useState<MultiSigProposal[]>([]);
  const [statusTab, setStatusTab] = useState<'ALL' | MultiSigProposalStatus>('PENDING');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create proposal state
  const [showCreate, setShowCreate] = useState(false);
  const [objectId, setObjectId] = useState(initialObjectId || objects[0]?.id || 'orbit-6204');
  const [actionType, setActionType] = useState<ProtectedActionType>('HIGH_VALUE_TRANSFER');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [recipientAddr, setRecipientAddr] = useState(personas[1]?.address || '');
  const [valueEth, setValueEth] = useState('2.50');
  const [creating, setCreating] = useState(false);

  // Signer config state
  const [showConfig, setShowConfig] = useState(false);
  const [newSignerAddr, setNewSignerAddr] = useState('');
  const [newSignerName, setNewSignerName] = useState('');
  const [newThreshold, setNewThreshold] = useState(2);

  const loadData = async () => {
    setLoading(true);
    try {
      const [cfg, props] = await Promise.all([
        getMultiSigVaultConfig('default-vault'),
        listMultiSigProposals(),
      ]);
      setVault(cfg);
      setNewThreshold(cfg.threshold);
      setProposals(props);
    } catch (err: any) {
      setError(err?.message || 'Unable to load Asset Protection vault.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    let active = true;
    if (!vaultLive || !isConnected) {
      setConnectedIsOnChainSigner(false);
      return;
    }
    isSignerOnChain(currentWallet.address).then(ok => {
      if (active) setConnectedIsOnChainSigner(ok);
    });
    return () => {
      active = false;
    };
  }, [vaultLive, isConnected, currentWallet.address]);

  const filtered = proposals.filter(p => (statusTab === 'ALL' ? true : p.status === statusTab));
  const counts = proposals.reduce(
    (acc, p) => {
      acc[p.status] = (acc[p.status] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>
  );

  const handleCreateProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vault) return;
    const obj = objects.find(o => o.id === objectId);
    if (!obj) {
      setError('Please select a registered object.');
      return;
    }
    setError(null);
    setSuccess(null);
    setCreating(true);
    try {
      let onChainMeta: { onChainProposalId?: number; onChainVaultAddress?: string; createTxHash?: string } = {};
      if (vaultLive) {
        if (walletStatus !== 'connected') {
          throw new Error(WALLET_MESSAGES.SWITCH_SEPOLIA);
        }
        setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });
        const actionHash = ethers.keccak256(
          ethers.toUtf8Bytes(`${obj.id}:${actionType}:${title.trim()}:${Date.now()}`)
        );
        const created = await createProposalOnChain({
          objectId: obj.id,
          actionType,
          actionHash,
          target: actionType === 'HIGH_VALUE_TRANSFER' ? recipientAddr : undefined,
          valueWei:
            actionType === 'HIGH_VALUE_TRANSFER' && valueEth
              ? ethers.parseEther(valueEth || '0')
              : 0n,
          ttlSeconds: 72 * 3600,
        });
        onChainMeta = {
          onChainProposalId: created.proposalIdOnChain,
          onChainVaultAddress: created.vaultAddress,
          createTxHash: created.txHash,
        };
        setTxState({ status: 'confirmed', message: WALLET_MESSAGES.CONFIRMED, txHash: created.txHash });
      }

      await createMultiSigProposal({
        vault,
        object: obj,
        actionType,
        title: title.trim() || `${actionType.replace(/_/g, ' ')} — ${obj.orbitId}`,
        description: description.trim() || `Protected ${actionType} request requiring ${vault.threshold}-of-${vault.signers.length} approvals.`,
        proposerAddress: currentWallet.address,
        proposerName: currentWallet.name,
        recipientAddress: actionType === 'HIGH_VALUE_TRANSFER' ? recipientAddr : undefined,
        valueEth: actionType === 'HIGH_VALUE_TRANSFER' ? valueEth : undefined,
        expiryHours: 72,
        ...onChainMeta,
      });
      setTitle('');
      setDescription('');
      setShowCreate(false);
      setStatusTab('PENDING');
      setSuccess(
        onChainMeta.createTxHash
          ? `On-chain proposal #${onChainMeta.onChainProposalId} created on Sepolia.`
          : 'Proposal created. Authorized signers must now sign with MetaMask (EIP-191) to reach threshold.'
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to create proposal.');
      if (err?.kind === 'USER_REJECTED') {
        setTxState({ status: 'rejected', message: WALLET_MESSAGES.REJECTED });
      }
    } finally {
      setCreating(false);
    }
  };

  const handleSignDecision = async (proposal: MultiSigProposal, decision: 'APPROVE' | 'REJECT') => {
    setError(null);
    setSuccess(null);
    if (vaultLive && walletStatus !== 'connected') {
      setError(WALLET_MESSAGES.SWITCH_SEPOLIA);
      return;
    }
    setBusyId(proposal.id);
    try {
      let txHash: string | undefined;
      let signerAddress = currentWallet.address;
      let signature = '';

      if (vaultLive && proposal.onChainProposalId) {
        setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });
        const onChainRes = await approveOrRejectOnChain({
          proposalIdOnChain: proposal.onChainProposalId,
          decision,
        });
        txHash = onChainRes.txHash;
        signature = onChainRes.txHash;
        setTxState({ status: 'confirmed', message: WALLET_MESSAGES.CONFIRMED, txHash: onChainRes.txHash });
      } else {
        setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });
        const signed = await signProposalWithMetaMask({
          message: proposal.canonicalMessage,
          expectedSigner: undefined,
        });
        signerAddress = signed.signerAddress;
        signature = signed.signature;
        setTxState({ status: 'confirmed', message: `${decision} signature captured from ${shortenAddress(signerAddress)}.` });
      }

      const signerMeta = vault?.signers.find(
        s => s.address.toLowerCase() === signerAddress.toLowerCase()
      );
      if (!proposal.authorizedSignerAddresses.some(a => a.toLowerCase() === signerAddress.toLowerCase())) {
        throw new Error(
          `${WALLET_MESSAGES.UNAUTHORISED} Connected wallet (${truncateAddress(signerAddress, 6, 4)}) is not in the authorized signer roster.`
        );
      }

      const updated = await recordMultiSigDecision({
        proposal,
        decision,
        signerAddress,
        signerName: signerMeta?.name || truncateAddress(signerAddress, 6, 4),
        signature,
        txHash,
      });

      setProposals(prev => prev.map(p => (p.id === updated.id ? updated : p)));
      setSuccess(
        txHash
          ? `On-chain ${decision} confirmed on Sepolia (tx ${truncateAddress(txHash, 8, 6)}). Status: ${updated.status}.`
          : `Verified real MetaMask EIP-191 ${decision} signature from ${truncateAddress(signerAddress, 6, 4)}. Status: ${updated.status}.`
      );
    } catch (err: any) {
      setError(err?.message || 'Signature verification failed.');
      if (err?.kind === 'USER_REJECTED') {
        setTxState({ status: 'rejected', message: WALLET_MESSAGES.REJECTED });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (proposal: MultiSigProposal) => {
    setError(null);
    setSuccess(null);
    setBusyId(proposal.id);
    try {
      if (vaultLive && proposal.onChainProposalId) {
        setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });
        const res = await cancelProposalOnChain(proposal.onChainProposalId);
        setTxState({ status: 'confirmed', message: WALLET_MESSAGES.CONFIRMED, txHash: res.txHash });
      }
      await updateMultiSigProposalStatus(proposal, 'CANCELLED');
      setSuccess(`Proposal ${proposal.id} cancelled.`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to cancel proposal.');
      if (err?.kind === 'USER_REJECTED') {
        setTxState({ status: 'rejected', message: WALLET_MESSAGES.REJECTED });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleExecute = async (proposal: MultiSigProposal) => {
    setError(null);
    setSuccess(null);
    if (proposal.approvals.length < proposal.thresholdRequired) {
      setError(`Threshold not met (${proposal.approvals.length}/${proposal.thresholdRequired}).`);
      return;
    }
    setBusyId(proposal.id);
    try {
      let txHash: string | undefined;
      if (vaultLive && proposal.onChainProposalId) {
        setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });
        const res = await executeProposalOnChain(proposal.onChainProposalId);
        txHash = res.txHash;
        setTxState({ status: 'confirmed', message: WALLET_MESSAGES.CONFIRMED, txHash: res.txHash });
      }
      await updateMultiSigProposalStatus(proposal, 'EXECUTED', txHash);
      setSuccess(
        txHash
          ? `Proposal executed on-chain on Sepolia (tx ${truncateAddress(txHash, 8, 6)}).`
          : `Proposal marked EXECUTED after reaching ${proposal.approvals.length}/${proposal.thresholdRequired} verified signatures.`
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to execute proposal.');
      if (err?.kind === 'USER_REJECTED') {
        setTxState({ status: 'rejected', message: WALLET_MESSAGES.REJECTED });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleAddSigner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vault) return;
    if (!ethers.isAddress(newSignerAddr)) {
      setError('Enter a valid Ethereum address (0x...).');
      return;
    }
    if (vault.signers.some(s => s.address.toLowerCase() === newSignerAddr.toLowerCase())) {
      setError('This wallet is already an authorized signer.');
      return;
    }
    try {
      const updated: MultiSigVaultConfig = {
        ...vault,
        signers: [
          ...vault.signers,
          {
            address: ethers.getAddress(newSignerAddr),
            name: newSignerName.trim() || truncateAddress(newSignerAddr, 6, 4),
            role: 'Authorized Signer',
            addedAt: new Date().toISOString(),
          },
        ],
        threshold: Math.min(newThreshold, vault.signers.length + 1),
      };
      await saveMultiSigVaultConfig(updated);
      setVault(updated);
      setNewSignerAddr('');
      setNewSignerName('');
      setSuccess('Authorized signer added to vault roster.');
    } catch (err: any) {
      setError(err?.message || 'Could not update signers.');
    }
  };

  const handleAuthorizeConnectedWallet = async () => {
    if (!vault || vaultLive) return;
    setError(null);
    setSuccess(null);
    if (!isConnected || !currentWallet.address || !ethers.isAddress(currentWallet.address)) {
      setError(WALLET_MESSAGES.CONNECT_REQUIRED);
      return;
    }
    const normalized = ethers.getAddress(currentWallet.address);
    if (vault.signers.some(s => s.address.toLowerCase() === normalized.toLowerCase())) {
      setSuccess('This wallet is already an authorized signer.');
      return;
    }
    try {
      const updated: MultiSigVaultConfig = {
        ...vault,
        signers: [
          ...vault.signers,
          {
            address: normalized,
            name: currentWallet.name && !currentWallet.name.startsWith('0x')
              ? currentWallet.name
              : truncateAddress(normalized, 6, 4),
            role: 'Authorized Signer',
            addedAt: new Date().toISOString(),
          },
        ],
        threshold: Math.min(vault.threshold, vault.signers.length + 1),
      };
      await saveMultiSigVaultConfig(updated);
      setVault(updated);
      setSuccess(
        `Added ${shortenAddress(normalized, 6, 4)} to the authorized signer roster. Create a new proposal to sign with this wallet.`
      );
    } catch (err: any) {
      setError(err?.message || 'Could not authorize your connected wallet.');
    }
  };

  const handleUpdateThreshold = async () => {
    if (!vault) return;
    try {
      const updated = { ...vault, threshold: newThreshold };
      await saveMultiSigVaultConfig(updated);
      setVault(updated);
      setSuccess(`Vault approval threshold updated to ${newThreshold}-of-${vault.signers.length}.`);
    } catch (err: any) {
      setError(err?.message || 'Invalid threshold.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="p-6 rounded-3xl bg-[#180622]/90 border border-pink-500/25 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xl">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldAlert className="w-6 h-6 text-amber-400" />
            <h1 className="text-2xl font-extrabold text-white tracking-tight">Asset Protection (Multi-Signature)</h1>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                vaultLive
                  ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300'
                  : 'bg-cyan-950/70 border-cyan-500/50 text-cyan-300'
              }`}
            >
              {vaultLive
                ? `On-Chain Vault (${truncateAddress(vaultAddress, 6, 4)})`
                : 'EIP-191 Cryptographic Signatures (Server ecrecover)'}
            </span>
          </div>
          <p className="text-xs text-slate-300 max-w-3xl">
            Protect high-value ownership transfers, critical identity updates, and recovery actions with M-of-N approvals.
            Every approval or rejection requires a real MetaMask <code className="text-cyan-300">personal_sign</code> signature
            verified cryptographically on the server — never a fake database button.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowConfig(v => !v)}
            className="px-4 py-2 text-xs font-bold text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl cursor-pointer flex items-center gap-1.5"
          >
            <Users className="w-4 h-4 text-cyan-400" />
            <span>{showConfig ? 'Hide Signers' : `Signers (${vault?.threshold ?? 2}-of-${vault?.signers.length ?? 3})`}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(v => !v)}
            className="px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-[#d94680] to-[#be2b65] hover:from-[#e0528c] hover:to-[#cb3272] rounded-xl cursor-pointer flex items-center gap-1.5 shadow-md"
          >
            <Plus className="w-4 h-4" />
            <span>New Proposal</span>
          </button>
        </div>
      </div>

      {/* Wallet Requirement & Signer Status */}
      <WalletRequiredNotice
        mode="wallet"
        label={
          vaultLive
            ? 'Connect MetaMask on Ethereum Sepolia to create, approve, reject, or execute multi-signature vault proposals.'
            : 'Connect MetaMask to sign protected proposals with real EIP-191 cryptographic signatures.'
        }
      />
      {isConnected && (
        <div className="px-4 py-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2">
          <span className="text-slate-400">
            Active Signer Wallet: <strong className="text-cyan-300">{shortenAddress(currentWallet.address, 6, 4)}</strong>
          </span>
          {(vaultLive ? connectedIsOnChainSigner : Boolean(vault?.signers.some(s => s.address.toLowerCase() === currentWallet.address.toLowerCase()))) ? (
            <span className="text-emerald-400 font-bold">✓ Authorized Signer</span>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-amber-300">{WALLET_MESSAGES.UNAUTHORISED}</span>
              {!vaultLive && vault && (
                <button
                  type="button"
                  onClick={handleAuthorizeConnectedWallet}
                  className="px-3 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-sans font-bold text-[11px] cursor-pointer transition-colors"
                >
                  Authorize This Wallet
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Feedback */}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-950/50 border border-rose-500/60 text-xs text-rose-200 flex items-start gap-2">
          <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-500/60 text-xs text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      {/* Signer Roster & Config */}
      {showConfig && vault && (
        <div className="p-5 rounded-2xl bg-[#120419] border border-cyan-500/25 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">Authorized Vault Signers &amp; Threshold</h2>
              <p className="text-[11px] text-slate-400">
                High-value transfers above {vault.highValueThresholdEth} ETH are flagged for multi-signature review.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-400">Required Approvals:</span>
              <select
                value={newThreshold}
                onChange={e => setNewThreshold(Number(e.target.value))}
                className="px-2 py-1 bg-slate-950 border border-slate-700 rounded text-white"
              >
                {Array.from({ length: Math.max(0, vault.signers.length - 1) }, (_, i) => i + 2).map(n => (
                  <option key={n} value={n}>
                    {n}-of-{vault.signers.length}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleUpdateThreshold}
                className="px-3 py-1 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {vault.signers.map(s => (
              <div key={s.address} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-0.5">
                <div className="text-xs font-bold text-white">{s.name}</div>
                <div className="text-[10px] font-mono text-cyan-300">{truncateAddress(s.address, 8, 6)}</div>
                <div className="text-[10px] text-slate-500">{s.role}</div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddSigner} className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-800">
            <input
              type="text"
              value={newSignerName}
              onChange={e => setNewSignerName(e.target.value)}
              placeholder="Signer label (e.g., Security Officer)"
              className="sm:w-56 px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
            />
            <input
              type="text"
              value={newSignerAddr}
              onChange={e => setNewSignerAddr(e.target.value)}
              placeholder="Ethereum wallet address (0x...)"
              className="flex-1 px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-700 rounded-lg text-white"
              required
            />
            {isConnected && currentWallet.address && (
              <button
                type="button"
                onClick={() => {
                  setNewSignerAddr(currentWallet.address);
                  if (!newSignerName.trim()) {
                    setNewSignerName(
                      currentWallet.name && !currentWallet.name.startsWith('0x')
                        ? currentWallet.name
                        : 'My Wallet'
                    );
                  }
                }}
                className="px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 rounded-lg cursor-pointer shrink-0"
              >
                Use My Wallet
              </button>
            )}
            <button
              type="submit"
              className="px-4 py-2 text-xs font-bold bg-emerald-400 hover:bg-emerald-300 text-slate-950 rounded-lg cursor-pointer"
            >
              Add Signer
            </button>
          </form>

          <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-[11px] text-slate-400">
            <strong className="text-slate-200">Architecture Note (Safe vs Custom Vault):</strong> Safe&#123;Wallet&#125; requires
            deploying separate per-chain Safe proxy infrastructure and relying on the external Safe Transaction Service.
            ORBIT uses its audited custom <code className="font-mono text-cyan-300">ORBITMultiSigVault.sol</code> contract
            plus server-verified EIP-191 <code className="font-mono text-cyan-300">ecrecover</code> signatures so the workflow
            runs natively inside ORBIT with zero third-party backend dependencies.
          </div>
        </div>
      )}

      {/* Create Proposal Form */}
      {showCreate && (
        <form onSubmit={handleCreateProposal} className="p-5 rounded-2xl bg-[#120419] border border-pink-500/30 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-pink-400" />
            <span>Create Protected Action Proposal</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-300 mb-1">Target Object</label>
              <select
                value={objectId}
                onChange={e => setObjectId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
              >
                {objects.map(o => (
                  <option key={o.id} value={o.id}>
                    {o.orbitId} — {o.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-300 mb-1">Action Type</label>
              <select
                value={actionType}
                onChange={e => setActionType(e.target.value as ProtectedActionType)}
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
              >
                <option value="HIGH_VALUE_TRANSFER">High-Value Ownership Transfer</option>
                <option value="IDENTITY_UPDATE">Critical Identity Update</option>
                <option value="RECOVERY_ACTION">Sensitive Recovery Action</option>
                <option value="SIGNER_CONFIG_CHANGE">Signer Config Change</option>
              </select>
            </div>
            {actionType === 'HIGH_VALUE_TRANSFER' && (
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">Estimated Value (ETH)</label>
                <input
                  type="text"
                  value={valueEth}
                  onChange={e => setValueEth(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-700 rounded-lg text-white"
                />
              </div>
            )}
          </div>

          {actionType === 'HIGH_VALUE_TRANSFER' && (
            <div>
              <label className="block text-[11px] text-slate-300 mb-1">Proposed Recipient Address</label>
              <input
                type="text"
                value={recipientAddr}
                onChange={e => setRecipientAddr(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-700 rounded-lg text-white"
                placeholder="0x..."
              />
            </div>
          )}

          <input
            type="text"
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Proposal title (e.g., Transfer Rolex Submariner to Bob Henderson)"
            className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
            required
          />
          <textarea
            value={description}
            onChange={e => setDescription(e.target.value)}
            rows={2}
            placeholder="Explain why this protected action is being requested..."
            className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-300 bg-slate-800 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {creating ? 'Creating…' : 'Submit Proposal'}
            </button>
          </div>
        </form>
      )}

      {/* Status Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(['PENDING', 'THRESHOLD_MET', 'EXECUTED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'ALL'] as const).map(tab => (
          <button
            key={tab}
            type="button"
            onClick={() => setStatusTab(tab)}
            className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-colors cursor-pointer ${
              statusTab === tab
                ? 'bg-pink-600/30 border-pink-400 text-white'
                : 'bg-[#180622]/70 border-pink-500/20 text-slate-400 hover:text-white'
            }`}
          >
            {tab.replace(/_/g, ' ')}
            {tab !== 'ALL' && counts[tab] ? ` (${counts[tab]})` : tab === 'ALL' ? ` (${proposals.length})` : ''}
          </button>
        ))}
      </div>

      {/* Proposals List */}
      <div className="space-y-4">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400 rounded-2xl bg-slate-950/60 border border-slate-800">
            Loading multi-signature proposals…
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400 rounded-2xl bg-slate-950/60 border border-slate-800">
            No proposals in the {statusTab.replace(/_/g, ' ')} queue.
          </div>
        ) : (
          filtered.map(p => {
            const approvedCount = p.approvals.length;
            const remaining = Math.max(0, p.thresholdRequired - approvedCount);
            const pct = Math.min(100, Math.round((approvedCount / p.thresholdRequired) * 100));
            const isTerminal = ['EXECUTED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(p.status);
            const canExecute = p.status === 'THRESHOLD_MET' && approvedCount >= p.thresholdRequired;

            return (
              <div
                key={p.id}
                className="p-5 rounded-2xl bg-[#180622]/90 border border-pink-500/25 space-y-4 shadow-lg"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm sm:text-base font-extrabold text-white">{p.title}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-pink-950/70 border border-pink-500/40 text-pink-300">
                        {p.actionType.replace(/_/g, ' ')}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                          p.status === 'THRESHOLD_MET' || p.status === 'EXECUTED'
                            ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/40'
                            : p.status === 'PENDING'
                            ? 'bg-amber-950/70 text-amber-300 border border-amber-500/40'
                            : 'bg-slate-800 text-slate-300 border border-slate-600'
                        }`}
                      >
                        {p.status}
                      </span>
                      {p.mode === 'DEMO_SEED' && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-950/50 text-amber-300 border border-amber-600/40">
                          DEMO_SEED
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-300">{p.payloadSummary}</div>
                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectObject?.(p.objectId)}
                        className="text-cyan-300 hover:underline cursor-pointer font-mono"
                      >
                        {p.orbitId} ({p.objectName})
                      </button>
                      <span>·</span>
                      <span>Proposer: {p.proposerName}</span>
                      <span>·</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Expires {new Date(p.expiresAt).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Threshold Counter */}
                  <div className="text-right min-w-[140px]">
                    <div className="text-[10px] font-mono uppercase text-slate-400">Approvals</div>
                    <div className="text-xl font-black font-mono text-white">
                      {approvedCount} <span className="text-slate-500 text-sm">/ {p.thresholdRequired}</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden mt-1">
                      <div
                        className={`h-full transition-all ${remaining === 0 ? 'bg-emerald-400' : 'bg-amber-400'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {remaining === 0 ? 'Threshold reached' : `${remaining} more required`}
                    </div>
                  </div>
                </div>

                {/* Approval / Rejection History */}
                <div className="p-3 rounded-xl bg-black/40 border border-slate-800 space-y-2 text-[11px] font-mono">
                  <div className="text-slate-400 uppercase text-[10px]">
                    Verified Signature Log ({p.approvals.length + p.rejections.length})
                  </div>
                  {p.approvals.length === 0 && p.rejections.length === 0 ? (
                    <div className="text-slate-500">No cryptographic signatures collected yet.</div>
                  ) : (
                    <div className="space-y-1">
                      {p.createTxHash && (
                        <div className="text-cyan-300 flex items-center gap-1.5 pb-1 border-b border-slate-800/70">
                          <span>Created on-chain (#{p.onChainProposalId}):</span>
                          <a href={txUrl(p.createTxHash)} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-1">
                            <span>{truncateAddress(p.createTxHash, 8, 6)}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                      )}
                      {p.approvals.map(a => (
                        <div key={a.signatureHash} className="flex flex-wrap items-center justify-between gap-2 text-emerald-300">
                          <span>✓ APPROVED by {a.signerName} ({truncateAddress(a.signerAddress, 6, 4)})</span>
                          <span className="text-slate-400">sig {truncateAddress(a.signatureHash, 8, 6)}</span>
                        </div>
                      ))}
                      {p.rejections.map(r => (
                        <div key={r.signatureHash} className="flex flex-wrap items-center justify-between gap-2 text-rose-300">
                          <span>✗ REJECTED by {r.signerName} ({truncateAddress(r.signerAddress, 6, 4)})</span>
                          <span className="text-slate-400">sig {truncateAddress(r.signatureHash, 8, 6)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Action Controls */}
                {!isTerminal && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => handleSignDecision(p, 'APPROVE')}
                        className="px-3.5 py-1.5 text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        {busyId === p.id ? 'Signing…' : 'Sign & Approve (MetaMask)'}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => handleSignDecision(p, 'REJECT')}
                        className="px-3.5 py-1.5 text-xs font-bold text-rose-200 bg-rose-950/60 border border-rose-500/40 hover:bg-rose-900/60 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        Sign &amp; Reject
                      </button>
                      <button
                        type="button"
                        disabled={busyId === p.id}
                        onClick={() => handleCancel(p)}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={!canExecute || busyId === p.id}
                      onClick={() => handleExecute(p)}
                      title={
                        canExecute
                          ? 'Execute approved protected action'
                          : `Locked until ${p.thresholdRequired} verified approvals are collected`
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-extrabold rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed bg-cyan-400 hover:bg-cyan-300 text-slate-950"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Execute Protected Action</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
