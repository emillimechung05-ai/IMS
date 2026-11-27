import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ActivityLog, User } from '../types';

interface ActivityLogsViewProps {
  user: User;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const ACTION_TYPES = [
  'all',
  'LOGIN',
  'LOGOUT',
  'REGISTER',
  'PRODUCT_CREATE',
  'PRODUCT_UPDATE',
  'PRODUCT_DELETE',
  'STOCK_IN',
  'STOCK_OUT',
  'STOCK_ADJUST',
  'CATEGORY_CREATE',
  'SUPPLIER_CREATE',
  'USER_CREATE',
  'USER_UPDATE',
];

export function ActivityLogsView({ user, onToast }: ActivityLogsViewProps) {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [search, setSearch] = useState('');
  const [actionType, setActionType] = useState('all');
  const [loading, setLoading] = useState(true);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ search, actionType });
      const res = await apiRequest<{ logs: ActivityLog[] }>(
        `/api/activity-logs?${params.toString()}`
      );
      setLogs(res.logs);
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadLogs();
    }, 150);
    return () => clearTimeout(timer);
  }, [search, actionType]);

  const isAdmin = user.role === 'admin';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          {isAdmin ? 'System Activity Logs' : 'My Inventory Activities'}
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          {isAdmin
            ? 'Complete audit trail of staff and administrator logins, product changes, and stock movements.'
            : 'Personal history of your sign-ins, product updates, and stock transactions.'}
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by username or activity description..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
          />
        </div>
        <div>
          <select
            value={actionType}
            onChange={(e) => setActionType(e.target.value)}
            aria-label="Filter by action type"
            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
          >
            {ACTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {t === 'all' ? 'All Activity Types' : t}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No activity logs match your filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Username</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Activity Description</th>
                  <th className="py-3 px-4 text-right">Date &amp; Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {log.username}
                    </td>
                    <td className="py-3 px-4 text-xs capitalize text-slate-600 whitespace-nowrap">
                      {log.role || 'staff'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-emerald-700 whitespace-nowrap">
                      {log.action_type}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{log.description}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-500 whitespace-nowrap">
                      {log.created_at}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
