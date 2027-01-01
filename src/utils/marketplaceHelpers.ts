import {
  MarketplaceListingStatus,
  MarketplaceOffer,
  OfferStatus,
  normalizeListingStatus,
} from '../types/orbit';

export interface StatusMeta {
  label: string;
  badgeClass: string;
  dotClass: string;
}

export function getListingStatusMeta(rawStatus: string): StatusMeta {
  const status: MarketplaceListingStatus = normalizeListingStatus(rawStatus as any);
  switch (status) {
    case 'AVAILABLE':
      return {
        label: 'Available',
        badgeClass: 'bg-emerald-950/70 border-emerald-500/40 text-emerald-300',
        dotClass: 'bg-emerald-400',
      };
    case 'CONNECTION_REQUESTED':
      return {
        label: 'Connection Requested',
        badgeClass: 'bg-cyan-950/70 border-cyan-500/40 text-cyan-300',
        dotClass: 'bg-cyan-400',
      };
    case 'NEGOTIATING':
      return {
        label: 'Negotiating',
        badgeClass: 'bg-amber-950/70 border-amber-500/40 text-amber-300',
        dotClass: 'bg-amber-400',
      };
    case 'PRICE_AGREED':
      return {
        label: 'Price Agreed',
        badgeClass: 'bg-fuchsia-950/70 border-fuchsia-500/50 text-fuchsia-200',
        dotClass: 'bg-fuchsia-400',
      };
    case 'SOLD':
      return {
        label: 'Sold',
        badgeClass: 'bg-slate-900 border-slate-600/60 text-slate-300',
        dotClass: 'bg-slate-400',
      };
    case 'WITHDRAWN':
    default:
      return {
        label: 'Withdrawn',
        badgeClass: 'bg-rose-950/60 border-rose-500/40 text-rose-300',
        dotClass: 'bg-rose-400',
      };
  }
}

export function getEffectiveOfferStatus(offer: MarketplaceOffer): OfferStatus {
  if (
    (offer.status === 'PENDING' || offer.status === 'COUNTEROFFER_RECEIVED') &&
    offer.expiresAt &&
    new Date(offer.expiresAt).getTime() <= Date.now()
  ) {
    return 'EXPIRED';
  }
  return offer.status;
}

export function getOfferStatusMeta(status: OfferStatus): StatusMeta {
  switch (status) {
    case 'PENDING':
      return {
        label: 'Pending',
        badgeClass: 'bg-amber-950/70 border-amber-500/40 text-amber-300',
        dotClass: 'bg-amber-400',
      };
    case 'ACCEPTED':
      return {
        label: 'Accepted',
        badgeClass: 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300',
        dotClass: 'bg-emerald-400',
      };
    case 'REJECTED':
      return {
        label: 'Rejected',
        badgeClass: 'bg-rose-950/70 border-rose-500/40 text-rose-300',
        dotClass: 'bg-rose-400',
      };
    case 'COUNTEROFFER_RECEIVED':
      return {
        label: 'Counteroffer received',
        badgeClass: 'bg-cyan-950/70 border-cyan-500/40 text-cyan-300',
        dotClass: 'bg-cyan-400',
      };
    case 'WITHDRAWN':
      return {
        label: 'Withdrawn',
        badgeClass: 'bg-slate-900 border-slate-600/60 text-slate-400',
        dotClass: 'bg-slate-500',
      };
    case 'EXPIRED':
    default:
      return {
        label: 'Expired',
        badgeClass: 'bg-slate-900 border-slate-700 text-slate-500',
        dotClass: 'bg-slate-600',
      };
  }
}

export function formatShortTimestamp(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
