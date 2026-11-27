import { useEffect, useState } from 'react';
import {
  Package,
  AlertTriangle,
  XCircle,
  ArrowDownToLine,
  ArrowUpFromLine,
  TrendingUp,
  Layers,
  Users,
  ArrowRight,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { DashboardData, NavPage, User } from '../types';
import { ProductImage } from './ProductImage';

interface DashboardViewProps {
  user: User;
  onNavigate: (page: NavPage, preselectProductId?: number) => void;
}

export function DashboardView({ user, onNavigate }: DashboardViewProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<DashboardData>('/api/dashboard');
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-6 text-center">
        <p className="text-sm text-red-700 font-medium">{error || 'Unable to load dashboard.'}</p>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="mt-3 px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
        >
          Retry
        </button>
      </div>
    );
  }

  const { summary, settings } = data;
  const cur = settings.currency_symbol || '₱';
  const isAdmin = user.role === 'admin';

  const maxMonthlyVal = Math.max(
    10,
    ...data.monthlyMovement.flatMap((m) => [m.stockIn, m.stockOut])
  );

  const maxCatUnits = Math.max(1, ...data.categoryBreakdown.map((c) => c.total_units));
  const healthyCount = Math.max(
    0,
    summary.totalProducts - summary.lowStockCount - summary.outOfStockCount
  );
  const totalProdSafe = Math.max(1, summary.totalProducts);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {isAdmin ? 'Administrator Dashboard' : 'Staff Operations Dashboard'}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Live inventory levels, stock alerts, and warehouse movement for {settings.store_name}.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('stock_in')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowDownToLine className="w-4 h-4" />
            <span>Record Stock In</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('stock_out')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowUpFromLine className="w-4 h-4" />
            <span>Record Stock Out</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Grid */}
      {isAdmin ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-4">
          <KpiCard
            label="Total Products"
            value={summary.totalProducts.toLocaleString()}
            sub="Active SKUs"
            icon={<Package className="w-4 h-4 text-emerald-700" />}
            onClick={() => onNavigate('inventory')}
          />
          <KpiCard
            label="Categories"
            value={summary.totalCategories.toLocaleString()}
            sub="Grocery aisles"
            icon={<Layers className="w-4 h-4 text-emerald-700" />}
            onClick={() => onNavigate('categories')}
          />
          <KpiCard
            label="Available Stock"
            value={summary.totalAvailableStock.toLocaleString()}
            sub="Total units on hand"
            icon={<TrendingUp className="w-4 h-4 text-emerald-700" />}
            onClick={() => onNavigate('inventory')}
          />
          <KpiCard
            label="Low Stock"
            value={summary.lowStockCount.toLocaleString()}
            sub="Needs reorder"
            tone={summary.lowStockCount > 0 ? 'warning' : 'neutral'}
            icon={<AlertTriangle className="w-4 h-4 text-amber-600" />}
            onClick={() => onNavigate('inventory')}
          />
          <KpiCard
            label="Out of Stock"
            value={summary.outOfStockCount.toLocaleString()}
            sub="Zero units left"
            tone={summary.outOfStockCount > 0 ? 'critical' : 'neutral'}
            icon={<XCircle className="w-4 h-4 text-red-600" />}
            onClick={() => onNavigate('inventory')}
          />
          <KpiCard
            label="Inventory Value"
            value={`${cur}${summary.totalInventoryValue.toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`}
            sub="At purchase cost"
            icon={<TrendingUp className="w-4 h-4 text-emerald-700" />}
            onClick={() => onNavigate('reports')}
          />
          <KpiCard
            label="Registered Staff"
            value={summary.totalStaff.toLocaleString()}
            sub="Active team members"
            icon={<Users className="w-4 h-4 text-emerald-700" />}
            onClick={() => onNavigate('users')}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          <KpiCard
            label="Total Products"
            value={summary.totalProducts.toLocaleString()}
            sub="Store catalog"
            icon={<Package className="w-4 h-4 text-emerald-700" />}
            onClick={() => onNavigate('inventory')}
          />
          <KpiCard
            label="Available Stock"
            value={summary.totalAvailableStock.toLocaleString()}
            sub="Units in store"
            icon={<TrendingUp className="w-4 h-4 text-emerald-700" />}
            onClick={() => onNavigate('inventory')}
          />
          <KpiCard
            label="Low Stock Alerts"
            value={summary.lowStockCount.toLocaleString()}
            sub="Needs restock"
            tone={summary.lowStockCount > 0 ? 'warning' : 'neutral'}
            icon={<AlertTriangle className="w-4 h-4 text-amber-600" />}
            onClick={() => onNavigate('notifications')}
          />
          <KpiCard
            label="Out of Stock"
            value={summary.outOfStockCount.toLocaleString()}
            sub="Unavailable items"
            tone={summary.outOfStockCount > 0 ? 'critical' : 'neutral'}
            icon={<XCircle className="w-4 h-4 text-red-600" />}
            onClick={() => onNavigate('inventory')}
          />
          <KpiCard
            label="My Stock-In"
            value={summary.myStockInCount.toLocaleString()}
            sub="Deliveries logged"
            icon={<ArrowDownToLine className="w-4 h-4 text-emerald-700" />}
            onClick={() => onNavigate('stock_in')}
          />
          <KpiCard
            label="My Stock-Out"
            value={summary.myStockOutCount.toLocaleString()}
            sub="Releases logged"
            icon={<ArrowUpFromLine className="w-4 h-4 text-emerald-700" />}
            onClick={() => onNavigate('stock_out')}
          />
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Monthly Stock-In & Stock-Out Chart */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-5">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Monthly Stock-In and Stock-Out
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Units received vs released over the last 6 months
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" />
                Stock In
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />
                Stock Out
              </span>
            </div>
          </div>

          <div className="relative h-60 w-full">
            <svg viewBox="0 0 600 220" className="w-full h-full overflow-visible" role="img" aria-label="Monthly Stock-In and Stock-Out Bar Chart">
              {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                const y = 180 - ratio * 150;
                const labelVal = Math.round(ratio * maxMonthlyVal);
                return (
                  <g key={idx}>
                    <line x1="42" x2="585" y1={y} y2={y} stroke="#E2E8F0" strokeWidth="1" strokeDasharray={idx === 0 ? undefined : '3 3'} />
                    <text x="34" y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                      {labelVal}
                    </text>
                  </g>
                );
              })}

              {data.monthlyMovement.map((item, idx) => {
                const groupWidth = (585 - 52) / data.monthlyMovement.length;
                const centerX = 52 + groupWidth * idx + groupWidth / 2;
                const barW = 20;
                const inH = (item.stockIn / maxMonthlyVal) * 150;
                const outH = (item.stockOut / maxMonthlyVal) * 150;
                const isHovered = hoveredMonthIdx === idx;

                return (
                  <g
                    key={item.month}
                    onMouseEnter={() => setHoveredMonthIdx(idx)}
                    onMouseLeave={() => setHoveredMonthIdx(null)}
                    className="cursor-pointer"
                  >
                    {isHovered && (
                      <rect
                        x={centerX - barW - 8}
                        y="18"
                        width={barW * 2 + 20}
                        height="162"
                        rx="6"
                        fill="#F1F5F9"
                      />
                    )}
                    <rect
                      x={centerX - barW - 2}
                      y={180 - inH}
                      width={barW}
                      height={Math.max(2, inH)}
                      rx="3"
                      fill="#16A34A"
                    />
                    <rect
                      x={centerX + 2}
                      y={180 - outH}
                      width={barW}
                      height={Math.max(2, outH)}
                      rx="3"
                      fill="#D97706"
                    />
                    <text
                      x={centerX}
                      y="202"
                      textAnchor="middle"
                      className="fill-slate-600 text-[11px] font-medium"
                    >
                      {item.month}
                    </text>
                  </g>
                );
              })}
            </svg>

            {hoveredMonthIdx !== null && data.monthlyMovement[hoveredMonthIdx] && (
              <div className="absolute top-2 right-2 bg-slate-900 text-white text-xs rounded-lg px-3 py-2 shadow-md pointer-events-none">
                <div className="font-semibold mb-1">{data.monthlyMovement[hoveredMonthIdx].month}</div>
                <div className="flex items-center justify-between gap-4 font-mono-num">
                  <span className="text-emerald-300">Stock In:</span>
                  <span>+{data.monthlyMovement[hoveredMonthIdx].stockIn} units</span>
                </div>
                <div className="flex items-center justify-between gap-4 font-mono-num">
                  <span className="text-amber-300">Stock Out:</span>
                  <span>-{data.monthlyMovement[hoveredMonthIdx].stockOut} units</span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Inventory Overview Chart */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Inventory Overview by Category
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Stock distribution across top active categories
            </p>

            <div className="mt-4 space-y-3">
              {data.categoryBreakdown.slice(0, 6).map((cat) => {
                const pct = Math.round((cat.total_units / maxCatUnits) * 100);
                return (
                  <div key={cat.id}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-slate-700 truncate pr-2">{cat.name}</span>
                      <span className="font-mono-num text-slate-600 shrink-0">
                        {cat.total_units} units · {cat.product_count} SKU{cat.product_count === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
              {data.categoryBreakdown.length === 0 && (
                <p className="text-sm text-slate-500 py-6 text-center">No categorized stock yet.</p>
              )}
            </div>
          </div>

          {/* Stock Health Breakdown */}
          <div className="mt-6 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-2">
              <span>Stock Availability Health</span>
              <span className="font-mono-num">{summary.totalProducts} products</span>
            </div>
            <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-100">
              <div
                className="bg-emerald-600 h-full"
                style={{ width: `${(healthyCount / totalProdSafe) * 100}%` }}
                title={`Healthy: ${healthyCount}`}
              />
              <div
                className="bg-amber-500 h-full"
                style={{ width: `${(summary.lowStockCount / totalProdSafe) * 100}%` }}
                title={`Low Stock: ${summary.lowStockCount}`}
              />
              <div
                className="bg-red-600 h-full"
                style={{ width: `${(summary.outOfStockCount / totalProdSafe) * 100}%` }}
                title={`Out of Stock: ${summary.outOfStockCount}`}
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2.5 text-xs text-slate-600 font-mono-num">
              <span>Healthy: {healthyCount}</span>
              <span>·</span>
              <span className="text-amber-700">Low: {summary.lowStockCount}</span>
              <span>·</span>
              <span className="text-red-700">Out: {summary.outOfStockCount}</span>
            </div>
          </div>
        </section>
      </div>

      {/* Operational Lists Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Low Stock & Out of Stock Alerts */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Low Stock &amp; Out of Stock Alerts
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Products at or below their minimum stock level
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-emerald-700 hover:underline inline-flex items-center gap-1"
            >
              <span>View Inventory</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {data.outOfStockAlerts.map((item) => (
              <div key={`out-${item.id}`} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">{item.name}</div>
                  <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                    <span className="font-mono-num">{item.sku}</span>
                    <span>·</span>
                    <span className="text-red-700 font-medium">Out of Stock (0 {item.unit})</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('stock_in', item.id)}
                  className="px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Restock
                </button>
              </div>
            ))}
            {data.lowStockAlerts.map((item) => (
              <div key={`low-${item.id}`} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">{item.name}</div>
                  <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                    <span className="font-mono-num">{item.sku}</span>
                    <span>·</span>
                    <span className="text-amber-700 font-medium font-mono-num">
                      {item.quantity} / min {item.min_stock_level} {item.unit}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('stock_in', item.id)}
                  className="px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Restock
                </button>
              </div>
            ))}
            {data.outOfStockAlerts.length === 0 && data.lowStockAlerts.length === 0 && (
              <p className="text-sm text-slate-500 py-8 text-center">
                All grocery products are above minimum stock levels.
              </p>
            )}
          </div>
        </section>

        {/* Recently Added Products */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Recently Added Products
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">Newest SKUs registered in inventory</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-emerald-700 hover:underline inline-flex items-center gap-1"
            >
              <span>All Products</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {data.recentProducts.map((p) => (
              <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <ProductImage src={p.image_url} alt={p.name} sizeClass="w-9 h-9" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{p.name}</div>
                    <div className="text-xs text-slate-500 truncate">
                      {p.category_name} · <span className="font-mono-num">{p.product_code}</span>
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-semibold font-mono-num text-slate-900">
                    {p.quantity} {p.unit}
                  </div>
                  <div className="text-xs font-mono-num text-slate-500">
                    {cur}
                    {Number(p.selling_price).toFixed(2)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Recent Inventory Activities */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              {isAdmin ? 'Recent Inventory Activities' : 'My Recent Inventory Activities'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Latest audit trail of stock movements and account actions
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('activity_logs')}
            className="text-xs font-medium text-emerald-700 hover:underline inline-flex items-center gap-1"
          >
            <span>View Full Log</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {data.recentActivities.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">No recent activities recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-4">User</th>
                  <th className="py-2.5 pr-4">Action</th>
                  <th className="py-2.5 pr-4">Description</th>
                  <th className="py-2.5 text-right">Date &amp; Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {data.recentActivities.map((act) => (
                  <tr key={act.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-4 font-medium text-slate-900 whitespace-nowrap">
                      {act.username}
                    </td>
                    <td className="py-2.5 pr-4 text-xs font-mono text-emerald-700 whitespace-nowrap">
                      {act.action_type}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700">{act.description}</td>
                    <td className="py-2.5 text-right text-xs font-mono-num text-slate-500 whitespace-nowrap">
                      {act.created_at}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

interface KpiCardProps {
  label: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
  tone?: 'neutral' | 'warning' | 'critical';
  onClick?: () => void;
}

function KpiCard({ label, value, sub, icon, tone = 'neutral', onClick }: KpiCardProps) {
  const valueColor =
    tone === 'critical'
      ? 'text-red-700'
      : tone === 'warning'
        ? 'text-amber-700'
        : 'text-slate-900';

  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left bg-white border border-slate-200 hover:border-emerald-300 rounded-xl p-4 transition-colors focus-visible:outline-2 focus-visible:outline-emerald-600"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600 truncate">{label}</span>
        {icon}
      </div>
      <div className={`font-mono-num text-2xl font-bold mt-2 ${valueColor}`}>{value}</div>
      <div className="text-xs text-slate-500 mt-1 truncate">{sub}</div>
    </button>
  );
}
