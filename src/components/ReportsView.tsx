import { useEffect, useState } from 'react';
import { Printer, FileSpreadsheet, FileText, Download, ExternalLink, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { Category } from '../types';

interface ReportsViewProps {
  storeName: string;
  currencySymbol: string;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

type ReportType =
  | 'complete'
  | 'stock_in'
  | 'stock_out'
  | 'low_stock'
  | 'out_of_stock'
  | 'expiration'
  | 'monthly';

const REPORT_TABS: Array<{ id: ReportType; label: string }> = [
  { id: 'complete', label: 'Complete Inventory' },
  { id: 'stock_in', label: 'Stock-In Report' },
  { id: 'stock_out', label: 'Stock-Out Report' },
  { id: 'low_stock', label: 'Low-Stock' },
  { id: 'out_of_stock', label: 'Out-of-Stock' },
  { id: 'expiration', label: 'Expired & Near-Expiry' },
  { id: 'monthly', label: 'Monthly Summary' },
];

interface ReadyActionLink {
  kind: 'pdf' | 'xlsx' | 'print';
  url: string;
  filename: string;
}

export function ReportsView({ storeName, currencySymbol, onToast }: ReportsViewProps) {
  const [reportType, setReportType] = useState<ReportType>('complete');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [categoryId, setCategoryId] = useState('all');
  const [categories, setCategories] = useState<Category[]>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [generatedAt, setGeneratedAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<'pdf' | 'xlsx' | 'print' | null>(null);
  const [readyLink, setReadyLink] = useState<ReadyActionLink | null>(null);

  useEffect(() => {
    apiRequest<{ categories: Category[] }>('/api/categories')
      .then((res) => setCategories(res.categories))
      .catch(() => {});
  }, []);

  const loadReport = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        type: reportType,
        startDate,
        endDate,
        categoryId,
      });
      const res = await apiRequest<{
        type: string;
        rows: Array<Record<string, unknown>>;
        generatedAt: string;
      }>(`/api/reports?${params.toString()}`);
      setRows(res.rows);
      setGeneratedAt(res.generatedAt);
      setReadyLink(null);
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReport();
  }, [reportType, startDate, endDate, categoryId]);

  const activeTitle = REPORT_TABS.find((t) => t.id === reportType)?.label || 'Inventory Report';

  const getColumnsAndBody = (): { headers: string[]; body: string[][] } => {
    if (reportType === 'stock_in') {
      return {
        headers: [
          'Tx ID',
          'Date',
          'Product',
          'Category',
          'Supplier',
          'Qty',
          'Unit Cost',
          'Total Cost',
          'Received By',
        ],
        body: rows.map((r) => [
          String(r.transaction_code ?? ''),
          String(r.date_received ?? ''),
          String(r.product_name ?? ''),
          String(r.category_name ?? ''),
          String(r.supplier_name ?? '—'),
          `${r.quantity_received ?? 0} ${r.unit ?? ''}`,
          `${currencySymbol}${Number(r.purchase_price ?? 0).toFixed(2)}`,
          `${currencySymbol}${Number(r.total_cost ?? 0).toFixed(2)}`,
          String(r.received_by ?? ''),
        ]),
      };
    }
    if (reportType === 'stock_out') {
      return {
        headers: [
          'Tx ID',
          'Date',
          'Product',
          'Category',
          'Qty Released',
          'Reason',
          'Processed By',
          'Remarks',
        ],
        body: rows.map((r) => [
          String(r.transaction_code ?? ''),
          String(r.date_released ?? ''),
          String(r.product_name ?? ''),
          String(r.category_name ?? ''),
          `${r.quantity_released ?? 0} ${r.unit ?? ''}`,
          String(r.reason ?? ''),
          String(r.processed_by ?? ''),
          String(r.remarks ?? ''),
        ]),
      };
    }
    if (reportType === 'monthly') {
      return {
        headers: [
          'Month',
          'Total Stock-In Units',
          'Total Stock-Out Units',
          'Net Change',
          'Total Purchase Value',
        ],
        body: rows.map((r) => {
          const inQ = Number(r.total_stock_in ?? 0);
          const outQ = Number(r.total_stock_out ?? 0);
          return [
            String(r.month ?? ''),
            String(inQ),
            String(outQ),
            String(inQ - outQ),
            `${currencySymbol}${Number(r.total_purchase_value ?? 0).toFixed(2)}`,
          ];
        }),
      };
    }
    return {
      headers: [
        'Code',
        'Product Name',
        'SKU',
        'Category',
        'Stock',
        'Min',
        'Unit Cost',
        'Sell Price',
        'Total Value',
        'Expiration',
      ],
      body: rows.map((r) => [
        String(r.product_code ?? ''),
        String(r.name ?? ''),
        String(r.sku ?? ''),
        String(r.category_name ?? ''),
        `${r.quantity ?? 0} ${r.unit ?? ''}`,
        String(r.min_stock_level ?? 0),
        `${currencySymbol}${Number(r.purchase_price ?? 0).toFixed(2)}`,
        `${currencySymbol}${Number(r.selling_price ?? 0).toFixed(2)}`,
        `${currencySymbol}${Number(r.inventory_value ?? 0).toFixed(2)}`,
        String(r.expiration_date ?? 'N/A'),
      ]),
    };
  };

  const triggerServerExport = async (format: 'pdf' | 'xlsx') => {
    setExporting(format);
    try {
      const res = await apiRequest<{ url: string; filename: string }>(
        '/api/reports/export-token',
        {
          method: 'POST',
          body: JSON.stringify({
            type: reportType,
            startDate,
            endDate,
            categoryId,
            format,
          }),
        }
      );

      setReadyLink({ kind: format, url: res.url, filename: res.filename });

      const a = document.createElement('a');
      a.href = res.url;
      a.download = res.filename;
      a.rel = 'noopener noreferrer';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
      }, 2000);

      onToast(
        'info',
        `Saving ${res.filename}. If your browser blocked the automatic download, click the direct link below.`
      );
    } catch (err) {
      onToast('error', (err as Error).message);
    } finally {
      setExporting(null);
    }
  };

  const handlePrint = async () => {
    setExporting('print');
    try {
      const res = await apiRequest<{ url: string; filename: string }>(
        '/api/reports/export-token',
        {
          method: 'POST',
          body: JSON.stringify({
            type: reportType,
            startDate,
            endDate,
            categoryId,
            format: 'print',
          }),
        }
      );
      setReadyLink({ kind: 'print', url: res.url, filename: res.filename });
    } catch {
      // ignore token error for local print
    } finally {
      setExporting(null);
    }

    try {
      window.print();
    } catch {
      // Fallback handled by readyLink banner
    }
  };

  const { headers, body } = getColumnsAndBody();

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Inventory Reports</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Generate, print, and export real-time inventory, stock movement, and expiration reports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handlePrint()}
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            <span>{exporting === 'print' ? 'Preparing...' : 'Print'}</span>
          </button>
          <button
            type="button"
            onClick={() => void triggerServerExport('xlsx')}
            disabled={rows.length === 0 || exporting !== null}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>{exporting === 'xlsx' ? 'Generating...' : 'Export Excel'}</span>
          </button>
          <button
            type="button"
            onClick={() => void triggerServerExport('pdf')}
            disabled={rows.length === 0 || exporting !== null}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50 whitespace-nowrap"
          >
            <FileText className="w-4 h-4" />
            <span>{exporting === 'pdf' ? 'Generating...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {/* Direct Download / Print Fallback Bar (critical for mobile browsers & iframe sandboxes) */}
      {readyLink && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print">
          <div className="text-sm text-emerald-950">
            {readyLink.kind === 'print' ? (
              <span>
                If your browser or embedded view blocked the print dialog, open the standalone print
                page or save as PDF:
              </span>
            ) : (
              <span>
                Report file <span className="font-mono-num font-semibold">{readyLink.filename}</span>{' '}
                is ready. If it did not appear in your downloads automatically, tap Save File:
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {readyLink.kind === 'print' ? (
              <a
                href={readyLink.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Standalone Print View</span>
              </a>
            ) : (
              <a
                href={readyLink.url}
                download={readyLink.filename}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save File ({readyLink.kind.toUpperCase()})</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => setReadyLink(null)}
              className="p-1 text-emerald-700 hover:text-emerald-900"
              aria-label="Dismiss download bar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Report Type Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white border border-slate-200 rounded-xl no-print">
        {REPORT_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setReportType(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              reportType === t.id
                ? 'bg-emerald-700 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      {reportType !== 'monthly' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 no-print">
          {(reportType === 'stock_in' || reportType === 'stock_out') && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">End Date</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
            </>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Category Filter</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Report Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden print:border-0 print:rounded-none">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              {storeName} — {activeTitle}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono-num">
              Records: {rows.length} · Generated:{' '}
              {generatedAt ? new Date(generatedAt).toLocaleString() : '—'}
            </p>
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : body.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No records match the selected report criteria.
          </div>
        ) : (
          <div className="overflow-x-auto print-table-wrap">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  {headers.map((h) => (
                    <th key={h} className="py-3 px-4 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {body.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className="py-2.5 px-4 text-slate-700 whitespace-nowrap font-mono-num"
                      >
                        {cell}
                      </td>
                    ))}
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
