import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  type AuthedRequest,
  clearSessionCookie,
  createAuthMiddleware,
  hashPassword,
  requireAdmin,
  setSessionCookie,
  signDownloadToken,
  signSessionToken,
  verifyDownloadToken,
  verifyPassword,
} from './server/auth.ts';
import { initDatabase } from './server/db.ts';
import { logActivity, syncInventoryNotifications } from './server/notifications.ts';
import {
  buildReportData,
  generateExcelBuffer,
  generatePdfBuffer,
  generatePrintableHtml,
} from './server/reports.ts';

const PORT = Number(process.env.PORT || 3000);
const db = initDatabase();
const requireAuth = createAuthMiddleware(db);

const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const allowedExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt = allowedExtensions.has(ext) ? ext : '.jpg';
      cb(null, `prod_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${safeExt}`);
    },
  }),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowedMimes.has(file.mimetype) || !allowedExtensions.has(ext)) {
      cb(new Error('Only JPG, PNG, and WEBP images up to 3MB are allowed.'));
      return;
    }
    cb(null, true);
  },
});

function getStoreSettings(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM store_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

function nextCode(prefix: string, table: 'products' | 'suppliers' | 'stock_in' | 'stock_out', col: string): string {
  const row = db.prepare(`SELECT MAX(id) as maxId FROM ${table}`).get() as { maxId: number | null };
  const nextNum = (row?.maxId ?? 0) + 1;
  if (table === 'products') {
    return `${prefix}-${1000 + nextNum}`;
  }
  if (table === 'suppliers') {
    return `${prefix}-${String(nextNum).padStart(3, '0')}`;
  }
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${prefix}-${datePart}-${String(nextNum).padStart(3, '0')}`;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Serve uploaded images safely
  app.use('/uploads', express.static(uploadsDir));

  // Health / setup status
  app.get('/api/auth/setup-status', (_req, res) => {
    const adminCount = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }
    ).c;
    const settings = getStoreSettings();
    res.json({
      needsAdminSetup: adminCount === 0,
      storeName: settings.store_name || 'IMSGROCERY APP',
    });
  });

  // One-time First-Run Administrator setup
  app.post('/api/auth/setup-admin', (req, res) => {
    const adminCount = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }
    ).c;
    if (adminCount > 0) {
      res.status(409).json({ error: 'Administrator account has already been initialized.' });
      return;
    }

    const { full_name, username, email, contact_number, password } = req.body ?? {};
    const cleanName = String(full_name || '').trim();
    const cleanUser = String(username || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(contact_number || '').trim();
    const rawPass = String(password || '');

    if (!cleanName || !cleanUser || !cleanEmail || rawPass.length < 6) {
      res.status(400).json({
        error: 'Full name, username, valid email, and password (min 6 characters) are required.',
      });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
      .get(cleanUser, cleanEmail);
    if (existing) {
      res.status(409).json({ error: 'Username or email already exists.' });
      return;
    }

    const hash = hashPassword(rawPass);
    const info = db
      .prepare(
        `INSERT INTO users (full_name, username, email, contact_number, password_hash, role, status)
         VALUES (?, ?, ?, ?, ?, 'admin', 'active')`
      )
      .run(cleanName, cleanUser, cleanEmail, cleanPhone, hash);

    const userId = Number(info.lastInsertRowid);
    const user = db
      .prepare('SELECT id, full_name, username, email, contact_number, role, status FROM users WHERE id = ?')
      .get(userId) as {
      id: number;
      full_name: string;
      username: string;
      email: string;
      contact_number: string;
      role: 'admin' | 'staff';
      status: 'active' | 'inactive';
    };

    logActivity(db, user.id, user.username, 'SETUP', 'Initialized primary store administrator account');
    const token = signSessionToken(user.id, user.role, 60 * 60 * 24);
    res.status(201).json({ user, token });
  });

  // Public Staff Registration (Always defaults to 'staff' role)
  app.post('/api/auth/register', (req, res) => {
    const { full_name, username, email, contact_number, password } = req.body ?? {};
    const cleanName = String(full_name || '').trim();
    const cleanUser = String(username || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(contact_number || '').trim();
    const rawPass = String(password || '');

    if (!cleanName || cleanUser.length < 3 || !cleanEmail.includes('@') || rawPass.length < 6) {
      res.status(400).json({
        error: 'Please provide full name, username (min 3 chars), valid email, and password (min 6 chars).',
      });
      return;
    }

    const dup = db
      .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
      .get(cleanUser, cleanEmail);
    if (dup) {
      res.status(409).json({ error: 'Username or email address is already registered.' });
      return;
    }

    const hash = hashPassword(rawPass);
    const info = db
      .prepare(
        `INSERT INTO users (full_name, username, email, contact_number, password_hash, role, status)
         VALUES (?, ?, ?, ?, ?, 'staff', 'active')`
      )
      .run(cleanName, cleanUser, cleanEmail, cleanPhone, hash);

    const userId = Number(info.lastInsertRowid);
    const user = db
      .prepare('SELECT id, full_name, username, email, contact_number, role, status FROM users WHERE id = ?')
      .get(userId) as {
      id: number;
      full_name: string;
      username: string;
      email: string;
      contact_number: string;
      role: 'admin' | 'staff';
      status: 'active' | 'inactive';
    };

    logActivity(db, user.id, user.username, 'REGISTER', `New staff account registered: ${user.username}`);
    const token = signSessionToken(user.id, user.role, 60 * 60 * 24);
    res.status(201).json({ user, token });
  });

  // Login
  app.post('/api/auth/login', (req, res) => {
    const { identifier, password, rememberMe } = req.body ?? {};
    const cleanId = String(identifier || '').trim();
    const rawPass = String(password || '');

    if (!cleanId || !rawPass) {
      res.status(400).json({ error: 'Username/email and password are required.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT id, full_name, username, email, contact_number, password_hash, role, status
         FROM users WHERE username = ? OR email = ? LIMIT 1`
      )
      .get(cleanId, cleanId.toLowerCase()) as
      | {
          id: number;
          full_name: string;
          username: string;
          email: string;
          contact_number: string;
          password_hash: string;
          role: 'admin' | 'staff';
          status: 'active' | 'inactive';
        }
      | undefined;

    if (!row || !verifyPassword(rawPass, row.password_hash)) {
      res.status(401).json({ error: 'Invalid username/email or password.' });
      return;
    }

    if (row.status !== 'active') {
      res.status(403).json({ error: 'Account is inactive. Please contact an administrator.' });
      return;
    }

    const ttl = rememberMe ? 60 * 60 * 24 * 14 : 60 * 60 * 24;
    const token = signSessionToken(row.id, row.role, ttl);

    if (rememberMe) {
      setSessionCookie(res, token, ttl);
    } else {
      clearSessionCookie(res);
    }

    logActivity(db, row.id, row.username, 'LOGIN', `${row.role.toUpperCase()} signed into system`);
    const { password_hash: _ph, ...safeUser } = row;
    res.json({ user: safeUser, token });
  });

  // Forgot password request (notifies administrator safely without leaking accounts)
  app.post('/api/auth/forgot-password', (req, res) => {
    const { identifier } = req.body ?? {};
    const cleanId = String(identifier || '').trim();
    if (!cleanId) {
      res.status(400).json({ error: 'Please enter your username or email address.' });
      return;
    }

    const user = db
      .prepare('SELECT id, username, full_name FROM users WHERE username = ? OR email = ? LIMIT 1')
      .get(cleanId, cleanId.toLowerCase()) as { id: number; username: string; full_name: string } | undefined;

    if (user) {
      db.prepare(
        `INSERT INTO notifications (product_id, type, title, message, severity, is_read, target_role)
         VALUES (NULL, 'inventory_update', ?, ?, 'warning', 0, 'admin')`
      ).run(
        `Password Reset Requested: ${user.username}`,
        `${user.full_name} (${user.username}) submitted a password reset request from the login screen.`
      );
      logActivity(db, user.id, user.username, 'PASSWORD_RESET_REQ', 'Requested administrator password reset');
    }

    res.json({
      message:
        'If an active account matches that username or email, your store administrator has been notified to reset your password.',
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.user) {
      logActivity(db, req.user.id, req.user.username, 'LOGOUT', 'Signed out of session');
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user, settings: getStoreSettings() });
  });

  // Dashboard
  app.get('/api/dashboard', requireAuth, (req: AuthedRequest, res) => {
    syncInventoryNotifications(db);
    const isAdmin = req.user?.role === 'admin';
    const userId = req.user?.id ?? 0;

    const prodStats = db
      .prepare(
        `SELECT
          COUNT(*) as totalProducts,
          COALESCE(SUM(quantity), 0) as totalAvailableStock,
          COALESCE(SUM(CASE WHEN quantity > 0 AND quantity <= min_stock_level THEN 1 ELSE 0 END), 0) as lowStockCount,
          COALESCE(SUM(CASE WHEN quantity <= 0 THEN 1 ELSE 0 END), 0) as outOfStockCount,
          COALESCE(SUM(quantity * purchase_price), 0) as totalInventoryValue,
          COALESCE(SUM(quantity * selling_price), 0) as totalRetailValue
         FROM products`
      )
      .get() as Record<string, number>;

    const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
    const staffCount = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'staff'").get() as { c: number }
    ).c;

    const myStockInCount = (
      db.prepare('SELECT COUNT(*) as c FROM stock_in WHERE received_by_user_id = ?').get(userId) as {
        c: number;
      }
    ).c;
    const myStockOutCount = (
      db.prepare('SELECT COUNT(*) as c FROM stock_out WHERE processed_by_user_id = ?').get(userId) as {
        c: number;
      }
    ).c;

    const recentActivities = isAdmin
      ? db
          .prepare('SELECT id, username, action_type, description, created_at FROM activity_logs ORDER BY id DESC LIMIT 8')
          .all()
      : db
          .prepare(
            'SELECT id, username, action_type, description, created_at FROM activity_logs WHERE user_id = ? ORDER BY id DESC LIMIT 8'
          )
          .all(userId);

    const recentProducts = db
      .prepare(
        `SELECT p.id, p.product_code, p.name, p.sku, p.image_url, p.quantity, p.min_stock_level, p.unit, p.selling_price, p.created_at,
                c.name as category_name
         FROM products p
         LEFT JOIN categories c ON p.category_id = c.id
         ORDER BY p.id DESC LIMIT 6`
      )
      .all();

    const lowStockAlerts = db
      .prepare(
        `SELECT p.id, p.product_code, p.name, p.sku, p.quantity, p.min_stock_level, p.unit, c.name as category_name
         FROM products p
         LEFT JOIN categories c ON p.category_id = c.id
         WHERE p.quantity > 0 AND p.quantity <= p.min_stock_level
         ORDER BY p.quantity ASC LIMIT 8`
      )
      .all();

    const outOfStockAlerts = db
      .prepare(
        `SELECT p.id, p.product_code, p.name, p.sku, p.quantity, p.min_stock_level, p.unit, c.name as category_name
         FROM products p
         LEFT JOIN categories c ON p.category_id = c.id
         WHERE p.quantity <= 0
         ORDER BY p.updated_at DESC LIMIT 8`
      )
      .all();

    const categoryBreakdown = db
      .prepare(
        `SELECT c.id, c.name,
                COUNT(p.id) as product_count,
                COALESCE(SUM(p.quantity), 0) as total_units,
                COALESCE(SUM(p.quantity * p.purchase_price), 0) as total_value
         FROM categories c
         LEFT JOIN products p ON p.category_id = c.id
         GROUP BY c.id, c.name
         HAVING COUNT(p.id) > 0
         ORDER BY total_units DESC`
      )
      .all();

    // Monthly Stock-In vs Stock-Out for last 6 months
    const now = new Date();
    const months: Array<{ key: string; label: string }> = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-US', { month: 'short', year: '2-digit' });
      months.push({ key, label });
    }

    const inRows = db
      .prepare(
        `SELECT substr(date_received, 1, 7) as ym, COALESCE(SUM(quantity_received), 0) as total
         FROM stock_in
         GROUP BY ym`
      )
      .all() as Array<{ ym: string; total: number }>;
    const outRows = db
      .prepare(
        `SELECT substr(date_released, 1, 7) as ym, COALESCE(SUM(quantity_released), 0) as total
         FROM stock_out
         GROUP BY ym`
      )
      .all() as Array<{ ym: string; total: number }>;

    const inMap = new Map(inRows.map((r) => [r.ym, r.total]));
    const outMap = new Map(outRows.map((r) => [r.ym, r.total]));

    const monthlyMovement = months.map((m) => ({
      month: m.label,
      stockIn: inMap.get(m.key) ?? 0,
      stockOut: outMap.get(m.key) ?? 0,
    }));

    res.json({
      summary: {
        ...prodStats,
        totalCategories: catCount,
        totalStaff: staffCount,
        myStockInCount,
        myStockOutCount,
      },
      recentActivities,
      recentProducts,
      lowStockAlerts,
      outOfStockAlerts,
      categoryBreakdown,
      monthlyMovement,
      settings: getStoreSettings(),
    });
  });

  // Image Upload
  app.post('/api/upload', requireAuth, (req: AuthedRequest, res) => {
    upload.single('image')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Image upload failed.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No image file provided.' });
        return;
      }
      res.json({ imageUrl: `/uploads/${req.file.filename}` });
    });
  });

  // Products
  app.get('/api/products', requireAuth, (req, res) => {
    const search = String(req.query.search || '').trim();
    const categoryId = String(req.query.categoryId || '').trim();
    const status = String(req.query.status || 'all').trim();
    const sortBy = String(req.query.sortBy || 'created_at');
    const sortDir = String(req.query.sortDir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const sortWhitelist: Record<string, string> = {
      name: 'p.name',
      quantity: 'p.quantity',
      selling_price: 'p.selling_price',
      purchase_price: 'p.purchase_price',
      expiration_date: 'p.expiration_date',
      created_at: 'p.id',
    };
    const orderCol = sortWhitelist[sortBy] || 'p.id';

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (search) {
      const like = `%${search}%`;
      conditions.push('(p.name LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ? OR p.brand LIKE ? OR p.product_code LIKE ?)');
      params.push(like, like, like, like, like);
    }

    if (categoryId && categoryId !== 'all') {
      conditions.push('p.category_id = ?');
      params.push(Number(categoryId));
    }

    const today = new Date().toISOString().slice(0, 10);
    const settings = getStoreSettings();
    const expDays = Math.max(1, Number(settings.expiration_alert_days || 30));
    const cutoff = new Date(Date.now() + expDays * 86400000).toISOString().slice(0, 10);

    if (status === 'in_stock') {
      conditions.push('p.quantity > p.min_stock_level');
    } else if (status === 'low_stock') {
      conditions.push('p.quantity > 0 AND p.quantity <= p.min_stock_level');
    } else if (status === 'out_of_stock') {
      conditions.push('p.quantity <= 0');
    } else if (status === 'expiring') {
      conditions.push('p.expiration_date IS NOT NULL AND p.expiration_date <= ?');
      params.push(cutoff);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT p.*, c.name as category_name, s.name as supplier_name
         FROM products p
         LEFT JOIN categories c ON p.category_id = c.id
         LEFT JOIN suppliers s ON p.supplier_id = s.id
         ${whereSql}
         ORDER BY ${orderCol} ${sortDir}`
      )
      .all(...params);

    res.json({ products: rows, today, cutoff });
  });

  app.get('/api/products/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const product = db
      .prepare(
        `SELECT p.*, c.name as category_name, s.name as supplier_name
         FROM products p
         LEFT JOIN categories c ON p.category_id = c.id
         LEFT JOIN suppliers s ON p.supplier_id = s.id
         WHERE p.id = ?`
      )
      .get(id);

    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const transactions = db
      .prepare(
        `SELECT t.*, u.username, u.full_name
         FROM inventory_transactions t
         LEFT JOIN users u ON t.user_id = u.id
         WHERE t.product_id = ?
         ORDER BY t.id DESC LIMIT 25`
      )
      .all(id);

    res.json({ product, transactions });
  });

  app.post('/api/products', requireAuth, (req: AuthedRequest, res) => {
    const {
      name,
      sku,
      barcode,
      image_url,
      category_id,
      brand,
      supplier_id,
      purchase_price,
      selling_price,
      quantity,
      min_stock_level,
      unit,
      expiration_date,
    } = req.body ?? {};

    const cleanName = String(name || '').trim();
    const cleanSku = String(sku || '').trim();
    const cleanBarcode = String(barcode || '').trim();
    const cleanBrand = String(brand || '').trim();
    const cleanUnit = String(unit || 'pcs').trim();
    const cleanImage = String(image_url || '').trim();
    const catId = Number(category_id);
    const supId = supplier_id ? Number(supplier_id) : null;
    const buyPrice = Number(purchase_price ?? 0);
    const sellPrice = Number(selling_price ?? 0);
    const qty = Math.max(0, Math.floor(Number(quantity ?? 0)));
    const minLvl = Math.max(0, Math.floor(Number(min_stock_level ?? 10)));
    const expDate = expiration_date ? String(expiration_date).trim() : null;

    if (!cleanName || !cleanSku || !cleanBarcode || !catId) {
      res.status(400).json({ error: 'Product name, SKU, barcode, and category are required.' });
      return;
    }
    if (buyPrice < 0 || sellPrice < 0) {
      res.status(400).json({ error: 'Prices cannot be negative.' });
      return;
    }

    const dupSku = db.prepare('SELECT id FROM products WHERE sku = ?').get(cleanSku);
    if (dupSku) {
      res.status(409).json({ error: `SKU "${cleanSku}" already exists. Duplicate SKUs are not allowed.` });
      return;
    }
    const dupBarcode = db.prepare('SELECT id FROM products WHERE barcode = ?').get(cleanBarcode);
    if (dupBarcode) {
      res.status(409).json({
        error: `Barcode "${cleanBarcode}" already exists. Duplicate barcodes are not allowed.`,
      });
      return;
    }

    const productCode = nextCode('PRD', 'products', 'product_code');

    db.exec('BEGIN');
    try {
      const info = db
        .prepare(
          `INSERT INTO products (
            product_code, name, sku, barcode, image_url, category_id, brand, supplier_id,
            purchase_price, selling_price, quantity, min_stock_level, unit, expiration_date
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          productCode,
          cleanName,
          cleanSku,
          cleanBarcode,
          cleanImage,
          catId,
          cleanBrand,
          supId,
          buyPrice,
          sellPrice,
          qty,
          minLvl,
          cleanUnit,
          expDate
        );

      const newId = Number(info.lastInsertRowid);

      if (qty > 0) {
        db.prepare(
          `INSERT INTO inventory_transactions (transaction_code, product_id, type, quantity_change, previous_quantity, new_quantity, user_id, remarks)
           VALUES (?, ?, 'initial', ?, 0, ?, ?, 'Initial product stock')`
        ).run(`INIT-${productCode}`, newId, qty, qty, req.user!.id);
      }

      db.prepare(
        `INSERT INTO notifications (product_id, type, title, message, severity, is_read, target_role)
         VALUES (?, 'new_product', ?, ?, 'info', 0, 'all')`
      ).run(
        newId,
        `New Product Added: ${cleanName}`,
        `${cleanName} (${productCode}) was added with ${qty} ${cleanUnit} by ${req.user!.username}.`
      );

      logActivity(
        db,
        req.user!.id,
        req.user!.username,
        'PRODUCT_CREATE',
        `Added product ${cleanName} (${productCode}, SKU: ${cleanSku})`
      );

      syncInventoryNotifications(db, newId);
      db.exec('COMMIT');

      const created = db
        .prepare(
          `SELECT p.*, c.name as category_name, s.name as supplier_name
           FROM products p
           LEFT JOIN categories c ON p.category_id = c.id
           LEFT JOIN suppliers s ON p.supplier_id = s.id
           WHERE p.id = ?`
        )
        .get(newId);
      res.status(201).json({ product: created });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: (err as Error).message || 'Failed to create product.' });
    }
  });

  app.put('/api/products/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as
      | { id: number; name: string; product_code: string; quantity: number }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const {
      name,
      sku,
      barcode,
      image_url,
      category_id,
      brand,
      supplier_id,
      purchase_price,
      selling_price,
      quantity,
      min_stock_level,
      unit,
      expiration_date,
    } = req.body ?? {};

    const cleanName = String(name || '').trim();
    const cleanSku = String(sku || '').trim();
    const cleanBarcode = String(barcode || '').trim();
    const cleanBrand = String(brand || '').trim();
    const cleanUnit = String(unit || 'pcs').trim();
    const cleanImage = String(image_url || '').trim();
    const catId = Number(category_id);
    const supId = supplier_id ? Number(supplier_id) : null;
    const buyPrice = Number(purchase_price ?? 0);
    const sellPrice = Number(selling_price ?? 0);
    const newQty = Math.max(0, Math.floor(Number(quantity ?? existing.quantity)));
    const minLvl = Math.max(0, Math.floor(Number(min_stock_level ?? 10)));
    const expDate = expiration_date ? String(expiration_date).trim() : null;

    if (!cleanName || !cleanSku || !cleanBarcode || !catId) {
      res.status(400).json({ error: 'Product name, SKU, barcode, and category are required.' });
      return;
    }

    const dupSku = db.prepare('SELECT id FROM products WHERE sku = ? AND id != ?').get(cleanSku, id);
    if (dupSku) {
      res.status(409).json({ error: `SKU "${cleanSku}" belongs to another product.` });
      return;
    }
    const dupBarcode = db
      .prepare('SELECT id FROM products WHERE barcode = ? AND id != ?')
      .get(cleanBarcode, id);
    if (dupBarcode) {
      res.status(409).json({ error: `Barcode "${cleanBarcode}" belongs to another product.` });
      return;
    }

    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE products
         SET name = ?, sku = ?, barcode = ?, image_url = ?, category_id = ?, brand = ?, supplier_id = ?,
             purchase_price = ?, selling_price = ?, quantity = ?, min_stock_level = ?, unit = ?,
             expiration_date = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        cleanName,
        cleanSku,
        cleanBarcode,
        cleanImage,
        catId,
        cleanBrand,
        supId,
        buyPrice,
        sellPrice,
        newQty,
        minLvl,
        cleanUnit,
        expDate,
        id
      );

      if (newQty !== existing.quantity) {
        const diff = newQty - existing.quantity;
        db.prepare(
          `INSERT INTO inventory_transactions (transaction_code, product_id, type, quantity_change, previous_quantity, new_quantity, user_id, remarks)
           VALUES (?, ?, 'adjustment', ?, ?, ?, ?, 'Manual stock update via inventory edit')`
        ).run(`ADJ-${Date.now()}`, id, diff, existing.quantity, newQty, req.user!.id);
      }

      db.prepare(
        `INSERT INTO notifications (product_id, type, title, message, severity, is_read, target_role)
         VALUES (?, 'inventory_update', ?, ?, 'info', 0, 'admin')`
      ).run(
        id,
        `Product Updated: ${cleanName}`,
        `${cleanName} (${existing.product_code}) details updated by ${req.user!.username}.`
      );

      logActivity(
        db,
        req.user!.id,
        req.user!.username,
        'PRODUCT_UPDATE',
        `Updated product ${cleanName} (${existing.product_code})`
      );

      syncInventoryNotifications(db, id);
      db.exec('COMMIT');

      const updated = db
        .prepare(
          `SELECT p.*, c.name as category_name, s.name as supplier_name
           FROM products p
           LEFT JOIN categories c ON p.category_id = c.id
           LEFT JOIN suppliers s ON p.supplier_id = s.id
           WHERE p.id = ?`
        )
        .get(id);
      res.json({ product: updated });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: (err as Error).message || 'Failed to update product.' });
    }
  });

  app.patch('/api/products/:id/stock', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { quantity, remarks } = req.body ?? {};
    const newQty = Math.floor(Number(quantity));

    if (!Number.isFinite(newQty) || newQty < 0) {
      res.status(400).json({ error: 'Quantity must be a non-negative integer.' });
      return;
    }

    const existing = db.prepare('SELECT id, name, product_code, quantity, unit FROM products WHERE id = ?').get(id) as
      | { id: number; name: string; product_code: string; quantity: number; unit: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const diff = newQty - existing.quantity;
    db.exec('BEGIN');
    try {
      db.prepare("UPDATE products SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(newQty, id);
      db.prepare(
        `INSERT INTO inventory_transactions (transaction_code, product_id, type, quantity_change, previous_quantity, new_quantity, user_id, remarks)
         VALUES (?, ?, 'adjustment', ?, ?, ?, ?, ?)`
      ).run(
        `ADJ-${Date.now()}`,
        id,
        diff,
        existing.quantity,
        newQty,
        req.user!.id,
        String(remarks || 'Stock count adjustment').trim()
      );

      logActivity(
        db,
        req.user!.id,
        req.user!.username,
        'STOCK_ADJUST',
        `Adjusted ${existing.name} stock from ${existing.quantity} to ${newQty} ${existing.unit}`
      );
      syncInventoryNotifications(db, id);
      db.exec('COMMIT');
      res.json({ ok: true, quantity: newQty });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: (err as Error).message || 'Failed to update stock.' });
    }
  });

  app.delete('/api/products/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, name, product_code FROM products WHERE id = ?').get(id) as
      | { id: number; name: string; product_code: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    logActivity(
      db,
      req.user!.id,
      req.user!.username,
      'PRODUCT_DELETE',
      `Deleted product ${existing.name} (${existing.product_code})`
    );
    res.json({ ok: true });
  });

  // Categories
  app.get('/api/categories', requireAuth, (_req, res) => {
    const categories = db
      .prepare(
        `SELECT c.*,
                COUNT(p.id) as product_count,
                COALESCE(SUM(p.quantity), 0) as total_units
         FROM categories c
         LEFT JOIN products p ON p.category_id = c.id
         GROUP BY c.id
         ORDER BY c.name ASC`
      )
      .all();
    res.json({ categories });
  });

  app.post('/api/categories', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const dup = db.prepare('SELECT id FROM categories WHERE name = ?').get(name);
    if (dup) {
      res.status(409).json({ error: 'Category already exists.' });
      return;
    }
    const info = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)').run(name, description);
    logActivity(db, req.user!.id, req.user!.username, 'CATEGORY_CREATE', `Created category "${name}"`);
    const created = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(info.lastInsertRowid));
    res.status(201).json({ category: created });
  });

  app.put('/api/categories/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const dup = db.prepare('SELECT id FROM categories WHERE name = ? AND id != ?').get(name, id);
    if (dup) {
      res.status(409).json({ error: 'Another category already uses that name.' });
      return;
    }
    db.prepare("UPDATE categories SET name = ?, description = ?, updated_at = datetime('now') WHERE id = ?").run(
      name,
      description,
      id
    );
    logActivity(db, req.user!.id, req.user!.username, 'CATEGORY_UPDATE', `Updated category "${name}"`);
    const updated = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    res.json({ category: updated });
  });

  app.delete('/api/categories/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const cat = db.prepare('SELECT id, name FROM categories WHERE id = ?').get(id) as
      | { id: number; name: string }
      | undefined;
    if (!cat) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    const inUse = (db.prepare('SELECT COUNT(*) as c FROM products WHERE category_id = ?').get(id) as { c: number }).c;
    if (inUse > 0) {
      res.status(409).json({
        error: `Cannot delete "${cat.name}" because ${inUse} product(s) are assigned to it. Reassign products first.`,
      });
      return;
    }
    db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    logActivity(db, req.user!.id, req.user!.username, 'CATEGORY_DELETE', `Deleted category "${cat.name}"`);
    res.json({ ok: true });
  });

  // Suppliers
  app.get('/api/suppliers', requireAuth, (_req, res) => {
    const suppliers = db
      .prepare(
        `SELECT s.*, COUNT(p.id) as product_count
         FROM suppliers s
         LEFT JOIN products p ON p.supplier_id = s.id
         GROUP BY s.id
         ORDER BY s.name ASC`
      )
      .all();
    res.json({ suppliers });
  });

  app.post('/api/suppliers', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { name, contact_person, phone, email, address, products_supplied } = req.body ?? {};
    const cleanName = String(name || '').trim();
    const cleanContact = String(contact_person || '').trim();
    const cleanPhone = String(phone || '').trim();
    const cleanEmail = String(email || '').trim();
    const cleanAddress = String(address || '').trim();
    const cleanProducts = String(products_supplied || '').trim();

    if (!cleanName || !cleanContact || !cleanPhone) {
      res.status(400).json({ error: 'Supplier name, contact person, and phone number are required.' });
      return;
    }

    const code = nextCode('SUP', 'suppliers', 'supplier_code');
    const info = db
      .prepare(
        `INSERT INTO suppliers (supplier_code, name, contact_person, phone, email, address, products_supplied)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(code, cleanName, cleanContact, cleanPhone, cleanEmail, cleanAddress, cleanProducts);

    logActivity(db, req.user!.id, req.user!.username, 'SUPPLIER_CREATE', `Added supplier ${cleanName} (${code})`);
    const created = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(Number(info.lastInsertRowid));
    res.status(201).json({ supplier: created });
  });

  app.put('/api/suppliers/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { name, contact_person, phone, email, address, products_supplied } = req.body ?? {};
    const cleanName = String(name || '').trim();
    const cleanContact = String(contact_person || '').trim();
    const cleanPhone = String(phone || '').trim();
    const cleanEmail = String(email || '').trim();
    const cleanAddress = String(address || '').trim();
    const cleanProducts = String(products_supplied || '').trim();

    if (!cleanName || !cleanContact || !cleanPhone) {
      res.status(400).json({ error: 'Supplier name, contact person, and phone number are required.' });
      return;
    }

    db.prepare(
      `UPDATE suppliers
       SET name = ?, contact_person = ?, phone = ?, email = ?, address = ?, products_supplied = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(cleanName, cleanContact, cleanPhone, cleanEmail, cleanAddress, cleanProducts, id);

    logActivity(db, req.user!.id, req.user!.username, 'SUPPLIER_UPDATE', `Updated supplier ${cleanName}`);
    const updated = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
    res.json({ supplier: updated });
  });

  app.delete('/api/suppliers/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const sup = db.prepare('SELECT id, name, supplier_code FROM suppliers WHERE id = ?').get(id) as
      | { id: number; name: string; supplier_code: string }
      | undefined;
    if (!sup) {
      res.status(404).json({ error: 'Supplier not found.' });
      return;
    }
    db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
    logActivity(
      db,
      req.user!.id,
      req.user!.username,
      'SUPPLIER_DELETE',
      `Deleted supplier ${sup.name} (${sup.supplier_code})`
    );
    res.json({ ok: true });
  });

  // Stock-In Management
  app.get('/api/stock-in', requireAuth, (_req, res) => {
    const records = db
      .prepare(
        `SELECT si.*, p.name as product_name, p.product_code, p.sku, p.unit,
                s.name as supplier_name, u.full_name as received_by_name, u.username as received_by_username
         FROM stock_in si
         JOIN products p ON si.product_id = p.id
         LEFT JOIN suppliers s ON si.supplier_id = s.id
         LEFT JOIN users u ON si.received_by_user_id = u.id
         ORDER BY si.id DESC`
      )
      .all();
    res.json({ records });
  });

  app.post('/api/stock-in', requireAuth, (req: AuthedRequest, res) => {
    const { product_id, supplier_id, quantity_received, purchase_price, date_received, remarks } = req.body ?? {};
    const prodId = Number(product_id);
    const supId = supplier_id ? Number(supplier_id) : null;
    const qtyIn = Math.floor(Number(quantity_received));
    const buyPrice = Number(purchase_price ?? 0);
    const dateRec = String(date_received || new Date().toISOString().slice(0, 10)).trim();
    const cleanRemarks = String(remarks || '').trim();

    if (!prodId || !Number.isFinite(qtyIn) || qtyIn <= 0) {
      res.status(400).json({ error: 'Select a product and enter a quantity greater than 0.' });
      return;
    }
    if (buyPrice < 0) {
      res.status(400).json({ error: 'Purchase price cannot be negative.' });
      return;
    }

    const product = db
      .prepare('SELECT id, name, product_code, quantity, unit, supplier_id, purchase_price FROM products WHERE id = ?')
      .get(prodId) as
      | {
          id: number;
          name: string;
          product_code: string;
          quantity: number;
          unit: string;
          supplier_id: number | null;
          purchase_price: number;
        }
      | undefined;

    if (!product) {
      res.status(404).json({ error: 'Selected product does not exist.' });
      return;
    }

    const txCode = nextCode('IN', 'stock_in', 'transaction_code');
    const effectiveSup = supId ?? product.supplier_id;
    const effectivePrice = buyPrice > 0 ? buyPrice : product.purchase_price;
    const newQty = product.quantity + qtyIn;

    db.exec('BEGIN');
    try {
      const info = db
        .prepare(
          `INSERT INTO stock_in (transaction_code, product_id, supplier_id, quantity_received, purchase_price, date_received, received_by_user_id, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(txCode, prodId, effectiveSup, qtyIn, effectivePrice, dateRec, req.user!.id, cleanRemarks);

      db.prepare(
        `UPDATE products SET quantity = ?, purchase_price = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(newQty, effectivePrice, prodId);

      db.prepare(
        `INSERT INTO inventory_transactions (transaction_code, product_id, type, quantity_change, previous_quantity, new_quantity, user_id, reference_id, remarks)
         VALUES (?, ?, 'stock_in', ?, ?, ?, ?, ?, ?)`
      ).run(
        txCode,
        prodId,
        qtyIn,
        product.quantity,
        newQty,
        req.user!.id,
        Number(info.lastInsertRowid),
        cleanRemarks || 'Stock-in delivery recorded'
      );

      logActivity(
        db,
        req.user!.id,
        req.user!.username,
        'STOCK_IN',
        `Recorded Stock-In ${txCode}: +${qtyIn} ${product.unit} of ${product.name} (New Stock: ${newQty})`
      );

      syncInventoryNotifications(db, prodId);
      db.exec('COMMIT');

      const record = db
        .prepare(
          `SELECT si.*, p.name as product_name, p.product_code, p.sku, p.unit,
                  s.name as supplier_name, u.full_name as received_by_name, u.username as received_by_username
           FROM stock_in si
           JOIN products p ON si.product_id = p.id
           LEFT JOIN suppliers s ON si.supplier_id = s.id
           LEFT JOIN users u ON si.received_by_user_id = u.id
           WHERE si.id = ?`
        )
        .get(Number(info.lastInsertRowid));
      res.status(201).json({ record, newQuantity: newQty });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: (err as Error).message || 'Failed to record stock-in.' });
    }
  });

  // Stock-Out Management
  app.get('/api/stock-out', requireAuth, (_req, res) => {
    const records = db
      .prepare(
        `SELECT so.*, p.name as product_name, p.product_code, p.sku, p.unit,
                u.full_name as processed_by_name, u.username as processed_by_username
         FROM stock_out so
         JOIN products p ON so.product_id = p.id
         LEFT JOIN users u ON so.processed_by_user_id = u.id
         ORDER BY so.id DESC`
      )
      .all();
    res.json({ records });
  });

  app.post('/api/stock-out', requireAuth, (req: AuthedRequest, res) => {
    const { product_id, quantity_released, reason, date_released, remarks } = req.body ?? {};
    const prodId = Number(product_id);
    const qtyOut = Math.floor(Number(quantity_released));
    const cleanReason = String(reason || '').trim();
    const dateRel = String(date_released || new Date().toISOString().slice(0, 10)).trim();
    const cleanRemarks = String(remarks || '').trim();

    if (!prodId || !Number.isFinite(qtyOut) || qtyOut <= 0 || !cleanReason) {
      res.status(400).json({ error: 'Product, reason, and a quantity greater than 0 are required.' });
      return;
    }

    db.exec('BEGIN');
    try {
      const product = db
        .prepare('SELECT id, name, product_code, quantity, unit FROM products WHERE id = ?')
        .get(prodId) as
        | { id: number; name: string; product_code: string; quantity: number; unit: string }
        | undefined;

      if (!product) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Selected product does not exist.' });
        return;
      }

      if (qtyOut > product.quantity) {
        db.exec('ROLLBACK');
        res.status(400).json({
          error: `Insufficient stock for ${product.name}. Available: ${product.quantity} ${product.unit}, requested: ${qtyOut} ${product.unit}. Negative stock is prohibited.`,
        });
        return;
      }

      const txCode = nextCode('OUT', 'stock_out', 'transaction_code');
      const newQty = product.quantity - qtyOut;

      const info = db
        .prepare(
          `INSERT INTO stock_out (transaction_code, product_id, quantity_released, reason, date_released, processed_by_user_id, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(txCode, prodId, qtyOut, cleanReason, dateRel, req.user!.id, cleanRemarks);

      db.prepare("UPDATE products SET quantity = ?, updated_at = datetime('now') WHERE id = ?").run(newQty, prodId);

      db.prepare(
        `INSERT INTO inventory_transactions (transaction_code, product_id, type, quantity_change, previous_quantity, new_quantity, user_id, reference_id, remarks)
         VALUES (?, ?, 'stock_out', ?, ?, ?, ?, ?, ?)`
      ).run(
        txCode,
        prodId,
        -qtyOut,
        product.quantity,
        newQty,
        req.user!.id,
        Number(info.lastInsertRowid),
        `${cleanReason}${cleanRemarks ? ` — ${cleanRemarks}` : ''}`
      );

      logActivity(
        db,
        req.user!.id,
        req.user!.username,
        'STOCK_OUT',
        `Recorded Stock-Out ${txCode}: -${qtyOut} ${product.unit} of ${product.name} (${cleanReason}, Remaining: ${newQty})`
      );

      syncInventoryNotifications(db, prodId);
      db.exec('COMMIT');

      const record = db
        .prepare(
          `SELECT so.*, p.name as product_name, p.product_code, p.sku, p.unit,
                  u.full_name as processed_by_name, u.username as processed_by_username
           FROM stock_out so
           JOIN products p ON so.product_id = p.id
           LEFT JOIN users u ON so.processed_by_user_id = u.id
           WHERE so.id = ?`
        )
        .get(Number(info.lastInsertRowid));

      res.status(201).json({ record, newQuantity: newQty });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: (err as Error).message || 'Failed to record stock-out.' });
    }
  });

  // Inventory Reports (Admin Only)
  app.get('/api/reports', requireAuth, requireAdmin, (req, res) => {
    const type = String(req.query.type || 'complete');
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const categoryId = String(req.query.categoryId || 'all').trim();

    const settings = getStoreSettings();
    const report = buildReportData(
      db,
      type,
      startDate,
      endDate,
      categoryId,
      settings.currency_symbol || '₱',
      Number(settings.expiration_alert_days || 30)
    );

    res.json({
      type: report.type,
      rows: report.rows,
      today: report.today,
      cutoff: report.cutoff,
      generatedAt: report.generatedAt,
    });
  });

  app.post('/api/reports/export-token', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { type, startDate, endDate, categoryId, format } = req.body ?? {};
    const safeFormat = format === 'xlsx' || format === 'print' ? format : 'pdf';
    const token = signDownloadToken({
      uid: req.user!.id,
      role: req.user!.role,
      type: String(type || 'complete'),
      startDate: String(startDate || '').trim(),
      endDate: String(endDate || '').trim(),
      categoryId: String(categoryId || 'all').trim(),
      format: safeFormat,
    });
    const dateStamp = new Date().toISOString().slice(0, 10);
    const ext = safeFormat === 'xlsx' ? 'xlsx' : safeFormat === 'pdf' ? 'pdf' : 'html';
    const filename = `imsgrocery_${String(type || 'complete')}_${dateStamp}.${ext}`;
    res.json({
      url: `/api/reports/download?token=${encodeURIComponent(token)}`,
      filename,
    });
  });

  app.get('/api/reports/download', async (req, res) => {
    const token = String(req.query.token || '');
    const payload = verifyDownloadToken(token);
    if (!payload || payload.role !== 'admin') {
      res.status(403).send('Download link expired or unauthorized. Please generate the report again.');
      return;
    }

    const user = db
      .prepare('SELECT id, role, status FROM users WHERE id = ?')
      .get(payload.uid) as { id: number; role: string; status: string } | undefined;
    if (!user || user.role !== 'admin' || user.status !== 'active') {
      res.status(403).send('Administrator access required.');
      return;
    }

    const settings = getStoreSettings();
    const storeName = settings.store_name || 'GreenLeaf Central Grocery';
    const report = buildReportData(
      db,
      payload.type,
      payload.startDate,
      payload.endDate,
      payload.categoryId,
      settings.currency_symbol || '₱',
      Number(settings.expiration_alert_days || 30)
    );

    const dateStamp = new Date().toISOString().slice(0, 10);

    if (payload.format === 'print') {
      const html = generatePrintableHtml(storeName, report);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(html);
      return;
    }

    if (payload.format === 'xlsx') {
      const buf = await generateExcelBuffer(storeName, report);
      const filename = `imsgrocery_${report.type}_${dateStamp}.xlsx`;
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'no-store');
      res.send(buf);
      return;
    }

    const buf = generatePdfBuffer(storeName, report);
    const filename = `imsgrocery_${report.type}_${dateStamp}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  });

  // Notifications
  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    syncInventoryNotifications(db);
    const isAdmin = req.user?.role === 'admin';
    const whereSql = isAdmin ? '' : "WHERE target_role IN ('all', 'staff')";
    const notifications = db
      .prepare(
        `SELECT n.*, p.product_code, p.name as product_name
         FROM notifications n
         LEFT JOIN products p ON n.product_id = p.id
         ${whereSql}
         ORDER BY n.is_read ASC, n.id DESC LIMIT 100`
      )
      .all();

    const unreadCount = (
      db
        .prepare(`SELECT COUNT(*) as c FROM notifications ${whereSql ? `${whereSql} AND` : 'WHERE'} is_read = 0`)
        .get() as { c: number }
    ).c;

    res.json({ notifications, unreadCount });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
    if (req.user?.role === 'admin') {
      db.prepare('UPDATE notifications SET is_read = 1').run();
    } else {
      db.prepare("UPDATE notifications SET is_read = 1 WHERE target_role IN ('all', 'staff')").run();
    }
    res.json({ ok: true });
  });

  // Activity Logs (Admin: all, Staff: own)
  app.get('/api/activity-logs', requireAuth, (req: AuthedRequest, res) => {
    const search = String(req.query.search || '').trim();
    const actionType = String(req.query.actionType || 'all').trim();

    const conds: string[] = [];
    const params: Array<string | number> = [];

    if (req.user?.role !== 'admin') {
      conds.push('a.user_id = ?');
      params.push(req.user!.id);
    }
    if (search) {
      conds.push('(a.username LIKE ? OR a.description LIKE ? OR a.action_type LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like);
    }
    if (actionType && actionType !== 'all') {
      conds.push('a.action_type = ?');
      params.push(actionType);
    }

    const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const logs = db
      .prepare(
        `SELECT a.*, u.full_name, u.role
         FROM activity_logs a
         LEFT JOIN users u ON a.user_id = u.id
         ${whereSql}
         ORDER BY a.id DESC LIMIT 200`
      )
      .all(...params);

    res.json({ logs });
  });

  // User Management (Admin Only)
  app.get('/api/users', requireAuth, requireAdmin, (_req, res) => {
    const users = db
      .prepare(
        'SELECT id, full_name, username, email, contact_number, role, status, created_at, updated_at FROM users ORDER BY id DESC'
      )
      .all();
    res.json({ users });
  });

  app.post('/api/users', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { full_name, username, email, contact_number, password, role, status } = req.body ?? {};
    const cleanName = String(full_name || '').trim();
    const cleanUser = String(username || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(contact_number || '').trim();
    const rawPass = String(password || '');
    const cleanRole = role === 'admin' ? 'admin' : 'staff';
    const cleanStatus = status === 'inactive' ? 'inactive' : 'active';

    if (!cleanName || cleanUser.length < 3 || !cleanEmail.includes('@') || rawPass.length < 6) {
      res.status(400).json({ error: 'Full name, username, valid email, and password (min 6 chars) are required.' });
      return;
    }

    const dup = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(cleanUser, cleanEmail);
    if (dup) {
      res.status(409).json({ error: 'Username or email already exists.' });
      return;
    }

    const hash = hashPassword(rawPass);
    const info = db
      .prepare(
        `INSERT INTO users (full_name, username, email, contact_number, password_hash, role, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(cleanName, cleanUser, cleanEmail, cleanPhone, hash, cleanRole, cleanStatus);

    logActivity(
      db,
      req.user!.id,
      req.user!.username,
      'USER_CREATE',
      `Created ${cleanRole} user account: ${cleanUser}`
    );
    const created = db
      .prepare(
        'SELECT id, full_name, username, email, contact_number, role, status, created_at FROM users WHERE id = ?'
      )
      .get(Number(info.lastInsertRowid));
    res.status(201).json({ user: created });
  });

  app.put('/api/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const target = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(id) as
      | { id: number; username: string; role: string }
      | undefined;

    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const { full_name, email, contact_number, role, status, new_password } = req.body ?? {};
    const cleanName = String(full_name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(contact_number || '').trim();
    const cleanRole = role === 'admin' ? 'admin' : 'staff';
    const cleanStatus = status === 'inactive' ? 'inactive' : 'active';

    if (!cleanName || !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Full name and valid email are required.' });
      return;
    }

    if (id === req.user!.id && (cleanRole !== 'admin' || cleanStatus !== 'active')) {
      res.status(400).json({ error: 'You cannot demote or deactivate your own active administrator account.' });
      return;
    }

    const dupEmail = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(cleanEmail, id);
    if (dupEmail) {
      res.status(409).json({ error: 'Email belongs to another user.' });
      return;
    }

    db.prepare(
      `UPDATE users
       SET full_name = ?, email = ?, contact_number = ?, role = ?, status = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(cleanName, cleanEmail, cleanPhone, cleanRole, cleanStatus, id);

    if (new_password && String(new_password).length >= 6) {
      const hash = hashPassword(String(new_password));
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id);
    }

    logActivity(
      db,
      req.user!.id,
      req.user!.username,
      'USER_UPDATE',
      `Updated user ${target.username} (Role: ${cleanRole}, Status: ${cleanStatus})`
    );
    const updated = db
      .prepare(
        'SELECT id, full_name, username, email, contact_number, role, status, created_at FROM users WHERE id = ?'
      )
      .get(id);
    res.json({ user: updated });
  });

  app.delete('/api/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (id === req.user!.id) {
      res.status(400).json({ error: 'You cannot delete your own account.' });
      return;
    }
    const target = db.prepare('SELECT id, username FROM users WHERE id = ?').get(id) as
      | { id: number; username: string }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    logActivity(db, req.user!.id, req.user!.username, 'USER_DELETE', `Deleted user account: ${target.username}`);
    res.json({ ok: true });
  });

  // Settings
  app.get('/api/settings', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user, settings: getStoreSettings() });
  });

  app.put('/api/settings/profile', requireAuth, (req: AuthedRequest, res) => {
    const { full_name, email, contact_number } = req.body ?? {};
    const cleanName = String(full_name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(contact_number || '').trim();

    if (!cleanName || !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Full name and valid email address are required.' });
      return;
    }

    const dup = db
      .prepare('SELECT id FROM users WHERE email = ? AND id != ?')
      .get(cleanEmail, req.user!.id);
    if (dup) {
      res.status(409).json({ error: 'Email is already used by another account.' });
      return;
    }

    db.prepare(
      "UPDATE users SET full_name = ?, email = ?, contact_number = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(cleanName, cleanEmail, cleanPhone, req.user!.id);

    logActivity(db, req.user!.id, req.user!.username, 'PROFILE_UPDATE', 'Updated personal profile details');
    const updated = db
      .prepare('SELECT id, full_name, username, email, contact_number, role, status FROM users WHERE id = ?')
      .get(req.user!.id);
    res.json({ user: updated });
  });

  app.put('/api/settings/password', requireAuth, (req: AuthedRequest, res) => {
    const { current_password, new_password } = req.body ?? {};
    const cur = String(current_password || '');
    const next = String(new_password || '');

    if (!cur || next.length < 6) {
      res.status(400).json({ error: 'Current password and new password (min 6 chars) are required.' });
      return;
    }

    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as {
      password_hash: string;
    };
    if (!verifyPassword(cur, row.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }

    const hash = hashPassword(next);
    db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
      hash,
      req.user!.id
    );
    logActivity(db, req.user!.id, req.user!.username, 'PASSWORD_CHANGE', 'Changed account password');
    res.json({ ok: true });
  });

  app.put('/api/settings/store', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { store_name, currency_symbol, expiration_alert_days, default_min_stock } = req.body ?? {};
    const upsert = db.prepare('INSERT OR REPLACE INTO store_settings (key, value) VALUES (?, ?)');
    upsert.run('store_name', String(store_name || 'GreenLeaf Central Grocery').trim());
    upsert.run('currency_symbol', String(currency_symbol || '₱').trim().slice(0, 4));
    upsert.run('expiration_alert_days', String(Math.max(1, Math.floor(Number(expiration_alert_days || 30)))));
    upsert.run('default_min_stock', String(Math.max(1, Math.floor(Number(default_min_stock || 15)))));

    syncInventoryNotifications(db);
    logActivity(db, req.user!.id, req.user!.username, 'SETTINGS_UPDATE', 'Updated store preferences');
    res.json({ settings: getStoreSettings() });
  });

  // Vite Dev Middleware or Static Production Build
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`IMSGROCERY APP server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
