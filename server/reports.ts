import type { DatabaseSync } from 'node:sqlite';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import ExcelJS from 'exceljs';

export interface ReportQueryResult {
  type: string;
  title: string;
  rows: Array<Record<string, unknown>>;
  headers: string[];
  body: string[][];
  generatedAt: string;
  today?: string;
  cutoff?: string;
}

const REPORT_TITLES: Record<string, string> = {
  complete: 'Complete Inventory Report',
  stock_in: 'Stock-In Report',
  stock_out: 'Stock-Out Report',
  low_stock: 'Low-Stock Report',
  out_of_stock: 'Out-of-Stock Report',
  expiration: 'Expired & Near-Expiration Report',
  monthly: 'Monthly Inventory Summary',
};

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildReportData(
  db: DatabaseSync,
  type: string,
  startDate: string,
  endDate: string,
  categoryId: string,
  currencySymbol: string,
  expirationAlertDays: number
): ReportQueryResult {
  const safeType = REPORT_TITLES[type] ? type : 'complete';
  const title = REPORT_TITLES[safeType];
  const expDays = Math.max(1, expirationAlertDays || 30);
  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() + expDays * 86400000).toISOString().slice(0, 10);
  const generatedAt = new Date().toISOString();

  let rows: Array<Record<string, unknown>> = [];

  if (safeType === 'stock_in') {
    const conds: string[] = [];
    const params: Array<string | number> = [];
    if (startDate) {
      conds.push('si.date_received >= ?');
      params.push(startDate);
    }
    if (endDate) {
      conds.push('si.date_received <= ?');
      params.push(endDate);
    }
    if (categoryId && categoryId !== 'all') {
      conds.push('p.category_id = ?');
      params.push(Number(categoryId));
    }
    const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    rows = db
      .prepare(
        `SELECT si.transaction_code, si.date_received, p.product_code, p.name as product_name, c.name as category_name,
                s.name as supplier_name, si.quantity_received, p.unit, si.purchase_price,
                (si.quantity_received * si.purchase_price) as total_cost,
                COALESCE(u.full_name, 'System Seed') as received_by, si.remarks
         FROM stock_in si
         JOIN products p ON si.product_id = p.id
         LEFT JOIN categories c ON p.category_id = c.id
         LEFT JOIN suppliers s ON si.supplier_id = s.id
         LEFT JOIN users u ON si.received_by_user_id = u.id
         ${whereSql}
         ORDER BY si.date_received DESC, si.id DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    return {
      type: safeType,
      title,
      rows,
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
      generatedAt,
    };
  }

  if (safeType === 'stock_out') {
    const conds: string[] = [];
    const params: Array<string | number> = [];
    if (startDate) {
      conds.push('so.date_released >= ?');
      params.push(startDate);
    }
    if (endDate) {
      conds.push('so.date_released <= ?');
      params.push(endDate);
    }
    if (categoryId && categoryId !== 'all') {
      conds.push('p.category_id = ?');
      params.push(Number(categoryId));
    }
    const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    rows = db
      .prepare(
        `SELECT so.transaction_code, so.date_released, p.product_code, p.name as product_name, c.name as category_name,
                so.quantity_released, p.unit, so.reason,
                COALESCE(u.full_name, 'System Seed') as processed_by, so.remarks
         FROM stock_out so
         JOIN products p ON so.product_id = p.id
         LEFT JOIN categories c ON p.category_id = c.id
         LEFT JOIN users u ON so.processed_by_user_id = u.id
         ${whereSql}
         ORDER BY so.date_released DESC, so.id DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    return {
      type: safeType,
      title,
      rows,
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
      generatedAt,
    };
  }

  if (safeType === 'monthly') {
    rows = db
      .prepare(
        `SELECT ym as month,
                SUM(in_qty) as total_stock_in,
                SUM(out_qty) as total_stock_out,
                SUM(in_value) as total_purchase_value
         FROM (
           SELECT substr(date_received, 1, 7) as ym, quantity_received as in_qty, 0 as out_qty, (quantity_received * purchase_price) as in_value
           FROM stock_in
           UNION ALL
           SELECT substr(date_released, 1, 7) as ym, 0 as in_qty, quantity_released as out_qty, 0 as in_value
           FROM stock_out
         )
         GROUP BY ym
         ORDER BY ym DESC`
      )
      .all() as Array<Record<string, unknown>>;

    return {
      type: safeType,
      title,
      rows,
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
      generatedAt,
    };
  }

  const conds: string[] = [];
  const params: Array<string | number> = [];
  if (categoryId && categoryId !== 'all') {
    conds.push('p.category_id = ?');
    params.push(Number(categoryId));
  }
  if (safeType === 'low_stock') {
    conds.push('p.quantity > 0 AND p.quantity <= p.min_stock_level');
  } else if (safeType === 'out_of_stock') {
    conds.push('p.quantity <= 0');
  } else if (safeType === 'expiration') {
    conds.push('p.expiration_date IS NOT NULL AND p.expiration_date <= ?');
    params.push(cutoff);
  }

  const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  rows = db
    .prepare(
      `SELECT p.product_code, p.name, p.sku, p.barcode, c.name as category_name, p.brand,
              COALESCE(s.name, 'Unassigned') as supplier_name,
              p.quantity, p.min_stock_level, p.unit, p.purchase_price, p.selling_price,
              (p.quantity * p.purchase_price) as inventory_value,
              p.expiration_date, p.created_at
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       LEFT JOIN suppliers s ON p.supplier_id = s.id
       ${whereSql}
       ORDER BY p.name ASC`
    )
    .all(...params) as Array<Record<string, unknown>>;

  return {
    type: safeType,
    title,
    rows,
    today,
    cutoff,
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
    generatedAt,
  };
}

