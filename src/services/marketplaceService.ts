import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  MarketplaceConnection,
  MarketplaceConversation,
  MarketplaceListing,
  MarketplaceListingStatus,
  MarketplaceMessage,
  MarketplaceNotification,
  MarketplaceOffer,
  NotificationType,
  normalizeListingStatus,
} from '../types/orbit';

const LISTINGS_COL = 'marketplaceListings';
const CONNECTIONS_COL = 'marketplaceConnections';
const CONVERSATIONS_COL = 'marketplaceConversations';
const OFFERS_COL = 'marketplaceOffers';
const NOTIFICATIONS_COL = 'marketplaceNotifications';

function sanitizeIdPart(val: string): string {
  return val.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase();
}

export function buildConnectionId(listingId: string, buyerAddress: string): string {
  return `conn-${sanitizeIdPart(listingId)}-${sanitizeIdPart(buyerAddress).slice(0, 12)}`;
}

export function buildConversationId(connectionId: string): string {
  return `conv-${sanitizeIdPart(connectionId)}`;
}

async function callServerValidation<T>(endpoint: string, payload: Record<string, unknown>): Promise<T> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Server validation failed (${response.status})`);
  }
  return data as T;
}

function stripUndefined<T extends object>(obj: T): T {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      clean[key] = value;
    }
  }
  return clean as T;
}

export const marketplaceService = {
  // Real-time subscriptions
  subscribeListings(onUpdate: (listings: MarketplaceListing[]) => void): Unsubscribe {
    return onSnapshot(
      collection(db, LISTINGS_COL),
      snap => {
        const items = snap.docs.map(d => {
          const data = d.data() as MarketplaceListing;
          return {
            ...data,
            status: normalizeListingStatus(data.status),
          };
        });
        items.sort((a, b) => new Date(b.listedAt || 0).getTime() - new Date(a.listedAt || 0).getTime());
        onUpdate(items);
      },
      err => {
        console.warn('Firestore listings subscription error:', err);
        try {
          handleFirestoreError(err, OperationType.LIST, LISTINGS_COL);
        } catch {
          // Logged with structured context; keep UI resilient
        }
      }
    );
  },

  subscribeConnections(onUpdate: (connections: MarketplaceConnection[]) => void): Unsubscribe {
    return onSnapshot(
      collection(db, CONNECTIONS_COL),
      snap => {
        const items = snap.docs.map(d => d.data() as MarketplaceConnection);
        items.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
        onUpdate(items);
      },
      err => {
        console.warn('Firestore connections subscription error:', err);
        try {
          handleFirestoreError(err, OperationType.LIST, CONNECTIONS_COL);
        } catch {
          // keep UI resilient
        }
      }
    );
  },

  subscribeConversations(onUpdate: (conversations: MarketplaceConversation[]) => void): Unsubscribe {
    return onSnapshot(
      collection(db, CONVERSATIONS_COL),
      snap => {
        const items = snap.docs.map(d => d.data() as MarketplaceConversation);
        items.sort((a, b) => new Date(b.lastMessageAt || b.updatedAt || b.createdAt).getTime() - new Date(a.lastMessageAt || a.updatedAt || a.createdAt).getTime());
        onUpdate(items);
      },
      err => {
        console.warn('Firestore conversations subscription error:', err);
        try {
          handleFirestoreError(err, OperationType.LIST, CONVERSATIONS_COL);
        } catch {
          // keep UI resilient
        }
      }
    );
  },

  subscribeMessages(conversationId: string, onUpdate: (messages: MarketplaceMessage[]) => void): Unsubscribe {
    const messagesPath = `${CONVERSATIONS_COL}/${conversationId}/messages`;
    const q = query(collection(db, CONVERSATIONS_COL, conversationId, 'messages'), orderBy('createdAt', 'asc'));
    return onSnapshot(
      q,
      snap => {
        const items = snap.docs.map(d => d.data() as MarketplaceMessage);
        onUpdate(items);
      },
      err => {
        console.warn('Firestore messages subscription error:', err);
        try {
          handleFirestoreError(err, OperationType.LIST, messagesPath);
        } catch {
          // keep UI resilient
        }
      }
    );
  },

  subscribeOffers(onUpdate: (offers: MarketplaceOffer[]) => void): Unsubscribe {
    return onSnapshot(
      collection(db, OFFERS_COL),
      snap => {
        const items = snap.docs.map(d => d.data() as MarketplaceOffer);
        items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        onUpdate(items);
      },
      err => {
        console.warn('Firestore offers subscription error:', err);
        try {
          handleFirestoreError(err, OperationType.LIST, OFFERS_COL);
        } catch {
          // keep UI resilient
        }
      }
    );
  },

  subscribeNotifications(onUpdate: (notifications: MarketplaceNotification[]) => void): Unsubscribe {
    return onSnapshot(
      collection(db, NOTIFICATIONS_COL),
      snap => {
        const items = snap.docs.map(d => d.data() as MarketplaceNotification);
        items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        onUpdate(items);
      },
      err => {
        console.warn('Firestore notifications subscription error:', err);
        try {
          handleFirestoreError(err, OperationType.LIST, NOTIFICATIONS_COL);
        } catch {
          // keep UI resilient
        }
      }
    );
  },

  // Seed starter listings into Firestore if collection is empty
  async seedInitialListingsIfEmpty(starterListings: MarketplaceListing[]): Promise<void> {
    try {
      const snap = await getDocs(collection(db, LISTINGS_COL));
      if (!snap.empty) return;
      for (const listing of starterListings) {
        const cleanListing = stripUndefined({
          ...listing,
          status: normalizeListingStatus(listing.status),
          updatedAt: listing.updatedAt || listing.listedAt,
        });
        await setDoc(doc(db, LISTINGS_COL, cleanListing.id), cleanListing);
      }
    } catch (err) {
      console.warn('Could not seed initial marketplace listings:', err);
    }
  },

  // Create listing (server-validated + persisted)
  async createListing(params: {
    listing: MarketplaceListing;
    actorAddress: string;
    ownerAddress: string;
    objectStatus: string;
  }): Promise<MarketplaceListing> {
    const validated = await callServerValidation<{
      valid: boolean;
      priceEth: string;
      status: MarketplaceListingStatus;
      timestamp: string;
    }>('/api/marketplace/validate-listing-action', {
      action: 'LIST',
      actorAddress: params.actorAddress,
      ownerAddress: params.ownerAddress,
      priceEth: params.listing.priceEth,
      objectStatus: params.objectStatus,
    });

    const record: MarketplaceListing = stripUndefined({
      ...params.listing,
      priceEth: validated.priceEth,
      status: validated.status,
      updatedAt: validated.timestamp,
    });

    try {
      await setDoc(doc(db, LISTINGS_COL, record.id), record);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `${LISTINGS_COL}/${record.id}`);
    }
    return record;
  },

  // Withdraw listing (server-validated + persisted + notifies interested buyers)
  async withdrawListing(params: {
    listing: MarketplaceListing;
    actorAddress: string;
    actorName: string;
    relatedConnections: MarketplaceConnection[];
  }): Promise<void> {
    const validated = await callServerValidation<{
      valid: boolean;
      status: MarketplaceListingStatus;
      timestamp: string;
    }>('/api/marketplace/validate-listing-action', {
      action: 'WITHDRAW',
      actorAddress: params.actorAddress,
      ownerAddress: params.listing.sellerAddress,
      listingStatus: params.listing.status,
    });

    const batch = writeBatch(db);
    batch.update(doc(db, LISTINGS_COL, params.listing.id), {
      status: validated.status,
      updatedAt: validated.timestamp,
    });

    for (const conn of params.relatedConnections) {
      if (conn.conversationId) {
        batch.update(doc(db, CONVERSATIONS_COL, conn.conversationId), {
          status: 'CLOSED',
          updatedAt: validated.timestamp,
        });
      }
      const notifId = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const notif: MarketplaceNotification = {
        id: notifId,
        recipientAddress: conn.buyerAddress,
        actorAddress: params.actorAddress,
        actorName: params.actorName,
        type: 'LISTING_STATUS_CHANGED',
        title: 'Listing Withdrawn',
        message: `${params.actorName} withdrew ${conn.objectName} (${conn.orbitId}) from the marketplace.`,
        listingId: params.listing.id,
        objectId: params.listing.objectId,
        conversationId: conn.conversationId,
        connectionId: conn.id,
        read: false,
        createdAt: validated.timestamp,
      };
      batch.set(doc(db, NOTIFICATIONS_COL, notifId), stripUndefined(notif));
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${LISTINGS_COL}/${params.listing.id}`);
    }
  },

  // Send buyer->owner connection request
  async requestConnection(params: {
    listing: MarketplaceListing;
    objectName: string;
    orbitId: string;
    objectImageUrl: string;
    buyerAddress: string;
    buyerName: string;
    buyerVerified?: boolean;
    introMessage?: string;
    existingConnection?: MarketplaceConnection;
  }): Promise<MarketplaceConnection> {
    const validated = await callServerValidation<{
      valid: boolean;
      buyerName: string;
      introMessage: string;
      timestamp: string;
    }>('/api/marketplace/validate-connection', {
      listing: params.listing,
      buyerAddress: params.buyerAddress,
      buyerName: params.buyerName,
      introMessage: params.introMessage,
    });

    const connectionId = params.existingConnection?.id || buildConnectionId(params.listing.id, params.buyerAddress);
    const notifId = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const connection: MarketplaceConnection = stripUndefined<MarketplaceConnection>({
      id: connectionId,
      listingId: params.listing.id,
      objectId: params.listing.objectId,
      orbitId: params.orbitId,
      objectName: params.objectName,
      objectImageUrl: params.objectImageUrl,
      listedPriceEth: params.listing.priceEth,
      buyerAddress: params.buyerAddress,
      buyerName: validated.buyerName,
      buyerVerified: Boolean(params.buyerVerified),
      sellerAddress: params.listing.sellerAddress,
      sellerName: params.listing.sellerName,
      sellerVerified: Boolean(params.listing.sellerVerified ?? true),
      introMessage: validated.introMessage,
      status: 'PENDING',
      createdAt: params.existingConnection?.createdAt || validated.timestamp,
      updatedAt: validated.timestamp,
    });

    const notification: MarketplaceNotification = {
      id: notifId,
      recipientAddress: params.listing.sellerAddress,
      actorAddress: params.buyerAddress,
      actorName: validated.buyerName,
      type: 'CONNECTION_REQUESTED',
      title: `New Buyer Connection Request`,
      message: `${validated.buyerName} wants to connect regarding ${params.objectName} (${params.orbitId}).`,
      listingId: params.listing.id,
      objectId: params.listing.objectId,
      connectionId,
      read: false,
      createdAt: validated.timestamp,
    };

    const batch = writeBatch(db);
    if (params.existingConnection) {
      batch.update(doc(db, CONNECTIONS_COL, connectionId), {
        status: 'PENDING',
        introMessage: validated.introMessage,
        updatedAt: validated.timestamp,
      });
    } else {
      batch.set(doc(db, CONNECTIONS_COL, connectionId), connection);
    }

    const currentListingStatus = normalizeListingStatus(params.listing.status);
    if (currentListingStatus === 'AVAILABLE') {
      batch.update(doc(db, LISTINGS_COL, params.listing.id), {
        status: 'CONNECTION_REQUESTED',
        updatedAt: validated.timestamp,
      });
    }

    batch.set(doc(db, NOTIFICATIONS_COL, notifId), stripUndefined(notification));

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${CONNECTIONS_COL}/${connectionId}`);
    }

    return connection;
  },

  // Owner accepts or declines a connection request
  async respondToConnection(params: {
    connection: MarketplaceConnection;
    listing: MarketplaceListing;
    decision: 'ACCEPTED' | 'DECLINED';
    actorAddress: string;
  }): Promise<{ conversation?: MarketplaceConversation }> {
    const validated = await callServerValidation<{
      valid: boolean;
      status: 'ACCEPTED' | 'DECLINED';
      timestamp: string;
    }>('/api/marketplace/validate-connection-response', {
      decision: params.decision,
      actorAddress: params.actorAddress,
      connection: params.connection,
      listingStatus: params.listing.status,
    });

    const batch = writeBatch(db);
    const notifId = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    if (validated.status === 'DECLINED') {
      batch.update(doc(db, CONNECTIONS_COL, params.connection.id), {
        status: 'DECLINED',
        updatedAt: validated.timestamp,
        respondedAt: validated.timestamp,
      });

      const notif: MarketplaceNotification = {
        id: notifId,
        recipientAddress: params.connection.buyerAddress,
        actorAddress: params.connection.sellerAddress,
        actorName: params.connection.sellerName,
        type: 'CONNECTION_DECLINED',
        title: 'Connection Request Declined',
        message: `${params.connection.sellerName} declined your connection request for ${params.connection.objectName}.`,
        listingId: params.connection.listingId,
        objectId: params.connection.objectId,
        connectionId: params.connection.id,
        read: false,
        createdAt: validated.timestamp,
      };
      batch.set(doc(db, NOTIFICATIONS_COL, notifId), stripUndefined(notif));

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `${CONNECTIONS_COL}/${params.connection.id}`);
      }
      return {};
    }

    // ACCEPTED -> create private conversation + initial system/intro message + update listing status to NEGOTIATING
    const conversationId = buildConversationId(params.connection.id);
    const introText = params.connection.introMessage
      ? `Connection accepted! ${params.connection.buyerName}'s intro: "${params.connection.introMessage}"`
      : `Connection accepted between ${params.connection.buyerName} (Buyer) and ${params.connection.sellerName} (Seller) for ${params.connection.objectName}.`;

    const conversation: MarketplaceConversation = {
      id: conversationId,
      connectionId: params.connection.id,
      listingId: params.connection.listingId,
      objectId: params.connection.objectId,
      orbitId: params.connection.orbitId,
      objectName: params.connection.objectName,
      objectImageUrl: params.connection.objectImageUrl,
      listedPriceEth: params.listing.priceEth,
      buyerAddress: params.connection.buyerAddress,
      buyerName: params.connection.buyerName,
      sellerAddress: params.connection.sellerAddress,
      sellerName: params.connection.sellerName,
      status: 'ACTIVE',
      lastMessageText: introText,
      lastMessageAt: validated.timestamp,
      lastMessageSenderAddress: params.connection.sellerAddress,
      unreadByBuyer: 1,
      unreadBySeller: 0,
      createdAt: validated.timestamp,
      updatedAt: validated.timestamp,
    };

    const sysMsgId = `msg-sys-${Date.now()}`;
    const sysMsg: MarketplaceMessage = {
      id: sysMsgId,
      conversationId,
      listingId: params.connection.listingId,
      senderAddress: params.connection.sellerAddress,
      senderName: 'ORBIT Protocol',
      senderRole: 'SYSTEM',
      kind: 'SYSTEM',
      text: introText,
      status: 'DELIVERED',
      createdAt: validated.timestamp,
    };

    const notif: MarketplaceNotification = {
      id: notifId,
      recipientAddress: params.connection.buyerAddress,
      actorAddress: params.connection.sellerAddress,
      actorName: params.connection.sellerName,
      type: 'CONNECTION_ACCEPTED',
      title: 'Connection Accepted — Chat Ready',
      message: `${params.connection.sellerName} accepted your request for ${params.connection.objectName}. You can now message and submit offers.`,
      listingId: params.connection.listingId,
      objectId: params.connection.objectId,
      conversationId,
      connectionId: params.connection.id,
      read: false,
      createdAt: validated.timestamp,
    };

    batch.update(doc(db, CONNECTIONS_COL, params.connection.id), {
      status: 'ACCEPTED',
      conversationId,
      updatedAt: validated.timestamp,
      respondedAt: validated.timestamp,
    });
    batch.set(doc(db, CONVERSATIONS_COL, conversationId), conversation);
    batch.set(doc(db, CONVERSATIONS_COL, conversationId, 'messages', sysMsgId), sysMsg);
    batch.set(doc(db, NOTIFICATIONS_COL, notifId), stripUndefined(notif));

    const currentStatus = normalizeListingStatus(params.listing.status);
    if (currentStatus === 'AVAILABLE' || currentStatus === 'CONNECTION_REQUESTED') {
      batch.update(doc(db, LISTINGS_COL, params.listing.id), {
        status: 'NEGOTIATING',
        updatedAt: validated.timestamp,
      });
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${CONVERSATIONS_COL}/${conversationId}`);
    }

    return { conversation };
  },

  // Send real-time chat message
  async sendMessage(params: {
    conversation: MarketplaceConversation;
    listingStatus: MarketplaceListing['status'];
    senderAddress: string;
    senderName: string;
    text: string;
  }): Promise<MarketplaceMessage> {
    const validated = await callServerValidation<{
      valid: boolean;
      senderRole: 'BUYER' | 'SELLER';
      text: string;
      timestamp: string;
    }>('/api/marketplace/validate-message', {
      conversation: params.conversation,
      senderAddress: params.senderAddress,
      text: params.text,
      listingStatus: params.listingStatus,
    });

    const messageId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const recipientAddress =
      validated.senderRole === 'BUYER'
        ? params.conversation.sellerAddress
        : params.conversation.buyerAddress;

    const message: MarketplaceMessage = {
      id: messageId,
      conversationId: params.conversation.id,
      listingId: params.conversation.listingId,
      senderAddress: params.senderAddress,
      senderName: params.senderName,
      senderRole: validated.senderRole,
      kind: 'TEXT',
      text: validated.text,
      status: 'DELIVERED',
      createdAt: validated.timestamp,
    };

    const notifId = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const notif: MarketplaceNotification = {
      id: notifId,
      recipientAddress,
      actorAddress: params.senderAddress,
      actorName: params.senderName,
      type: 'NEW_MESSAGE',
      title: `New Message · ${params.conversation.orbitId}`,
      message: `${params.senderName}: "${validated.text.slice(0, 110)}${validated.text.length > 110 ? '...' : ''}"`,
      listingId: params.conversation.listingId,
      objectId: params.conversation.objectId,
      conversationId: params.conversation.id,
      read: false,
      createdAt: validated.timestamp,
    };

    const batch = writeBatch(db);
    batch.set(doc(db, CONVERSATIONS_COL, params.conversation.id, 'messages', messageId), message);
    batch.update(doc(db, CONVERSATIONS_COL, params.conversation.id), {
      lastMessageText: validated.text,
      lastMessageAt: validated.timestamp,
      lastMessageSenderAddress: params.senderAddress,
      unreadByBuyer:
        validated.senderRole === 'SELLER' ? (params.conversation.unreadByBuyer || 0) + 1 : 0,
      unreadBySeller:
        validated.senderRole === 'BUYER' ? (params.conversation.unreadBySeller || 0) + 1 : 0,
      updatedAt: validated.timestamp,
    });
    batch.set(doc(db, NOTIFICATIONS_COL, notifId), stripUndefined(notif));

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${CONVERSATIONS_COL}/${params.conversation.id}/messages/${messageId}`);
    }

    return message;
  },

  // Mark conversation unread counter & unread messages as read
  async markConversationRead(params: {
    conversation: MarketplaceConversation;
    viewerAddress: string;
    messages: MarketplaceMessage[];
  }): Promise<void> {
    const viewer = params.viewerAddress.toLowerCase();
    const isBuyer = params.conversation.buyerAddress.toLowerCase() === viewer;
    const isSeller = params.conversation.sellerAddress.toLowerCase() === viewer;
    if (!isBuyer && !isSeller) return;

    const unreadMessages = params.messages.filter(
      m => m.senderAddress.toLowerCase() !== viewer && m.status !== 'READ'
    );
    const needsConvClear = isBuyer
      ? params.conversation.unreadByBuyer > 0
      : params.conversation.unreadBySeller > 0;

    if (!needsConvClear && unreadMessages.length === 0) return;

    const now = new Date().toISOString();
    const batch = writeBatch(db);
    if (needsConvClear) {
      batch.update(doc(db, CONVERSATIONS_COL, params.conversation.id), {
        ...(isBuyer ? { unreadByBuyer: 0 } : { unreadBySeller: 0 }),
        updatedAt: now,
      });
    }
    for (const msg of unreadMessages.slice(-25)) {
      batch.update(doc(db, CONVERSATIONS_COL, params.conversation.id, 'messages', msg.id), {
        status: 'READ',
        readAt: now,
      });
    }

    try {
      await batch.commit();
    } catch (err) {
      console.warn('Mark conversation read warning:', err);
    }
  },

  // Submit initial or revised price offer
  async submitOffer(params: {
    conversation: MarketplaceConversation;
    listing: MarketplaceListing;
    actorAddress: string;
    actorName: string;
    amountEth: string;
    note?: string;
    activeOffer?: MarketplaceOffer;
    roundNumber: number;
  }): Promise<MarketplaceOffer> {
    const validated = await callServerValidation<{
      valid: boolean;
      actorRole: 'BUYER' | 'SELLER';
      amountEth: string;
      note: string;
      expiresAt: string;
      timestamp: string;
    }>('/api/marketplace/validate-offer', {
      action: 'SUBMIT',
      actorAddress: params.actorAddress,
      conversation: params.conversation,
      activeOffer: params.activeOffer,
      amountEth: params.amountEth,
      note: params.note,
      listingStatus: params.listing.status,
    });

    const offerId = `offer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const msgId = `msg-offer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const notifId = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const recipientAddress =
      validated.actorRole === 'BUYER'
        ? params.conversation.sellerAddress
        : params.conversation.buyerAddress;

    const offer: MarketplaceOffer = stripUndefined<MarketplaceOffer>({
      id: offerId,
      conversationId: params.conversation.id,
      connectionId: params.conversation.connectionId,
      listingId: params.listing.id,
      objectId: params.listing.objectId,
      buyerAddress: params.conversation.buyerAddress,
      buyerName: params.conversation.buyerName,
      sellerAddress: params.conversation.sellerAddress,
      sellerName: params.conversation.sellerName,
      proposedByAddress: params.actorAddress,
      proposedByRole: validated.actorRole,
      amountEth: validated.amountEth,
      listedPriceEth: params.listing.priceEth,
      note: validated.note || undefined,
      status: 'PENDING',
      roundNumber: params.roundNumber,
      expiresAt: validated.expiresAt,
      createdAt: validated.timestamp,
      updatedAt: validated.timestamp,
    });

    const eventText = `${params.actorName} proposed ${validated.amountEth} ETH${validated.note ? ` — "${validated.note}"` : ''}`;
    const msg: MarketplaceMessage = {
      id: msgId,
      conversationId: params.conversation.id,
      listingId: params.listing.id,
      senderAddress: params.actorAddress,
      senderName: params.actorName,
      senderRole: validated.actorRole,
      kind: 'OFFER_EVENT',
      text: eventText,
      offerId,
      offerAmountEth: validated.amountEth,
      offerStatus: 'PENDING',
      status: 'DELIVERED',
      createdAt: validated.timestamp,
    };

    const notif: MarketplaceNotification = {
      id: notifId,
      recipientAddress,
      actorAddress: params.actorAddress,
      actorName: params.actorName,
      type: 'OFFER_SUBMITTED',
      title: `New Offer: ${validated.amountEth} ETH`,
      message: `${params.actorName} submitted an offer of ${validated.amountEth} ETH for ${params.conversation.objectName} (listed at ${params.listing.priceEth} ETH).`,
      listingId: params.listing.id,
      objectId: params.listing.objectId,
      conversationId: params.conversation.id,
      offerId,
      read: false,
      createdAt: validated.timestamp,
    };

    const batch = writeBatch(db);
    // Mark stale expired active offer if any
    if (params.activeOffer && (params.activeOffer.status === 'PENDING' || params.activeOffer.status === 'COUNTEROFFER_RECEIVED')) {
      batch.update(doc(db, OFFERS_COL, params.activeOffer.id), {
        status: 'EXPIRED',
        updatedAt: validated.timestamp,
      });
    }
    batch.set(doc(db, OFFERS_COL, offerId), offer);
    batch.set(doc(db, CONVERSATIONS_COL, params.conversation.id, 'messages', msgId), msg);
    batch.update(doc(db, CONVERSATIONS_COL, params.conversation.id), {
      status: 'ACTIVE',
      latestOfferId: offerId,
      latestOfferAmountEth: validated.amountEth,
      latestOfferStatus: 'PENDING',
      latestOfferByRole: validated.actorRole,
      lastMessageText: eventText,
      lastMessageAt: validated.timestamp,
      lastMessageSenderAddress: params.actorAddress,
      unreadByBuyer:
        validated.actorRole === 'SELLER' ? (params.conversation.unreadByBuyer || 0) + 1 : 0,
      unreadBySeller:
        validated.actorRole === 'BUYER' ? (params.conversation.unreadBySeller || 0) + 1 : 0,
      updatedAt: validated.timestamp,
    });
    if (normalizeListingStatus(params.listing.status) !== 'PRICE_AGREED') {
      batch.update(doc(db, LISTINGS_COL, params.listing.id), {
        status: 'NEGOTIATING',
        updatedAt: validated.timestamp,
      });
    }
    batch.set(doc(db, NOTIFICATIONS_COL, notifId), stripUndefined(notif));

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${OFFERS_COL}/${offerId}`);
    }

    return offer;
  },

  // Accept, Reject, Withdraw, or Counter an offer
  async respondToOffer(params: {
    action: 'ACCEPT' | 'REJECT' | 'COUNTER' | 'WITHDRAW';
    activeOffer: MarketplaceOffer;
    conversation: MarketplaceConversation;
    listing: MarketplaceListing;
    actorAddress: string;
    actorName: string;
    counterAmountEth?: string;
    note?: string;
  }): Promise<void> {
    const validated = await callServerValidation<{
      valid: boolean;
      actorRole: 'BUYER' | 'SELLER';
      status?: 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN';
      agreedPriceEth?: string;
      amountEth?: string;
      note?: string;
      expiresAt?: string;
      timestamp: string;
    }>('/api/marketplace/validate-offer', {
      action: params.action,
      actorAddress: params.actorAddress,
      conversation: params.conversation,
      activeOffer: params.activeOffer,
      amountEth: params.counterAmountEth,
      note: params.note,
      listingStatus: params.listing.status,
    });

    const recipientAddress =
      validated.actorRole === 'BUYER'
        ? params.conversation.sellerAddress
        : params.conversation.buyerAddress;

    const batch = writeBatch(db);
    const msgId = `msg-offer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const notifId = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    if (params.action === 'ACCEPT') {
      const agreedEth = validated.agreedPriceEth || params.activeOffer.amountEth;
      const eventText = `Price Agreed at ${agreedEth} ETH (${params.actorName} accepted the offer). Ready to coordinate handover & ownership transfer.`;

      batch.update(doc(db, OFFERS_COL, params.activeOffer.id), {
        status: 'ACCEPTED',
        respondedAt: validated.timestamp,
        respondedByAddress: params.actorAddress,
        updatedAt: validated.timestamp,
      });
      batch.update(doc(db, CONVERSATIONS_COL, params.conversation.id), {
        status: 'PRICE_AGREED',
        agreedPriceEth: agreedEth,
        agreedOfferId: params.activeOffer.id,
        latestOfferId: params.activeOffer.id,
        latestOfferAmountEth: agreedEth,
        latestOfferStatus: 'ACCEPTED',
        latestOfferByRole: params.activeOffer.proposedByRole,
        lastMessageText: eventText,
        lastMessageAt: validated.timestamp,
        lastMessageSenderAddress: params.actorAddress,
        unreadByBuyer:
          validated.actorRole === 'SELLER' ? (params.conversation.unreadByBuyer || 0) + 1 : 0,
        unreadBySeller:
          validated.actorRole === 'BUYER' ? (params.conversation.unreadBySeller || 0) + 1 : 0,
        updatedAt: validated.timestamp,
      });
      // Update listing to PRICE_AGREED — intentionally NOT SOLD yet!
      batch.update(doc(db, LISTINGS_COL, params.listing.id), {
        status: 'PRICE_AGREED',
        agreedPriceEth: agreedEth,
        agreedBuyerAddress: params.conversation.buyerAddress,
        agreedBuyerName: params.conversation.buyerName,
        agreedOfferId: params.activeOffer.id,
        updatedAt: validated.timestamp,
      });

      const msg: MarketplaceMessage = {
        id: msgId,
        conversationId: params.conversation.id,
        listingId: params.listing.id,
        senderAddress: params.actorAddress,
        senderName: params.actorName,
        senderRole: validated.actorRole,
        kind: 'OFFER_EVENT',
        text: eventText,
        offerId: params.activeOffer.id,
        offerAmountEth: agreedEth,
        offerStatus: 'ACCEPTED',
        status: 'DELIVERED',
        createdAt: validated.timestamp,
      };
      batch.set(doc(db, CONVERSATIONS_COL, params.conversation.id, 'messages', msgId), msg);

      const notif: MarketplaceNotification = {
        id: notifId,
        recipientAddress,
        actorAddress: params.actorAddress,
        actorName: params.actorName,
        type: 'OFFER_ACCEPTED',
        title: `Price Agreed: ${agreedEth} ETH`,
        message: `${params.actorName} accepted the ${agreedEth} ETH offer for ${params.conversation.objectName}. Coordinate transaction & ownership transfer next.`,
        listingId: params.listing.id,
        objectId: params.listing.objectId,
        conversationId: params.conversation.id,
        offerId: params.activeOffer.id,
        read: false,
        createdAt: validated.timestamp,
      };
      batch.set(doc(db, NOTIFICATIONS_COL, notifId), stripUndefined(notif));
    } else if (params.action === 'REJECT' || params.action === 'WITHDRAW') {
      const nextStatus = params.action === 'REJECT' ? 'REJECTED' : 'WITHDRAWN';
      const notifType: NotificationType =
        params.action === 'REJECT' ? 'OFFER_REJECTED' : 'OFFER_WITHDRAWN';
      const verb = params.action === 'REJECT' ? 'declined' : 'withdrew';
      const eventText = `${params.actorName} ${verb} the ${params.activeOffer.amountEth} ETH offer${validated.note ? ` — "${validated.note}"` : ''}.`;

      batch.update(doc(db, OFFERS_COL, params.activeOffer.id), {
        status: nextStatus,
        respondedAt: validated.timestamp,
        respondedByAddress: params.actorAddress,
        updatedAt: validated.timestamp,
      });
      batch.update(doc(db, CONVERSATIONS_COL, params.conversation.id), {
        latestOfferId: params.activeOffer.id,
        latestOfferAmountEth: params.activeOffer.amountEth,
        latestOfferStatus: nextStatus,
        latestOfferByRole: params.activeOffer.proposedByRole,
        lastMessageText: eventText,
        lastMessageAt: validated.timestamp,
        lastMessageSenderAddress: params.actorAddress,
        unreadByBuyer:
          validated.actorRole === 'SELLER' ? (params.conversation.unreadByBuyer || 0) + 1 : 0,
        unreadBySeller:
          validated.actorRole === 'BUYER' ? (params.conversation.unreadBySeller || 0) + 1 : 0,
        updatedAt: validated.timestamp,
      });

      const msg: MarketplaceMessage = {
        id: msgId,
        conversationId: params.conversation.id,
        listingId: params.listing.id,
        senderAddress: params.actorAddress,
        senderName: params.actorName,
        senderRole: validated.actorRole,
        kind: 'OFFER_EVENT',
        text: eventText,
        offerId: params.activeOffer.id,
        offerAmountEth: params.activeOffer.amountEth,
        offerStatus: nextStatus,
        status: 'DELIVERED',
        createdAt: validated.timestamp,
      };
      batch.set(doc(db, CONVERSATIONS_COL, params.conversation.id, 'messages', msgId), msg);

      const notif: MarketplaceNotification = {
        id: notifId,
        recipientAddress,
        actorAddress: params.actorAddress,
        actorName: params.actorName,
        type: notifType,
        title: params.action === 'REJECT' ? 'Offer Rejected' : 'Offer Withdrawn',
        message: `${params.actorName} ${verb} the ${params.activeOffer.amountEth} ETH offer on ${params.conversation.objectName}.`,
        listingId: params.listing.id,
        objectId: params.listing.objectId,
        conversationId: params.conversation.id,
        offerId: params.activeOffer.id,
        read: false,
        createdAt: validated.timestamp,
      };
      batch.set(doc(db, NOTIFICATIONS_COL, notifId), stripUndefined(notif));
    } else if (params.action === 'COUNTER') {
      const counterAmount = validated.amountEth!;
      const counterOfferId = `offer-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const eventText = `${params.actorName} sent a counteroffer of ${counterAmount} ETH${validated.note ? ` — "${validated.note}"` : ''}`;

      // Mark prior offer as COUNTEROFFER_RECEIVED
      batch.update(doc(db, OFFERS_COL, params.activeOffer.id), {
        status: 'COUNTEROFFER_RECEIVED',
        respondedAt: validated.timestamp,
        respondedByAddress: params.actorAddress,
        updatedAt: validated.timestamp,
      });

      const counterOffer: MarketplaceOffer = stripUndefined<MarketplaceOffer>({
        id: counterOfferId,
        conversationId: params.conversation.id,
        connectionId: params.conversation.connectionId,
        listingId: params.listing.id,
        objectId: params.listing.objectId,
        buyerAddress: params.conversation.buyerAddress,
        buyerName: params.conversation.buyerName,
        sellerAddress: params.conversation.sellerAddress,
        sellerName: params.conversation.sellerName,
        proposedByAddress: params.actorAddress,
        proposedByRole: validated.actorRole,
        amountEth: counterAmount,
        listedPriceEth: params.listing.priceEth,
        note: validated.note || undefined,
        status: 'PENDING',
        parentOfferId: params.activeOffer.id,
        roundNumber: (params.activeOffer.roundNumber || 1) + 1,
        expiresAt: validated.expiresAt!,
        createdAt: validated.timestamp,
        updatedAt: validated.timestamp,
      });
      batch.set(doc(db, OFFERS_COL, counterOfferId), counterOffer);

      batch.update(doc(db, CONVERSATIONS_COL, params.conversation.id), {
        latestOfferId: counterOfferId,
        latestOfferAmountEth: counterAmount,
        latestOfferStatus: 'COUNTEROFFER_RECEIVED',
        latestOfferByRole: validated.actorRole,
        lastMessageText: eventText,
        lastMessageAt: validated.timestamp,
        lastMessageSenderAddress: params.actorAddress,
        unreadByBuyer:
          validated.actorRole === 'SELLER' ? (params.conversation.unreadByBuyer || 0) + 1 : 0,
        unreadBySeller:
          validated.actorRole === 'BUYER' ? (params.conversation.unreadBySeller || 0) + 1 : 0,
        updatedAt: validated.timestamp,
      });

      const msg: MarketplaceMessage = {
        id: msgId,
        conversationId: params.conversation.id,
        listingId: params.listing.id,
        senderAddress: params.actorAddress,
        senderName: params.actorName,
        senderRole: validated.actorRole,
        kind: 'OFFER_EVENT',
        text: eventText,
        offerId: counterOfferId,
        offerAmountEth: counterAmount,
        offerStatus: 'COUNTEROFFER_RECEIVED',
        status: 'DELIVERED',
        createdAt: validated.timestamp,
      };
      batch.set(doc(db, CONVERSATIONS_COL, params.conversation.id, 'messages', msgId), msg);

      const notif: MarketplaceNotification = {
        id: notifId,
        recipientAddress,
        actorAddress: params.actorAddress,
        actorName: params.actorName,
        type: 'COUNTEROFFER_RECEIVED',
        title: `Counteroffer Received: ${counterAmount} ETH`,
        message: `${params.actorName} countered with ${counterAmount} ETH for ${params.conversation.objectName}.`,
        listingId: params.listing.id,
        objectId: params.listing.objectId,
        conversationId: params.conversation.id,
        offerId: counterOfferId,
        read: false,
        createdAt: validated.timestamp,
      };
      batch.set(doc(db, NOTIFICATIONS_COL, notifId), stripUndefined(notif));
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${OFFERS_COL}/${params.activeOffer.id}`);
    }
  },

  // Mark listing SOLD after ownership transfer confirmation
  async markListingSold(params: {
    listing: MarketplaceListing;
    buyerAddress: string;
    buyerName: string;
    txHash?: string;
    actorAddress: string;
    actorName: string;
    relatedConversations: MarketplaceConversation[];
    openOffers: MarketplaceOffer[];
  }): Promise<void> {
    const now = new Date().toISOString();
    const batch = writeBatch(db);

    batch.update(doc(db, LISTINGS_COL, params.listing.id), stripUndefined({
      status: 'SOLD',
      soldToAddress: params.buyerAddress,
      soldToName: params.buyerName,
      soldAt: now,
      saleTxHash: params.txHash || 'ORBIT_OWNERSHIP_TRANSFERRED',
      updatedAt: now,
    }));

    for (const conv of params.relatedConversations) {
      const isWinner = conv.buyerAddress.toLowerCase() === params.buyerAddress.toLowerCase();
      batch.update(doc(db, CONVERSATIONS_COL, conv.id), {
        status: isWinner ? 'COMPLETED' : 'CLOSED',
        lastMessageText: isWinner
          ? `Transaction completed! Ownership transferred to ${params.buyerName}.`
          : `Listing has been sold to another buyer and closed.`,
        lastMessageAt: now,
        updatedAt: now,
      });

      const sysMsgId = `msg-sold-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const msg: MarketplaceMessage = {
        id: sysMsgId,
        conversationId: conv.id,
        listingId: params.listing.id,
        senderAddress: params.actorAddress,
        senderName: 'ORBIT Protocol',
        senderRole: 'SYSTEM',
        kind: 'SYSTEM',
        text: isWinner
          ? `Ownership transfer confirmed (${params.buyerName}). Listing marked as SOLD.`
          : `This item has been sold and ownership transferred. Negotiation closed.`,
        status: 'DELIVERED',
        createdAt: now,
      };
      batch.set(doc(db, CONVERSATIONS_COL, conv.id, 'messages', sysMsgId), msg);

      const notifId = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const recipient =
        params.actorAddress.toLowerCase() === conv.buyerAddress.toLowerCase()
          ? conv.sellerAddress
          : conv.buyerAddress;
      const notif: MarketplaceNotification = {
        id: notifId,
        recipientAddress: recipient,
        actorAddress: params.actorAddress,
        actorName: params.actorName,
        type: 'LISTING_STATUS_CHANGED',
        title: isWinner ? 'Sale & Ownership Transfer Confirmed' : 'Listing Sold',
        message: isWinner
          ? `Ownership of ${conv.objectName} (${conv.orbitId}) has been transferred to ${params.buyerName}. Listing is now SOLD.`
          : `${conv.objectName} (${conv.orbitId}) has been sold to another buyer.`,
        listingId: params.listing.id,
        objectId: params.listing.objectId,
        conversationId: conv.id,
        read: false,
        createdAt: now,
      };
      batch.set(doc(db, NOTIFICATIONS_COL, notifId), stripUndefined(notif));
    }

    for (const offer of params.openOffers) {
      if (offer.status === 'PENDING' || offer.status === 'COUNTEROFFER_RECEIVED') {
        batch.update(doc(db, OFFERS_COL, offer.id), {
          status: 'EXPIRED',
          updatedAt: now,
        });
      }
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${LISTINGS_COL}/${params.listing.id}`);
    }
  },

  // Mark notification read
  async markNotificationRead(notificationId: string): Promise<void> {
    try {
      await updateDoc(doc(db, NOTIFICATIONS_COL, notificationId), { read: true });
    } catch (err) {
      console.warn('Mark notification read warning:', err);
    }
  },

  async markAllNotificationsRead(notifications: MarketplaceNotification[]): Promise<void> {
    const unread = notifications.filter(n => !n.read);
    if (unread.length === 0) return;
    const batch = writeBatch(db);
    for (const n of unread) {
      batch.update(doc(db, NOTIFICATIONS_COL, n.id), { read: true });
    }
    try {
      await batch.commit();
    } catch (err) {
      console.warn('Mark all notifications read warning:', err);
    }
  },
};
