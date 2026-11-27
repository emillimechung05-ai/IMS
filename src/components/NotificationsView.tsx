import { useEffect, useState } from 'react';
import { Bell, AlertTriangle, XCircle, Clock, CheckCheck, Info } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { NavPage, NotificationItem } from '../types';

interface NotificationsViewProps {
  onNavigate: (page: NavPage, preselectProductId?: number) => void;
  onUnreadChange: (count: number) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function NotificationsView({
  onNavigate,
  onUnreadChange,
  onToast,
}: NotificationsViewProps) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread' | 'critical' | 'warning'>('all');
  const [loading, setLoading] = useState(true);

  const loadNotifications = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ notifications: NotificationItem[]; unreadCount: number }>(
        '/api/notifications'
      );
      setNotifications(res.notifications);
      onUnreadChange(res.unreadCount);
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadNotifications();
  }, []);

  const markRead = async (id: number) => {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
      void loadNotifications();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const markAllRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' });
      onToast('success', 'All notifications marked as read.');
      void loadNotifications();
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const filtered = notifications.filter((n) => {
    if (filter === 'unread') return n.is_read === 0;
    if (filter === 'critical') return n.severity === 'critical';
    if (filter === 'warning') return n.severity === 'warning';
    return true;
  });

  const renderIcon = (item: NotificationItem) => {
    if (item.type === 'out_of_stock' || item.type === 'expired') {
      return <XCircle className="w-5 h-5 text-red-600 shrink-0" />;
    }
    if (item.type === 'low_stock') {
      return <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />;
    }
    if (item.type === 'expiring_soon') {
      return <Clock className="w-5 h-5 text-amber-600 shrink-0" />;
    }
    return <Info className="w-5 h-5 text-emerald-700 shrink-0" />;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Notifications &amp; Inventory Alerts
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Automated alerts for low stock, out-of-stock SKUs, expiring items, and updates.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void markAllRead()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
        >
          <CheckCheck className="w-4 h-4 text-emerald-700" />
          <span>Mark All Read</span>
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 p-1 bg-white border border-slate-200 rounded-xl w-fit">
        {(
          [
            ['all', 'All Alerts'],
            ['unread', 'Unread'],
            ['critical', 'Critical'],
            ['warning', 'Warnings'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              filter === key
                ? 'bg-emerald-700 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <Bell className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-900">No notifications in this view.</p>
            <p className="text-xs text-slate-500 mt-1">
              Inventory alerts automatically appear when stock drops or items near expiration.
            </p>
          </div>
        ) : (
          filtered.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 transition-colors ${
                n.is_read === 0 ? 'bg-emerald-50/35' : 'bg-white'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="mt-0.5">{renderIcon(n)}</div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                    {n.is_read === 0 && (
                      <span className="text-xs font-semibold text-emerald-700">· Unread</span>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 mt-0.5">{n.message}</p>
                  <p className="text-xs text-slate-400 font-mono-num mt-1">{n.created_at}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {n.product_id && (n.type === 'low_stock' || n.type === 'out_of_stock') && (
                  <button
                    type="button"
                    onClick={() => onNavigate('stock_in', n.product_id ?? undefined)}
                    className="px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg whitespace-nowrap"
                  >
                    Restock Item
                  </button>
                )}
                {n.is_read === 0 && (
                  <button
                    type="button"
                    onClick={() => void markRead(n.id)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
