import React from 'react';
import { ethers } from 'ethers';
import { useOrbit } from '../context/OrbitContext';
import { WALLET_MESSAGES } from '../blockchain/wallet';
import { MetaMaskLogo } from './MetaMaskLogo';

interface WalletRequiredNoticeProps {
  /** 'chain' (default): shown only when passport contract is configured and wallet isn't ready.
   *  'wallet': always shown when wallet isn't connected on Sepolia.
   *  'auth': shown when wallet ownership signature has not been verified yet. */
  mode?: 'chain' | 'wallet' | 'auth';
  label?: string;
}

/** Inline actionable MetaMask prompt with Connect Wallet, Switch to Sepolia, and Verify Ownership buttons. */
export const WalletRequiredNotice: React.FC<WalletRequiredNoticeProps> = ({
  mode = 'chain',
  label,
}) => {
  const {
    contractAddress,
    walletStatus,
    isMetaMaskInjected,
    networkName,
    chainId,
    walletAuth,
    isAuthenticatingWallet,
    connectInjectedWallet,
    switchWalletToSepolia,
    verifyWalletOwnershipWithSignature,
  } = useOrbit();

  const needsChain = Boolean(contractAddress && ethers.isAddress(contractAddress));

  if (mode === 'chain' && (!needsChain || walletStatus === 'connected')) return null;
  if (mode === 'wallet' && walletStatus === 'connected') return null;
  if (mode === 'auth' && walletStatus === 'connected' && walletAuth?.authenticated) return null;

  const showWrongNet = walletStatus === 'wrong_network';
  const showVerifyAuth = mode === 'auth' && walletStatus === 'connected' && !walletAuth?.authenticated;

  const message = !isMetaMaskInjected
    ? 'MetaMask was not detected. Install the MetaMask extension from metamask.io, then reload ORBIT.'
    : showWrongNet
      ? `MetaMask is on ${networkName} (chain ${chainId ?? '?'}). ${WALLET_MESSAGES.SWITCH_SEPOLIA}`
      : showVerifyAuth
        ? label || 'Sign a free EIP-191 message in MetaMask to verify wallet ownership (no gas required).'
        : label || WALLET_MESSAGES.CONNECT_REQUIRED;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30"
    >
      <MetaMaskLogo className="w-4 h-4 shrink-0" />
      <span className="leading-relaxed flex-1 min-w-[200px]">{message}</span>
      {!isMetaMaskInjected ? (
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('orbit:open-wallet'))}
          className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/40 font-bold text-amber-100 hover:bg-amber-500/30 cursor-pointer"
        >
          Details
        </button>
      ) : showWrongNet ? (
        <button
          type="button"
          onClick={() => { void switchWalletToSepolia(); }}
          className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold hover:bg-amber-400 cursor-pointer"
        >
          Switch to Sepolia
        </button>
      ) : showVerifyAuth ? (
        <button
          type="button"
          disabled={isAuthenticatingWallet}
          onClick={() => { void verifyWalletOwnershipWithSignature(); }}
          className="shrink-0 px-2.5 py-1 rounded-lg bg-cyan-500 text-slate-950 font-bold hover:bg-cyan-400 disabled:opacity-50 cursor-pointer"
        >
          {isAuthenticatingWallet ? 'Signing…' : 'Verify Ownership'}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => { void connectInjectedWallet().catch(() => {}); }}
          className="shrink-0 px-2.5 py-1 rounded-lg bg-orange-500 text-slate-950 font-bold hover:bg-orange-400 cursor-pointer"
        >
          Connect Wallet
        </button>
      )}
    </div>
  );
};
