import React, { useEffect, useMemo, useState } from 'react';
import { useOrbit } from '../context/OrbitContext';
import { MarketplaceConnection, normalizeListingStatus } from '../types/orbit';
import { MarketplaceChatNegotiationPanel } from './MarketplaceChatNegotiationPanel';
import {
  formatShortTimestamp,
  getEffectiveOfferStatus,
  getListingStatusMeta,
  getOfferStatusMeta,
} from '../utils/marketplaceHelpers';
import {
  Check,
  Clock,
  Handshake,
  Loader2,
  MessageSquare,
  ShieldCheck,
  Store,
  Tag,
  UserCheck,
  XCircle,
} from 'lucide-react';

interface MyConnectionsViewProps {
  initialConversationId?: string | null;
  onViewPassport: (objectId: string) => void;
  onBrowseMarketplace: () => void;
}

type RoleMode = 'BUYER' | 'SELLER';
type BuyerFilter =
  | 'ALL'
  | 'REQUESTS_SENT'
  | 'ACCEPTED_CHATS'
  | 'PENDING_OFFERS'
  | 'COUNTEROFFERS_RECEIVED'
  | 'AGREED_PRICES';
type SellerFilter =
  | 'ALL'
  | 'INCOMING_REQUESTS'
  | 'ACTIVE_CHATS'
  | 'OFFERS_RECEIVED'
  | 'COUNTEROFFERS_SENT'
  | 'COMPLETED_NEGOTIATIONS';

