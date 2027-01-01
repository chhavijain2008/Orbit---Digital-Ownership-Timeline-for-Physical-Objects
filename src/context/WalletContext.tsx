import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  ReactNode,
} from 'react';
import {
  SEPOLIA_CHAIN_ID,
  SEPOLIA_EXPLORER,
  WALLET_MESSAGES,
  classifyError,
  connectWallet,
  getConnectedWallet,
  getNetworkName,
  getWalletBalance,
  isMetaMaskInstalled,
  onProviderDiscovered,
  orbitDebug,
  revokeWalletPermissions,
  shortenAddress,
  signPersonalMessage,
  startProviderDiscovery,
  subscribeWalletEvents,
  switchToSepolia,
  OrbitError,
  type OrbitErrorKind,
} from '../blockchain/wallet';
import {
  logoutWalletSession,
  requestWalletNonce,
  setWalletSessionToken,
  verifyWalletSignature,
} from '../services/walletAuthService';

export type WalletStatus =
  | 'not_detected'
  | 'disconnected'
  | 'connecting'
  | 'wrong_network'
  | 'connected';

export interface WalletAuthState {
  authenticated: boolean;
  address: string;
  chainId: number | null;
  authenticatedAt: string;
  expiresAt: string;
}

export interface TxFeedbackState {
  status: 'idle' | 'awaiting_wallet' | 'pending' | 'confirmed' | 'rejected' | 'failed';
  message: string;
  txHash?: string;
  explorerUrl?: string;
}

export interface WalletContextType {
  isMetaMaskInjected: boolean;
  address: string | null;
  shortAddress: string;
  chainId: number | null;
  networkName: string;
  isSepolia: boolean;
  balanceEth: string;
  isConnected: boolean;
  walletStatus: WalletStatus;
  walletError: { kind: OrbitErrorKind; message: string } | null;
  clearWalletError: () => void;
  walletAuth: WalletAuthState | null;
  isAuthenticating: boolean;
  verifyWalletOwnershipWithSignature: () => Promise<WalletAuthState | null>;
  clearWalletAuth: () => Promise<void>;
  connectInjectedWallet: () => Promise<string | null>;
  disconnectWallet: () => Promise<void>;
  switchWalletToSepolia: () => Promise<boolean>;
  refreshBalance: (addr?: string) => Promise<void>;
  txState: TxFeedbackState | null;
  setTxState: (state: TxFeedbackState | null) => void;
  clearTxState: () => void;
}

const WalletContext = createContext<WalletContextType | undefined>(undefined);

