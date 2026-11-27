import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Package,
  Layers,
  Building2,
  ArrowDownToLine,
  ArrowUpFromLine,
  FileBarChart2,
  Bell,
  History,
  Users,
  Settings,
  LogOut,
  Menu,
  X,
  Leaf,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './lib/api';
import type { NavPage, StoreSettings, User } from './types';
import { ToastContainer, type ToastMessage } from './components/Toast';
import { AuthView } from './components/AuthView';
import { DashboardView } from './components/DashboardView';
import { InventoryView } from './components/InventoryView';
import { CategoriesView } from './components/CategoriesView';
import { SuppliersView } from './components/SuppliersView';
import { StockInView } from './components/StockInView';
import { StockOutView } from './components/StockOutView';
import { ReportsView } from './components/ReportsView';
import { NotificationsView } from './components/NotificationsView';
import { ActivityLogsView } from './components/ActivityLogsView';
import { UsersView } from './components/UsersView';
import { SettingsView } from './components/SettingsView';

interface NavItem {
  id: NavPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventory', icon: Package },
  { id: 'categories', label: 'Categories', icon: Layers },
  { id: 'suppliers', label: 'Suppliers', icon: Building2 },
  { id: 'stock_in', label: 'Stock In', icon: ArrowDownToLine },
  { id: 'stock_out', label: 'Stock Out', icon: ArrowUpFromLine },
  { id: 'reports', label: 'Inventory Reports', icon: FileBarChart2, adminOnly: true },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'activity_logs', label: 'Activity Logs', icon: History },
  { id: 'users', label: 'User Management', icon: Users, adminOnly: true },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [booting, setBooting] = useState(true);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<StoreSettings>({
    store_name: 'GreenLeaf Central Grocery',
    currency_symbol: '₱',
    expiration_alert_days: '30',
    default_min_stock: '15',
  });
  const [activePage, setActivePage] = useState<NavPage>('dashboard');
  const [preselectProductId, setPreselectProductId] = useState<number | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshUnreadCount = useCallback(async () => {
    try {
      const res = await apiRequest<{ unreadCount: number }>('/api/notifications');
      setUnreadCount(res.unreadCount);
    } catch {
      // Ignore silent refresh error
    }
  }, []);

  useEffect(() => {
    const init = async () => {
      try {
        const statusRes = await apiRequest<{ needsAdminSetup: boolean; storeName: string }>(
          '/api/auth/setup-status'
        );
        setNeedsAdminSetup(statusRes.needsAdminSetup);
        if (statusRes.storeName) {
          setSettings((prev) => ({ ...prev, store_name: statusRes.storeName }));
        }

        try {
          const meRes = await apiRequest<{ user: User; settings: StoreSettings }>('/api/auth/me');
          setUser(meRes.user);
          setSettings(meRes.settings);
          void refreshUnreadCount();
        } catch {
          setUser(null);
        }
      } catch {
        // fallback
      } finally {
        setBooting(false);
      }
    };
    void init();
  }, [refreshUnreadCount]);

  const handleAuthenticated = async (authedUser: User, setupComplete?: boolean) => {
    setUser(authedUser);
    if (setupComplete) setNeedsAdminSetup(false);
    setActivePage('dashboard');
    try {
      const meRes = await apiRequest<{ user: User; settings: StoreSettings }>('/api/auth/me');
      setSettings(meRes.settings);
    } catch {
      // ignore
    }
    void refreshUnreadCount();
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setActivePage('dashboard');
    addToast('info', 'Signed out cleanly.');
  };

  const handleNavigate = (page: NavPage, productId?: number) => {
    if (user?.role !== 'admin' && (page === 'reports' || page === 'users')) {
      addToast('error', 'Administrator access is required for that section.');
      return;
    }
    setPreselectProductId(productId ?? null);
    setActivePage(page);
    setMobileMenuOpen(false);
    void refreshUnreadCount();
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAF9]">
        <div className="flex items-center gap-3 text-slate-600 text-sm">
          <div className="w-8 h-8 rounded-lg bg-emerald-700 flex items-center justify-center">
            <Leaf className="w-4 h-4 text-white" />
          </div>
          <span className="font-display font-semibold text-slate-900">
            Loading IMSGROCERY APP...
          </span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthView
          needsAdminSetup={needsAdminSetup}
          storeName={settings.store_name}
          onAuthenticated={(u, setupDone) => void handleAuthenticated(u, setupDone)}
          onToast={addToast}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.adminOnly || user.role === 'admin'
  );
  const currentNavLabel =
    visibleNavItems.find((n) => n.id === activePage)?.label || 'Dashboard';

  return (
    <div className="min-h-screen flex bg-[#F8FAF9] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30 no-print">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200">
          <div className="w-8 h-8 rounded-lg bg-emerald-700 flex items-center justify-center shrink-0">
            <Leaf className="w-4 h-4 text-white" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-slate-900 truncate">
            IMSGROCERY APP
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary Sidebar">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-700 hover:bg-emerald-50 hover:text-emerald-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-500'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span
                    className={`font-mono-num text-xs font-semibold px-1.5 py-0.5 rounded ${
                      active ? 'bg-white/20 text-white' : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200">
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-red-50 hover:text-red-700 rounded-lg transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-emerald-700 flex items-center justify-center">
                  <Leaf className="w-4 h-4 text-white" />
                </div>
                <span className="font-display font-bold text-sm text-slate-900">
                  IMSGROCERY APP
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                      active
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-700 hover:bg-emerald-50 hover:text-emerald-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="font-mono-num text-xs font-semibold px-1.5 py-0.5 rounded bg-red-100 text-red-700">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-red-50 hover:text-red-700 rounded-lg"
              >
                <LogOut className="w-4 h-4" />
                <span>Logout</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 print-shell flex flex-col min-w-0">
        {/* Contextual Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 truncate">
              <span className="hidden sm:inline font-medium text-slate-700 truncate">
                {settings.store_name}
              </span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => handleNavigate('notifications')}
              className="relative p-2 text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors"
              aria-label="View Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-red-600 text-white text-[10px] font-mono-num font-bold">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            <div className="flex items-center gap-2.5 pl-3 border-l border-slate-200">
              <div className="text-right hidden sm:block">
                <div className="text-sm font-medium text-slate-900 leading-none">
                  {user.full_name}
                </div>
                <div className="text-xs text-emerald-700 capitalize mt-1 leading-none font-medium">
                  {user.role === 'admin' ? 'Administrator' : 'Staff'}
                </div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 font-display font-bold text-xs flex items-center justify-center uppercase">
                {user.full_name.slice(0, 2)}
              </div>
            </div>
          </div>
        </header>

        {/* Active Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activePage === 'dashboard' && (
            <DashboardView user={user} onNavigate={handleNavigate} />
          )}
          {activePage === 'inventory' && (
            <InventoryView
              user={user}
              currencySymbol={settings.currency_symbol}
              onToast={addToast}
            />
          )}
          {activePage === 'categories' && (
            <CategoriesView user={user} onToast={addToast} />
          )}
          {activePage === 'suppliers' && (
            <SuppliersView user={user} onToast={addToast} />
          )}
          {activePage === 'stock_in' && (
            <StockInView
              user={user}
              currencySymbol={settings.currency_symbol}
              preselectedProductId={preselectProductId}
              onToast={addToast}
            />
          )}
          {activePage === 'stock_out' && (
            <StockOutView user={user} onToast={addToast} />
          )}
          {activePage === 'reports' && user.role === 'admin' && (
            <ReportsView
              storeName={settings.store_name}
              currencySymbol={settings.currency_symbol}
              onToast={addToast}
            />
          )}
          {activePage === 'notifications' && (
            <NotificationsView
              onNavigate={handleNavigate}
              onUnreadChange={setUnreadCount}
              onToast={addToast}
            />
          )}
          {activePage === 'activity_logs' && (
            <ActivityLogsView user={user} onToast={addToast} />
          )}
          {activePage === 'users' && user.role === 'admin' && (
            <UsersView currentUser={user} onToast={addToast} />
          )}
          {activePage === 'settings' && (
            <SettingsView
              user={user}
              settings={settings}
              onUserUpdated={setUser}
              onSettingsUpdated={setSettings}
              onToast={addToast}
            />
          )}
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
