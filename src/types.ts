export type UserRole = 'admin' | 'staff';

export interface User {
  id: number;
  full_name: string;
  username: string;
  email: string;
  contact_number: string;
  role: UserRole;
  status: 'active' | 'inactive';
  created_at?: string;
}

export interface StoreSettings {
  store_name: string;
  currency_symbol: string;
  expiration_alert_days: string;
  default_min_stock: string;
}

export interface Category {
  id: number;
  name: string;
  description: string;
  product_count?: number;
  total_units?: number;
  created_at: string;
}

export interface Supplier {
  id: number;
  supplier_code: string;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  products_supplied: string;
  product_count?: number;
  created_at: string;
}

export interface Product {
  id: number;
  product_code: string;
  name: string;
  sku: string;
  barcode: string;
  image_url: string;
  category_id: number;
  category_name?: string;
  brand: string;
  supplier_id: number | null;
  supplier_name?: string;
  purchase_price: number;
  selling_price: number;
  quantity: number;
  min_stock_level: number;
  unit: string;
  expiration_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface InventoryTransaction {
  id: number;
  transaction_code: string;
  product_id: number;
  type: 'stock_in' | 'stock_out' | 'adjustment' | 'initial';
  quantity_change: number;
  previous_quantity: number;
  new_quantity: number;
  user_id: number | null;
  username?: string;
  full_name?: string;
  remarks: string;
  created_at: string;
}

export interface StockInRecord {
  id: number;
  transaction_code: string;
  product_id: number;
  product_name: string;
  product_code: string;
  sku: string;
  unit: string;
  supplier_id: number | null;
  supplier_name?: string;
  quantity_received: number;
  purchase_price: number;
  date_received: string;
  received_by_name?: string;
  received_by_username?: string;
  remarks: string;
  created_at: string;
}

export interface StockOutRecord {
  id: number;
  transaction_code: string;
  product_id: number;
  product_name: string;
  product_code: string;
  sku: string;
  unit: string;
  quantity_released: number;
  reason: string;
  date_released: string;
  processed_by_name?: string;
  processed_by_username?: string;
  remarks: string;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  product_id: number | null;
  product_code?: string;
  product_name?: string;
  type: 'low_stock' | 'out_of_stock' | 'expiring_soon' | 'expired' | 'new_product' | 'inventory_update';
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
  is_read: number;
  target_role: 'all' | 'admin' | 'staff';
  created_at: string;
}

export interface ActivityLog {
  id: number;
  user_id: number | null;
  username: string;
  full_name?: string;
  role?: string;
  action_type: string;
  description: string;
  created_at: string;
}

export interface DashboardData {
  summary: {
    totalProducts: number;
    totalCategories: number;
    totalAvailableStock: number;
    lowStockCount: number;
    outOfStockCount: number;
    totalInventoryValue: number;
    totalRetailValue: number;
    totalStaff: number;
    myStockInCount: number;
    myStockOutCount: number;
  };
  recentActivities: ActivityLog[];
  recentProducts: Product[];
  lowStockAlerts: Product[];
  outOfStockAlerts: Product[];
  categoryBreakdown: Array<{
    id: number;
    name: string;
    product_count: number;
    total_units: number;
    total_value: number;
  }>;
  monthlyMovement: Array<{
    month: string;
    stockIn: number;
    stockOut: number;
  }>;
  settings: StoreSettings;
}

export type NavPage =
  | 'dashboard'
  | 'inventory'
  | 'categories'
  | 'suppliers'
  | 'stock_in'
  | 'stock_out'
  | 'reports'
  | 'notifications'
  | 'activity_logs'
  | 'users'
  | 'settings';
