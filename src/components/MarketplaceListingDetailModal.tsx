import React, { useMemo, useState } from 'react';
import { useOrbit } from '../context/OrbitContext';
import {
  MarketplaceListing,
  PhysicalObject,
  normalizeListingStatus,
} from '../types/orbit';
import { getListingStatusMeta, formatShortTimestamp } from '../utils/marketplaceHelpers';
import { truncateAddress } from '../utils/crypto';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Handshake,
  Loader2,
  Lock,
  MessageSquare,
  ShieldCheck,
  Tag,
  UserCheck,
  Users,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';

interface MarketplaceListingDetailModalProps {
  listing: MarketplaceListing | null;
  object: PhysicalObject | null;
  isOpen: boolean;
  onClose: () => void;
  onViewPassport: (objectId: string) => void;
  onOpenConversation: (conversationId: string) => void;
  onOpenConnections: () => void;
}

export const MarketplaceListingDetailModal: React.FC<MarketplaceListingDetailModalProps> = ({
  listing,
  object,
  isOpen,
  onClose,
  onViewPassport,
  onOpenConversation,
  onOpenConnections,
}) => {
  const {
    currentWallet,
    personas,
    marketplaceConnections,
    marketplaceConversations,
    requestSellerConnection,
    respondToConnectionRequest,
    purchaseMarketplaceListing,
    cancelMarketplaceListing,
    switchPersona,
  } = useOrbit();

  const [introNote, setIntroNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const listingConnections = useMemo(() => {
    if (!listing) return [];
    return marketplaceConnections.filter(c => c.listingId === listing.id);
  }, [marketplaceConnections, listing]);

  if (!isOpen || !listing || !object) return null;

  const normStatus = normalizeListingStatus(listing.status);
  const statusMeta = getListingStatusMeta(listing.status);
  const viewer = currentWallet.address.toLowerCase();
  const isSeller = listing.sellerAddress.toLowerCase() === viewer;
  const isSoldOrWithdrawn = normStatus === 'SOLD' || normStatus === 'WITHDRAWN';

  const myConnection = listingConnections.find(
    c => c.buyerAddress.toLowerCase() === viewer
  );
  const myConversation = marketplaceConversations.find(
    conv =>
      conv.listingId === listing.id &&
      conv.buyerAddress.toLowerCase() === viewer
  );

  const repairEvents = (object.timeline || []).filter(
    e => e.type === 'REPAIR_RECORDED' || e.type === 'MAINTENANCE' || e.type === 'CERTIFIED_INSPECTION'
  );
  const ownershipEvents = (object.timeline || []).filter(
    e => e.type === 'MINTED' || e.type === 'OWNERSHIP_TRANSFERRED'
  );

  const canDirectPurchase =
    !isSeller &&
    !isSoldOrWithdrawn &&
    currentWallet.balanceEth >= Number(
      normStatus === 'PRICE_AGREED' &&
        listing.agreedBuyerAddress?.toLowerCase() === viewer &&
        listing.agreedPriceEth
        ? listing.agreedPriceEth
        : listing.priceEth
    );

  const handleConnect = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      setBusy('connect');
      await requestSellerConnection(listing.id, introNote);
      setIntroNote('');
      setSuccessMsg(
        `Connection request sent to ${listing.sellerName}. You will be notified as soon as the owner responds.`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not send connection request.');
    } finally {
      setBusy(null);
    }
  };

  const handleSellerDecision = async (connectionId: string, decision: 'ACCEPTED' | 'DECLINED') => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      setBusy(connectionId);
      const res = await respondToConnectionRequest(connectionId, decision);
      if (decision === 'ACCEPTED' && res.conversation) {
        onClose();
        onOpenConversation(res.conversation.id);
      } else {
        setSuccessMsg('Connection request declined.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not update connection request.');
    } finally {
      setBusy(null);
    }
  };

  const handlePurchase = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      setBusy('purchase');
      await purchaseMarketplaceListing(listing.id);
      setSuccessMsg('Purchase completed! Ownership transferred and digital passport timeline updated.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Purchase failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleWithdraw = async () => {
    setErrorMsg(null);
    try {
      setBusy('withdraw');
      await cancelMarketplaceListing(listing.id);
      setSuccessMsg('Listing withdrawn from marketplace.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not withdraw listing.');
    } finally {
      setBusy(null);
    }
  };

  const otherBuyerPersona = personas.find(
    p => p.address.toLowerCase() !== listing.sellerAddress.toLowerCase()
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-150">
      <div className="w-full max-w-4xl bg-[#180622] border border-pink-500/30 rounded-3xl shadow-2xl shadow-pink-950/60 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-pink-500/20 bg-[#120419]/95">
          <div className="flex items-center gap-3 min-w-0">
            <span className="px-2.5 py-1 rounded-lg bg-pink-950/80 border border-pink-500/30 text-pink-300 font-mono text-xs font-bold">
              {object.orbitId}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold ${statusMeta.badgeClass}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
              {statusMeta.label}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-pink-200/70 hover:text-white hover:bg-pink-950/60 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/50 text-xs text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Top Grid: Image + Core Object Details */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-3">
              <div className="relative h-64 rounded-2xl overflow-hidden border border-pink-500/25 bg-slate-950">
                <img
                  src={object.imageUrl}
                  alt={object.name}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#120419] via-transparent to-transparent" />
                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-950/85 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {object.onChainVerified ? 'On-Chain Verified Passport' : 'ORBIT Digital Passport'}
                  </span>
                </div>
              </div>

              {/* Verified Owner Platform Identity (No private contact exposed) */}
              <div className="p-3.5 rounded-2xl bg-[#120419]/90 border border-pink-500/20 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                    Registered Owner Identity
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400">
                    <UserCheck className="w-3.5 h-3.5" /> Verified Owner
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-bold text-white">{listing.sellerName}</div>
                    <div className="text-[11px] font-mono text-pink-300/80">
                      Wallet: {truncateAddress(listing.sellerAddress, 6, 4)}
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-500 text-right">
                    Private contact protected<br />by ORBIT relay
                  </div>
                </div>
              </div>
            </div>

            {/* Right: Metadata, Specs, Price, P2P Connect */}
            <div className="lg:col-span-7 space-y-4">
              <div>
                <div className="text-xs font-mono text-pink-300/80">
                  {object.brand} · {object.category} · {object.manufactureYear}
                </div>
                <h2 className="text-2xl font-black text-white mt-1">{object.name}</h2>
                <p className="text-xs sm:text-sm text-slate-300 mt-2 leading-relaxed">
                  {object.description}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800">
                  <div className="text-[10px] font-mono uppercase text-slate-500">Condition</div>
                  <div className="font-bold text-emerald-300 mt-0.5">{object.condition}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800">
                  <div className="text-[10px] font-mono uppercase text-slate-500">Model</div>
                  <div className="font-bold text-white mt-0.5 truncate">{object.model}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 col-span-2 sm:col-span-1">
                  <div className="text-[10px] font-mono uppercase text-slate-500">Serial Seal</div>
                  <div className="font-mono text-cyan-300 mt-0.5 truncate">{object.serialHash}</div>
                </div>
              </div>

              {/* Listed Price & Agreed Price Box */}
              <div className="p-4 rounded-2xl bg-[#120419]/90 border border-pink-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-mono uppercase text-slate-400">Listed Asking Price</div>
                  <div className="text-3xl font-black font-mono text-pink-200">
                    {listing.priceEth} ETH
                  </div>
                  {normStatus === 'PRICE_AGREED' && listing.agreedPriceEth && (
                    <div className="mt-1 text-xs font-mono font-bold text-emerald-300">
                      Price Agreed: {listing.agreedPriceEth} ETH
                      {listing.agreedBuyerName ? ` with ${listing.agreedBuyerName}` : ''}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewPassport(object.id);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-cyan-500/30 text-xs font-bold text-cyan-300 transition cursor-pointer shrink-0"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Open Full Digital Passport</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* P2P Connection / Seller Action Box */}
              {isSoldOrWithdrawn ? (
                <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-700 flex items-center gap-3 text-xs text-slate-300">
                  <Lock className="w-5 h-5 text-slate-400 shrink-0" />
                  <div>
                    <strong className="text-white block">
                      {normStatus === 'SOLD'
                        ? `This object has been sold${listing.soldToName ? ` to ${listing.soldToName}` : ''}`
                        : 'This listing has been withdrawn'}
                    </strong>
                    <span>New connection requests, chats, and negotiations are blocked.</span>
                  </div>
                </div>
              ) : isSeller ? (
                /* Seller Management View inside Detail Modal */
                <div className="p-4 rounded-2xl bg-pink-950/25 border border-pink-500/30 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-pink-200">
                      <Users className="w-4 h-4 text-pink-400" />
                      <span>You are the Registered Owner ({listingConnections.length} buyer inquiries)</span>
                    </div>
                    {otherBuyerPersona && (
                      <button
                        type="button"
                        onClick={() => switchPersona(otherBuyerPersona.address)}
                        className="text-[11px] font-mono text-cyan-300 hover:text-white underline cursor-pointer"
                      >
                        Switch to {otherBuyerPersona.name} to test Buyer flow
                      </button>
                    )}
                  </div>

                  {listingConnections.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      No buyers have requested a connection for this item yet. Self-connections are disabled.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-44 overflow-y-auto">
                      {listingConnections.map(conn => (
                        <div
                          key={conn.id}
                          className="p-3 rounded-xl bg-[#120419] border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-white">{conn.buyerName}</span>
                              <span className="text-[10px] font-mono text-slate-400">
                                ({truncateAddress(conn.buyerAddress, 6, 4)})
                              </span>
                            </div>
                            {conn.introMessage && (
                              <p className="text-[11px] text-slate-300 mt-0.5 truncate">
                                "{conn.introMessage}"
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {conn.status === 'PENDING' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy === conn.id}
                                  onClick={() => handleSellerDecision(conn.id, 'ACCEPTED')}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-black cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" /> Accept
                                </button>
                                <button
                                  type="button"
                                  disabled={busy === conn.id}
                                  onClick={() => handleSellerDecision(conn.id, 'DECLINED')}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-500/40 text-rose-200 text-[11px] font-bold cursor-pointer"
                                >
                                  <XCircle className="w-3.5 h-3.5" /> Decline
                                </button>
                              </>
                            )}
                            {conn.status === 'ACCEPTED' && conn.conversationId && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenConversation(conn.conversationId!);
                                }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 text-white text-[11px] font-bold cursor-pointer"
                              >
                                <MessageSquare className="w-3.5 h-3.5" /> Open Chat
                              </button>
                            )}
                            {conn.status === 'DECLINED' && (
                              <span className="text-[11px] text-rose-400 font-mono">Declined</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-pink-500/15">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenConnections();
                      }}
                      className="text-xs font-semibold text-pink-300 hover:text-white cursor-pointer"
                    >
                      Manage all inquiries in My Connections →
                    </button>
                    <button
                      type="button"
                      disabled={busy === 'withdraw'}
                      onClick={handleWithdraw}
                      className="px-3.5 py-1.5 rounded-lg bg-rose-950/50 border border-rose-700/60 text-rose-200 text-xs font-bold hover:bg-rose-900/60 cursor-pointer"
                    >
                      {busy === 'withdraw' ? 'Withdrawing...' : 'Withdraw Listing'}
                    </button>
                  </div>
                </div>
              ) : myConnection?.status === 'ACCEPTED' && myConversation ? (
                /* Buyer already connected -> open private chat */
                <div className="p-4 rounded-2xl bg-emerald-950/25 border border-emerald-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Connected with {listing.sellerName}</span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      Private chat & price negotiation channel is active for this object.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenConversation(myConversation.id);
                    }}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-pink-500 to-[#be2b65] text-white text-xs font-black hover:brightness-110 cursor-pointer shrink-0 shadow-lg shadow-pink-950/40"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Open Private Chat & Negotiate</span>
                  </button>
                </div>
              ) : myConnection?.status === 'PENDING' ? (
                /* Buyer waiting for owner acceptance */
                <div className="p-4 rounded-2xl bg-cyan-950/30 border border-cyan-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                      <Clock className="w-4 h-4" />
                      <span>Connection Request Sent ({formatShortTimestamp(myConnection.updatedAt)})</span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      Awaiting {listing.sellerName}'s acceptance. Once accepted, your private chat & offer channel opens automatically.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenConnections();
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-900 border border-cyan-500/40 text-cyan-200 text-xs font-bold hover:text-white cursor-pointer shrink-0"
                  >
                    View in My Connections
                  </button>
                </div>
              ) : (
                /* Prominent Connect with Owner CTA */
                <div className="p-4 rounded-2xl bg-[#120419] border border-pink-500/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Handshake className="w-4 h-4 text-pink-400" />
                      Connect Directly with {listing.sellerName}
                    </span>
                    {myConnection?.status === 'DECLINED' && (
                      <span className="text-[11px] font-mono text-rose-300">
                        Previous request declined — you can send a new request
                      </span>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    maxLength={450}
                    value={introNote}
                    onChange={e => setIntroNote(e.target.value)}
                    placeholder="Optional message to owner (e.g. asking about accessories, handover location, or price flexibility)..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-pink-400"
                  />
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <button
                      type="button"
                      disabled={busy === 'connect'}
                      onClick={handleConnect}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-pink-500 to-[#be2b65] hover:brightness-110 text-white text-xs font-black cursor-pointer disabled:opacity-50 shadow-lg shadow-pink-950/40"
                    >
                      {busy === 'connect' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Handshake className="w-4 h-4" />}
                      <span>{busy === 'connect' ? 'Sending Request...' : 'Connect with Owner'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!canDirectPurchase || busy === 'purchase'}
                      onClick={handlePurchase}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold disabled:opacity-40 cursor-pointer"
                    >
                      <Tag className="w-3.5 h-3.5 text-pink-400" />
                      <span>Buy Now ({listing.priceEth} ETH)</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Embedded Digital Passport Provenance & Maintenance Summary */}
          <div className="p-4 rounded-2xl bg-[#120419]/90 border border-cyan-500/20 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-cyan-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-200">
                  ORBIT Digital Passport & Provenance Preview
                </h3>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
                <span>{ownershipEvents.length} custody events</span>
                <span>·</span>
                <span>{repairEvents.length} repair/inspection logs</span>
              </div>
            </div>

            {object.timeline && object.timeline.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {object.timeline.slice(0, 4).map(evt => (
                  <div
                    key={evt.id}
                    className="p-3 rounded-xl bg-slate-950/80 border border-slate-800/80 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="text-cyan-300 font-bold flex items-center gap-1">
                        {evt.type === 'REPAIR_RECORDED' || evt.type === 'MAINTENANCE' ? (
                          <Wrench className="w-3 h-3" />
                        ) : (
                          <ShieldCheck className="w-3 h-3" />
                        )}
                        {evt.type.replace(/_/g, ' ')}
                      </span>
                      <span className="text-slate-500">{new Date(evt.timestamp).toLocaleDateString()}</span>
                    </div>
                    <div className="font-bold text-white truncate">{evt.title}</div>
                    <p className="text-[11px] text-slate-400 line-clamp-2">{evt.description}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">No lifecycle records recorded yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
