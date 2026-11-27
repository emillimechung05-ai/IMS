import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Plus,
  Search,
  Eye,
  Pencil,
  Trash2,
  SlidersHorizontal,
  Upload,
  X,
  AlertTriangle,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Category, InventoryTransaction, Product, Supplier, User } from '../types';
import { ConfirmDialog } from './ConfirmDialog';
import { ProductImage } from './ProductImage';

interface InventoryViewProps {
  user: User;
  currencySymbol: string;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const UNITS = ['pcs', 'kg', 'g', 'L', 'mL', 'pack', 'box', 'sack', 'bottle', 'can', 'carton', 'loaf'];

export function InventoryView({ user, currencySymbol, onToast }: InventoryViewProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [today, setToday] = useState('');
  const [cutoff, setCutoff] = useState('');

  // Filters
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('all');
  const [status, setStatus] = useState('all');
  const [sortOption, setSortOption] = useState('created_at:desc');

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [detailHistory, setDetailHistory] = useState<InventoryTransaction[]>([]);
  const [stockModalProduct, setStockModalProduct] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form state
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [brand, setBrand] = useState('');
  const [formSupplierId, setFormSupplierId] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('0.00');
  const [sellingPrice, setSellingPrice] = useState('0.00');
  const [quantity, setQuantity] = useState('0');
  const [minStockLevel, setMinStockLevel] = useState('15');
  const [unit, setUnit] = useState('pcs');
  const [expirationDate, setExpirationDate] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Stock update state
  const [newStockQty, setNewStockQty] = useState('0');
  const [stockRemarks, setStockRemarks] = useState('');
  const [updatingStock, setUpdatingStock] = useState(false);

  const isAdmin = user.role === 'admin';

  const loadMetadata = async () => {
    try {
      const [catRes, supRes] = await Promise.all([
        apiRequest<{ categories: Category[] }>('/api/categories'),
        apiRequest<{ suppliers: Supplier[] }>('/api/suppliers'),
      ]);
      setCategories(catRes.categories);
      setSuppliers(supRes.suppliers);
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const loadProducts = async () => {
    setLoading(true);
    try {
      const [sortBy, sortDir] = sortOption.split(':');
      const params = new URLSearchParams({
        search,
        categoryId,
        status,
        sortBy: sortBy || 'created_at',
        sortDir: sortDir || 'desc',
      });
      const res = await apiRequest<{ products: Product[]; today: string; cutoff: string }>(
        `/api/products?${params.toString()}`
      );
      setProducts(res.products);
      setToday(res.today);
      setCutoff(res.cutoff);
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMetadata();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadProducts();
    }, 180);
    return () => clearTimeout(timer);
  }, [search, categoryId, status, sortOption]);

  const openAddModal = () => {
    setEditingProduct(null);
    setFormError('');
    setName('');
    setSku('');
    setBarcode('');
    setImageUrl('');
    setFormCategoryId(categories[0]?.id ? String(categories[0].id) : '');
    setBrand('');
    setFormSupplierId('');
    setPurchasePrice('0.00');
    setSellingPrice('0.00');
    setQuantity('0');
    setMinStockLevel('15');
    setUnit('pcs');
    setExpirationDate('');
    setFormOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct(p);
    setFormError('');
    setName(p.name);
    setSku(p.sku);
    setBarcode(p.barcode);
    setImageUrl(p.image_url || '');
    setFormCategoryId(String(p.category_id));
    setBrand(p.brand || '');
    setFormSupplierId(p.supplier_id ? String(p.supplier_id) : '');
    setPurchasePrice(String(p.purchase_price));
    setSellingPrice(String(p.selling_price));
    setQuantity(String(p.quantity));
    setMinStockLevel(String(p.min_stock_level));
    setUnit(p.unit || 'pcs');
    setExpirationDate(p.expiration_date || '');
    setFormOpen(true);
  };

  const openDetails = async (p: Product) => {
    setDetailProduct(p);
    setDetailHistory([]);
    try {
      const res = await apiRequest<{ product: Product; transactions: InventoryTransaction[] }>(
        `/api/products/${p.id}`
      );
      setDetailProduct(res.product);
      setDetailHistory(res.transactions);
    } catch (err) {
      onToast('error', (err as Error).message);
    }
  };

  const openStockModal = (p: Product) => {
    setStockModalProduct(p);
    setNewStockQty(String(p.quantity));
    setStockRemarks('');
  };

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    setFormError('');
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await apiRequest<{ imageUrl: string }>('/api/upload', {
        method: 'POST',
        body: fd,
      });
      setImageUrl(res.imageUrl);
      onToast('success', 'Product image uploaded.');
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const payload = {
        name,
        sku,
        barcode,
        image_url: imageUrl,
        category_id: Number(formCategoryId),
        brand,
        supplier_id: formSupplierId ? Number(formSupplierId) : null,
        purchase_price: Number(purchasePrice),
        selling_price: Number(sellingPrice),
        quantity: Number(quantity),
        min_stock_level: Number(minStockLevel),
        unit,
        expiration_date: expirationDate || null,
      };

      if (editingProduct) {
        await apiRequest(`/api/products/${editingProduct.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('success', `Updated product "${name}".`);
      } else {
        await apiRequest('/api/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('success', `Added product "${name}" to inventory.`);
      }
      setFormOpen(false);
      void loadProducts();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateStock = async (e: FormEvent) => {
    e.preventDefault();
    if (!stockModalProduct) return;
    setUpdatingStock(true);
    try {
      await apiRequest(`/api/products/${stockModalProduct.id}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({
          quantity: Number(newStockQty),
          remarks: stockRemarks || 'Quick stock count update',
        }),
      });
      onToast('success', `Stock quantity updated for ${stockModalProduct.name}.`);
      setStockModalProduct(null);
      void loadProducts();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setUpdatingStock(false);
    }
  };

  const handleDeleteProduct = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/products/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', `Deleted product "${deleteTarget.name}".`);
      setDeleteTarget(null);
      void loadProducts();
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  const renderStockStatus = (p: Product) => {
    if (p.quantity <= 0) {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Out of Stock</span>
        </span>
      );
    }
    if (p.quantity <= p.min_stock_level) {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Low Stock</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>In Stock</span>
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Inventory Management</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Manage grocery SKUs, barcodes, stock thresholds, pricing, and expiration dates.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add New Product</span>
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-5 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, SKU, barcode, brand, or ID..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
          />
        </div>

        <div className="lg:col-span-3">
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            aria-label="Filter by category"
            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by stock status"
            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
          >
            <option value="all">All Stock Status</option>
            <option value="in_stock">In Stock</option>
            <option value="low_stock">Low Stock</option>
            <option value="out_of_stock">Out of Stock</option>
            <option value="expiring">Expiring / Expired</option>
          </select>
        </div>

        <div className="lg:col-span-2">
          <select
            value={sortOption}
            onChange={(e) => setSortOption(e.target.value)}
            aria-label="Sort products"
            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
          >
            <option value="created_at:desc">Newest First</option>
            <option value="name:asc">Name (A-Z)</option>
            <option value="quantity:asc">Stock (Low-High)</option>
            <option value="quantity:desc">Stock (High-Low)</option>
            <option value="selling_price:desc">Price (High-Low)</option>
            <option value="expiration_date:asc">Expiration (Soonest)</option>
          </select>
        </div>
      </div>

      {/* Product Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-slate-900">No grocery products match your filters.</p>
            <p className="text-xs text-slate-500 mt-1">
              Try clearing your search query or add a new grocery item to inventory.
            </p>
            <button
              type="button"
              onClick={openAddModal}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              <Plus className="w-4 h-4" />
              <span>Add First Product</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">SKU / Barcode</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">Purchase / Sell</th>
                  <th className="py-3 px-4 text-right">Stock Qty</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Expiration</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {products.map((p) => {
                  const isExpired = Boolean(p.expiration_date && today && p.expiration_date < today);
                  const isExpiring = Boolean(
                    p.expiration_date && cutoff && p.expiration_date >= today && p.expiration_date <= cutoff
                  );

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <ProductImage src={p.image_url} alt={p.name} sizeClass="w-10 h-10" />
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate max-w-[220px]">
                              {p.name}
                            </div>
                            <div className="text-xs text-slate-500 truncate">
                              <span className="font-mono-num">{p.product_code}</span>
                              {p.brand ? ` · ${p.brand}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-700 whitespace-nowrap">
                        <div>{p.sku}</div>
                        <div className="text-slate-400">{p.barcode}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        <div>{p.category_name}</div>
                        <div className="text-xs text-slate-400 truncate max-w-[150px]">
                          {p.supplier_name || 'No supplier'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num whitespace-nowrap">
                        <div className="text-slate-900 font-medium">
                          {currencySymbol}
                          {Number(p.selling_price).toFixed(2)}
                        </div>
                        <div className="text-xs text-slate-500">
                          Cost: {currencySymbol}
                          {Number(p.purchase_price).toFixed(2)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {p.quantity} <span className="font-normal text-slate-500">{p.unit}</span>
                        </div>
                        <div className="text-xs text-slate-400">Min: {p.min_stock_level}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">{renderStockStatus(p)}</td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono-num text-xs">
                        {p.expiration_date ? (
                          <span
                            className={
                              isExpired
                                ? 'text-red-700 font-semibold'
                                : isExpiring
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-600'
                            }
                          >
                            {p.expiration_date}
                            {isExpired ? ' (Expired)' : isExpiring ? ' (Soon)' : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">N/A</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void openDetails(p)}
                            title="View Product Details"
                            className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openStockModal(p)}
                            title="Update Stock Quantity"
                            className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors"
                          >
                            <SlidersHorizontal className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            title="Edit Product"
                            className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
                              title="Delete Product"
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 shadow-xl my-8">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {editingProduct ? `Edit Product (${editingProduct.product_code})` : 'Add New Product'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700">
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveProduct} className="mt-4 space-y-4">
              {/* Image Upload */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                <ProductImage src={imageUrl} alt={name || 'Product'} sizeClass="w-16 h-16" />
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Product Image (JPG, PNG, WEBP up to 3MB)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingImage ? 'Uploading...' : 'Upload Image'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleImageUpload}
                        className="sr-only"
                      />
                    </label>
                    {imageUrl && (
                      <button
                        type="button"
                        onClick={() => setImageUrl('')}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Remove image
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Organic Brown Rice 2kg"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">SKU (Unique) *</label>
                  <input
                    type="text"
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="e.g. GRN-BRN-2KG"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Barcode (Unique) *
                  </label>
                  <input
                    type="text"
                    required
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="e.g. 8901001000250"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category *</label>
                  <select
                    required
                    value={formCategoryId}
                    onChange={(e) => setFormCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Select category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Brand</label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="e.g. Golden Field"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Supplier</label>
                  <select
                    value={formSupplierId}
                    onChange={(e) => setFormSupplierId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Select supplier (optional)</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.supplier_code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Unit of Measurement *
                  </label>
                  <select
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Purchase Price ({currencySymbol})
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

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Selling Price ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Current Quantity
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Minimum Stock Level
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={minStockLevel}
                    onChange={(e) => setMinStockLevel(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Expiration Date (optional)
                  </label>
                  <input
                    type="date"
                    value={expirationDate}
                    onChange={(e) => setExpirationDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingProduct ? 'Save Changes' : 'Add Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Stock Adjustment Modal */}
      {stockModalProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-display text-base font-bold text-slate-900">
                Update Stock Quantity
              </h3>
              <button
                type="button"
                onClick={() => setStockModalProduct(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdateStock} className="mt-4 space-y-4">
              <div>
                <div className="text-sm font-medium text-slate-900">{stockModalProduct.name}</div>
                <div className="text-xs text-slate-500 font-mono-num mt-0.5">
                  Current Stock: {stockModalProduct.quantity} {stockModalProduct.unit}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  New Physical Stock Quantity ({stockModalProduct.unit})
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={newStockQty}
                  onChange={(e) => setNewStockQty(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Adjustment Remarks
                </label>
                <input
                  type="text"
                  value={stockRemarks}
                  onChange={(e) => setStockRemarks(e.target.value)}
                  placeholder="e.g. Cycle count reconciliation"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStockModalProduct(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updatingStock}
                  className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  {updatingStock ? 'Updating...' : 'Update Quantity'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Product Details Modal */}
      {detailProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 shadow-xl my-8">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-4">
                <ProductImage
                  src={detailProduct.image_url}
                  alt={detailProduct.name}
                  sizeClass="w-16 h-16"
                />
                <div>
                  <div className="text-xs font-mono-num text-emerald-700 font-semibold">
                    {detailProduct.product_code}
                  </div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    {detailProduct.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {detailProduct.category_name} · {detailProduct.brand || 'Unbranded'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailProduct(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 py-4 border-b border-slate-100 text-sm">
              <div>
                <div className="text-xs text-slate-500">SKU</div>
                <div className="font-mono-num font-medium text-slate-900">{detailProduct.sku}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Barcode</div>
                <div className="font-mono-num font-medium text-slate-900">{detailProduct.barcode}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Supplier</div>
                <div className="font-medium text-slate-900">
                  {detailProduct.supplier_name || 'Unassigned'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Current Stock</div>
                <div className="font-mono-num font-semibold text-slate-900">
                  {detailProduct.quantity} {detailProduct.unit} (Min: {detailProduct.min_stock_level})
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Purchase / Selling</div>
                <div className="font-mono-num font-medium text-slate-900">
                  {currencySymbol}
                  {Number(detailProduct.purchase_price).toFixed(2)} / {currencySymbol}
                  {Number(detailProduct.selling_price).toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Expiration Date</div>
                <div className="font-mono-num font-medium text-slate-900">
                  {detailProduct.expiration_date || 'Non-perishable'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Date Added</div>
                <div className="font-mono-num text-xs text-slate-700">{detailProduct.created_at}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Last Updated</div>
                <div className="font-mono-num text-xs text-slate-700">{detailProduct.updated_at}</div>
              </div>
            </div>

            <div className="mt-4">
              <h4 className="text-sm font-semibold text-slate-900 mb-2">
                Recent Stock Movement History
              </h4>
              {detailHistory.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No stock movement entries recorded yet.</p>
              ) : (
                <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3">Ref</th>
                        <th className="py-2 px-3">Type</th>
                        <th className="py-2 px-3 text-right">Change</th>
                        <th className="py-2 px-3 text-right">Result</th>
                        <th className="py-2 px-3">Remarks</th>
                        <th className="py-2 px-3 text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detailHistory.map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-2 px-3 font-mono-num text-slate-700">
                            {tx.transaction_code}
                          </td>
                          <td className="py-2 px-3 capitalize text-slate-700">
                            {tx.type.replace('_', ' ')}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono-num font-semibold ${
                              tx.quantity_change >= 0 ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {tx.quantity_change >= 0 ? `+${tx.quantity_change}` : tx.quantity_change}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num text-slate-900">
                            {tx.new_quantity}
                          </td>
                          <td className="py-2 px-3 text-slate-600 truncate max-w-[160px]">
                            {tx.remarks}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num text-slate-500">
                            {tx.created_at.slice(0, 10)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Product"
        message={
          deleteTarget
            ? `Are you sure you want to permanently remove "${deleteTarget.name}" (${deleteTarget.product_code})? This will also delete its associated stock ledger entries.`
            : ''
        }
        loading={deleting}
        onConfirm={() => void handleDeleteProduct()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
