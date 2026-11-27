import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { syncInventoryNotifications } from './notifications.ts';

export function initDatabase(): DatabaseSync {
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = path.join(dataDir, 'imsgrocery.db');
  const db = new DatabaseSync(dbPath);

  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      contact_number TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      contact_person TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      address TEXT NOT NULL,
      products_supplied TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      sku TEXT NOT NULL UNIQUE COLLATE NOCASE,
      barcode TEXT NOT NULL UNIQUE COLLATE NOCASE,
      image_url TEXT NOT NULL DEFAULT '',
      category_id INTEGER NOT NULL,
      brand TEXT NOT NULL DEFAULT '',
      supplier_id INTEGER,
      purchase_price REAL NOT NULL DEFAULT 0,
      selling_price REAL NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 0,
      min_stock_level INTEGER NOT NULL DEFAULT 10,
      unit TEXT NOT NULL DEFAULT 'pcs',
      expiration_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS stock_in (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_code TEXT NOT NULL UNIQUE,
      product_id INTEGER NOT NULL,
      supplier_id INTEGER,
      quantity_received INTEGER NOT NULL,
      purchase_price REAL NOT NULL DEFAULT 0,
      date_received TEXT NOT NULL,
      received_by_user_id INTEGER,
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE CASCADE,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON UPDATE CASCADE ON DELETE SET NULL,
      FOREIGN KEY (received_by_user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS stock_out (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_code TEXT NOT NULL UNIQUE,
      product_id INTEGER NOT NULL,
      quantity_released INTEGER NOT NULL,
      reason TEXT NOT NULL,
      date_released TEXT NOT NULL,
      processed_by_user_id INTEGER,
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE CASCADE,
      FOREIGN KEY (processed_by_user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS inventory_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_code TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('stock_in', 'stock_out', 'adjustment', 'initial')),
      quantity_change INTEGER NOT NULL,
      previous_quantity INTEGER NOT NULL,
      new_quantity INTEGER NOT NULL,
      user_id INTEGER,
      reference_id INTEGER,
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT NOT NULL,
      action_type TEXT NOT NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER,
      type TEXT NOT NULL CHECK (type IN ('low_stock', 'out_of_stock', 'expiring_soon', 'expired', 'new_product', 'inventory_update')),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
      is_read INTEGER NOT NULL DEFAULT 0,
      target_role TEXT NOT NULL DEFAULT 'all' CHECK (target_role IN ('all', 'admin', 'staff')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS store_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  seedInitialData(db);
  return db;
}

function seedInitialData(db: DatabaseSync): void {
  const settingsDefaults: Array<[string, string]> = [
    ['store_name', 'GreenLeaf Central Grocery'],
    ['currency_symbol', '₱'],
    ['expiration_alert_days', '30'],
    ['default_min_stock', '15'],
  ];
  const insertSetting = db.prepare('INSERT OR IGNORE INTO store_settings (key, value) VALUES (?, ?)');
  for (const [k, v] of settingsDefaults) {
    insertSetting.run(k, v);
  }
  db.prepare("UPDATE store_settings SET value = '₱' WHERE key = 'currency_symbol' AND value = '$'").run();

  const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
  if (catCount === 0) {
    const categories = [
      ['Canned Goods', 'Shelf-stable canned vegetables, meats, soups, and sauces'],
      ['Beverages', 'Juices, bottled water, coffee, tea, and soft drinks'],
      ['Snacks', 'Biscuits, chips, crackers, nuts, and confectionery'],
      ['Dairy Products', 'Fresh milk, cheese, butter, yogurt, and cream'],
      ['Frozen Foods', 'Frozen meats, seafood, vegetables, and ready meals'],
      ['Rice and Grains', 'Jasmine rice, whole grains, oats, flour, and dry pasta'],
      ['Personal Care', 'Soap, shampoo, toothpaste, and daily hygiene essentials'],
      ['Cleaning Supplies', 'Detergents, disinfectants, dishwashing liquids, and paper goods'],
      ['Cooking Ingredients', 'Cooking oils, vinegars, spices, condiments, and seasonings'],
      ['Bread and Bakery', 'Loaf bread, pastries, buns, and baked goods'],
      ['Fruits and Vegetables', 'Fresh produce, leafy greens, and seasonal fruits'],
      ['Other Products', 'General grocery merchandise and miscellaneous stock'],
    ];
    const insertCat = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)');
    for (const [name, desc] of categories) {
      insertCat.run(name, desc);
    }
  }

  const supCount = (db.prepare('SELECT COUNT(*) as c FROM suppliers').get() as { c: number }).c;
  if (supCount === 0) {
    const suppliers = [
      [
        'SUP-001',
        'Harvest Valley Wholesale',
        'Elena Mendoza',
        '+1 (555) 234-8910',
        'orders@harvestvalley.example',
        '420 Meadowbrook Industrial Way, Suite 100',
        'Rice and Grains, Cooking Ingredients, Canned Goods',
      ],
      [
        'SUP-002',
        'MeadowFresh Dairy & Produce',
        'Marcus Vance',
        '+1 (555) 398-4421',
        'dispatch@meadowfresh.example',
        '88 Coldchain Blvd, North Market District',
        'Dairy Products, Fruits and Vegetables, Bread and Bakery',
      ],
      [
        'SUP-003',
        'Pacific Pantry Distributors',
        'Clara Lin',
        '+1 (555) 612-7730',
        'supply@pacificpantry.example',
        '1150 Harbor Logistics Park, Dock 4',
        'Beverages, Snacks, Frozen Foods',
      ],
      [
        'SUP-004',
        'CleanHome Consumer Goods',
        'David Okafor',
        '+1 (555) 740-1188',
        'sales@cleanhome.example',
        '75 Commerce Parkway, Eastgate',
        'Cleaning Supplies, Personal Care, Other Products',
      ],
    ];
    const insertSup = db.prepare(`
      INSERT INTO suppliers (supplier_code, name, contact_person, phone, email, address, products_supplied)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const s of suppliers) {
      insertSup.run(...s);
    }
  }

  const prodCount = (db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c;
  if (prodCount === 0) {
    const getCatId = (name: string) =>
      (db.prepare('SELECT id FROM categories WHERE name = ?').get(name) as { id: number }).id;
    const getSupId = (code: string) =>
      (db.prepare('SELECT id FROM suppliers WHERE supplier_code = ?').get(code) as { id: number }).id;

    const now = new Date();
    const daysFromNow = (d: number) => new Date(now.getTime() + d * 86400000).toISOString().slice(0, 10);

    const seedProducts = [
      {
        code: 'PRD-1001',
        name: 'Aromatic Jasmine Rice 5kg',
        sku: 'GRN-JAS-5KG',
        barcode: '8901001000011',
        image: '/src/assets/images/product_rice_grain_1795771278124.jpg',
        cat: 'Rice and Grains',
        brand: 'Golden Field',
        sup: 'SUP-001',
        buy: 8.5,
        sell: 12.9,
        qty: 64,
        min: 20,
        unit: 'sack',
        exp: daysFromNow(240),
      },
      {
        code: 'PRD-1002',
        name: 'Extra Virgin Olive Oil 500mL',
        sku: 'CKG-OIL-500',
        barcode: '8901001000028',
        image: '/src/assets/images/product_olive_oil_1795771278442.jpg',
        cat: 'Cooking Ingredients',
        brand: "Aurora's Harvest",
        sup: 'SUP-001',
        buy: 6.2,
        sell: 10.5,
        qty: 42,
        min: 15,
        unit: 'bottle',
        exp: daysFromNow(320),
      },
      {
        code: 'PRD-1003',
        name: 'Organic Whole Milk 1L',
        sku: 'DRY-MLK-1L',
        barcode: '8901001000035',
        image: '/src/assets/images/product_milk_carton_1795771278937.jpg',
        cat: 'Dairy Products',
        brand: 'Harvest Valley',
        sup: 'SUP-002',
        buy: 2.1,
        sell: 3.45,
        qty: 12,
        min: 24,
        unit: 'carton',
        exp: daysFromNow(9),
      },
      {
        code: 'PRD-1004',
        name: 'Whole Peeled Tomatoes 400g',
        sku: 'CAN-TOM-400',
        barcode: '8901001000042',
        image: '/src/assets/images/product_canned_tomatoes_1795771278907.jpg',
        cat: 'Canned Goods',
        brand: 'Di Luigi',
        sup: 'SUP-001',
        buy: 1.35,
        sell: 2.4,
        qty: 88,
        min: 25,
        unit: 'can',
        exp: daysFromNow(400),
      },
      {
        code: 'PRD-1005',
        name: 'Cold-Pressed Valencia Orange Juice 1L',
        sku: 'BEV-OJ-1L',
        barcode: '8901001000059',
        image: '',
        cat: 'Beverages',
        brand: 'SunOrchard',
        sup: 'SUP-003',
        buy: 2.6,
        sell: 4.25,
        qty: 8,
        min: 18,
        unit: 'bottle',
        exp: daysFromNow(14),
      },
      {
        code: 'PRD-1006',
        name: 'Sea Salt Kettle Potato Chips 150g',
        sku: 'SNK-CHP-150',
        barcode: '8901001000066',
        image: '',
        cat: 'Snacks',
        brand: 'CrunchCraft',
        sup: 'SUP-003',
        buy: 1.4,
        sell: 2.75,
        qty: 53,
        min: 20,
        unit: 'pack',
        exp: daysFromNow(120),
      },
      {
        code: 'PRD-1007',
        name: 'Whole Wheat Sourdough Loaf 600g',
        sku: 'BKR-SRD-600',
        barcode: '8901001000073',
        image: '',
        cat: 'Bread and Bakery',
        brand: 'Hearthstone',
        sup: 'SUP-002',
        buy: 2.2,
        sell: 3.9,
        qty: 0,
        min: 12,
        unit: 'loaf',
        exp: daysFromNow(-2),
      },
      {
        code: 'PRD-1008',
        name: 'Frozen Wild Salmon Fillets 500g',
        sku: 'FRZ-SLM-500',
        barcode: '8901001000080',
        image: '',
        cat: 'Frozen Foods',
        brand: 'NordicCatch',
        sup: 'SUP-003',
        buy: 7.4,
        sell: 11.8,
        qty: 27,
        min: 10,
        unit: 'pack',
        exp: daysFromNow(180),
      },
      {
        code: 'PRD-1009',
        name: 'Botanical Dishwashing Liquid 750mL',
        sku: 'CLN-DSH-750',
        barcode: '8901001000097',
        image: '',
        cat: 'Cleaning Supplies',
        brand: 'EcoPure',
        sup: 'SUP-004',
        buy: 2.3,
        sell: 4.1,
        qty: 34,
        min: 15,
        unit: 'bottle',
        exp: null,
      },
      {
        code: 'PRD-1010',
        name: 'Baby Spinach Pre-Washed 250g',
        sku: 'PRD-SPN-250',
        barcode: '8901001000103',
        image: '',
        cat: 'Fruits and Vegetables',
        brand: 'GreenLeaf Farms',
        sup: 'SUP-002',
        buy: 1.8,
        sell: 3.2,
        qty: 6,
        min: 15,
        unit: 'pack',
        exp: daysFromNow(5),
      },
    ];

    const insertProd = db.prepare(`
      INSERT INTO products (
        product_code, name, sku, barcode, image_url, category_id, brand, supplier_id,
        purchase_price, selling_price, quantity, min_stock_level, unit, expiration_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const productIds: Record<string, number> = {};
    for (const p of seedProducts) {
      const info = insertProd.run(
        p.code,
        p.name,
        p.sku,
        p.barcode,
        p.image,
        getCatId(p.cat),
        p.brand,
        getSupId(p.sup),
        p.buy,
        p.sell,
        p.qty,
        p.min,
        p.unit,
        p.exp
      );
      productIds[p.code] = Number(info.lastInsertRowid);
    }

    // Seed historical monthly stock-in and stock-out records for the past 6 months
    const insertIn = db.prepare(`
      INSERT INTO stock_in (transaction_code, product_id, supplier_id, quantity_received, purchase_price, date_received, received_by_user_id, remarks)
      VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
    `);
    const insertOut = db.prepare(`
      INSERT INTO stock_out (transaction_code, product_id, quantity_released, reason, date_released, processed_by_user_id, remarks)
      VALUES (?, ?, ?, ?, ?, NULL, ?)
    `);
    const insertTx = db.prepare(`
      INSERT INTO inventory_transactions (transaction_code, product_id, type, quantity_change, previous_quantity, new_quantity, user_id, reference_id, remarks, created_at)
      VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
    `);

    const monthOffsetDate = (monthsAgo: number, day: number) => {
      const d = new Date(now.getFullYear(), now.getMonth() - monthsAgo, day);
      return d.toISOString().slice(0, 10);
    };

    const historicalIn: Array<[string, string, string, number, number, string, string]> = [
      ['IN-SEED-001', 'PRD-1001', 'SUP-001', 80, 8.5, monthOffsetDate(5, 8), 'Opening seasonal grain shipment'],
      ['IN-SEED-002', 'PRD-1004', 'SUP-001', 120, 1.35, monthOffsetDate(4, 12), 'Bulk pantry replenishment'],
      ['IN-SEED-003', 'PRD-1002', 'SUP-001', 60, 6.2, monthOffsetDate(3, 15), 'Mediterranean oil restock'],
      ['IN-SEED-004', 'PRD-1006', 'SUP-003', 95, 1.4, monthOffsetDate(2, 10), 'Snack aisle restock'],
      ['IN-SEED-005', 'PRD-1003', 'SUP-002', 72, 2.1, monthOffsetDate(1, 18), 'Weekly chilled dairy delivery'],
      ['IN-SEED-006', 'PRD-1009', 'SUP-004', 50, 2.3, monthOffsetDate(0, 4), 'Household cleaning supply restock'],
    ];

    const historicalOut: Array<[string, string, number, string, string, string]> = [
      ['OUT-SEED-001', 'PRD-1001', 35, 'Customer Sale', monthOffsetDate(5, 22), 'Retail checkout volume'],
      ['OUT-SEED-002', 'PRD-1004', 48, 'Customer Sale', monthOffsetDate(4, 24), 'Weekly store sales'],
      ['OUT-SEED-003', 'PRD-1002', 26, 'Store Restock / Shelf', monthOffsetDate(3, 21), 'Front display replenishment'],
      ['OUT-SEED-004', 'PRD-1006', 54, 'Customer Sale', monthOffsetDate(2, 19), 'Weekend promotion'],
      ['OUT-SEED-005', 'PRD-1003', 60, 'Customer Sale', monthOffsetDate(1, 25), 'High dairy turnover'],
      ['OUT-SEED-006', 'PRD-1007', 18, 'Expired Disposal', monthOffsetDate(0, 3), 'Cleared expired bakery batch'],
    ];

    for (const [code, prodCode, supCode, qty, price, dt, remarks] of historicalIn) {
      const pid = productIds[prodCode];
      const info = insertIn.run(code, pid, getSupId(supCode), qty, price, dt, remarks);
      insertTx.run(code, pid, 'stock_in', qty, 0, qty, Number(info.lastInsertRowid), remarks, `${dt} 09:30:00`);
    }

    for (const [code, prodCode, qty, reason, dt, remarks] of historicalOut) {
      const pid = productIds[prodCode];
      const info = insertOut.run(code, pid, qty, reason, dt, remarks);
      insertTx.run(code, pid, 'stock_out', -qty, qty + 20, 20, Number(info.lastInsertRowid), remarks, `${dt} 16:15:00`);
    }

    syncInventoryNotifications(db);
  }
}