export const MyConnectionsView: React.FC<MyConnectionsViewProps> = ({
  initialConversationId,
  onViewPassport,
  onBrowseMarketplace,
}) => {
  const {
    currentWallet,
    marketplaceListings,
    marketplaceConnections,
    marketplaceConversations,
    marketplaceOffers,
    myConnectionsAsBuyer,
    myConnectionsAsSeller,
    respondToConnectionRequest,
  } = useOrbit();

  const [roleMode, setRoleMode] = useState<RoleMode>(() => {
    if (myConnectionsAsSeller.some(c => c.status === 'PENDING')) return 'SELLER';
    return myConnectionsAsBuyer.length > 0 ? 'BUYER' : 'SELLER';
  });
  const [buyerFilter, setBuyerFilter] = useState<BuyerFilter>('ALL');
  const [sellerFilter, setSellerFilter] = useState<SellerFilter>('ALL');
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const viewerAddr = currentWallet.address.toLowerCase();

  // Deep-link to a specific conversation when opened from notification / modal
  useEffect(() => {
    if (!initialConversationId) return;
    const conv = marketplaceConversations.find(c => c.id === initialConversationId);
    if (!conv) return;
    if (conv.sellerAddress.toLowerCase() === viewerAddr) {
      setRoleMode('SELLER');
    } else if (conv.buyerAddress.toLowerCase() === viewerAddr) {
      setRoleMode('BUYER');
    }
    setSelectedConnectionId(conv.connectionId);
  }, [initialConversationId, marketplaceConversations, viewerAddr]);

  const listingMap = useMemo(
    () => new Map(marketplaceListings.map(l => [l.id, l])),
    [marketplaceListings]
  );
  const convByConnection = useMemo(
    () => new Map(marketplaceConversations.map(c => [c.connectionId, c])),
    [marketplaceConversations]
  );

  const latestOfferByConv = useMemo(() => {
    const map = new Map<string, typeof marketplaceOffers[number]>();
    for (const offer of marketplaceOffers) {
      const existing = map.get(offer.conversationId);
      if (!existing || new Date(offer.createdAt).getTime() > new Date(existing.createdAt).getTime()) {
        map.set(offer.conversationId, offer);
      }
    }
    return map;
  }, [marketplaceOffers]);

  const filteredConnections = useMemo(() => {
    const base = roleMode === 'BUYER' ? myConnectionsAsBuyer : myConnectionsAsSeller;
    return base.filter(conn => {
      const conv = convByConnection.get(conn.id);
      const listing = listingMap.get(conn.listingId);
      const listingStatus = listing ? normalizeListingStatus(listing.status) : 'AVAILABLE';
      const latestOffer = conv ? latestOfferByConv.get(conv.id) : undefined;
      const effOfferStatus = latestOffer ? getEffectiveOfferStatus(latestOffer) : null;

      if (roleMode === 'BUYER') {
        switch (buyerFilter) {
          case 'REQUESTS_SENT':
            return conn.status === 'PENDING';
          case 'ACCEPTED_CHATS':
            return conn.status === 'ACCEPTED' && Boolean(conv);
          case 'PENDING_OFFERS':
            return (
              effOfferStatus === 'PENDING' &&
              latestOffer?.proposedByRole === 'BUYER'
            );
          case 'COUNTEROFFERS_RECEIVED':
            return (
              effOfferStatus === 'PENDING' &&
              latestOffer?.proposedByRole === 'SELLER'
            );
          case 'AGREED_PRICES':
            return (
              conv?.status === 'PRICE_AGREED' ||
              listingStatus === 'PRICE_AGREED' ||
              effOfferStatus === 'ACCEPTED'
            );
          case 'ALL':
          default:
            return true;
        }
      } else {
        switch (sellerFilter) {
          case 'INCOMING_REQUESTS':
            return conn.status === 'PENDING';
          case 'ACTIVE_CHATS':
            return conn.status === 'ACCEPTED' && conv?.status !== 'CLOSED';
          case 'OFFERS_RECEIVED':
            return (
              effOfferStatus === 'PENDING' &&
              latestOffer?.proposedByRole === 'BUYER'
            );
          case 'COUNTEROFFERS_SENT':
            return (
              effOfferStatus === 'PENDING' &&
              latestOffer?.proposedByRole === 'SELLER'
            );
          case 'COMPLETED_NEGOTIATIONS':
            return (
              conv?.status === 'PRICE_AGREED' ||
              conv?.status === 'COMPLETED' ||
              listingStatus === 'PRICE_AGREED' ||
              listingStatus === 'SOLD'
            );
          case 'ALL':
          default:
            return true;
        }
      }
    });
  }, [
    roleMode,
    myConnectionsAsBuyer,
    myConnectionsAsSeller,
    buyerFilter,
    sellerFilter,
    convByConnection,
    listingMap,
    latestOfferByConv,
  ]);

  const activeConnection: MarketplaceConnection | undefined = useMemo(() => {
    if (selectedConnectionId) {
      const exact = filteredConnections.find(c => c.id === selectedConnectionId) ||
        marketplaceConnections.find(c => c.id === selectedConnectionId);
      if (exact) return exact;
    }
    return filteredConnections[0];
  }, [selectedConnectionId, filteredConnections, marketplaceConnections]);

  const activeConversation = activeConnection
    ? convByConnection.get(activeConnection.id)
    : undefined;

  const handleDecision = async (connectionId: string, decision: 'ACCEPTED' | 'DECLINED') => {
    setActionError(null);
    try {
      setBusyId(connectionId);
      const res = await respondToConnectionRequest(connectionId, decision);
      if (decision === 'ACCEPTED' && res.conversation) {
        setSelectedConnectionId(connectionId);
      }
    } catch (err: any) {
      setActionError(err.message || 'Could not update connection request.');
    } finally {
      setBusyId(null);
    }
  };

  const buyerCounts = {
    pendingReq: myConnectionsAsBuyer.filter(c => c.status === 'PENDING').length,
    agreed: myConnectionsAsBuyer.filter(c => {
      const conv = convByConnection.get(c.id);
      return conv?.status === 'PRICE_AGREED';
    }).length,
  };

  const sellerCounts = {
    incoming: myConnectionsAsSeller.filter(c => c.status === 'PENDING').length,
    active: myConnectionsAsSeller.filter(c => c.status === 'ACCEPTED').length,
  };

  return (
    <div className="space-y-5">
      {/* Top Role Toggle: As a Buyer vs As a Seller */}
      <div className="rounded-2xl border border-pink-500/20 bg-[#14051c]/95 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setRoleMode('BUYER');
              setSelectedConnectionId(null);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-2 ${
              roleMode === 'BUYER'
                ? 'bg-gradient-to-r from-cyan-500 to-blue-500 text-slate-950 shadow-lg shadow-cyan-950/40'
                : 'bg-slate-900/70 border border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>As a Buyer</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-black/25">
              {myConnectionsAsBuyer.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRoleMode('SELLER');
              setSelectedConnectionId(null);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-2 ${
              roleMode === 'SELLER'
                ? 'bg-gradient-to-r from-pink-500 to-[#be2b65] text-white shadow-lg shadow-pink-950/40'
                : 'bg-slate-900/70 border border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Store className="w-3.5 h-3.5" />
            <span>As a Seller</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-black/30">
              {myConnectionsAsSeller.length}
            </span>
            {sellerCounts.incoming > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-amber-400 text-slate-950 font-bold">
                {sellerCounts.incoming} new
              </span>
            )}
          </button>
        </div>

        {/* Category Filters */}
        <div className="flex flex-wrap items-center gap-1.5">
          {roleMode === 'BUYER'
            ? (
                [
                  { id: 'ALL', label: `Products Interested In (${myConnectionsAsBuyer.length})` },
                  { id: 'REQUESTS_SENT', label: `Requests Sent (${buyerCounts.pendingReq})` },
                  { id: 'ACCEPTED_CHATS', label: 'Accepted Chats' },
                  { id: 'PENDING_OFFERS', label: 'Pending Offers' },
                  { id: 'COUNTEROFFERS_RECEIVED', label: 'Counteroffers Received' },
                  { id: 'AGREED_PRICES', label: `Agreed Prices (${buyerCounts.agreed})` },
                ] as const
              ).map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setBuyerFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition cursor-pointer ${
                    buyerFilter === f.id
                      ? 'bg-cyan-950/70 border-cyan-400/50 text-cyan-200'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))
            : (
                [
                  { id: 'ALL', label: `Interested Buyers (${myConnectionsAsSeller.length})` },
                  { id: 'INCOMING_REQUESTS', label: `Incoming Requests (${sellerCounts.incoming})` },
                  { id: 'ACTIVE_CHATS', label: `Active Conversations (${sellerCounts.active})` },
                  { id: 'OFFERS_RECEIVED', label: 'Offers Received' },
                  { id: 'COUNTEROFFERS_SENT', label: 'Counteroffers Sent' },
                  { id: 'COMPLETED_NEGOTIATIONS', label: 'Completed Negotiations' },
                ] as const
              ).map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSellerFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition cursor-pointer ${
                    sellerFilter === f.id
                      ? 'bg-pink-950/70 border-pink-400/50 text-pink-200'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/50 text-xs text-rose-200">
          {actionError}
        </div>
      )}

      {/* Split Layout: Threads List + Active Chat & Negotiation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Connections & Conversations List */}
        <div className="lg:col-span-4 space-y-2.5 max-h-[82vh] overflow-y-auto pr-1">
          {filteredConnections.length === 0 ? (
            <div className="p-8 rounded-2xl border border-dashed border-slate-800 bg-[#120419]/60 text-center space-y-3">
              <Handshake className="w-8 h-8 text-pink-400/70 mx-auto" />
              <div className="text-sm font-bold text-white">No connections in this view</div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {roleMode === 'BUYER'
                  ? 'Click any listing in the Marketplace and press "Connect with Owner" to start a private conversation and negotiate price.'
                  : 'Incoming buyer connection requests and active negotiations for your listed objects appear here.'}
              </p>
              <button
                type="button"
                onClick={onBrowseMarketplace}
                className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold cursor-pointer"
              >
                Browse Marketplace
              </button>
            </div>
          ) : (
            filteredConnections.map(conn => {
              const conv = convByConnection.get(conn.id);
              const listing = listingMap.get(conn.listingId);
              const latestOffer = conv ? latestOfferByConv.get(conv.id) : undefined;
              const effOfferStatus = latestOffer ? getEffectiveOfferStatus(latestOffer) : null;
              const listingMeta = getListingStatusMeta(listing?.status || 'AVAILABLE');
              const isSelected = activeConnection?.id === conn.id;
              const unreadCount = conv
                ? roleMode === 'BUYER'
                  ? conv.unreadByBuyer || 0
                  : conv.unreadBySeller || 0
                : 0;

              return (
                <div
                  key={conn.id}
                  onClick={() => setSelectedConnectionId(conn.id)}
                  className={`p-3.5 rounded-2xl border transition cursor-pointer space-y-2 ${
                    isSelected
                      ? 'bg-[#21092e] border-pink-400/60 shadow-lg shadow-pink-950/30'
                      : 'bg-[#14051c]/90 border-pink-500/15 hover:border-pink-400/40'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <img
                      src={conn.objectImageUrl || '/images/hp_spectre_laptop_1790459278757.jpg'}
                      alt={conn.objectName}
                      className="w-12 h-12 rounded-xl object-cover border border-pink-500/25 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono font-bold text-pink-300">
                          {conn.orbitId}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {unreadCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-pink-500 text-white text-[10px] font-mono font-black">
                              {unreadCount}
                            </span>
                          )}
                          <span className="text-[10px] font-mono text-slate-500">
                            {formatShortTimestamp(conv?.lastMessageAt || conn.updatedAt)}
                          </span>
                        </div>
                      </div>
                      <div className="text-xs font-bold text-white truncate">{conn.objectName}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {roleMode === 'BUYER'
                          ? `Owner: ${conn.sellerName}`
                          : `Buyer: ${conn.buyerName}`}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${listingMeta.badgeClass}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${listingMeta.dotClass}`} />
                      {listingMeta.label}
                    </span>

                    {conn.status === 'PENDING' && (
                      <span className="px-2 py-0.5 rounded-full bg-cyan-950/70 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold">
                        Request Pending
                      </span>
                    )}
                    {conn.status === 'DECLINED' && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-950/70 border border-rose-500/40 text-rose-300 text-[10px] font-bold">
                        Declined
                      </span>
                    )}
                    {latestOffer && effOfferStatus && (
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-bold ${getOfferStatusMeta(effOfferStatus).badgeClass}`}
                      >
                        {latestOffer.amountEth} ETH · {getOfferStatusMeta(effOfferStatus).label}
                      </span>
                    )}
                  </div>

                  {conv?.lastMessageText && (
                    <p className="text-[11px] text-slate-400 truncate border-t border-white/5 pt-1.5">
                      {conv.lastMessageText}
                    </p>
                  )}

                  {roleMode === 'SELLER' && conn.status === 'PENDING' && (
                    <div
                      className="flex items-center gap-2 pt-1.5"
                      onClick={e => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={busyId === conn.id}
                        onClick={() => handleDecision(conn.id, 'ACCEPTED')}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-black cursor-pointer disabled:opacity-50"
                      >
                        {busyId === conn.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === conn.id}
                        onClick={() => handleDecision(conn.id, 'DECLINED')}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-500/40 text-rose-200 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Decline</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Right: Active Chat + Price Negotiation Panel */}
        <div className="lg:col-span-8">
          {!activeConnection ? (
            <div className="min-h-[520px] rounded-2xl border border-pink-500/20 bg-[#120419]/80 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <MessageSquare className="w-10 h-10 text-pink-400/60" />
              <h3 className="text-base font-bold text-white">Select a Connection</h3>
              <p className="text-xs text-slate-400 max-w-md">
                Choose any buyer–seller thread on the left to message in real time, review ORBIT passport status, or submit and respond to price offers.
              </p>
            </div>
          ) : activeConversation ? (
            <MarketplaceChatNegotiationPanel
              conversation={activeConversation}
              onViewPassport={onViewPassport}
            />
          ) : (
            /* Connection is still PENDING or DECLINED (no conversation created yet) */
            <div className="min-h-[520px] rounded-2xl border border-pink-500/25 bg-[#120419]/90 p-6 sm:p-8 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <img
                    src={activeConnection.objectImageUrl || '/images/hp_spectre_laptop_1790459278757.jpg'}
                    alt={activeConnection.objectName}
                    className="w-14 h-14 rounded-2xl object-cover border border-pink-500/30"
                  />
                  <div>
                    <span className="text-xs font-mono font-bold text-pink-300">
                      {activeConnection.orbitId}
                    </span>
                    <h3 className="text-lg font-black text-white">{activeConnection.objectName}</h3>
                    <p className="text-xs text-slate-400">
                      Listed at {activeConnection.listedPriceEth} ETH · Buyer: {activeConnection.buyerName} · Seller: {activeConnection.sellerName}
                    </p>
                  </div>
                </div>

                {activeConnection.introMessage && (
                  <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1">
                    <div className="text-[10px] font-mono uppercase text-slate-500">Buyer Intro Note</div>
                    <p className="text-xs text-slate-200 italic">"{activeConnection.introMessage}"</p>
                  </div>
                )}

                {activeConnection.status === 'PENDING' ? (
                  <div className="p-5 rounded-2xl bg-cyan-950/25 border border-cyan-500/30 space-y-3">
                    <div className="flex items-center gap-2 text-sm font-bold text-cyan-300">
                      <Clock className="w-4 h-4" />
                      <span>
                        {roleMode === 'SELLER'
                          ? `${activeConnection.buyerName} wants to connect with you`
                          : `Waiting for ${activeConnection.sellerName} to accept`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {roleMode === 'SELLER'
                        ? 'Accepting this request automatically creates a private buyer–seller chat and unlocks structured price offers.'
                        : 'Once the registered owner accepts your request, your private conversation thread will open automatically.'}
                    </p>

                    {roleMode === 'SELLER' && (
                      <div className="flex items-center gap-3 pt-1">
                        <button
                          type="button"
                          disabled={busyId === activeConnection.id}
                          onClick={() => handleDecision(activeConnection.id, 'ACCEPTED')}
                          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4" />
                          <span>Accept & Start Private Chat</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === activeConnection.id}
                          onClick={() => handleDecision(activeConnection.id, 'DECLINED')}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-950/60 hover:bg-rose-900 border border-rose-500/40 text-rose-200 text-xs font-bold cursor-pointer"
                        >
                          <XCircle className="w-4 h-4" />
                          <span>Decline Request</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-5 rounded-2xl bg-rose-950/25 border border-rose-500/30 text-xs text-rose-200">
                    This connection request was declined.
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-white/10 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => onViewPassport(activeConnection.objectId)}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300 hover:text-white cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Inspect Digital Passport</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
