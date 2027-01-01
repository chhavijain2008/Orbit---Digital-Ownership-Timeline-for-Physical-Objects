import React, { useState } from 'react';
import { useOrbit } from '../context/OrbitContext';
import { MarketplaceNotification } from '../types/orbit';
import { formatShortTimestamp } from '../utils/marketplaceHelpers';
import {
  Bell,
  CheckCheck,
  CheckCircle2,
  Handshake,
  MessageSquare,
  RefreshCw,
  Tag,
  XCircle,
} from 'lucide-react';

interface MarketplaceNotificationsPanelProps {
  compact?: boolean;
  onSelectNotification: (notification: MarketplaceNotification) => void;
}

export const MarketplaceNotificationsPanel: React.FC<MarketplaceNotificationsPanelProps> = ({
  compact = false,
  onSelectNotification,
}) => {
  const {
    myNotifications,
    unreadNotificationCount,
    markMarketplaceNotificationRead,
    markAllMarketplaceNotificationsRead,
  } = useOrbit();

  const [onlyUnread, setOnlyUnread] = useState(false);

  const visible = onlyUnread ? myNotifications.filter(n => !n.read) : myNotifications;

  const getTypeIcon = (type: MarketplaceNotification['type']) => {
    switch (type) {
      case 'CONNECTION_REQUESTED':
        return <Handshake className="w-4 h-4 text-cyan-400" />;
      case 'CONNECTION_ACCEPTED':
      case 'OFFER_ACCEPTED':
        return <CheckCircle2 className="w-4 h-4 text-emerald-400" />;
      case 'CONNECTION_DECLINED':
      case 'OFFER_REJECTED':
      case 'OFFER_WITHDRAWN':
        return <XCircle className="w-4 h-4 text-rose-400" />;
      case 'NEW_MESSAGE':
        return <MessageSquare className="w-4 h-4 text-pink-400" />;
      case 'OFFER_SUBMITTED':
      case 'COUNTEROFFER_RECEIVED':
        return <Tag className="w-4 h-4 text-amber-400" />;
      case 'LISTING_STATUS_CHANGED':
      default:
        return <RefreshCw className="w-4 h-4 text-fuchsia-400" />;
    }
  };

  const handleOpen = async (notif: MarketplaceNotification) => {
    if (!notif.read) {
      await markMarketplaceNotificationRead(notif.id);
    }
    onSelectNotification(notif);
  };

  return (
    <div className={compact ? 'w-full' : 'rounded-2xl border border-pink-500/20 bg-[#14051c]/95 p-5 shadow-xl'}>
      <div className={`flex items-center justify-between gap-3 ${compact ? 'px-4 py-3 border-b border-pink-500/20' : 'pb-4 border-b border-pink-500/20 mb-4'}`}>
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-pink-400" />
          <h3 className="text-sm font-bold text-white">Marketplace Notifications</h3>
          {unreadNotificationCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-pink-600/30 border border-pink-400/40 text-pink-200">
              {unreadNotificationCount} unread
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!compact && (
            <button
              type="button"
              onClick={() => setOnlyUnread(prev => !prev)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                onlyUnread
                  ? 'bg-pink-950/60 border-pink-500/50 text-pink-200'
                  : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {onlyUnread ? 'Showing Unread' : 'All'}
            </button>
          )}
          {unreadNotificationCount > 0 && (
            <button
              type="button"
              onClick={() => markAllMarketplaceNotificationsRead()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-cyan-300 hover:text-white bg-cyan-950/40 border border-cyan-500/30 transition cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
          )}
        </div>
      </div>

      <div className={compact ? 'max-h-96 overflow-y-auto divide-y divide-pink-500/10' : 'space-y-2.5'}>
        {visible.length === 0 ? (
          <div className="py-10 px-4 text-center text-xs text-slate-500">
            {onlyUnread
              ? 'No unread notifications right now.'
              : 'No marketplace activity notifications for this account yet.'}
          </div>
        ) : (
          visible.map(notif => (
            <button
              key={notif.id}
              type="button"
              onClick={() => handleOpen(notif)}
              className={`w-full text-left transition flex items-start gap-3 cursor-pointer ${
                compact
                  ? `px-4 py-3 hover:bg-pink-950/35 ${!notif.read ? 'bg-pink-950/20' : ''}`
                  : `p-3.5 rounded-xl border ${
                      !notif.read
                        ? 'bg-pink-950/30 border-pink-500/40 hover:border-pink-400/60'
                        : 'bg-slate-950/60 border-slate-800/80 hover:border-slate-700'
                    }`
              }`}
            >
              <div className="mt-0.5 w-8 h-8 rounded-xl bg-[#1a0726] border border-pink-500/20 flex items-center justify-center shrink-0">
                {getTypeIcon(notif.type)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white truncate">{notif.title}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!notif.read && <span className="w-2 h-2 rounded-full bg-pink-400" />}
                    <span className="text-[10px] font-mono text-slate-500">
                      {formatShortTimestamp(notif.createdAt)}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-slate-300 mt-0.5 leading-relaxed line-clamp-2">
                  {notif.message}
                </p>
                <span className="inline-block mt-1 text-[10px] font-mono text-cyan-300">
                  {notif.conversationId ? 'Open conversation →' : 'View listing →'}
                </span>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
};
