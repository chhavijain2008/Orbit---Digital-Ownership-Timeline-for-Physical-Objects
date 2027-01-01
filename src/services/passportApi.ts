// Client for the lifecycle passport API. Owner access keys stay in this browser; signing happens on the server.
import { getWalletAuthHeaders } from './walletAuthService';
import type { PhysicalObject } from '../types/orbit';

export type Check = 'matched' | 'mismatch' | 'not_registered' | 'unverifiable';
export interface Anchor { status: 'pending' | 'confirmed' | 'failed'; txHash?: string; explorerUrl: string; timestamp?: number; error?: string; check: Check; computedHash: string; chainHash?: string }
export interface PassportRecord extends Anchor {
  id: string; type: 'invoice' | 'repair' | 'condition' | 'ownership' | 'research'; createdAt: string; source: string;
  data: Record<string, any>; files: { id?: string; name: string; sha256: string; intact: boolean }[];
}
export interface Passport {
  passportId: string; assetId: string; isOwner: boolean; product: Record<string, any>; identity: Anchor; records: PassportRecord[];
  overall: 'matched' | 'mismatch' | 'incomplete'; missingRecords: number; checkedAt: string;
  network: { name: string; chainId: number; contractAddress: string } | null;
  insights: { facts: string[]; advice: { action: string; verdict: string; why: string }[]; note: string };
  transfer: { to?: string; pending?: boolean } | null;
}

const STORE = 'orbit_passport_keys';
const readKeys = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } };
export const ownerKey = {
  get: (id: string) => readKeys()[id] || '',
  set: (id: string, key: string) => { try { localStorage.setItem(STORE, JSON.stringify({ ...readKeys(), [id]: key })); } catch { /* shown to the user instead */ } },
};

export async function api<T = any>(path: string, opts: { body?: unknown; method?: string; id?: string } = {}): Promise<T> {
  const res = await fetch(`/api/passports${path}`, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...getWalletAuthHeaders(), ...(opts.id && ownerKey.get(opts.id) ? { 'x-orbit-owner-key': ownerKey.get(opts.id) } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data as T;
}

export const findPassportId = async (assetId: string) => (await api<{ passportId: string | null }>(`/by-asset/${encodeURIComponent(assetId)}`)).passportId;

export async function createPassport(obj: PhysicalObject): Promise<string> {
  const { name, brand, model, category, serialNumber, manufactureYear, description } = obj;
  const out = await api<{ passportId: string; ownerKey: string }>('', {
    body: { assetId: obj.id, condition: obj.condition, ownerName: obj.currentOwnerName, product: { name, brand, model, category, serialNumber, manufactureYear, description } },
  });
  ownerKey.set(out.passportId, out.ownerKey);
  return out.passportId;
}

/** Mirrors a repair logged elsewhere in ORBIT into the passport, when this browser holds the owner key. */
export async function mirrorRepair(assetId: string, data: { description: string; provider?: string; components?: string[] }) {
  const id = await findPassportId(assetId);
  if (id && ownerKey.get(id)) await api(`/${id}/records`, { id, body: { type: 'repair', data } });
}

export const fileToBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  if (file.size > 5 * 1024 * 1024) return reject(new Error('Files must be 5 MB or smaller.'));
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.onerror = () => reject(new Error('Could not read the file.'));
  reader.readAsDataURL(file);
});

export async function downloadFile(id: string, fileId: string, name: string) {
  const res = await fetch(`/api/passports/${id}/files/${fileId}`, { headers: { ...getWalletAuthHeaders(), 'x-orbit-owner-key': ownerKey.get(id) } });
  if (!res.ok) throw new Error('Could not download the file.');
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}
