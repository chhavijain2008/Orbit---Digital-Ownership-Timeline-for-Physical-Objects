import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileCheck2,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useOrbit } from '../context/OrbitContext';
import { AuthenticityStatus, AuthorizedProvider, PhysicalObject, RepairAttestation } from '../types/orbit';
import {
  listAuthorizedProviders,
  listRepairAttestations,
  saveRepairAttestation,
  updateRepairAttestationEasInfo,
  validateAttestationOnServer,
} from '../services/advancedOrbitService';
import {
  EasVerificationResult,
  getEasConfig,
  submitEasAttestationOnChain,
  verifyEasAttestationByUid,
} from '../blockchain/easService';
import { truncateAddress } from '../utils/crypto';
import { WALLET_MESSAGES, txUrl } from '../blockchain/wallet';
import { WalletRequiredNotice } from './WalletRequiredNotice';

interface RepairAuthenticityPanelProps {
  object: PhysicalObject;
  onAttestationsChanged?: () => void;
}

export const RepairAuthenticityPanel: React.FC<RepairAuthenticityPanelProps> = ({
  object,
  onAttestationsChanged,
}) => {
  const { currentWallet, walletStatus, setTxState } = useOrbit();
  const easConfig = getEasConfig();

  const [providers, setProviders] = useState<AuthorizedProvider[]>([]);
  const [attestations, setAttestations] = useState<RepairAttestation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [repairDate, setRepairDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [componentsInput, setComponentsInput] = useState('');
  const [statusChoice, setStatusChoice] = useState<AuthenticityStatus>('REPAIRED_VERIFIED');
  const [publishOnEas, setPublishOnEas] = useState(easConfig.isOnChainEnabled);
  const [submitting, setSubmitting] = useState(false);

  // Verify-by-UID state
  const [uidToVerify, setUidToVerify] = useState('');
  const [verifyingUid, setVerifyingUid] = useState(false);
  const [uidResult, setUidResult] = useState<EasVerificationResult | null>(null);

  const activeProvider = providers.find(
    p => p.address.toLowerCase() === currentWallet.address.toLowerCase() && p.verified
  );
  const isAuthorizedProvider = Boolean(activeProvider);

  const loadData = async () => {
    setLoading(true);
    try {
      const [provList, attList] = await Promise.all([
        listAuthorizedProviders(),
        listRepairAttestations(object.id),
      ]);
      setProviders(provList);
      setAttestations(attList);
    } catch (err: any) {
      setError(err?.message || 'Unable to load repair attestations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    setStatusChoice(isAuthorizedProvider ? 'REPAIRED_VERIFIED' : 'PENDING_INSPECTION');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [object.id, currentWallet.address]);

  useEffect(() => {
    if (!isAuthorizedProvider && (statusChoice === 'AUTHENTIC' || statusChoice === 'REPAIRED_VERIFIED')) {
      setStatusChoice('PENDING_INSPECTION');
    }
  }, [isAuthorizedProvider, statusChoice]);

  const handleCopy = (value: string, key: string) => {
    navigator.clipboard.writeText(value);
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (!title.trim() || !description.trim()) {
      setError('Enter both a repair title and detailed description.');
      return;
    }

    const componentsReplaced = componentsInput
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    setSubmitting(true);
    try {
      // Server-side validation enforces authorized provider check & produces ABI payload digest
      const validated = await validateAttestationOnServer({
        objectId: object.id,
        actorAddress: currentWallet.address,
        isAuthorizedProvider,
        repairDescription: description.trim(),
        componentsReplaced,
        repairDate,
        authenticityStatus: statusChoice,
      });

      let easUid = '';
      let txHash: string | undefined;
      let schemaUid: string | undefined;
      let verificationMode: RepairAttestation['verificationMode'] = isAuthorizedProvider
        ? 'DATABASE_VERIFIED'
        : 'PENDING_REVIEW';

      if (publishOnEas && easConfig.isOnChainEnabled && isAuthorizedProvider) {
        setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });
        const easRes = await submitEasAttestationOnChain({
          objectId: object.id,
          recipientAddress: object.currentOwnerAddress,
          serviceCenterAddress: currentWallet.address,
          repairDescription: description.trim(),
          componentsReplaced,
          repairDate,
          providerVerified: true,
          authenticityStatus: validated.authenticityStatus,
        });
        easUid = easRes.uid;
        txHash = easRes.txHash;
        schemaUid = easRes.schemaUid;
        verificationMode = 'EAS_ON_CHAIN';
        setTxState({ status: 'confirmed', message: WALLET_MESSAGES.CONFIRMED, txHash: easRes.txHash });
      }

      const newAtt: RepairAttestation = {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        objectId: object.id,
        orbitId: object.orbitId,
        serviceCenterAddress: currentWallet.address,
        serviceCenterName: activeProvider?.name || currentWallet.name,
        providerType: activeProvider?.providerType,
        providerVerified: validated.providerVerified,
        repairDate,
        title: title.trim(),
        description: description.trim(),
        componentsReplaced,
        authenticityStatus: validated.authenticityStatus,
        encodedPayloadDigest: validated.payloadDigest,
        easUid: easUid || undefined,
        schemaUid,
        txHash,
        chainId: easConfig.chainId,
        verificationMode,
        verifiedAt: easUid ? new Date().toISOString() : undefined,
        createdAt: new Date().toISOString(),
      };

      await saveRepairAttestation(newAtt);
      setAttestations(prev => [newAtt, ...prev]);
      onAttestationsChanged?.();
      setTitle('');
      setDescription('');
      setComponentsInput('');
      setShowForm(false);
      setSuccess(
        verificationMode === 'EAS_ON_CHAIN'
          ? `Repair attestation published on Sepolia EAS (UID: ${easUid.slice(0, 10)}…).`
          : verificationMode === 'DATABASE_VERIFIED'
          ? 'Repair record saved and verified by authorized provider in ORBIT database. (On-chain EAS skipped because VITE_EAS_SCHEMA_UID is not configured.)'
          : 'Submitted as PENDING_INSPECTION because your active wallet is not an authorized repair provider.'
      );
    } catch (err: any) {
      const msg = err?.message || 'Failed to submit repair attestation.';
      setError(msg);
      if (err?.kind === 'USER_REJECTED') {
        setTxState({ status: 'rejected', message: WALLET_MESSAGES.REJECTED });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublishExistingToEas = async (att: RepairAttestation) => {
    setError(null);
    setSuccess(null);
    try {
      setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });
      const easRes = await submitEasAttestationOnChain({
        objectId: att.objectId,
        recipientAddress: object.currentOwnerAddress,
        serviceCenterAddress: currentWallet.address,
        repairDescription: att.description,
        componentsReplaced: att.componentsReplaced,
        repairDate: att.repairDate,
        providerVerified: att.providerVerified,
        authenticityStatus: att.authenticityStatus,
      });
      const verifiedAt = new Date().toISOString();
      await updateRepairAttestationEasInfo(att.id, {
        easUid: easRes.uid,
        txHash: easRes.txHash,
        schemaUid: easRes.schemaUid,
        verificationMode: 'EAS_ON_CHAIN',
        verifiedAt,
      });
      setAttestations(prev =>
        prev.map(a =>
          a.id === att.id
            ? { ...a, easUid: easRes.uid, txHash: easRes.txHash, schemaUid: easRes.schemaUid, verificationMode: 'EAS_ON_CHAIN', verifiedAt }
            : a
        )
      );
      setTxState({ status: 'confirmed', message: WALLET_MESSAGES.CONFIRMED, txHash: easRes.txHash });
      setSuccess(`Attestation anchored on Sepolia EAS: ${easRes.uid.slice(0, 12)}…`);
    } catch (err: any) {
      setError(err?.message || 'Could not anchor attestation on Sepolia EAS.');
      setTxState({
        status: err?.kind === 'USER_REJECTED' ? 'rejected' : 'failed',
        message: err?.kind === 'USER_REJECTED' ? WALLET_MESSAGES.REJECTED : (err?.message || 'EAS transaction failed.'),
      });
    }
  };

  const handleVerifyUid = async (uidInput?: string) => {
    const target = (uidInput ?? uidToVerify).trim();
    if (!target) return;
    setUidToVerify(target);
    setVerifyingUid(true);
    setUidResult(null);
    try {
      const res = await verifyEasAttestationByUid(target);
      setUidResult(res);
    } finally {
      setVerifyingUid(false);
    }
  };

  const getStatusBadge = (att: RepairAttestation) => {
    if (att.verificationMode === 'EAS_ON_CHAIN') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-500/60 text-emerald-300 text-[10px] font-mono font-bold">
          <ShieldCheck className="w-3 h-3" /> EAS Verified On-Chain
        </span>
      );
    }
    if (att.verificationMode === 'DEMO_SEED') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-950/60 border border-amber-500/50 text-amber-300 text-[10px] font-mono font-bold">
          <FileCheck2 className="w-3 h-3" /> DEMO_SEED Record
        </span>
      );
    }
    if (att.verificationMode === 'DATABASE_VERIFIED') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-cyan-950/70 border border-cyan-500/50 text-cyan-300 text-[10px] font-mono font-bold">
          <CheckCircle2 className="w-3 h-3" /> Provider Verified (DB)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-600 text-slate-300 text-[10px] font-mono font-bold">
        <AlertTriangle className="w-3 h-3 text-amber-400" /> Pending Inspection
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Role Status */}
      <div className="p-5 rounded-2xl bg-[#180622]/90 border border-pink-500/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h2 className="text-lg font-extrabold text-white">Repair &amp; Authenticity (EAS Attestations)</h2>
          </div>
          <p className="text-xs text-slate-300 max-w-2xl">
            Independent repair history and authenticity claims attested by authorized service centres. When configured,
            records anchor directly to the Ethereum Attestation Service (EAS) on Sepolia.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[10px] font-mono">
            <span
              className={`px-2 py-0.5 rounded border ${
                easConfig.isOnChainEnabled
                  ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
                  : 'bg-amber-950/50 border-amber-500/40 text-amber-300'
              }`}
            >
              {easConfig.isOnChainEnabled
                ? 'Sepolia EAS Live Mode Enabled'
                : 'Database Mode (Set VITE_EAS_SCHEMA_UID for Live On-Chain EAS)'}
            </span>
            <span
              className={`px-2 py-0.5 rounded border ${
                isAuthorizedProvider
                  ? 'bg-cyan-950/60 border-cyan-500/50 text-cyan-300'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              Active Wallet: {isAuthorizedProvider ? `Authorized (${activeProvider?.name})` : 'Unverified / Owner'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowForm(v => !v)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-[#d94680] to-[#be2b65] hover:from-[#e0528c] hover:to-[#cb3272] rounded-xl cursor-pointer shrink-0 shadow-md"
        >
          <Plus className="w-4 h-4" />
          <span>{showForm ? 'Close Form' : 'Submit Repair Record'}</span>
        </button>
      </div>

      {/* Wallet prompt for live EAS attestation signing */}
      {easConfig.isOnChainEnabled && walletStatus !== 'connected' && (
        <WalletRequiredNotice mode="wallet" label="Connect MetaMask on Ethereum Sepolia to sign and publish EAS repair attestations." />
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

      {/* Submission Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="p-5 rounded-2xl bg-[#120419] border border-pink-500/30 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Wrench className="w-4 h-4 text-pink-400" />
              <span>New Repair &amp; Authenticity Record for {object.orbitId}</span>
            </h3>
            {!isAuthorizedProvider && (
              <span className="text-[10px] font-mono text-amber-300 bg-amber-950/50 border border-amber-600/40 px-2 py-0.5 rounded">
                Verified claims blocked for unverified wallets
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">Repair / Inspection Title</label>
              <input
                type="text"
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="e.g., Shutter Assembly Replacement & Calibration"
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-pink-400 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">Repair Date</label>
              <input
                type="date"
                value={repairDate}
                onChange={e => setRepairDate(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-pink-400 focus:outline-none"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">Work Description &amp; Findings</label>
            <textarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              rows={3}
              placeholder="Detail inspection checks, diagnostic findings, and verification notes..."
              className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-pink-400 focus:outline-none"
              required
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Components Replaced (comma separated)
              </label>
              <input
                type="text"
                value={componentsInput}
                onChange={e => setComponentsInput(e.target.value)}
                placeholder="e.g., Shutter Motor, Front Weather Seal"
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-pink-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">Authenticity Status</label>
              <select
                value={statusChoice}
                onChange={e => setStatusChoice(e.target.value as AuthenticityStatus)}
                className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-pink-400 focus:outline-none"
              >
                <option value="REPAIRED_VERIFIED" disabled={!isAuthorizedProvider}>
                  REPAIRED_VERIFIED {!isAuthorizedProvider ? '(Authorized Provider Only)' : ''}
                </option>
                <option value="AUTHENTIC" disabled={!isAuthorizedProvider}>
                  AUTHENTIC {!isAuthorizedProvider ? '(Authorized Provider Only)' : ''}
                </option>
                <option value="PENDING_INSPECTION">PENDING_INSPECTION (Open submission)</option>
                <option value="FLAGGED">FLAGGED (Report authenticity concern)</option>
              </select>
            </div>
          </div>

          {easConfig.isOnChainEnabled && isAuthorizedProvider && (
            <label className="flex items-center gap-2 text-xs text-emerald-300 cursor-pointer">
              <input
                type="checkbox"
                checked={publishOnEas}
                onChange={e => setPublishOnEas(e.target.checked)}
                className="rounded border-emerald-500"
              />
              <span>Publish attestation directly to Sepolia EAS contract ({truncateAddress(easConfig.easAddress, 6, 4)})</span>
            </label>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Validating & Saving…' : 'Submit Attestation'}
            </button>
          </div>
        </form>
      )}

      {/* Verify Attestation by UID */}
      <div className="p-5 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-cyan-300 uppercase tracking-wider">
          <Search className="w-4 h-4" />
          <span>Verify EAS Attestation UID on Sepolia</span>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={uidToVerify}
            onChange={e => setUidToVerify(e.target.value)}
            placeholder="Paste 32-byte EAS Attestation UID (0x...)"
            className="flex-1 px-3 py-2 text-xs font-mono bg-black/60 border border-slate-700 rounded-lg text-white focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="button"
            disabled={verifyingUid || !uidToVerify.trim()}
            onClick={() => handleVerifyUid()}
            className="px-4 py-2 text-xs font-bold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg cursor-pointer disabled:opacity-50 shrink-0"
          >
            {verifyingUid ? 'Querying Sepolia EAS…' : 'Verify On-Chain'}
          </button>
        </div>

        {uidResult && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-mono space-y-1.5 ${
              uidResult.found && !uidResult.revoked && !uidResult.expired
                ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
                : 'bg-rose-950/40 border-rose-500/50 text-rose-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-bold">
                {uidResult.found
                  ? uidResult.revoked
                    ? '⚠ Attestation Found — REVOKED'
                    : uidResult.expired
                    ? '⚠ Attestation Found — EXPIRED'
                    : '✓ Valid Sepolia EAS Attestation Confirmed'
                  : `✗ ${uidResult.error || 'Attestation not found'}`}
              </span>
              {uidResult.found && (
                <a
                  href={uidResult.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1"
                >
                  <span>EAS Scan</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            {uidResult.found && (
              <div className="text-[11px] space-y-0.5 text-slate-300 pt-1 border-t border-white/10">
                <div>Attester: {uidResult.attester}</div>
                <div>Recipient: {uidResult.recipient}</div>
                <div>Issued: {uidResult.timestamp ? new Date(uidResult.timestamp * 1000).toUTCString() : 'Unknown'}</div>
                {uidResult.decoded && (
                  <div>
                    Decoded Object: {uidResult.decoded.objectId} · Status: {uidResult.decoded.authenticityStatus}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Attestation List */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Repair &amp; Inspection History ({attestations.length})
        </h3>
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-400 bg-slate-950/50 border border-slate-800 rounded-xl">
            Loading attestations…
          </div>
        ) : attestations.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400 bg-slate-950/50 border border-slate-800 rounded-xl">
            No repair attestations recorded for this object yet.
          </div>
        ) : (
          attestations.map(att => (
            <div
              key={att.id}
              className="p-4 sm:p-5 rounded-2xl bg-[#180622]/80 border border-pink-500/20 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-white">{att.title}</span>
                    {getStatusBadge(att)}
                  </div>
                  <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2">
                    <span className="text-cyan-300 font-semibold flex items-center gap-1">
                      <Shield className="w-3 h-3" />
                      {att.serviceCenterName}
                    </span>
                    <span>({truncateAddress(att.serviceCenterAddress, 6, 4)})</span>
                    <span>·</span>
                    <span>Repair date: {att.repairDate}</span>
                    <span>·</span>
                    <span className="font-mono text-pink-300">{att.authenticityStatus}</span>
                  </div>
                </div>
                <span className="text-[10px] font-mono text-slate-500">
                  {new Date(att.createdAt).toLocaleString()}
                </span>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">{att.description}</p>

              {att.componentsReplaced.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500">Components replaced:</span>
                  {att.componentsReplaced.map(c => (
                    <span
                      key={c}
                      className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-200 font-mono text-[10px]"
                    >
                      {c}
                    </span>
                  ))}
                </div>
              )}

              <div className="p-2.5 rounded-xl bg-black/40 border border-slate-800 space-y-1 text-[11px] font-mono">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Payload Digest:</span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-slate-300 truncate">{truncateAddress(att.encodedPayloadDigest, 12, 8)}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(att.encodedPayloadDigest, `${att.id}-digest`)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      {copiedId === `${att.id}-digest` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">EAS UID:</span>
                  {att.easUid ? (
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-emerald-400 truncate">{truncateAddress(att.easUid, 12, 8)}</span>
                      <button
                        type="button"
                        onClick={() => handleVerifyUid(att.easUid)}
                        className="text-[10px] px-2 py-0.5 rounded bg-cyan-950 border border-cyan-600/50 text-cyan-300 hover:bg-cyan-900 cursor-pointer"
                      >
                        Verify
                      </button>
                      <a
                        href={`https://sepolia.easscan.org/attestation/view/${att.easUid}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-cyan-400 hover:text-cyan-300"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="text-slate-500">Not anchored on EAS yet</span>
                      {easConfig.isOnChainEnabled && isAuthorizedProvider && (
                        <button
                          type="button"
                          onClick={() => handlePublishExistingToEas(att)}
                          className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 border border-emerald-500/50 text-emerald-300 hover:bg-emerald-900 cursor-pointer"
                        >
                          Anchor on Sepolia EAS
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {att.txHash && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                    <span className="text-slate-500">Transaction:</span>
                    <a
                      href={txUrl(att.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-cyan-400 hover:underline inline-flex items-center gap-1"
                    >
                      <span>{truncateAddress(att.txHash, 10, 6)}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Authorized Providers Roster */}
      <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Authorized Repair Centres &amp; Manufacturers ({providers.length})
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          {providers.map(p => (
            <div key={p.address} className="p-2.5 rounded-xl bg-black/40 border border-slate-800 text-xs space-y-0.5">
              <div className="font-bold text-white flex items-center justify-between gap-1">
                <span className="truncate">{p.name}</span>
                {p.verified && <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
              </div>
              <div className="text-[10px] font-mono text-cyan-300">{truncateAddress(p.address, 6, 4)}</div>
              <div className="text-[10px] text-slate-400">{p.providerType} · {p.certificationId || 'Certified'}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
