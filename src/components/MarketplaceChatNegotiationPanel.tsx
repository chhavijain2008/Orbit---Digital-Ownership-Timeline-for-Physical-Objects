import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useOrbit } from '../context/OrbitContext';
import { marketplaceService } from '../services/marketplaceService';
import {
  MarketplaceConversation,
  MarketplaceMessage,
  normalizeListingStatus,
} from '../types/orbit';
import {
  formatShortTimestamp,
  getEffectiveOfferStatus,
  getListingStatusMeta,
  getOfferStatusMeta,
} from '../utils/marketplaceHelpers';
import { truncateAddress } from '../utils/crypto';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Handshake,
  History,
  Loader2,
  Lock,
  Send,
  ShieldCheck,
  Tag,
  X,
  XCircle,
} from 'lucide-react';

interface MarketplaceChatNegotiationPanelProps {
  conversation: MarketplaceConversation;
  onViewPassport: (objectId: string) => void;
  onBack?: () => void;
}

export const MarketplaceChatNegotiationPanel: React.FC<MarketplaceChatNegotiationPanelProps> = ({
  conversation,
  onViewPassport,
  onBack,
}) => {
  const {
    objects,
    currentWallet,
    marketplaceListings,
    marketplaceOffers,
    sendMarketplaceMessage,
    markConversationAsRead,
    submitMarketplaceOffer,
    respondToMarketplaceOffer,
    completeAgreedMarketplaceSale,
  } = useOrbit();

  const [messages, setMessages] = useState<MarketplaceMessage[]>([]);
  const [messageText, setMessageText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Offer composer / counteroffer states
  const [offerAmount, setOfferAmount] = useState('');
  const [offerNote, setOfferNote] = useState('');
  const [showCounterForm, setShowCounterForm] = useState(false);
  const [counterAmount, setCounterAmount] = useState('');
  const [counterNote, setCounterNote] = useState('');
  const [showRejectNote, setShowRejectNote] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  const [showOfferHistory, setShowOfferHistory] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const listing = useMemo(
    () => marketplaceListings.find(l => l.id === conversation.listingId),
    [marketplaceListings, conversation.listingId]
  );
  const obj = useMemo(
    () => objects.find(o => o.id === conversation.objectId),
    [objects, conversation.objectId]
  );

  const viewerAddr = currentWallet.address.toLowerCase();
  const isBuyer = conversation.buyerAddress.toLowerCase() === viewerAddr;
  const isSeller = conversation.sellerAddress.toLowerCase() === viewerAddr;
  const isParticipant = isBuyer || isSeller;

  const normListingStatus = listing ? normalizeListingStatus(listing.status) : 'AVAILABLE';
  const isTerminalListing =
    normListingStatus === 'SOLD' ||
    normListingStatus === 'WITHDRAWN' ||
    conversation.status === 'CLOSED' ||
    conversation.status === 'COMPLETED';
  const isPriceAgreed =
    normListingStatus === 'PRICE_AGREED' || conversation.status === 'PRICE_AGREED';

  const conversationOffers = useMemo(() => {
    return marketplaceOffers
      .filter(o => o.conversationId === conversation.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [marketplaceOffers, conversation.id]);

  const activeOffer = useMemo(() => {
    return conversationOffers.find(o => {
      const eff = getEffectiveOfferStatus(o);
      return eff === 'PENDING' || eff === 'COUNTEROFFER_RECEIVED';
    });
  }, [conversationOffers]);

  const latestOffer = conversationOffers[0];
  const latestEffectiveStatus = latestOffer ? getEffectiveOfferStatus(latestOffer) : null;

  useEffect(() => {
    setErrorMsg(null);
    setStatusNotice(null);
    setShowCounterForm(false);
    setShowRejectNote(false);

    const unsubscribe = marketplaceService.subscribeMessages(conversation.id, msgs => {
      setMessages(msgs);
      const hasUnread = msgs.some(
        m => m.senderAddress.toLowerCase() !== viewerAddr && m.status !== 'READ'
      );
      if (hasUnread && isParticipant) {
        markConversationAsRead(conversation.id, msgs);
      }
    });
    return () => unsubscribe();
  }, [conversation.id, viewerAddr, isParticipant]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmed = messageText.trim();
    if (!trimmed) return;
    try {
      setSendingMsg(true);
      await sendMarketplaceMessage(conversation.id, trimmed);
      setMessageText('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not send message.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleSubmitOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusNotice(null);
    if (!offerAmount) {
      setErrorMsg('Enter an offer amount in ETH.');
      return;
    }
    try {
      setBusyAction('SUBMIT_OFFER');
      await submitMarketplaceOffer(conversation.id, offerAmount, offerNote);
      setOfferAmount('');
      setOfferNote('');
      setStatusNotice('Offer submitted to seller.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to submit offer.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOfferDecision = async (
    action: 'ACCEPT' | 'REJECT' | 'COUNTER' | 'WITHDRAW',
    e?: React.FormEvent
  ) => {
    if (e) e.preventDefault();
    if (!activeOffer) return;
    setErrorMsg(null);
    setStatusNotice(null);

    try {
      setBusyAction(action);
      await respondToMarketplaceOffer(
        activeOffer.id,
        action,
        action === 'COUNTER' ? counterAmount : undefined,
        action === 'COUNTER' ? counterNote : action === 'REJECT' ? rejectNote : undefined
      );
      setShowCounterForm(false);
      setCounterAmount('');
      setCounterNote('');
      setShowRejectNote(false);
      setRejectNote('');
      if (action === 'ACCEPT') {
        setStatusNotice(
          `Offer accepted! Listing is now in Price Agreed state (${activeOffer.amountEth} ETH). Ownership stays with seller until final transaction confirmation.`
        );
      } else if (action === 'COUNTER') {
        setStatusNotice('Counteroffer sent.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Offer response failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCompleteSale = async () => {
    if (!listing) return;
    setErrorMsg(null);
    setStatusNotice(null);
    const agreedEth =
      conversation.agreedPriceEth || listing.agreedPriceEth || listing.priceEth;
    try {
      setBusyAction('COMPLETE_SALE');
      await completeAgreedMarketplaceSale(
        listing.id,
        conversation.buyerAddress,
        conversation.buyerName,
        agreedEth
      );
      setStatusNotice(
        `Transaction confirmed & ownership transferred to ${conversation.buyerName}! Listing is now marked SOLD.`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not finalize transaction.');
    } finally {
      setBusyAction(null);
    }
  };

  const listingStatusMeta = getListingStatusMeta(listing?.status || conversation.status);
  const agreedPriceDisplay =
    conversation.agreedPriceEth || listing?.agreedPriceEth || latestOffer?.amountEth || conversation.listedPriceEth;

  const isProposerOfActive =
    activeOffer && activeOffer.proposedByAddress.toLowerCase() === viewerAddr;

  return (
    <div className="flex flex-col h-full min-h-[600px] max-h-[82vh] rounded-2xl border border-pink-500/25 bg-[#120419]/95 overflow-hidden shadow-2xl">
      {/* Header: Object + Buyer/Seller Roles + Listing Status */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-pink-500/20 bg-[#1a0724]/95 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-xl bg-slate-900/80 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
              title="Back to connections"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <img
            src={obj?.imageUrl || conversation.objectImageUrl || '/images/hp_spectre_laptop_1790459278757.jpg'}
            alt={conversation.objectName}
            className="w-11 h-11 rounded-xl object-cover border border-pink-500/30 shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-mono font-bold text-pink-300">
                {conversation.orbitId}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${listingStatusMeta.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${listingStatusMeta.dotClass}`} />
                {listingStatusMeta.label}
              </span>
            </div>
            <h3 className="text-sm font-bold text-white truncate">{conversation.objectName}</h3>
            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400 flex-wrap">
              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-950/50 border border-cyan-500/30 text-cyan-200 font-mono text-[10px]`}>
                Buyer: {conversation.buyerName}{isBuyer ? ' (You)' : ''}
              </span>
              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-pink-950/50 border border-pink-500/30 text-pink-200 font-mono text-[10px]`}>
                Seller: {conversation.sellerName}{isSeller ? ' (You)' : ''}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="text-right mr-1">
            <div className="text-[9px] font-mono uppercase text-slate-500">Listed Price</div>
            <div className="text-sm font-black font-mono text-pink-200">
              {listing?.priceEth || conversation.listedPriceEth} ETH
            </div>
          </div>
          <button
            type="button"
            onClick={() => onViewPassport(conversation.objectId)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-cyan-300 transition cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Passport</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Participant guard */}
      {!isParticipant ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
          <Lock className="w-10 h-10 text-rose-400" />
          <h4 className="text-base font-bold text-white">Private Conversation</h4>
          <p className="text-xs text-slate-400 max-w-md">
            Only the buyer ({truncateAddress(conversation.buyerAddress)}) and registered owner ({truncateAddress(conversation.sellerAddress)}) can access this private negotiation thread.
          </p>
        </div>
      ) : (
        <>
          {/* Interactive Price Negotiation Panel */}
          <div className="px-4 sm:px-5 py-3 border-b border-pink-500/15 bg-[#180722]/90 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4 text-pink-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-pink-200">
                  Structured Price Negotiation
                </span>
                {latestEffectiveStatus && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${getOfferStatusMeta(latestEffectiveStatus).badgeClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${getOfferStatusMeta(latestEffectiveStatus).dotClass}`} />
                    {getOfferStatusMeta(latestEffectiveStatus).label}
                  </span>
                )}
              </div>

              {conversationOffers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowOfferHistory(v => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-cyan-300 hover:text-white cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Offer History ({conversationOffers.length})</span>
                  {showOfferHistory ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>

            {errorMsg && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-950/50 border border-rose-500/50 text-xs text-rose-200">
                <span className="flex items-center gap-1.5"><AlertCircle className="w-3.5 h-3.5 shrink-0" />{errorMsg}</span>
                <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-300 hover:text-white"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}

            {statusNotice && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-200">
                <span className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 shrink-0" />{statusNotice}</span>
                <button type="button" onClick={() => setStatusNotice(null)} className="text-emerald-300 hover:text-white"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}

            {/* SOLD / WITHDRAWN terminal banner */}
            {isTerminalListing ? (
              <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-700 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs text-slate-300">
                  <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                  <div>
                    <strong className="text-white block">
                      {normListingStatus === 'SOLD'
                        ? `Sold & Ownership Transferred${listing?.soldToName ? ` to ${listing.soldToName}` : ''}`
                        : 'Listing Withdrawn'}
                    </strong>
                    <span className="text-[11px] text-slate-400">
                      Negotiations and new messages are locked for closed listings.
                    </span>
                  </div>
                </div>
                {normListingStatus === 'SOLD' && (
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-[11px] font-mono font-bold shrink-0">
                    SOLD · {agreedPriceDisplay} ETH
                  </span>
                )}
              </div>
            ) : isPriceAgreed ? (
              /* PRICE_AGREED banner with explicit separation from ownership transfer */
              <div className="p-3.5 rounded-xl bg-gradient-to-r from-emerald-950/50 via-[#122024] to-fuchsia-950/40 border border-emerald-500/45 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Handshake className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-black uppercase tracking-wider text-emerald-300">
                      Price Agreed: {agreedPriceDisplay} ETH
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Both parties agreed on <strong className="text-white">{agreedPriceDisplay} ETH</strong>.
                    {' '}Ownership has <strong className="text-amber-300">not transferred yet</strong> — confirm transaction below once payment & handover are finalized.
                  </p>
                </div>

                <div className="shrink-0 flex flex-wrap items-center gap-2">
                  {isSeller ? (
                    <button
                      type="button"
                      disabled={busyAction === 'COMPLETE_SALE'}
                      onClick={handleCompleteSale}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 text-xs font-black hover:brightness-110 disabled:opacity-50 cursor-pointer shadow-lg shadow-emerald-950/40"
                    >
                      {busyAction === 'COMPLETE_SALE' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BadgeCheck className="w-3.5 h-3.5" />}
                      <span>Confirm Sale & Transfer Ownership</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyAction === 'COMPLETE_SALE'}
                      onClick={handleCompleteSale}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-pink-500 to-[#be2b65] text-white text-xs font-black hover:brightness-110 disabled:opacity-50 cursor-pointer shadow-lg shadow-pink-950/40"
                    >
                      {busyAction === 'COMPLETE_SALE' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>Complete Agreed Purchase ({agreedPriceDisplay} ETH)</span>
                    </button>
                  )}
                </div>
              </div>
            ) : activeOffer ? (
              /* Active Offer / Counteroffer Card */
              <div className="p-3 rounded-xl bg-[#100417] border border-pink-500/30 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400">
                        Round #{activeOffer.roundNumber} · Proposed by{' '}
                        <strong className="text-white">
                          {activeOffer.proposedByRole === 'BUYER' ? conversation.buyerName : conversation.sellerName}
                        </strong>
                        {' '}({activeOffer.proposedByRole === 'BUYER' ? 'Buyer' : 'Seller'})
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2.5 mt-1">
                      <span className="text-xl font-black font-mono text-cyan-300">
                        {activeOffer.amountEth} ETH
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        vs {activeOffer.listedPriceEth} ETH listed
                      </span>
                    </div>
                    {activeOffer.note && (
                      <p className="text-xs text-slate-300 mt-1 italic">"{activeOffer.note}"</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isProposerOfActive ? (
                      <>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-950/50 border border-amber-500/30 text-[11px] text-amber-200">
                          <Clock className="w-3.5 h-3.5" />
                          Awaiting {isBuyer ? 'Seller' : 'Buyer'} response
                        </span>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => handleOfferDecision('WITHDRAW')}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-300 cursor-pointer disabled:opacity-50"
                        >
                          {busyAction === 'WITHDRAW' ? 'Withdrawing...' : 'Withdraw Offer'}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => handleOfferDecision('ACCEPT')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{busyAction === 'ACCEPT' ? 'Accepting...' : 'Accept Offer'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => {
                            setShowCounterForm(v => !v);
                            setShowRejectNote(false);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-cyan-950/60 hover:bg-cyan-900/70 border border-cyan-500/40 text-cyan-200 text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          Counteroffer
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyAction)}
                          onClick={() => {
                            setShowRejectNote(v => !v);
                            setShowCounterForm(false);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-950/50 hover:bg-rose-900/60 border border-rose-500/40 text-rose-200 text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {showCounterForm && !isProposerOfActive && (
                  <form
                    onSubmit={e => handleOfferDecision('COUNTER', e)}
                    className="pt-2.5 border-t border-pink-500/15 grid grid-cols-1 sm:grid-cols-[140px_1fr_auto] gap-2"
                  >
                    <input
                      type="number"
                      min="0.0001"
                      step="0.0001"
                      required
                      value={counterAmount}
                      onChange={e => setCounterAmount(e.target.value)}
                      placeholder="Counter ETH"
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-cyan-500/40 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                    />
                    <input
                      type="text"
                      value={counterNote}
                      onChange={e => setCounterNote(e.target.value)}
                      placeholder="Optional note explaining counteroffer..."
                      maxLength={400}
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                    />
                    <button
                      type="submit"
                      disabled={Boolean(busyAction)}
                      className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-black cursor-pointer disabled:opacity-50"
                    >
                      {busyAction === 'COUNTER' ? 'Sending...' : 'Send Counter'}
                    </button>
                  </form>
                )}

                {showRejectNote && !isProposerOfActive && (
                  <form
                    onSubmit={e => handleOfferDecision('REJECT', e)}
                    className="pt-2.5 border-t border-pink-500/15 flex flex-col sm:flex-row gap-2"
                  >
                    <input
                      type="text"
                      value={rejectNote}
                      onChange={e => setRejectNote(e.target.value)}
                      placeholder="Optional reason or target price guidance..."
                      maxLength={400}
                      className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-rose-500/30 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-400"
                    />
                    <button
                      type="submit"
                      disabled={Boolean(busyAction)}
                      className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                    >
                      {busyAction === 'REJECT' ? 'Rejecting...' : 'Confirm Reject'}
                    </button>
                  </form>
                )}
              </div>
            ) : (
              /* Submit / Revise Offer Form */
              <form
                onSubmit={handleSubmitOffer}
                className="p-3 rounded-xl bg-[#100417] border border-pink-500/20 grid grid-cols-1 sm:grid-cols-[150px_1fr_auto] gap-2 items-center"
              >
                <div className="relative">
                  <input
                    type="number"
                    min="0.0001"
                    step="0.0001"
                    required
                    value={offerAmount}
                    onChange={e => setOfferAmount(e.target.value)}
                    placeholder={`Offer (${listing?.priceEth || conversation.listedPriceEth} ETH)`}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-pink-500/30 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-pink-400"
                  />
                </div>
                <input
                  type="text"
                  value={offerNote}
                  onChange={e => setOfferNote(e.target.value)}
                  placeholder={
                    latestEffectiveStatus === 'REJECTED'
                      ? 'Optional note for your revised offer...'
                      : 'Optional message explaining your price offer...'
                  }
                  maxLength={400}
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-pink-400"
                />
                <button
                  type="submit"
                  disabled={busyAction === 'SUBMIT_OFFER'}
                  className="px-4 py-2 rounded-lg bg-gradient-to-r from-pink-500 to-[#be2b65] hover:brightness-110 text-white text-xs font-black cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {busyAction === 'SUBMIT_OFFER'
                    ? 'Submitting...'
                    : latestEffectiveStatus === 'REJECTED' || latestEffectiveStatus === 'WITHDRAWN'
                      ? 'Submit Revised Offer'
                      : 'Submit Offer'}
                </button>
              </form>
            )}

            {/* Offer History Drawer */}
            {showOfferHistory && conversationOffers.length > 0 && (
              <div className="max-h-40 overflow-y-auto rounded-xl bg-black/40 border border-slate-800 divide-y divide-slate-800/80">
                {conversationOffers.map(o => {
                  const eff = getEffectiveOfferStatus(o);
                  const meta = getOfferStatusMeta(eff);
                  return (
                    <div key={o.id} className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-slate-400">R{o.roundNumber}</span>
                          <span className="font-mono font-bold text-white">{o.amountEth} ETH</span>
                          <span className="text-slate-400">
                            by {o.proposedByRole === 'BUYER' ? o.buyerName : o.sellerName} ({o.proposedByRole === 'BUYER' ? 'Buyer' : 'Seller'})
                          </span>
                        </div>
                        {o.note && <div className="text-slate-500 truncate mt-0.5">"{o.note}"</div>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          {formatShortTimestamp(o.createdAt)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Real-Time Message History */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-[#0d0314]/80">
            {messages.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Loading real-time conversation history...
              </div>
            ) : (
              messages.map(msg => {
                const isMine = msg.senderAddress.toLowerCase() === viewerAddr && msg.senderRole !== 'SYSTEM';

                if (msg.kind === 'SYSTEM' || msg.kind === 'OFFER_EVENT') {
                  return (
                    <div key={msg.id} className="flex justify-center">
                      <div
                        className={`max-w-lg px-3.5 py-2 rounded-xl border text-center text-[11px] leading-relaxed ${
                          msg.kind === 'OFFER_EVENT'
                            ? 'bg-[#1b0827] border-pink-500/35 text-pink-100'
                            : 'bg-slate-900/70 border-slate-800 text-slate-300'
                        }`}
                      >
                        <div className="font-semibold">{msg.text}</div>
                        <div className="text-[9px] font-mono text-slate-500 mt-0.5">
                          {formatShortTimestamp(msg.createdAt)}
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-1.5 mb-1 px-1 text-[10px] font-mono text-slate-500">
                      <span className={msg.senderRole === 'BUYER' ? 'text-cyan-300 font-bold' : 'text-pink-300 font-bold'}>
                        {msg.senderName} ({msg.senderRole === 'BUYER' ? 'Buyer' : 'Seller'})
                      </span>
                      <span>·</span>
                      <span>{formatShortTimestamp(msg.createdAt)}</span>
                    </div>
                    <div
                      className={`max-w-[82%] sm:max-w-[72%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed border ${
                        isMine
                          ? 'bg-gradient-to-br from-[#be2b65]/85 to-[#7d1943]/85 border-pink-400/40 text-white rounded-tr-sm'
                          : 'bg-[#190826] border-slate-700/80 text-slate-100 rounded-tl-sm'
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                      {isMine && (
                        <div className="mt-1 flex items-center justify-end gap-1 text-[9px] font-mono text-pink-200/80">
                          {msg.status === 'READ' ? (
                            <>
                              <CheckCheck className="w-3 h-3 text-cyan-300" />
                              <span>Read</span>
                            </>
                          ) : (
                            <>
                              <Check className="w-3 h-3" />
                              <span>{msg.status === 'SENDING' ? 'Sending' : 'Delivered'}</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Message Composer */}
          <form
            onSubmit={handleSendText}
            className="p-3 sm:p-4 border-t border-pink-500/20 bg-[#14051d] flex items-center gap-2.5"
          >
            <input
              type="text"
              value={messageText}
              onChange={e => setMessageText(e.target.value)}
              disabled={isTerminalListing || sendingMsg}
              maxLength={950}
              placeholder={
                isTerminalListing
                  ? 'Conversation closed because listing is sold or withdrawn.'
                  : `Message ${isBuyer ? conversation.sellerName : conversation.buyerName} directly...`
              }
              className="flex-1 px-4 py-2.5 rounded-xl bg-slate-950/90 border border-slate-800 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-pink-400 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={isTerminalListing || sendingMsg || !messageText.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-pink-500 to-[#be2b65] text-white text-xs font-black hover:brightness-110 disabled:opacity-40 cursor-pointer"
            >
              {sendingMsg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </>
      )}
    </div>
  );
};
