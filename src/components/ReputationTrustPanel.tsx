import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ExternalLink,
  History,
  Lock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useOrbit } from '../context/OrbitContext';
import {
  AuthorizedProvider,
  CredentialHistoryEvent,
  MaintenanceRecord,
  ObjectWarranty,
  RepairAttestation,
  SoulboundCredential,
  SoulboundCredentialType,
} from '../types/orbit';
import {
  computeCredentialEligibility,
  isAuthorizedCredentialIssuer,
  issueSoulboundCredential,
  listAuthorizedProviders,
  listCredentialHistory,
  listMaintenanceRecords,
  listRepairAttestations,
  listSoulboundCredentials,
  listWarranties,
  updateSoulboundCredentialStatus,
} from '../services/advancedOrbitService';
import {
  getReputationSbtAddress,
  isAuthorizedIssuerOnChain,
  isReputationSbtConfigured,
  issueCredentialOnChain,
  updateCredentialStatusOnChain,
} from '../blockchain/reputationSbtService';
import { WALLET_MESSAGES, txUrl } from '../blockchain/wallet';
import { WalletRequiredNotice } from './WalletRequiredNotice';
import { truncateAddress } from '../utils/crypto';

interface ReputationTrustPanelProps {
  targetAddress?: string;
  targetName?: string;
  compact?: boolean;
}

