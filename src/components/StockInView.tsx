import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDownToLine, Search } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Product, StockInRecord, Supplier, User } from '../types';

interface StockInViewProps {
  user: User;
  currencySymbol: string;
  preselectedProductId?: number | null;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function StockInView({
  user,
  currencySymbol,
  preselectedProductId,
  onToast,
}: StockInViewProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [records, setRecords] = useState<StockInRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');

  const [productId, setProductId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [quantityReceived, setQuantityReceived] = useState('10');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [dateReceived, setDateReceived] = useState(() => new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [prodRes, supRes, recRes] = await Promise.all([
        apiRequest<{ products: Product[] }>('/api/products?sortBy=name&sortDir=asc'),
        apiRequest<{ suppliers: Supplier[] }>('/api/suppliers'),
        apiRequest<{ records: StockInRecord[] }>('/api/stock-in'),
      ]);
      setProducts(prodRes.products);
      setSuppliers(supRes.suppliers);
      setRecords(recRes.records);

      if (preselectedProductId) {
        const match = prodRes.products.find((p) => p.id === preselectedProductId);
        if (match) {
          setProductId(String(match.id));
          setSupplierId(match.supplier_id ? String(match.supplier_id) : '');
          setPurchasePrice(String(match.purchase_price));
        }
      }
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [preselectedProductId]);

  const handleProductChange = (val: string) => {
    setProductId(val);
    const p = products.find((item) => String(item.id) === val);
    if (p) {
      setSupplierId(p.supplier_id ? String(p.supplier_id) : '');
      setPurchasePrice(String(p.purchase_price));
    }
  };

  const selectedProduct = products.find((p) => String(p.id) === productId);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!productId) {
      onToast('error', 'Please select a product.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ record: StockInRecord; newQuantity: number }>('/api/stock-in', {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(productId),
          supplier_id: supplierId ? Number(supplierId) : null,
          quantity_received: Number(quantityReceived),
          purchase_price: Number(purchasePrice || 0),
          date_received: dateReceived,
          remarks,
        }),
      });
      onToast(
        'success',
        `Recorded ${res.record.transaction_code}. New stock: ${res.newQuantity} ${res.record.unit}.`
      );
      setQuantityReceived('10');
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
      (r.supplier_name || '').toLowerCase().includes(q) ||
      (r.received_by_username || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Stock-In Management</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Record newly delivered grocery shipments and automatically replenish inventory quantities.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Record Stock-In Form */}
        <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <ArrowDownToLine className="w-4 h-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Record Incoming Stock
            </h2>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Product Name *</label>
              <select
                required
                value={productId}
                onChange={(e) => handleProductChange(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              >
                <option value="">Select grocery product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.quantity} {p.unit} on hand)
                  </option>
                ))}
              </select>
              {selectedProduct && (
                <p className="text-xs text-slate-500 mt-1 font-mono-num">
                  Current Stock: {selectedProduct.quantity} {selectedProduct.unit} · SKU:{' '}
                  {selectedProduct.sku}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Quantity Received *
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={quantityReceived}
                  onChange={(e) => setQuantityReceived(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Unit Purchase Price ({currencySymbol})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supplier</label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              >
                <option value="">Select supplier (optional)</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Date Received *
                </label>
                <input
                  type="date"
                  required
                  value={dateReceived}
                  onChange={(e) => setDateReceived(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Received By</label>
                <input
                  type="text"
                  readOnly
                  value={user.full_name}
                  className="w-full px-3 py-2 text-sm bg-slate-50 text-slate-600 border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Remarks</label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="e.g. Delivery invoice #DR-402"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60 transition-colors"
            >
              {submitting ? 'Recording...' : 'Record Stock-In'}
            </button>
          </form>
        </section>

        {/* Stock-In History Table */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Stock-In Transaction History
            </h2>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID, product, supplier..."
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
              No stock-in transactions recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Transaction ID</th>
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4">Supplier</th>
                    <th className="py-3 px-4 text-right">Qty</th>
                    <th className="py-3 px-4 text-right">Unit Cost</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Received By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredRecords.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-emerald-700 whitespace-nowrap">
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
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {r.supplier_name || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-semibold text-emerald-700 whitespace-nowrap">
                        +{r.quantity_received} {r.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-slate-700 whitespace-nowrap">
                        {currencySymbol}
                        {Number(r.purchase_price).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {r.date_received}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {r.received_by_name || 'System Seed'}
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
