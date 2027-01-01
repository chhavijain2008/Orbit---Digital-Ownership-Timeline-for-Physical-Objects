import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  ExternalLink,
  ImagePlus,
  Sparkles,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { ethers } from 'ethers';
import { passportContractService } from '../blockchain/passportContractService';
import { WALLET_MESSAGES, txUrl } from '../blockchain/wallet';
import { truncateAddress } from '../utils/crypto';
import { useOrbit } from '../context/OrbitContext';
import { ConditionAssessment, PhysicalObject } from '../types/orbit';
import {
  checkServerCapabilities,
  computeScheduleStatus,
  computeWarrantyStatus,
  listConditionAssessments,
  listMaintenanceRecords,
  listMaintenanceSchedules,
  listRepairAttestations,
  listWarranties,
  runConditionAssessment,
  updateConditionAssessmentTxHash,
} from '../services/advancedOrbitService';

interface ObjectHealthPanelProps {
  object: PhysicalObject;
  onJumpToTab?: (tab: 'repairs' | 'maintenance') => void;
}

const BAND_COLORS: Record<ConditionAssessment['category'], string> = {
  Excellent: 'text-emerald-400',
  Good: 'text-cyan-400',
  Moderate: 'text-amber-400',
  'Needs Attention': 'text-orange-400',
  Critical: 'text-rose-400',
};

function resizeImageToBase64(file: File): Promise<{ mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Could not process image.'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        resolve({ mimeType: 'image/jpeg', data: dataUrl.split(',')[1] || '' });
      };
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read image.'));
    reader.readAsDataURL(file);
  });
}