export const WalletProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isMetaMaskInjected, setIsMetaMaskInjected] = useState<boolean>(false);
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [balanceEth, setBalanceEth] = useState<string>('0');
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [walletStatus, setWalletStatus] = useState<WalletStatus>('disconnected');
  const [walletError, setWalletError] = useState<{ kind: OrbitErrorKind; message: string } | null>(null);
  const [walletAuth, setWalletAuth] = useState<WalletAuthState | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);
  const [txState, setTxState] = useState<TxFeedbackState | null>(null);

  const manuallyDisconnectedRef = useRef<boolean>(false);
  const activeAddressRef = useRef<string | null>(null);

  useEffect(() => {
    activeAddressRef.current = address;
  }, [address]);

  const isSepolia = chainId === SEPOLIA_CHAIN_ID;
  const networkName = useMemo(() => getNetworkName(chainId), [chainId]);
  const shortAddress = useMemo(() => shortenAddress(address), [address]);

  const clearWalletError = useCallback(() => setWalletError(null), []);
  const clearTxState = useCallback(() => setTxState(null), []);

  const clearWalletAuth = useCallback(async () => {
    setWalletAuth(null);
    try {
      await logoutWalletSession();
    } catch {
      setWalletSessionToken(null);
    }
  }, []);

  const refreshBalance = useCallback(async (targetAddr?: string) => {
    const addr = targetAddr || activeAddressRef.current;
    if (!addr) {
      setBalanceEth('0');
      return;
    }
    const bal = await getWalletBalance(addr);
    setBalanceEth(bal);
  }, []);

  const adoptAccount = useCallback(
    async (addr: string, chain: number) => {
      const prevAddr = activeAddressRef.current;
      if (prevAddr && prevAddr.toLowerCase() !== addr.toLowerCase()) {
        // Clear any prior signature session immediately when switching accounts
        setWalletAuth(null);
        setWalletSessionToken(null);
      }
      setAddress(addr);
      setChainId(chain);
      setIsConnected(true);
      setWalletStatus(chain === SEPOLIA_CHAIN_ID ? 'connected' : 'wrong_network');
      if (chain !== SEPOLIA_CHAIN_ID) {
        setWalletError({
          kind: 'WRONG_NETWORK',
          message: `MetaMask is on ${getNetworkName(chain)} (chain ${chain}). ${WALLET_MESSAGES.SWITCH_SEPOLIA}`,
        });
      } else {
        setWalletError(prev => (prev?.kind === 'WRONG_NETWORK' ? null : prev));
      }
      const bal = await getWalletBalance(addr);
      setBalanceEth(bal);
    },
    []
  );

  // Single centralized EIP-6963 discovery & MetaMask event listener
  useEffect(() => {
    startProviderDiscovery();
    let unsubscribeEvents: (() => void) | null = null;
    let active = true;

    const attach = () => {
      if (!active) return;
      const installed = isMetaMaskInstalled();
      setIsMetaMaskInjected(installed);
      if (!installed) {
        setWalletStatus(prev => (prev === 'connecting' ? prev : 'not_detected'));
        return;
      }
      setWalletStatus(prev => (prev === 'not_detected' ? 'disconnected' : prev));

      if (!unsubscribeEvents) {
        unsubscribeEvents = subscribeWalletEvents({
          onAccountsChanged: async accounts => {
            orbitDebug('wallet.accountsChanged', { count: accounts.length });
            if (!accounts.length) {
              setAddress(null);
              setIsConnected(false);
              setChainId(null);
              setBalanceEth('0');
              setWalletAuth(null);
              setWalletSessionToken(null);
              setWalletStatus('disconnected');
              return;
            }
            manuallyDisconnectedRef.current = false;
            const w = await getConnectedWallet();
            if (w) {
              await adoptAccount(w.address, w.chainId);
            }
          },
          onChainChanged: async id => {
            orbitDebug('wallet.chainChanged', { id });
            setChainId(id);
            setWalletStatus(prev => {
              if (prev === 'disconnected' || prev === 'not_detected') return prev;
              return id === SEPOLIA_CHAIN_ID ? 'connected' : 'wrong_network';
            });
            if (id !== SEPOLIA_CHAIN_ID) {
              setWalletError({
                kind: 'WRONG_NETWORK',
                message: `MetaMask is on ${getNetworkName(id)} (chain ${id}). ${WALLET_MESSAGES.SWITCH_SEPOLIA}`,
              });
            } else {
              setWalletError(null);
              const w = await getConnectedWallet();
              if (w) {
                await adoptAccount(w.address, w.chainId);
              }
            }
          },
          onDisconnect: () => {
            setAddress(null);
            setIsConnected(false);
            setWalletAuth(null);
            setWalletSessionToken(null);
            setWalletStatus('disconnected');
          },
        });
      }

      if (!manuallyDisconnectedRef.current) {
        getConnectedWallet().then(w => {
          if (active && w && !manuallyDisconnectedRef.current) {
            adoptAccount(w.address, w.chainId);
          }
        });
      }
    };

    attach();
    const offDiscovery = onProviderDiscovered(attach);

    return () => {
      active = false;
      offDiscovery();
      unsubscribeEvents?.();
      unsubscribeEvents = null;
    };
  }, [adoptAccount]);

  const switchWalletToSepolia = useCallback(async (): Promise<boolean> => {
    try {
      setWalletError(null);
      setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });
      await switchToSepolia();
      const w = await getConnectedWallet();
      if (!w) {
        setTxState(null);
        throw new OrbitError('WALLET_NOT_CONNECTED', WALLET_MESSAGES.CONNECT_REQUIRED);
      }
      await adoptAccount(w.address, w.chainId);
      if (w.isSepolia) {
        setTxState({ status: 'confirmed', message: 'Switched to Ethereum Sepolia.' });
      }
      return w.isSepolia;
    } catch (err) {
      const e = classifyError(err, 'Switching network');
      setWalletError({ kind: e.kind, message: e.message });
      setTxState({
        status: e.kind === 'USER_REJECTED' ? 'rejected' : 'failed',
        message: e.kind === 'USER_REJECTED' ? WALLET_MESSAGES.REJECTED : e.message,
      });
      return false;
    }
  }, [adoptAccount]);

  const connectInjectedWallet = useCallback(async (): Promise<string | null> => {
    setWalletError(null);
    manuallyDisconnectedRef.current = false;

    if (!isMetaMaskInstalled()) {
      setIsMetaMaskInjected(false);
      setWalletStatus('not_detected');
      const e = new OrbitError(
        'METAMASK_NOT_DETECTED',
        'MetaMask was not detected. Install the MetaMask extension from metamask.io, enable it for this site, and reload ORBIT.'
      );
      setWalletError({ kind: e.kind, message: e.message });
      throw e;
    }

    setIsMetaMaskInjected(true);
    setWalletStatus('connecting');
    setTxState({ status: 'awaiting_wallet', message: WALLET_MESSAGES.AWAITING_APPROVAL });

    try {
      const wallet = await connectWallet();
      await adoptAccount(wallet.address, wallet.chainId);

      if (wallet.isSepolia) {
        setTxState({ status: 'confirmed', message: WALLET_MESSAGES.CONNECTED });
      } else {
        setTxState({
          status: 'idle',
          message: WALLET_MESSAGES.SWITCH_SEPOLIA,
        });
      }
      return wallet.address;
    } catch (err) {
      const e = classifyError(err, 'MetaMask connection');
      orbitDebug('wallet.connectFailed', { kind: e.kind });
      setIsConnected(false);
      setAddress(null);
      setWalletStatus('disconnected');
      setWalletError({ kind: e.kind, message: e.message });
      setTxState({
        status: e.kind === 'USER_REJECTED' ? 'rejected' : 'failed',
        message: e.kind === 'USER_REJECTED' ? WALLET_MESSAGES.REJECTED : e.message,
      });
      throw e;
    }
  }, [adoptAccount]);

  const disconnectWallet = useCallback(async () => {
    manuallyDisconnectedRef.current = true;
    await clearWalletAuth();
    await revokeWalletPermissions();
    setAddress(null);
    setChainId(null);
    setBalanceEth('0');
    setIsConnected(false);
    setWalletError(null);
    setTxState(null);
    setWalletStatus(isMetaMaskInstalled() ? 'disconnected' : 'not_detected');
  }, [clearWalletAuth]);

  const verifyWalletOwnershipWithSignature = useCallback(async (): Promise<WalletAuthState | null> => {
    setWalletError(null);
    setIsAuthenticating(true);
    try {
      let targetAddress = activeAddressRef.current;
      let targetChainId = chainId;

      if (!targetAddress) {
        const wallet = await connectWallet();
        targetAddress = wallet.address;
        targetChainId = wallet.chainId;
        await adoptAccount(wallet.address, wallet.chainId);
      }

      setTxState({
        status: 'awaiting_wallet',
        message: 'Sign the verification message in MetaMask (no gas required).',
      });

      const nonceRes = await requestWalletNonce(targetAddress, targetChainId || SEPOLIA_CHAIN_ID);
      const { signature, signerAddress } = await signPersonalMessage(nonceRes.message, targetAddress);
      const verified = await verifyWalletSignature({
        address: signerAddress,
        nonce: nonceRes.nonce,
        signature,
      });

      const authState: WalletAuthState = {
        authenticated: true,
        address: verified.address,
        chainId: verified.chainId ?? targetChainId,
        authenticatedAt: verified.authenticatedAt,
        expiresAt: verified.expiresAt,
      };
      setWalletAuth(authState);
      setTxState({
        status: 'confirmed',
        message: `Wallet ownership verified (${shortenAddress(verified.address)}).`,
      });
      return authState;
    } catch (err) {
      const e = classifyError(err, 'Wallet ownership verification');
      setWalletError({ kind: e.kind, message: e.message });
      setTxState({
        status: e.kind === 'USER_REJECTED' ? 'rejected' : 'failed',
        message: e.kind === 'USER_REJECTED' ? WALLET_MESSAGES.REJECTED : e.message,
      });
      return null;
    } finally {
      setIsAuthenticating(false);
    }
  }, [adoptAccount, chainId]);

  const setTxStateWithExplorer = useCallback((state: TxFeedbackState | null) => {
    if (!state) {
      setTxState(null);
      return;
    }
    const explorerUrl =
      state.explorerUrl || (state.txHash && /^0x[0-9a-fA-F]{64}$/.test(state.txHash) ? `${SEPOLIA_EXPLORER}/tx/${state.txHash}` : undefined);
    setTxState({ ...state, explorerUrl });
  }, []);

  const value: WalletContextType = useMemo(
    () => ({
      isMetaMaskInjected,
      address,
      shortAddress,
      chainId,
      networkName,
      isSepolia,
      balanceEth,
      isConnected,
      walletStatus,
      walletError,
      clearWalletError,
      walletAuth,
      isAuthenticating,
      verifyWalletOwnershipWithSignature,
      clearWalletAuth,
      connectInjectedWallet,
      disconnectWallet,
      switchWalletToSepolia,
      refreshBalance,
      txState,
      setTxState: setTxStateWithExplorer,
      clearTxState,
    }),
    [
      isMetaMaskInjected,
      address,
      shortAddress,
      chainId,
      networkName,
      isSepolia,
      balanceEth,
      isConnected,
      walletStatus,
      walletError,
      clearWalletError,
      walletAuth,
      isAuthenticating,
      verifyWalletOwnershipWithSignature,
      clearWalletAuth,
      connectInjectedWallet,
      disconnectWallet,
      switchWalletToSepolia,
      refreshBalance,
      txState,
      setTxStateWithExplorer,
      clearTxState,
    ]
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
};

export const useWallet = (): WalletContextType => {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error('useWallet must be used within a WalletProvider');
  }
  return ctx;
};