export function generatePdfBuffer(storeName: string, report: ReportQueryResult): Buffer {
  const pdfBody = report.body.map((row) => row.map((cell) => cell.replaceAll('₱', 'PHP ')));
  const doc = new jsPDF({ orientation: 'landscape' });
  doc.setFontSize(15);
  doc.text(`${storeName} - ${report.title}`, 14, 16);
  doc.setFontSize(9);
  doc.setTextColor(90);
  doc.text(
    `Generated: ${new Date(report.generatedAt).toLocaleString()} | Records: ${report.rows.length}`,
    14,
    22
  );
  autoTable(doc, {
    startY: 28,
    head: [report.headers],
    body: pdfBody,
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [21, 128, 61] },
  });
  return Buffer.from(doc.output('arraybuffer'));
}

export async function generateExcelBuffer(storeName: string, report: ReportQueryResult): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(report.title.slice(0, 31));
  sheet.addRow([`${storeName} — ${report.title}`]);
  sheet.addRow([`Generated: ${new Date(report.generatedAt).toLocaleString()} | Records: ${report.rows.length}`]);
  sheet.addRow([]);
  const headerRow = sheet.addRow(report.headers);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF15803D' },
  };
  for (const r of report.body) {
    sheet.addRow(r);
  }
  sheet.columns.forEach((col) => {
    col.width = 18;
  });

  const arr = await workbook.xlsx.writeBuffer();
  return Buffer.from(arr);
}

export function generatePrintableHtml(storeName: string, report: ReportQueryResult): string {
  const ths = report.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
  const trs =
    report.body.length === 0
      ? `<tr><td colspan="${report.headers.length}" style="text-align:center;padding:24px;color:#64748b;">No records found for this report.</td></tr>`
      : report.body
          .map(
            (row) =>
              `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
          )
          .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(storeName)} — ${escapeHtml(report.title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 24px; background: #fff; }
    .toolbar { display: flex; gap: 10px; align-items: center; justify-content: space-between; margin-bottom: 20px; padding-bottom: 12px; border-bottom: 1px solid #e2e8f0; }
    .btn { background: #15803d; color: #fff; border: none; padding: 8px 16px; border-radius: 6px; font-size: 13px; font-weight: 600; cursor: pointer; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    .meta { font-size: 12px; color: #475569; margin: 0 0 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: left; }
    th { background: #f1f5f9; font-weight: 600; }
    @media print {
      .toolbar { display: none !important; }
      body { margin: 8mm; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span style="font-size:13px;color:#475569;">IMSGROCERY APP Print View</span>
    <button class="btn" onclick="window.print()">Print Report</button>
  </div>
  <h1>${escapeHtml(storeName)} — ${escapeHtml(report.title)}</h1>
  <p class="meta">Generated: ${escapeHtml(new Date(report.generatedAt).toLocaleString())} · Total Records: ${report.rows.length}</p>
  <table>
    <thead><tr>${ths}</tr></thead>
    <tbody>${trs}</tbody>
  </table>
  <script>
    window.addEventListener('load', function () {
      setTimeout(function () { try { window.print(); } catch (e) {} }, 250);
    });
  </script>
</body>
</html>`;
}
