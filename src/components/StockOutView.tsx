import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpFromLine, Search, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Product, StockOutRecord, User } from '../types';

interface StockOutViewProps {
  user: User;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const REASONS = [
  'Customer Sale',
  'Store Restock / Shelf',
  'Damaged / Spoiled',
  'Expired Disposal',
  'Internal Use',
  'Supplier Return',
];

export function StockOutView({ user, onToast }: StockOutViewProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [records, setRecords] = useState<StockOutRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');

  const [productId, setProductId] = useState('');
  const [quantityReleased, setQuantityReleased] = useState('1');
  const [reason, setReason] = useState(REASONS[0]);
  const [dateReleased, setDateReleased] = useState(() => new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [prodRes, recRes] = await Promise.all([
        apiRequest<{ products: Product[] }>('/api/products?sortBy=name&sortDir=asc'),
        apiRequest<{ records: StockOutRecord[] }>('/api/stock-out'),
      ]);
      setProducts(prodRes.products);
      setRecords(recRes.records);
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const selectedProduct = products.find((p) => String(p.id) === productId);
  const qtyNum = Number(quantityReleased || 0);
  const exceedsStock = Boolean(selectedProduct && qtyNum > selectedProduct.quantity);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) {
      onToast('error', 'Please select a product.');
      return;
    }
    if (qtyNum <= 0 || qtyNum > selectedProduct.quantity) {
      onToast(
        'error',
        `Cannot release ${qtyNum} ${selectedProduct.unit}. Available stock is ${selectedProduct.quantity}.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ record: StockOutRecord; newQuantity: number }>('/api/stock-out', {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(productId),
          quantity_released: qtyNum,
          reason,
          date_released: dateReleased,
          remarks,
        }),
      });
      onToast(
        'success',
        `Recorded ${res.record.transaction_code}. Remaining stock: ${res.newQuantity} ${res.record.unit}.`
      );
      setQuantityReleased('1');
      setRemarks('');
      void loadAll();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const filteredRecords = records.filter((r) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      r.transaction_code.toLowerCase().includes(q) ||
      r.product_name.toLowerCase().includes(q) ||
      r.reason.toLowerCase().includes(q) ||
      (r.processed_by_username || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Stock-Out Management</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Record released grocery items while strictly preventing negative inventory balances.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Record Stock-Out Form */}
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <ArrowUpFromLine className="w-4 h-4 text-amber-600" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Record Outgoing Stock
            </h2>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Product Name *</label>
              <select
                required
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              >
                <option value="">Select grocery product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.quantity <= 0}>
                    {p.name} — {p.quantity} {p.unit} available
                  </option>
                ))}
              </select>
              {selectedProduct && (
                <p className="text-xs text-slate-600 mt-1 font-mono-num">
                  Available Stock:{' '}
                  <strong className="text-emerald-700">
                    {selectedProduct.quantity} {selectedProduct.unit}
                  </strong>
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Quantity Released *
                </label>
                <input
                  type="number"
                  min="1"
                  max={selectedProduct ? selectedProduct.quantity : undefined}
                  required
                  value={quantityReleased}
                  onChange={(e) => setQuantityReleased(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Date Released *
                </label>
                <input
                  type="date"
                  required
                  value={dateReleased}
                  onChange={(e) => setDateReleased(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            {exceedsStock && selectedProduct && (
              <div className="flex items-start gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Quantity exceeds available stock ({selectedProduct.quantity}{' '}
                  {selectedProduct.unit}). Negative inventory is blocked.
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason *</label>
              <select
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              >
                {REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Processed By</label>
              <input
                type="text"
                readOnly
                value={user.full_name}
                className="w-full px-3 py-2 text-sm bg-slate-50 text-slate-600 border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Remarks</label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional reference or batch note"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || exceedsStock || !selectedProduct || selectedProduct.quantity <= 0}
              className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60 transition-colors"
            >
              {submitting ? 'Processing...' : 'Record Stock-Out'}
            </button>
          </form>
        </section>

        {/* Stock-Out History Table */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Stock-Out Transaction History
            </h2>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID, product, reason..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-11 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No stock-out transactions recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Transaction ID</th>
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4">Reason</th>
                    <th className="py-3 px-4 text-right">Released</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Processed By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredRecords.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-amber-700 whitespace-nowrap">
                        {r.transaction_code}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{r.product_name}</div>
                        {r.remarks && (
                          <div className="text-xs text-slate-500 truncate max-w-[200px]">
                            {r.remarks}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{r.reason}</td>
                      <td className="py-3 px-4 text-right font-mono-num font-semibold text-amber-700 whitespace-nowrap">
                        -{r.quantity_released} {r.unit}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {r.date_released}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {r.processed_by_name || 'System Seed'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
