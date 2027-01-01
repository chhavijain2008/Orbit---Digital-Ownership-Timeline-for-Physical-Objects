import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  ShieldCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useOrbit } from '../context/OrbitContext';
import { PhysicalObject } from '../types/orbit';
import { addNftToMetaMask, getNftMetadataUrl } from '../blockchain/walletVisibility';
import { passportContractService } from '../blockchain/passportContractService';
import { addressUrl, shortenAddress } from '../blockchain/wallet';
import { MetaMaskLogo } from './MetaMaskLogo';
import { WalletRequiredNotice } from './WalletRequiredNotice';
import { truncateAddress } from '../utils/crypto';

interface WalletVisibilityCardProps {
  object: PhysicalObject;
}

export const WalletVisibilityCard: React.FC<WalletVisibilityCardProps> = ({ object }) => {
  const { contractAddress, walletStatus, chainId, networkName, currentWallet, isConnected } = useOrbit();
  const resolvedContract = object.contractAddress || contractAddress || '';
  const resolvedTokenId = object.tokenId ? String(object.tokenId) : '1';
  const metadataUrl = `${getNftMetadataUrl(object.id)}?name=${encodeURIComponent(object.name)}&brand=${encodeURIComponent(object.brand)}&category=${encodeURIComponent(object.category)}&condition=${encodeURIComponent(object.condition)}&orbitId=${encodeURIComponent(object.orbitId)}&image=${encodeURIComponent(object.imageUrl)}`;

  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState<{ added: boolean; message: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [ownership, setOwnership] = useState<{
    checked: boolean;
    verified: boolean;
    onChainOwner?: string;
    matches: boolean;
    error?: string;
  }>({ checked: false, verified: false, matches: false });

  useEffect(() => {
    let active = true;
    if (!resolvedContract || !object.tokenId || object.tokenId <= 0) {
      setOwnership({ checked: true, verified: false, matches: false });
      return;
    }
    passportContractService
      .verifyTokenOwnershipOnChain(resolvedContract, object.tokenId, isConnected ? currentWallet.address : undefined)
      .then(res => {
        if (!active) return;
        setOwnership({ checked: true, ...res });
      });
    return () => {
      active = false;
    };
  }, [resolvedContract, object.tokenId, isConnected, currentWallet.address]);

  const handleCopy = (val: string, key: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleAddToMetaMask = async () => {
    setAdding(true);
    setResult(null);
    try {
      const absoluteImage =
        object.imageUrl.startsWith('http')
          ? object.imageUrl
          : typeof window !== 'undefined'
          ? `${window.location.origin}${object.imageUrl}`
          : undefined;
      const res = await addNftToMetaMask({
        contractAddress: resolvedContract,
        tokenId: resolvedTokenId,
        image: absoluteImage,
      });
      setResult({ added: res.added, message: res.message });
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="p-5 sm:p-6 rounded-2xl bg-[#180622]/90 border border-pink-500/20 grid grid-cols-1 md:grid-cols-12 gap-6">
        {/* Preview Card */}
        <div className="md:col-span-4 space-y-3">
          <div className="rounded-2xl overflow-hidden border border-pink-500/30 bg-[#120419] shadow-lg">
            <img src={object.imageUrl} alt={object.name} className="w-full h-48 object-cover" />
            <div className="p-3 space-y-1">
              <div className="text-[10px] font-mono font-bold text-pink-400">{object.orbitId}</div>
              <div className="text-sm font-bold text-white truncate">{object.name}</div>
              <div className="text-[11px] font-mono text-slate-400">ERC-721 · Token #{resolvedTokenId}</div>
            </div>
          </div>

          <div className="text-[11px] font-mono p-2.5 rounded-xl bg-black/40 border border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Wallet Status:</span>
              <span
                className={
                  walletStatus === 'connected'
                    ? 'text-emerald-400 font-bold'
                    : walletStatus === 'wrong_network'
                    ? 'text-amber-400 font-bold'
                    : 'text-slate-400'
                }
              >
                {walletStatus === 'connected'
                  ? 'Connected (Sepolia)'
                  : walletStatus === 'wrong_network'
                  ? `Wrong (${networkName})`
                  : 'Not Connected'}
              </span>
            </div>
            {ownership.checked && ownership.verified && ownership.onChainOwner && (
              <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                <span className="text-slate-400">On-Chain Owner:</span>
                <a
                  href={addressUrl(ownership.onChainOwner)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-cyan-300 hover:underline inline-flex items-center gap-1"
                >
                  <span>{shortenAddress(ownership.onChainOwner)}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </div>
            )}
          </div>
        </div>

        {/* Controls & Manual Import */}
        <div className="md:col-span-8 space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Wallet className="w-5 h-5 text-cyan-400" />
              <h2 className="text-lg font-extrabold text-white">Wallet Visibility (Add NFT to MetaMask)</h2>
            </div>
            <p className="text-xs text-slate-300">
              Import this ORBIT ERC-721 passport directly into MetaMask using EIP-747 (<code className="text-cyan-300">wallet_watchAsset</code>).
              ORBIT verifies <code className="text-cyan-300">ownerOf(tokenId)</code> on Sepolia and only shows &ldquo;Added&rdquo; when MetaMask explicitly confirms it.
            </p>
          </div>

          <WalletRequiredNotice mode="wallet" label="Connect MetaMask on Ethereum Sepolia to verify ownership and import this NFT." />

          {ownership.checked && ownership.verified && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                !isConnected
                  ? 'bg-slate-900/60 border-slate-700 text-slate-300'
                  : ownership.matches
                    ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                    : 'bg-amber-950/40 border-amber-500/40 text-amber-200'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {!isConnected
                  ? `Verified on Sepolia: token owner is ${shortenAddress(ownership.onChainOwner)}.`
                  : ownership.matches
                    ? `Verified: your connected wallet (${shortenAddress(currentWallet.address)}) is the on-chain owner of Token #${resolvedTokenId}.`
                    : `Note: connected wallet (${shortenAddress(currentWallet.address)}) does not match on-chain owner (${shortenAddress(ownership.onChainOwner)}). MetaMask only displays NFTs owned by the active account.`}
              </span>
            </div>
          )}

          <button
            type="button"
            disabled={adding || !resolvedContract || walletStatus === 'wrong_network'}
            onClick={handleAddToMetaMask}
            className="inline-flex items-center gap-2.5 px-5 py-2.5 text-xs font-extrabold text-white bg-gradient-to-r from-[#d94680] to-[#be2b65] hover:from-[#e0528c] hover:to-[#cb3272] rounded-xl shadow-md cursor-pointer disabled:opacity-50"
          >
            <MetaMaskLogo className="w-4 h-4" />
            <span>{adding ? 'Waiting for MetaMask Confirmation…' : 'Add Passport NFT to MetaMask'}</span>
          </button>

          {!resolvedContract && (
            <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/40 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>
                No deployed <code className="font-mono">ORBITPassport</code> contract address is configured yet. Set{' '}
                <code className="font-mono">VITE_ORBIT_PASSPORT_CONTRACT_ADDRESS</code> in <code className="font-mono">.env</code>{' '}
                after deploying to Sepolia to enable live MetaMask NFT import.
              </span>
            </div>
          )}

          {result && (
            <div
              className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
                result.added
                  ? 'bg-emerald-950/50 border-emerald-500/60 text-emerald-200'
                  : 'bg-rose-950/40 border-rose-500/50 text-rose-200'
              }`}
            >
              {result.added ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <span>{result.message}</span>
            </div>
          )}

          {/* Manual Import Fallback */}
          <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Manual Import Details (MetaMask Extension / Mobile)
            </div>
            {[
              { label: 'Network', value: `Ethereum Sepolia (Chain ID: ${chainId === 11155111 ? '11155111 ✓' : '11155111'})`, key: 'net' },
              { label: 'Contract Address', value: resolvedContract || 'Not deployed yet', key: 'contract' },
              { label: 'Token ID', value: resolvedTokenId, key: 'token' },
              { label: 'Metadata URI (tokenURI)', value: metadataUrl, key: 'meta' },
            ].map(row => (
              <div key={row.key} className="flex items-center justify-between gap-2 text-xs font-mono">
                <span className="text-slate-500 shrink-0">{row.label}:</span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-slate-200 truncate max-w-[260px]" title={row.value}>
                    {row.key === 'contract' && resolvedContract
                      ? truncateAddress(row.value, 10, 6)
                      : row.value}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(row.value, row.key)}
                    className="p-1 text-slate-400 hover:text-white cursor-pointer"
                    title={`Copy ${row.label}`}
                  >
                    {copiedKey === row.key ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                  {row.key === 'meta' && (
                    <a
                      href={row.value}
                      target="_blank"
                      rel="noreferrer"
                      className="text-cyan-400 hover:text-cyan-300"
                      title="Open ERC-721 metadata JSON"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