export const ObjectHealthPanel: React.FC<ObjectHealthPanelProps> = ({ object, onJumpToTab }) => {
  const { currentWallet, setTxState } = useOrbit();

  const [geminiAvailable, setGeminiAvailable] = useState<boolean>(false);
  const [mode, setMode] = useState<'AI' | 'RULE_BASED'>('RULE_BASED');
  const [usageFrequency, setUsageFrequency] = useState<ConditionAssessment['usageFrequency']>('MODERATE');
  const [physicalIndicator, setPhysicalIndicator] = useState<ConditionAssessment['physicalIndicator']>('PRISTINE');
  const [reportedDefects, setReportedDefects] = useState('');
  const [photos, setPhotos] = useState<{ name: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }[]>([]);

  const [history, setHistory] = useState<ConditionAssessment[]>([]);
  const [contextCounts, setContextCounts] = useState({
    repairCount: 0,
    verifiedRepairCount: 0,
    maintenanceCompleted: 0,
    overdueMaintenance: 0,
    warrantyStatus: 'NONE',
  });

  const [running, setRunning] = useState(false);
  const [anchoring, setAnchoring] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [caps, hist, atts, ws, ss, mrs] = await Promise.all([
        checkServerCapabilities(),
        listConditionAssessments(object.id),
        listRepairAttestations(object.id),
        listWarranties(object.id),
        listMaintenanceSchedules(object.id),
        listMaintenanceRecords(object.id),
      ]);
      setGeminiAvailable(caps.geminiConfigured);
      if (caps.geminiConfigured) setMode('AI');
      setHistory(hist);

      const verifiedCount = atts.filter(
        a => a.authenticityStatus === 'AUTHENTIC' || a.authenticityStatus === 'REPAIRED_VERIFIED'
      ).length;
      const overdueCount = ss.filter(s => s.active && computeScheduleStatus(s.nextDueDate).status === 'OVERDUE').length;
      let warStatus = 'NONE';
      if (ws.length > 0) {
        const statuses = ws.map(w => computeWarrantyStatus(w.expiryDate).status);
        warStatus = statuses.includes('ACTIVE') ? 'ACTIVE' : statuses.includes('EXPIRING_SOON') ? 'EXPIRING_SOON' : 'EXPIRED';
      }

      setContextCounts({
        repairCount: atts.length,
        verifiedRepairCount: verifiedCount,
        maintenanceCompleted: mrs.length,
        overdueMaintenance: overdueCount,
        warrantyStatus: warStatus,
      });
    } catch (err: any) {
      setError(err?.message || 'Unable to load object health data.');
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [object.id]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 3 - photos.length);
    setError(null);
    try {
      const converted = await Promise.all(
        files.map(async f => ({ name: f.name, ...(await resizeImageToBase64(f)) }))
      );
      setPhotos(prev => [...prev, ...converted].slice(0, 3));
    } catch (err: any) {
      setError(err?.message || 'Could not process uploaded photo.');
    }
  };

  const handleRunAssessment = async () => {
    setError(null);
    setRunning(true);
    try {
      const result = await runConditionAssessment({
        object,
        mode,
        usageFrequency,
        physicalIndicator,
        reportedDefects,
        photos: photos.map(p => ({ mimeType: p.mimeType, data: p.data })),
        ...contextCounts,
        assessedByAddress: currentWallet.address,
      });
      setHistory(prev => [...prev, result]);
    } catch (err: any) {
      setError(err?.message || 'Condition analysis failed.');
    } finally {
      setRunning(false);
    }
  };

  const latest = history[history.length - 1] || null;
  const canAnchorOnChain = Boolean(
    latest &&
      !latest.onChainTxHash &&
      object.tokenId &&
      object.tokenId > 0 &&
      (object.contractAddress || passportContractService.hasContract())
  );

  const handleAnchorLatestOnChain = async () => {
    if (!latest || !object.tokenId) return;
    setError(null);
    setAnchoring(true);
    try {
      setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });
      const digest = ethers.keccak256(
        ethers.toUtf8Bytes(
          JSON.stringify({
            id: latest.id,
            objectId: object.id,
            score: latest.score,
            category: latest.category,
            assessedAt: latest.assessedAt,
          })
        )
      );
      const res = await passportContractService.recordLifecycleEventOnChain({
        tokenId: object.tokenId,
        eventType: 'HEALTH_ASSESSMENT',
        eventHash: digest,
        contractAddress: object.contractAddress,
      });
      await updateConditionAssessmentTxHash(latest.id, res.txHash);
      setHistory(prev => prev.map(h => (h.id === latest.id ? { ...h, onChainTxHash: res.txHash } : h)));
      setTxState({ status: 'confirmed', message: WALLET_MESSAGES.CONFIRMED, txHash: res.txHash });
    } catch (err: any) {
      setError(err?.message || 'Could not anchor assessment on Sepolia.');
      setTxState({
        status: err?.kind === 'USER_REJECTED' ? 'rejected' : 'failed',
        message: err?.kind === 'USER_REJECTED' ? WALLET_MESSAGES.REJECTED : (err?.message || 'On-chain anchor failed.'),
      });
    } finally {
      setAnchoring(false);
    }
  };

  // Simple responsive SVG trend line
  const renderTrendChart = () => {
    if (history.length < 2) return null;
    const width = 560;
    const height = 140;
    const pad = 24;
    const stepX = (width - pad * 2) / Math.max(1, history.length - 1);
    const points = history.map((h, i) => {
      const x = pad + i * stepX;
      const y = height - pad - (h.score / 100) * (height - pad * 2);
      return { x, y, score: h.score, date: new Date(h.assessedAt).toLocaleDateString() };
    });
    const polyline = points.map(p => `${p.x},${p.y}`).join(' ');
    return (
      <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
          <TrendingUp className="w-4 h-4 text-cyan-400" />
          <span>Condition Score History ({history.length} Assessments)</span>
        </div>
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-36 overflow-visible">
          {[0, 50, 100].map(val => {
            const y = height - pad - (val / 100) * (height - pad * 2);
            return (
              <g key={val}>
                <line x1={pad} y1={y} x2={width - pad} y2={y} stroke="rgba(148,163,184,0.18)" strokeDasharray="3 3" />
                <text x={2} y={y + 4} fill="#94a3b8" fontSize="10">{val}</text>
              </g>
            );
          })}
          <polyline fill="none" stroke="#22d3ee" strokeWidth="2.5" points={polyline} />
          {points.map((p, i) => (
            <g key={i}>
              <circle cx={p.x} cy={p.y} r="4.5" fill="#ec4899" stroke="#fff" strokeWidth="1.5" />
              <text x={p.x} y={p.y - 9} textAnchor="middle" fill="#fff" fontSize="10" fontWeight="bold">
                {p.score}
              </text>
              <text x={p.x} y={height - 4} textAnchor="middle" fill="#94a3b8" fontSize="9">
                {p.date}
              </text>
            </g>
          ))}
        </svg>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="p-5 rounded-2xl bg-[#180622]/90 border border-pink-500/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-pink-400" />
            <h2 className="text-lg font-extrabold text-white">Object Condition &amp; Health Score</h2>
          </div>
          <p className="text-xs text-slate-300 mt-0.5">
            Scored 0–100 (85–100 Excellent · 70–84 Good · 50–69 Moderate · 30–49 Needs Attention · 0–29 Critical) using live passport records.
          </p>
        </div>

        {/* Mode Toggle */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setMode('AI')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer ${
              mode === 'AI' ? 'bg-pink-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Analysis (Gemini)</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('RULE_BASED')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer ${
              mode === 'RULE_BASED' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Rule-Based Estimate</span>
          </button>
        </div>
      </div>

      {!geminiAvailable && mode === 'AI' && (
        <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/50 text-xs text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            <code className="font-mono">GEMINI_API_KEY</code> is not configured on the server. AI Analysis will return an honest unavailable notice — switch to <strong>Rule-Based Estimate</strong> for a transparent deterministic score (NOT AI image analysis).
          </span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-950/50 border border-rose-500/60 text-xs text-rose-200 flex items-start gap-2">
          <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Assessment Input Form */}
      <div className="p-5 rounded-2xl bg-[#120419] border border-pink-500/25 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">Usage Frequency</label>
            <select
              value={usageFrequency}
              onChange={e => setUsageFrequency(e.target.value as ConditionAssessment['usageFrequency'])}
              className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
            >
              <option value="LIGHT">Light / Occasional</option>
              <option value="MODERATE">Moderate / Weekly</option>
              <option value="HEAVY">Heavy / Daily</option>
              <option value="PROFESSIONAL_DAILY">Professional Daily Use</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">Physical Indicator</label>
            <select
              value={physicalIndicator}
              onChange={e => setPhysicalIndicator(e.target.value as ConditionAssessment['physicalIndicator'])}
              className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
            >
              <option value="PRISTINE">Pristine / Like New</option>
              <option value="MINOR_WEAR">Minor Wear / Light Scuffs</option>
              <option value="VISIBLE_DAMAGE">Visible Damage / Dents</option>
              <option value="SEVERE_WEAR">Severe Wear / Faults</option>
            </select>
          </div>
          <div className="text-[11px] font-mono bg-slate-950 border border-slate-800 rounded-lg p-2.5 flex flex-col justify-center">
            <span className="text-slate-400">Auto-Linked Passport Signals:</span>
            <span className="text-cyan-300">
              {contextCounts.verifiedRepairCount}/{contextCounts.repairCount} verified repairs · {contextCounts.maintenanceCompleted} care logs · {contextCounts.overdueMaintenance} overdue · Warranty: {contextCounts.warrantyStatus}
            </span>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-300 mb-1">Reported Defects or Notes (Optional)</label>
          <textarea
            value={reportedDefects}
            onChange={e => setReportedDefects(e.target.value)}
            rows={2}
            placeholder="Describe any scratches, battery degradation, screen marks, or recent drops..."
            className="w-full px-3 py-2 text-xs bg-slate-950 border border-slate-700 rounded-lg text-white"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg cursor-pointer">
              <ImagePlus className="w-4 h-4 text-cyan-400" />
              <span>Upload Photos ({photos.length}/3)</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={handlePhotoUpload} className="hidden" />
            </label>
            {photos.map((p, idx) => (
              <span key={idx} className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-300 flex items-center gap-1">
                <span className="truncate max-w-[100px]">{p.name}</span>
                <button
                  type="button"
                  onClick={() => setPhotos(prev => prev.filter((_, i) => i !== idx))}
                  className="text-rose-400 cursor-pointer"
                >
                  ×
                </button>
              </span>
            ))}
          </div>

          <button
            type="button"
            disabled={running}
            onClick={handleRunAssessment}
            className="px-5 py-2 text-xs font-extrabold text-white bg-gradient-to-r from-[#d94680] to-[#be2b65] hover:from-[#e0528c] hover:to-[#cb3272] rounded-xl shadow-md cursor-pointer disabled:opacity-50"
          >
            {running
              ? mode === 'AI'
                ? 'Analyzing with Gemini…'
                : 'Calculating Score…'
              : mode === 'AI'
              ? 'Run AI Health Analysis'
              : 'Calculate Rule-Based Score'}
          </button>
        </div>
      </div>

      {/* Latest Result */}
      {latest && (
        <div className="p-5 sm:p-6 rounded-2xl bg-[#180622]/90 border border-pink-500/25 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-5">
              <div className="w-24 h-24 rounded-full bg-slate-950 border-4 border-pink-500/40 flex flex-col items-center justify-center shrink-0 shadow-inner">
                <span className={`text-3xl font-black font-mono ${BAND_COLORS[latest.category]}`}>{latest.score}</span>
                <span className="text-[10px] font-mono text-slate-400">/ 100</span>
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-lg font-extrabold ${BAND_COLORS[latest.category]}`}>{latest.category}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                      latest.engine.startsWith('GEMINI')
                        ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300'
                        : latest.engine === 'DEMO_SEED'
                        ? 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                        : 'bg-cyan-950/70 border-cyan-500/50 text-cyan-300'
                    }`}
                  >
                    {latest.engineLabel}
                  </span>
                </div>
                <p className="text-xs text-slate-300 max-w-xl leading-relaxed">{latest.summary}</p>
                <div className="text-[10px] font-mono text-slate-500">
                  Confidence: {latest.confidence} · Assessed {new Date(latest.assessedAt).toLocaleString()}
                </div>
              </div>
            </div>
          </div>

          {/* Breakdown Bars */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Physical Appearance', val: latest.breakdown.physicalAppearance },
              { label: 'Wear & Age', val: latest.breakdown.wearAndAge },
              { label: 'Maintenance Care', val: latest.breakdown.maintenanceCare },
              { label: 'Defect Impact', val: latest.breakdown.defectImpact },
            ].map(item => (
              <div key={item.label} className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">{item.label}</span>
                  <span className="font-mono font-bold text-white">{item.val}</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-pink-500 to-cyan-400" style={{ width: `${item.val}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 rounded-xl bg-black/40 border border-slate-800 space-y-1.5">
              <div className="font-bold text-slate-200 uppercase text-[10px] tracking-wider">Observations</div>
              {latest.observations.map((o, i) => (
                <div key={i} className="text-slate-300 flex items-start gap-1.5">
                  <span className="text-cyan-400">•</span>
                  <span>{o}</span>
                </div>
              ))}
            </div>
            <div className="p-3.5 rounded-xl bg-black/40 border border-slate-800 space-y-1.5">
              <div className="font-bold text-slate-200 uppercase text-[10px] tracking-wider">Recommendations</div>
              {latest.recommendations.map((r, i) => (
                <div key={i} className="text-emerald-200 flex items-start gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{r}</span>
                </div>
              ))}
              {onJumpToTab && (
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => onJumpToTab('maintenance')}
                    className="text-[10px] font-bold px-2.5 py-1 rounded bg-slate-800 text-cyan-300 hover:bg-slate-700 cursor-pointer"
                  >
                    Open Maintenance &amp; Warranty →
                  </button>
                  <button
                    type="button"
                    onClick={() => onJumpToTab('repairs')}
                    className="text-[10px] font-bold px-2.5 py-1 rounded bg-slate-800 text-emerald-300 hover:bg-slate-700 cursor-pointer"
                  >
                    Open Repair &amp; Authenticity →
                  </button>
                </div>
              )}
            </div>
          </div>

          {latest.missingInfo.length > 0 && (
            <div className="text-[11px] text-amber-300/90 bg-amber-950/30 border border-amber-500/30 rounded-xl p-3">
              <strong>Missing Evidence:</strong> {latest.missingInfo.join(' · ')}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 border-t border-slate-800 pt-3">
            <span className="italic">{latest.disclaimer}</span>
            {latest.onChainTxHash ? (
              <a
                href={txUrl(latest.onChainTxHash)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-emerald-400 hover:underline shrink-0"
              >
                <span>Anchored on Sepolia: {truncateAddress(latest.onChainTxHash, 8, 6)}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            ) : canAnchorOnChain ? (
              <button
                type="button"
                disabled={anchoring}
                onClick={handleAnchorLatestOnChain}
                className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-cyan-500/40 text-cyan-300 font-semibold cursor-pointer disabled:opacity-50 shrink-0"
              >
                {anchoring ? 'Anchoring…' : 'Anchor Assessment On-Chain (MetaMask)'}
              </button>
            ) : null}
          </div>
        </div>
      )}

      {/* History Trend Chart */}
      {renderTrendChart()}
    </div>
  );
};
