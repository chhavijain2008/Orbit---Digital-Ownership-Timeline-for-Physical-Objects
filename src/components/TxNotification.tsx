import React from 'react';
import { useOrbit } from '../context/OrbitContext';
import { SEPOLIA_EXPLORER } from '../blockchain/wallet';
import { truncateAddress } from '../utils/crypto';
import { CheckCircle2, ExternalLink, X, Loader2, AlertTriangle, XCircle } from 'lucide-react';

export const TxNotification: React.FC = () => {
  const { recentTx, clearRecentTx, txState, clearTxState } = useOrbit();

  const activeTxFeedback = txState && txState.status !== 'idle' ? txState : null;

  if (!activeTxFeedback && !recentTx) return null;

  if (activeTxFeedback) {
    const isPending = activeTxFeedback.status === 'awaiting_wallet' || activeTxFeedback.status === 'pending';
    const isConfirmed = activeTxFeedback.status === 'confirmed';
    const isRejected = activeTxFeedback.status === 'rejected';

    const borderCls = isConfirmed
      ? 'border-emerald-500/50'
      : isPending
        ? 'border-cyan-500/50'
        : isRejected
          ? 'border-amber-500/50'
          : 'border-rose-500/50';
    const iconBg = isConfirmed
      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
      : isPending
        ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
        : isRejected
          ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
          : 'bg-rose-500/20 border-rose-500/40 text-rose-300';
    const title = isConfirmed
      ? 'Confirmed'
      : activeTxFeedback.status === 'awaiting_wallet'
        ? 'Awaiting MetaMask Approval'
        : activeTxFeedback.status === 'pending'
          ? 'Transaction Pending on Sepolia'
          : isRejected
            ? 'Transaction Rejected'
            : 'Transaction Failed';

    return (
      <div className={`fixed bottom-5 right-5 z-50 max-w-md w-full p-4 bg-slate-900 border ${borderCls} rounded-2xl shadow-2xl backdrop-blur-md animate-in slide-in-from-bottom-5 duration-200`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${iconBg}`}>
              {isPending && <Loader2 className="w-4 h-4 animate-spin" />}
              {isConfirmed && <CheckCircle2 className="w-4 h-4" />}
              {isRejected && <AlertTriangle className="w-4 h-4" />}
              {activeTxFeedback.status === 'failed' && <XCircle className="w-4 h-4" />}
            </div>

            <div className="space-y-1">
              <div className="text-xs font-bold text-white">{title}</div>
              <p className="text-xs text-slate-300 leading-relaxed">{activeTxFeedback.message}</p>
              {activeTxFeedback.explorerUrl && activeTxFeedback.txHash && (
                <a
                  href={activeTxFeedback.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[10px] font-mono text-cyan-400 hover:text-cyan-300 underline pt-0.5"
                >
                  <span>TX: {truncateAddress(activeTxFeedback.txHash, 8, 6)}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          <button
            onClick={clearTxState}
            aria-label="Dismiss notification"
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  if (!recentTx) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 max-w-md w-full p-4 bg-slate-900 border border-cyan-500/50 rounded-2xl shadow-2xl backdrop-blur-md animate-in slide-in-from-bottom-5 duration-200">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400 shrink-0 mt-0.5">
            <CheckCircle2 className="w-4 h-4" />
          </div>

          <div className="space-y-1">
            <div className="text-xs font-bold text-white">
              {recentTx.kind === 'onchain' ? 'Confirmed on Ethereum Sepolia' : recentTx.kind === 'wallet' ? 'Wallet connected' : 'Local demo action (not recorded on-chain)'}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{recentTx.summary}</p>

            {recentTx.kind === 'onchain' && recentTx.hash && (
              <div className="flex items-center gap-3 text-[10px] font-mono text-cyan-400 pt-1">
                <span>Block #{recentTx.block}</span>
                <span>·</span>
                <a href={`${SEPOLIA_EXPLORER}/tx/${recentTx.hash}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline text-slate-300 hover:text-white">
                  <span>TX: {truncateAddress(recentTx.hash, 8, 6)}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
          </div>
        </div>

        <button
          onClick={clearRecentTx}
          aria-label="Dismiss notification"
          className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
