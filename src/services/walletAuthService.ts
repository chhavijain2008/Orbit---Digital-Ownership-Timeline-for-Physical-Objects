/**
 * Client service for MetaMask signature-based authentication (SIWE-style nonce flow).
 * The issued Bearer session token is kept strictly in JS/React memory (never localStorage/sessionStorage).
 */

export interface WalletNonceResponse {
  nonce: string;
  message: string;
  expiresAt: string;
  chainId: number;
}

export interface WalletSessionInfo {
  authenticated: boolean;
  address: string;
  chainId: number;
  authenticatedAt: string;
  expiresAt: string;
}

export interface WalletVerifyResponse extends WalletSessionInfo {
  token: string;
}

let inMemorySessionToken: string | null = null;

export function getWalletSessionToken(): string | null {
  return inMemorySessionToken;
}

export function setWalletSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getWalletAuthHeaders(): Record<string, string> {
  return inMemorySessionToken ? { Authorization: `Bearer ${inMemorySessionToken}` } : {};
}

export async function requestWalletNonce(address: string, chainId: number): Promise<WalletNonceResponse> {
  const res = await fetch('/api/auth/wallet/nonce', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, chainId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not generate a wallet login nonce.');
  }
  return data as WalletNonceResponse;
}

export async function verifyWalletSignature(params: {
  address: string;
  nonce: string;
  signature: string;
}): Promise<WalletVerifyResponse> {
  const res = await fetch('/api/auth/wallet/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Wallet signature verification failed.');
  }
  inMemorySessionToken = data.token || null;
  return data as WalletVerifyResponse;
}

export async function fetchWalletSession(): Promise<WalletSessionInfo | null> {
  if (!inMemorySessionToken) return null;
  try {
    const res = await fetch('/api/auth/wallet/session', {
      method: 'GET',
      headers: getWalletAuthHeaders(),
    });
    if (!res.ok) {
      inMemorySessionToken = null;
      return null;
    }
    return (await res.json()) as WalletSessionInfo;
  } catch {
    return null;
  }
}

export async function logoutWalletSession(): Promise<void> {
  const token = inMemorySessionToken;
  inMemorySessionToken = null;
  if (!token) return;
  try {
    await fetch('/api/auth/wallet/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Best-effort server revocation; memory token already cleared
  }
}
