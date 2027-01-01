import { ethers } from 'ethers';
import { getEthereum, SEPOLIA_CHAIN_ID } from './wallet';

export interface WatchNftParams {
  contractAddress: string;
  tokenId: string | number;
  image?: string;
}

export interface WatchNftResult {
  added: boolean;
  reason?: 'UNSUPPORTED' | 'NOT_DETECTED' | 'WRONG_NETWORK' | 'USER_REJECTED' | 'INVALID_PARAMS' | 'WALLET_ERROR';
  message: string;
}

/**
 * Calls MetaMask's EIP-747 `wallet_watchAsset` RPC to add an ERC-721 passport NFT to the user's wallet.
 * Never claims success unless the wallet explicitly resolves `true`.
 */
export async function addNftToMetaMask(params: WatchNftParams): Promise<WatchNftResult> {
  if (!ethers.isAddress(params.contractAddress)) {
    return {
      added: false,
      reason: 'INVALID_PARAMS',
      message: 'Contract address is missing or invalid. Deploy ORBITPassport on Sepolia before importing.',
    };
  }

  const tokenIdStr = String(params.tokenId).trim();
  if (!/^\d+$/.test(tokenIdStr)) {
    return {
      added: false,
      reason: 'INVALID_PARAMS',
      message: 'Token ID must be a valid non-negative integer.',
    };
  }

  const eth = getEthereum();
  if (!eth) {
    return {
      added: false,
      reason: 'NOT_DETECTED',
      message: 'MetaMask was not detected in this browser. Install MetaMask or use manual import below.',
    };
  }

  try {
    const chainHex = await eth.request({ method: 'eth_chainId' });
    const currentChainId = parseInt(chainHex, 16);
    if (currentChainId !== SEPOLIA_CHAIN_ID) {
      return {
        added: false,
        reason: 'WRONG_NETWORK',
        message: `MetaMask is currently on chain ${currentChainId}. Switch MetaMask to Ethereum Sepolia (${SEPOLIA_CHAIN_ID}) before adding this NFT.`,
      };
    }
  } catch {
    // Proceed to attempt wallet_watchAsset and let MetaMask handle if readable chain fails
  }

  try {
    const wasAdded = await eth.request({
      method: 'wallet_watchAsset',
      params: {
        type: 'ERC721',
        options: {
          address: ethers.getAddress(params.contractAddress),
          tokenId: tokenIdStr,
          ...(params.image && /^https?:\/\//i.test(params.image) ? { image: params.image } : {}),
        },
      } as any,
    });

    if (wasAdded === true) {
      return {
        added: true,
        message: `MetaMask confirmed ERC-721 Token #${tokenIdStr} was added to your wallet NFTs.`,
      };
    }

    return {
      added: false,
      reason: 'USER_REJECTED',
      message: 'MetaMask did not confirm adding this NFT. You can retry or import it manually below.',
    };
  } catch (err: any) {
    const code = err?.code;
    const raw = String(err?.message || err || '');

    if (code === 4001 || /rejected|denied/i.test(raw)) {
      return {
        added: false,
        reason: 'USER_REJECTED',
        message: 'Import cancelled in MetaMask.',
      };
    }
    if (code === -32601 || code === -32602 || /unsupported|not supported|ERC721/i.test(raw)) {
      return {
        added: false,
        reason: 'UNSUPPORTED',
        message:
          'This wallet version does not support automatic ERC-721 import via wallet_watchAsset. Use the manual import details below in MetaMask Mobile or Extension.',
      };
    }
    return {
      added: false,
      reason: 'WALLET_ERROR',
      message: `MetaMask returned an error: ${raw || 'Unable to add NFT asset.'}`,
    };
  }
}

export function getNftMetadataUrl(assetId: string): string {
  const base = ((import.meta as any).env?.VITE_NFT_METADATA_BASE_URL || '').trim().replace(/\/+$/, '');
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const target = base || `${origin}/api/nft-metadata`;
  return `${target}/${encodeURIComponent(assetId)}`;
}
