import { useState, type FormEvent } from 'react';
import { User as UserIcon, Lock, Store } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { StoreSettings, User } from '../types';

interface SettingsViewProps {
  user: User;
  settings: StoreSettings;
  onUserUpdated: (user: User) => void;
  onSettingsUpdated: (settings: StoreSettings) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function SettingsView({
  user,
  settings,
  onUserUpdated,
  onSettingsUpdated,
  onToast,
}: SettingsViewProps) {
  // Profile
  const [fullName, setFullName] = useState(user.full_name);
  const [email, setEmail] = useState(user.email);
  const [contactNumber, setContactNumber] = useState(user.contact_number || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Store Settings (Admin)
  const [storeName, setStoreName] = useState(settings.store_name || 'GreenLeaf Central Grocery');
  const [currencySymbol, setCurrencySymbol] = useState(settings.currency_symbol || '₱');
  const [expirationAlertDays, setExpirationAlertDays] = useState(
    settings.expiration_alert_days || '30'
  );
  const [defaultMinStock, setDefaultMinStock] = useState(settings.default_min_stock || '15');
  const [savingStore, setSavingStore] = useState(false);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ user: User }>('/api/settings/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: fullName,
          email,
          contact_number: contactNumber,
        }),
      });
      onUserUpdated(res.user);
      onToast('success', 'Profile information updated.');
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      onToast('error', 'New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest('/api/settings/password', {
        method: 'PUT',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      onToast('success', 'Password changed successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSaveStore = async (e: FormEvent) => {
    e.preventDefault();
    setSavingStore(true);
    try {
      const res = await apiRequest<{ settings: StoreSettings }>('/api/settings/store', {
        method: 'PUT',
        body: JSON.stringify({
          store_name: storeName,
          currency_symbol: currencySymbol,
          expiration_alert_days: expirationAlertDays,
          default_min_stock: defaultMinStock,
        }),
      });
      onSettingsUpdated(res.settings);
      onToast('success', 'Store inventory preferences updated.');
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSavingStore(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Settings</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Manage your account profile, security credentials, and store thresholds.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Profile Card */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <UserIcon className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">Profile Details</h2>
          </div>
          <form onSubmit={handleSaveProfile} className="mt-4 space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
              <input
                type="text"
                readOnly
                value={user.username}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 text-slate-500 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact Number</label>
              <input
                type="tel"
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <button
              type="submit"
              disabled={savingProfile}
              className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              {savingProfile ? 'Saving...' : 'Save Profile'}
            </button>
          </form>
        </section>

        {/* Password Card */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Lock className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">Change Password</h2>
          </div>
          <form onSubmit={handleChangePassword} className="mt-4 space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Current Password
              </label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">New Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Confirm New Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <button
              type="submit"
              disabled={savingPassword}
              className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              {savingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </section>
      </div>

      {/* Store Settings (Admin Only) */}
      {user.role === 'admin' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Store className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Store &amp; Alert Configuration (Administrator)
            </h2>
          </div>
          <form onSubmit={handleSaveStore} className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Store Name</label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Currency Symbol
              </label>
              <input
                type="text"
                required
                maxLength={4}
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Expiration Warning Window (Days)
              </label>
              <input
                type="number"
                min="1"
                max="365"
                required
                value={expirationAlertDays}
                onChange={(e) => setExpirationAlertDays(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Default Minimum Stock Threshold
              </label>
              <input
                type="number"
                min="1"
                required
                value={defaultMinStock}
                onChange={(e) => setDefaultMinStock(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={savingStore}
                className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                {savingStore ? 'Saving...' : 'Save Store Preferences'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
