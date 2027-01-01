import React, { useEffect, useRef, useState } from 'react';
import { useOrbit } from '../context/OrbitContext';
import { MarketplaceNotification, LifecycleReminder } from '../types/orbit';
import { MetaMaskLogo } from './MetaMaskLogo';
import { MarketplaceNotificationsPanel } from './MarketplaceNotificationsPanel';
import { addressUrl, shortenAddress } from '../blockchain/wallet';
import { ShieldCheck, ShieldAlert, ChevronDown, Plus, QrCode, User, Store, Sparkles, Bell, CalendarClock, Copy, Check, ExternalLink, LogOut, RefreshCw, KeyRound, Settings } from 'lucide-react';

interface NavbarProps {
  currentTab: 'landing' | 'dashboard' | 'intelligence' | 'passport' | 'explorer' | 'marketplace' | 'verify' | 'protection';
  onNavigate: (tab: 'landing' | 'dashboard' | 'intelligence' | 'passport' | 'explorer' | 'marketplace' | 'verify' | 'protection', objectId?: string) => void;
  onOpenRegister: () => void;
  onOpenScanner: () => void;
  onOpenPersonaModal: () => void;
  onOpenUserDashboard: () => void;
  onNavigateMarketplaceNotification?: (notif: MarketplaceNotification) => void;
  lifecycleReminders?: LifecycleReminder[];
  onOpenReminderObject?: (objectId: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onNavigate,
  onOpenRegister,
  onOpenScanner,
  onOpenPersonaModal,
  onOpenUserDashboard,
  onNavigateMarketplaceNotification,
  lifecycleReminders = [],
  onOpenReminderObject,
}) => {
  const {
    currentWallet,
    faucetAirdrop,
    isAuthenticated,
    activeCredentials,
    walletStatus,
    chainId,
    networkName,
    walletAuth,
    isAuthenticatingWallet,
    verifyWalletOwnershipWithSignature,
    connectInjectedWallet,
    disconnectWallet,
    switchWalletToSepolia,
    unreadNotificationCount,
    unreadConnectionsCount,
  } = useOrbit();
  const [notifOpen, setNotifOpen] = useState(false);
  const [walletMenuOpen, setWalletMenuOpen] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const bellRef = useRef<HTMLDivElement | null>(null);
  const walletMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (walletMenuRef.current && !walletMenuRef.current.contains(e.target as Node)) {
        setWalletMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const walletLive = walletStatus === 'connected';
  const walletWrongNet = walletStatus === 'wrong_network';
  const walletConnectedAny = walletLive || walletWrongNet;
  const walletOwnershipVerified = Boolean(
    walletAuth?.authenticated &&
      walletAuth.address.toLowerCase() === currentWallet.address.toLowerCase()
  );

  const handleCopyAddress = () => {
    navigator.clipboard.writeText(currentWallet.address);
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1800);
  };

  return (
    <header className="sticky top-3 z-40 w-full px-3 sm:px-6">
      <div className="max-w-7xl 2xl:max-w-[1440px] mx-auto h-14 flex items-center justify-between gap-2 xl:gap-4 px-3 sm:px-4 rounded-full bg-[#120417]/85 backdrop-blur-xl border border-pink-500/20 shadow-2xl shadow-pink-950/40">
        {/* Left: Emblem Brand */}
        <button
          onClick={() => onNavigate('landing')}
          className="flex shrink-0 items-center gap-2.5 text-left group transition-transform active:scale-95 cursor-pointer"
        >
          <div className="w-8 h-8 shrink-0 rounded-full bg-gradient-to-br from-amber-300 via-pink-500 to-[#be2b65] p-[1.5px] shadow-md shadow-pink-500/20">
            <div className="w-full h-full rounded-full bg-[#15041a] flex items-center justify-center">
              <span className="text-[11px] font-black text-amber-300 leading-none -mt-[1px]">▲</span>
            </div>
          </div>
          <div className="leading-none">
            <span className="text-sm font-extrabold tracking-tight text-white block group-hover:text-pink-300 transition-colors">
              ORBIT
            </span>
            <span className="text-[9px] text-pink-400 font-mono tracking-widest uppercase block mt-0.5">
              Protocol
            </span>
          </div>
        </button>

        {/* Center: Navigation Links */}
        <nav className="hidden lg:flex flex-1 min-w-0 items-center justify-center gap-0.5 xl:gap-1 text-[10px] xl:text-[10.5px] font-bold tracking-wide text-slate-300 uppercase whitespace-nowrap">
          <button
            onClick={() => onNavigate('landing')}
            className={`inline-flex h-9 shrink-0 items-center px-2 xl:px-2.5 rounded-full transition-colors cursor-pointer ${
              currentTab === 'landing'
                ? 'bg-pink-500/15 text-pink-300'
                : 'hover:bg-white/5 hover:text-pink-300'
            }`}
          >
            Overview
          </button>
          <button
            onClick={() => onNavigate('dashboard')}
            className={`inline-flex h-9 shrink-0 items-center px-2 xl:px-2.5 rounded-full transition-colors cursor-pointer ${
              currentTab === 'dashboard'
                ? 'bg-pink-500/15 text-pink-300'
                : 'hover:bg-white/5 hover:text-pink-300'
            }`}
          >
            Passports
          </button>
          <button
            onClick={() => onNavigate('intelligence')}
            className={`inline-flex h-9 shrink-0 items-center gap-1 px-2 xl:px-2.5 rounded-full transition-colors cursor-pointer ${
              currentTab === 'intelligence'
                ? 'bg-pink-500/15 text-pink-300'
                : 'text-slate-300 hover:bg-white/5 hover:text-pink-300'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0 text-pink-400" />
            <span>Intelligence</span>
          </button>
          <button
            onClick={() => onNavigate('marketplace')}
            className={`inline-flex h-9 shrink-0 items-center gap-1 px-2 xl:px-2.5 rounded-full transition-colors cursor-pointer ${
              currentTab === 'marketplace'
                ? 'bg-pink-500/15 text-pink-300'
                : 'text-slate-300 hover:bg-white/5 hover:text-pink-300'
            }`}
          >
            <Store className="w-3.5 h-3.5 shrink-0 text-pink-400" />
            <span className="xl:hidden">Market</span>
            <span className="hidden xl:inline">Marketplace</span>
            {unreadConnectionsCount > 0 && (
              <span className="ml-0.5 min-w-[16px] h-4 px-1 rounded-full bg-pink-500 text-white text-[9px] font-mono font-black inline-flex items-center justify-center leading-none">
                {unreadConnectionsCount}
              </span>
            )}
          </button>
          <button
            onClick={() => onNavigate('protection')}
            className={`inline-flex h-9 shrink-0 items-center gap-1 px-2 xl:px-2.5 rounded-full transition-colors cursor-pointer ${
              currentTab === 'protection'
                ? 'bg-amber-500/15 text-amber-300'
                : 'text-slate-300 hover:bg-white/5 hover:text-amber-300'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            <span className="xl:hidden">Protect</span>
            <span className="hidden xl:inline">Protection</span>
          </button>
          <button
            onClick={() => onNavigate('verify')}
            className={`inline-flex h-9 shrink-0 items-center gap-1 px-2 xl:px-2.5 rounded-full transition-colors cursor-pointer ${
              currentTab === 'verify'
                ? 'bg-cyan-500/15 text-cyan-300'
                : 'text-slate-300 hover:bg-white/5 hover:text-cyan-300'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
            <span>
              <span className="hidden 2xl:inline">Public </span>Verify
            </span>
          </button>
          <button
            onClick={onOpenScanner}
            className="inline-flex h-9 shrink-0 items-center gap-1 px-2 xl:px-2.5 rounded-full transition-colors text-pink-300 hover:bg-pink-500/15 hover:text-white cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5 shrink-0 text-pink-400" />
            <span>
              Scan<span className="hidden 2xl:inline"> Tag</span>
            </span>
          </button>
        </nav>

        {/* Right: Notifications Bell + User Dashboard + Register + Wallet */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* In-App Notifications Bell */}
          <div className="relative shrink-0" ref={bellRef}>
            <button
              type="button"
              onClick={() => setNotifOpen(v => !v)}
              aria-label="Marketplace notifications"
              className="relative w-9 h-9 flex items-center justify-center rounded-full bg-[#1e0726]/80 border border-pink-500/30 hover:border-pink-400/70 text-pink-200 transition cursor-pointer"
              title="Marketplace Notifications"
            >
              <Bell className="w-4 h-4 shrink-0" />
              {unreadNotificationCount + lifecycleReminders.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-pink-500 text-white text-[9px] font-mono font-black flex items-center justify-center border border-[#120417]">
                  {unreadNotificationCount + lifecycleReminders.length > 9
                    ? '9+'
                    : unreadNotificationCount + lifecycleReminders.length}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-3 w-80 sm:w-96 rounded-2xl bg-[#160520] border border-pink-500/35 shadow-2xl shadow-black/80 overflow-hidden z-50">
                {lifecycleReminders.length > 0 && (
                  <div className="p-3 border-b border-pink-500/20 bg-amber-950/20 space-y-2">
                    <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase text-amber-300">
                      <CalendarClock className="w-3.5 h-3.5" />
                      <span>Maintenance &amp; Warranty Alerts ({lifecycleReminders.length})</span>
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {lifecycleReminders.slice(0, 4).map(rem => (
                        <button
                          key={rem.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            onOpenReminderObject?.(rem.objectId);
                          }}
                          className="w-full text-left p-2 rounded-lg bg-black/40 border border-amber-500/25 hover:border-amber-400/60 cursor-pointer"
                        >
                          <div className="text-[11px] font-bold text-white truncate">
                            {rem.orbitId} · {rem.title}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">{rem.message}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <MarketplaceNotificationsPanel
                  compact
                  onSelectNotification={notif => {
                    setNotifOpen(false);
                    onNavigateMarketplaceNotification?.(notif);
                  }}
                />
              </div>
            )}
          </div>

          {/* User Account / Login Button */}
          <button
            onClick={onOpenUserDashboard}
            className={`h-9 shrink-0 flex items-center gap-2 px-2.5 xl:px-3 rounded-full border transition-all cursor-pointer shadow-sm whitespace-nowrap ${
              isAuthenticated
                ? 'bg-gradient-to-r from-pink-950/70 to-[#22072a] border-pink-500/40 text-pink-200 hover:border-pink-400'
                : 'bg-rose-950/40 border-rose-500/50 text-rose-200 hover:bg-rose-900/40'
            }`}
            title={isAuthenticated ? `${activeCredentials.name} — User Dashboard` : 'Sign In — Enter Credentials'}
          >
            <span className="w-5 h-5 shrink-0 rounded-full bg-pink-500/20 flex items-center justify-center text-pink-300">
              <User className="w-3 h-3" />
            </span>
            <span className="hidden xl:inline-flex items-center gap-1 text-[11px] font-bold text-white">
              <span className="max-w-[96px] truncate">
                {isAuthenticated ? activeCredentials.name : 'Sign In'}
              </span>
              {isAuthenticated && <ShieldCheck className="w-3 h-3 shrink-0 text-emerald-400" />}
            </span>
          </button>

          {/* Quick Register Action */}
          <button
            onClick={onOpenRegister}
            className="h-9 shrink-0 flex items-center gap-1.5 px-3.5 2xl:px-4 text-[11px] font-black tracking-wide uppercase text-white bg-gradient-to-r from-[#d94680] to-[#be2b65] hover:from-[#e0528c] hover:to-[#cb3272] rounded-full shadow-lg shadow-pink-600/30 transition-all cursor-pointer active:scale-95 border border-pink-400/30 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 shrink-0 stroke-[3]" />
            <span>Register</span>
            <span className="hidden 2xl:inline">Object</span>
          </button>

          {/* Wallet: dropdown menu when connected, or opens MetaMask / persona dialog */}
          <div className="relative shrink-0" ref={walletMenuRef}>
            <button
              onClick={() => {
                if (walletConnectedAny) {
                  setWalletMenuOpen(v => !v);
                } else {
                  onOpenPersonaModal();
                }
              }}
              aria-label={walletLive ? 'MetaMask connected' : walletWrongNet ? 'Wrong network, open wallet' : 'Connect wallet'}
              className={`h-9 flex items-center gap-1.5 px-3 rounded-full border transition-all text-left cursor-pointer group shadow-sm active:scale-95 whitespace-nowrap ${
                walletLive
                  ? 'bg-[#1e0726]/80 border-emerald-500/40 hover:border-emerald-400/70'
                  : walletWrongNet
                    ? 'bg-[#1e0726]/80 border-amber-500/50 hover:border-amber-400/70'
                    : 'bg-[#1e0726]/80 border-pink-500/30 hover:border-pink-400/60'
              }`}
              title={walletLive ? `MetaMask connected on ${networkName}` : walletWrongNet ? `Wrong network (${networkName}). Click to switch to Ethereum Sepolia` : walletStatus === 'not_detected' ? 'MetaMask not detected' : 'Connect MetaMask'}
            >
              <MetaMaskLogo className="w-4 h-4 shrink-0" />
              {walletConnectedAny ? (
                <>
                  <span className={`w-1.5 h-1.5 shrink-0 rounded-full ${walletLive ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                  <span className="text-[11px] font-semibold text-pink-100 font-mono">
                    {shortenAddress(currentWallet.address)}
                  </span>
                  <span className={`hidden 2xl:inline text-[10px] font-mono px-1.5 py-0.5 rounded ${walletLive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                    {walletLive ? 'Sepolia' : networkName}
                  </span>
                  {walletOwnershipVerified && (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                </>
              ) : (
                <span className="text-[11px] font-bold text-pink-100">
                  {walletStatus === 'connecting' ? 'Connecting…' : 'Connect'}
                </span>
              )}
              <ChevronDown className="w-3 h-3 shrink-0 text-pink-300/70 group-hover:text-pink-200 transition-colors" />
            </button>

            {walletMenuOpen && walletConnectedAny && (
              <div className="absolute right-0 mt-3 w-72 rounded-2xl bg-[#160520] border border-pink-500/35 shadow-2xl shadow-black/80 overflow-hidden z-50 p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between pb-2 border-b border-pink-500/20">
                  <div>
                    <div className="text-[10px] uppercase font-mono text-pink-300/70">Connected Wallet</div>
                    <div className="font-mono font-bold text-white flex items-center gap-1.5 mt-0.5">
                      <span>{shortenAddress(currentWallet.address, 6, 6)}</span>
                      <button
                        type="button"
                        onClick={handleCopyAddress}
                        className="p-1 text-pink-300 hover:text-white cursor-pointer"
                        title="Copy wallet address"
                      >
                        {copiedAddr ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      </button>
                      <a
                        href={addressUrl(currentWallet.address)}
                        target="_blank"
                        rel="noreferrer"
                        className="p-1 text-cyan-300 hover:text-white"
                        title="View on Sepolia Etherscan"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-mono ${walletLive ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'}`}>
                    {walletLive ? 'Sepolia' : `Chain ${chainId ?? '?'}`}
                  </span>
                </div>

                <div className="flex items-center justify-between px-2 py-1.5 rounded-xl bg-black/30 border border-white/5">
                  <span className="text-slate-400">Network</span>
                  <span className={`font-mono font-semibold ${walletLive ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {networkName}
                  </span>
                </div>

                <div className="flex items-center justify-between px-2 py-1.5 rounded-xl bg-black/30 border border-white/5">
                  <span className="text-slate-400">Ownership</span>
                  {walletOwnershipVerified ? (
                    <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5" /> Verified
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isAuthenticatingWallet}
                      onClick={() => { void verifyWalletOwnershipWithSignature(); }}
                      className="inline-flex items-center gap-1 text-cyan-300 hover:text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>{isAuthenticatingWallet ? 'Signing…' : 'Verify Ownership'}</span>
                    </button>
                  )}
                </div>

                {walletWrongNet && (
                  <button
                    type="button"
                    onClick={() => {
                      void switchWalletToSepolia();
                      setWalletMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 font-bold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Switch to Ethereum Sepolia</span>
                  </button>
                )}

                {!walletLive && (
                  <button
                    type="button"
                    onClick={() => faucetAirdrop(0.5)}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[#25082f] hover:bg-pink-950/60 border border-pink-500/30 text-pink-300 font-mono text-[11px] font-bold cursor-pointer"
                  >
                    <span>+0.5 Testnet ETH</span>
                  </button>
                )}

                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setWalletMenuOpen(false);
                      onOpenPersonaModal();
                    }}
                    className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
                  >
                    <Settings className="w-3 h-3" />
                    <span>Manage</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setWalletMenuOpen(false);
                      await disconnectWallet();
                    }}
                    className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/30 text-rose-200 font-semibold cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Disconnect</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Faucet (shown inline on wide screens when not on live Sepolia) */}
          <button
            onClick={() => faucetAirdrop(0.5)}
            className={`${walletLive ? 'hidden' : 'hidden 2xl:inline-flex'} h-9 shrink-0 items-center px-2.5 text-[10px] font-mono font-bold text-pink-300 bg-[#25082f]/80 border border-pink-500/30 rounded-full hover:bg-pink-950/60 transition-colors cursor-pointer whitespace-nowrap`}
            title="Airdrop 0.5 testnet ETH"
          >
            <span>+0.5 ETH</span>
          </button>
        </div>
      </div>

      {/* Persistent wrong-network warning banner */}
      {walletWrongNet && (
        <div className="max-w-7xl 2xl:max-w-[1440px] mx-auto mt-2 px-4 py-2 rounded-xl bg-amber-950/90 border border-amber-500/50 backdrop-blur-md flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100 shadow-lg">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Connected to <strong>{networkName}</strong> (chain {chainId ?? '?'}). Switch to <strong>Ethereum Sepolia</strong> (11155111) to continue with on-chain actions.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { void switchWalletToSepolia(); }}
              className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer"
            >
              Switch to Sepolia
            </button>
            <button
              type="button"
              onClick={() => { void connectInjectedWallet().catch(() => {}); }}
              className="px-2.5 py-1 rounded-lg border border-amber-400/40 text-amber-200 hover:text-white cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      )}
    </header>
  );
};