export const ReputationTrustPanel: React.FC<ReputationTrustPanelProps> = ({
  targetAddress,
  targetName,
  compact = false,
}) => {
  const { currentWallet, objects, personas, walletStatus, setTxState } = useOrbit();
  const profileAddress = targetAddress || currentWallet.address;
  const profileName =
    targetName ||
    personas.find(p => p.address.toLowerCase() === profileAddress.toLowerCase())?.name ||
    currentWallet.name;

  const sbtAddress = getReputationSbtAddress();
  const sbtLive = isReputationSbtConfigured();
  const [onChainIssuer, setOnChainIssuer] = useState(false);
  const isIssuer = sbtLive ? onChainIssuer : isAuthorizedCredentialIssuer(currentWallet.address);

  useEffect(() => {
    let active = true;
    if (!sbtLive) {
      setOnChainIssuer(false);
      return;
    }
    isAuthorizedIssuerOnChain(currentWallet.address).then(ok => {
      if (active) setOnChainIssuer(ok);
    });
    return () => {
      active = false;
    };
  }, [sbtLive, currentWallet.address]);

  const [credentials, setCredentials] = useState<SoulboundCredential[]>([]);
  const [history, setHistory] = useState<CredentialHistoryEvent[]>([]);
  const [providers, setProviders] = useState<AuthorizedProvider[]>([]);
  const [attestations, setAttestations] = useState<RepairAttestation[]>([]);
  const [warranties, setWarranties] = useState<ObjectWarranty[]>([]);
  const [maintenanceRecords, setMaintenanceRecords] = useState<MaintenanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Authority Issuance Form
  const [recipientAddr, setRecipientAddr] = useState(
    personas.find(p => p.address.toLowerCase() !== currentWallet.address.toLowerCase())?.address || ''
  );
  const [credType, setCredType] = useState<SoulboundCredentialType>('VERIFIED_OWNER');
  const [evidenceSummary, setEvidenceSummary] = useState('');
  const [issuing, setIssuing] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [creds, hist, provs, atts, wars, mrs] = await Promise.all([
        listSoulboundCredentials(),
        listCredentialHistory(profileAddress),
        listAuthorizedProviders(),
        listRepairAttestations(),
        listWarranties(),
        listMaintenanceRecords(),
      ]);
      setCredentials(creds);
      setHistory(hist);
      setProviders(provs);
      setAttestations(atts);
      setWarranties(wars);
      setMaintenanceRecords(mrs);
    } catch (err: any) {
      setError(err?.message || 'Unable to load reputation credentials.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileAddress]);

  const userCredentials = useMemo(
    () => credentials.filter(c => c.recipientAddress.toLowerCase() === profileAddress.toLowerCase()),
    [credentials, profileAddress]
  );

  const eligibilityList = useMemo(
    () =>
      computeCredentialEligibility({
        address: profileAddress,
        objects,
        providers,
        attestations,
        warranties,
        maintenanceRecords,
        existingCredentials: credentials,
      }),
    [profileAddress, objects, providers, attestations, warranties, maintenanceRecords, credentials]
  );

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (recipientAddr.toLowerCase() === currentWallet.address.toLowerCase()) {
      setError('Self-issuance is prohibited. Switch to a different authorized issuing authority wallet.');
      return;
    }
    const targetPersona = personas.find(p => p.address.toLowerCase() === recipientAddr.toLowerCase());
    setIssuing(true);
    try {
      let onChain: { tokenId: number; contractAddress: string; txHash: string } | undefined;
      if (sbtLive) {
        setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });
        onChain = await issueCredentialOnChain({
          recipientAddress: recipientAddr,
          credentialType: credType,
          evidenceHash: evidenceSummary,
          issuerAddress: currentWallet.address,
        });
        setTxState({ status: 'confirmed', message: WALLET_MESSAGES.CONFIRMED, txHash: onChain.txHash });
      }
      await issueSoulboundCredential({
        recipientAddress: recipientAddr,
        recipientName: targetPersona?.name || truncateAddress(recipientAddr, 6, 4),
        issuerAddress: currentWallet.address,
        issuerName: currentWallet.name,
        credentialType: credType,
        evidenceSummary,
        onChain,
      });
      setEvidenceSummary('');
      setSuccess(
        onChain
          ? `Non-transferable SBT #${onChain.tokenId} minted on Sepolia!`
          : 'Credential issued in ORBIT database. (Configure VITE_ORBIT_REPUTATION_SBT_ADDRESS to mint ERC-5192 SBTs on Sepolia.)'
      );
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Credential issuance failed.');
      if (err?.kind === 'USER_REJECTED') {
        setTxState({ status: 'rejected', message: WALLET_MESSAGES.REJECTED });
      }
    } finally {
      setIssuing(false);
    }
  };

  const handleStatusChange = async (cred: SoulboundCredential, newStatus: 'ACTIVE' | 'SUSPENDED' | 'REVOKED') => {
    setError(null);
    setSuccess(null);
    const reason =
      newStatus === 'REVOKED'
        ? 'Revoked by issuing authority during audit review.'
        : newStatus === 'SUSPENDED'
        ? 'Temporarily suspended pending re-verification.'
        : 'Reinstated following verification review.';
    try {
      let txHash: string | undefined;
      if (sbtLive && cred.tokenId) {
        setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });
        const res = await updateCredentialStatusOnChain({
          action: newStatus === 'SUSPENDED' ? 'suspend' : newStatus === 'REVOKED' ? 'revoke' : 'reinstate',
          tokenId: cred.tokenId,
          reason,
          issuerAddress: currentWallet.address,
        });
        txHash = res.txHash;
        setTxState({ status: 'confirmed', message: WALLET_MESSAGES.CONFIRMED, txHash: res.txHash });
      }
      await updateSoulboundCredentialStatus({
        credential: cred,
        newStatus,
        actorAddress: currentWallet.address,
        actorName: currentWallet.name,
        reason,
        txHash,
      });
      setSuccess(`Credential ${cred.title} marked ${newStatus}.`);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to update credential status.');
      if (err?.kind === 'USER_REJECTED') {
        setTxState({ status: 'rejected', message: WALLET_MESSAGES.REJECTED });
      }
    }
  };

  if (compact) {
    const activeBadges = userCredentials.filter(c => c.status === 'ACTIVE');
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {activeBadges.length === 0 ? (
          <span className="text-[10px] font-mono text-slate-500">No active Soulbound credentials</span>
        ) : (
          activeBadges.map(c => (
            <span
              key={c.id}
              title={`${c.description} · Issued by ${c.issuerName} · Non-transferable`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-950/60 border border-purple-500/40 text-purple-200 text-[10px] font-semibold"
            >
              <Award className="w-3 h-3 text-pink-400" />
              <span>{c.title}</span>
              <Lock className="w-2.5 h-2.5 text-purple-400" />
            </span>
          ))
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="p-4 rounded-2xl bg-[#120419] border border-pink-500/25 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-pink-400" />
            <h3 className="text-base font-extrabold text-white">Reputation &amp; Trust (Soulbound Credentials)</h3>
          </div>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
              sbtLive
                ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
                : 'bg-amber-950/50 border-amber-500/40 text-amber-300'
            }`}
          >
            {sbtLive ? `ERC-5192 Live (${truncateAddress(sbtAddress, 6, 4)})` : 'Database + DEMO_SEED Mode'}
          </span>
        </div>
        <p className="text-xs text-slate-300">
          Non-transferable credentials bound to <strong className="text-white">{profileName}</strong> (
          <span className="font-mono text-cyan-300">{truncateAddress(profileAddress, 6, 4)}</span>). Credentials cannot be
          transferred, self-issued, or fabricated without verified platform activity.
        </p>
      </div>

      {sbtLive && walletStatus !== 'connected' ? (
        <WalletRequiredNotice mode="wallet" label="Connect MetaMask on Ethereum Sepolia to issue or manage Soulbound credentials." />
      ) : (
        <WalletRequiredNotice mode="auth" label="Verify your wallet ownership signature to manage wallet-bound credentials." />
      )}

      {error && (
        <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/60 text-xs text-rose-200 flex items-start gap-2">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/60 text-xs text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
          <span>{success}</span>
        </div>
      )}

      {/* Earned Credentials */}
      <div className="space-y-2.5">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Earned Soulbound Credentials ({userCredentials.length})
        </div>
        {loading ? (
          <div className="text-xs text-slate-400 p-4 rounded-xl bg-slate-950/60 border border-slate-800">
            Loading credentials…
          </div>
        ) : userCredentials.length === 0 ? (
          <div className="text-xs text-slate-400 p-4 rounded-xl bg-slate-950/60 border border-slate-800">
            No Soulbound credentials issued to this profile yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {userCredentials.map(c => (
              <div
                key={c.id}
                className="p-4 rounded-2xl bg-[#180622]/85 border border-purple-500/30 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">{c.title}</span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-950/70 border border-purple-500/40 text-purple-200 text-[10px] font-mono">
                        <Lock className="w-2.5 h-2.5" /> Non-Transferable
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                          c.status === 'ACTIVE'
                            ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/40'
                            : c.status === 'SUSPENDED'
                            ? 'bg-amber-950/70 text-amber-300 border border-amber-500/40'
                            : 'bg-rose-950/70 text-rose-300 border border-rose-500/40'
                        }`}
                      >
                        {c.status}
                      </span>
                      {c.verificationMode === 'DEMO_SEED' && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-950/50 text-amber-300 border border-amber-600/40">
                          DEMO_SEED
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-300 mt-1">{c.description}</p>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400">
                    Issued {new Date(c.issuedAt).toLocaleDateString()}
                  </span>
                </div>

                <div className="text-[11px] font-mono text-slate-400 bg-black/40 border border-slate-800 rounded-lg p-2 space-y-0.5">
                  <div>Issuing Authority: {c.issuerName} ({truncateAddress(c.issuerAddress, 6, 4)})</div>
                  <div>Evidence: {c.evidenceSummary}</div>
                  {c.txHash && (
                    <div>
                      On-chain TX:{' '}
                      <a href={txUrl(c.txHash)} target="_blank" rel="noreferrer" className="text-cyan-400 hover:underline inline-flex items-center gap-1">
                        <span>{truncateAddress(c.txHash, 8, 6)}</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>
                  )}
                  {c.statusReason && <div className="text-amber-300">Status Note: {c.statusReason}</div>}
                </div>

                {isIssuer && c.status !== 'REVOKED' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {c.status === 'ACTIVE' ? (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(c, 'SUSPENDED')}
                        className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-amber-950/70 border border-amber-500/40 text-amber-300 hover:bg-amber-900/70 cursor-pointer"
                      >
                        Suspend
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(c, 'ACTIVE')}
                        className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-900/70 cursor-pointer"
                      >
                        Reinstate
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStatusChange(c, 'REVOKED')}
                      className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-rose-950/70 border border-rose-500/40 text-rose-300 hover:bg-rose-900/70 cursor-pointer"
                    >
                      Revoke Permanently
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Eligibility Checker */}
      <div className="space-y-2">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Credential Eligibility Criteria (Computed from ORBIT Activity)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {eligibilityList.map(el => (
            <div key={el.type} className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white">{el.title}</span>
                {el.alreadyEarned ? (
                  <span className="text-[10px] font-mono text-emerald-400 font-bold">EARNED</span>
                ) : el.eligible ? (
                  <span className="text-[10px] font-mono text-cyan-300 font-bold">ELIGIBLE</span>
                ) : (
                  <span className="text-[10px] font-mono text-slate-500">LOCKED</span>
                )}
              </div>
              <div className="text-[10px] text-slate-400">{el.criteria}</div>
              <div className="text-[10px] text-pink-200/80">{el.reason}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Issuing Authority Panel */}
      {isIssuer && (
        <form onSubmit={handleIssue} className="p-4 rounded-2xl bg-slate-950/80 border border-pink-500/25 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-pink-300">
            <ShieldCheck className="w-4 h-4" />
            <span>Authority Issuance Panel (Self-Issuance Blocked)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select
              value={recipientAddr}
              onChange={e => setRecipientAddr(e.target.value)}
              className="px-3 py-2 text-xs bg-black/60 border border-slate-700 rounded-lg text-white"
            >
              {personas.map(p => (
                <option key={p.address} value={p.address}>
                  {p.name} ({truncateAddress(p.address, 6, 4)})
                  {p.address.toLowerCase() === currentWallet.address.toLowerCase() ? ' [You — Blocked]' : ''}
                </option>
              ))}
            </select>
            <select
              value={credType}
              onChange={e => setCredType(e.target.value as SoulboundCredentialType)}
              className="px-3 py-2 text-xs bg-black/60 border border-slate-700 rounded-lg text-white"
            >
              {eligibilityList.map(el => (
                <option key={el.type} value={el.type}>{el.title}</option>
              ))}
            </select>
          </div>
          <input
            type="text"
            value={evidenceSummary}
            onChange={e => setEvidenceSummary(e.target.value)}
            placeholder="Verified evidence summary (min 10 characters, e.g., Verified ownership of ORBIT #7821)"
            className="w-full px-3 py-2 text-xs bg-black/60 border border-slate-700 rounded-lg text-white"
            required
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400 flex items-center gap-1">
              <ShieldAlert className="w-3 h-3 text-amber-400" />
              Server &amp; Firestore rules reject issuer == recipient
            </span>
            <button
              type="submit"
              disabled={issuing}
              className="px-4 py-1.5 text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {issuing ? 'Issuing…' : 'Issue Credential'}
            </button>
          </div>
        </form>
      )}

      {/* Audit History */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
          <History className="w-3.5 h-3.5" />
          <span>Credential Issuance &amp; Revocation History ({history.length})</span>
        </div>
        {history.length === 0 ? (
          <div className="text-xs text-slate-500">No history events yet.</div>
        ) : (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {history.map(h => (
              <div
                key={h.id}
                className="p-2.5 rounded-lg bg-black/40 border border-slate-800 text-[11px] flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <span className="font-mono font-bold text-pink-300 mr-2">{h.action}</span>
                  <span className="text-white font-semibold">{h.credentialType}</span>
                  <span className="text-slate-400"> · {h.reason}</span>
                </div>
                <span className="text-[10px] font-mono text-slate-500">
                  {new Date(h.timestamp).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
