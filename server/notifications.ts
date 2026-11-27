import type { DatabaseSync } from 'node:sqlite';

export function syncInventoryNotifications(db: DatabaseSync, targetProductId?: number): void {
  const settingsRow = db
    .prepare("SELECT value FROM store_settings WHERE key = 'expiration_alert_days'")
    .get() as { value: string } | undefined;
  const alertDays = Math.max(1, Number(settingsRow?.value ?? 30));

  const productsQuery = targetProductId
    ? `SELECT id, product_code, name, quantity, min_stock_level, unit, expiration_date FROM products WHERE id = ?`
    : `SELECT id, product_code, name, quantity, min_stock_level, unit, expiration_date FROM products`;

  const products = (
    targetProductId
      ? db.prepare(productsQuery).all(targetProductId)
      : db.prepare(productsQuery).all()
  ) as Array<{
    id: number;
    product_code: string;
    name: string;
    quantity: number;
    min_stock_level: number;
    unit: string;
    expiration_date: string | null;
  }>;

  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const cutoffDate = new Date(now.getTime() + alertDays * 86400000).toISOString().slice(0, 10);

  const insertNotif = db.prepare(`
    INSERT INTO notifications (product_id, type, title, message, severity, is_read, target_role)
    VALUES (?, ?, ?, ?, ?, 0, 'all')
  `);

  const hasUnread = db.prepare(`
    SELECT id FROM notifications WHERE product_id = ? AND type = ? AND is_read = 0 LIMIT 1
  `);

  const clearCondition = db.prepare(`
    DELETE FROM notifications WHERE product_id = ? AND type = ? AND is_read = 0
  `);

  for (const p of products) {
    // Out of stock check
    if (p.quantity <= 0) {
      clearCondition.run(p.id, 'low_stock');
      if (!hasUnread.get(p.id, 'out_of_stock')) {
        insertNotif.run(
          p.id,
          'out_of_stock',
          `Out of Stock: ${p.name}`,
          `${p.name} (${p.product_code}) has 0 ${p.unit} remaining and requires immediate replenishment.`,
          'critical'
        );
      }
    } else if (p.quantity <= p.min_stock_level) {
      clearCondition.run(p.id, 'out_of_stock');
      if (!hasUnread.get(p.id, 'low_stock')) {
        insertNotif.run(
          p.id,
          'low_stock',
          `Low Stock Alert: ${p.name}`,
          `${p.name} (${p.product_code}) is down to ${p.quantity} ${p.unit} (minimum threshold: ${p.min_stock_level} ${p.unit}).`,
          'warning'
        );
      }
    } else {
      clearCondition.run(p.id, 'out_of_stock');
      clearCondition.run(p.id, 'low_stock');
    }

    // Expiration check
    if (p.expiration_date) {
      if (p.expiration_date < todayIso) {
        clearCondition.run(p.id, 'expiring_soon');
        if (!hasUnread.get(p.id, 'expired')) {
          insertNotif.run(
            p.id,
            'expired',
            `Expired Product: ${p.name}`,
            `${p.name} (${p.product_code}) expired on ${p.expiration_date}. Inspect and remove affected stock.`,
            'critical'
          );
        }
      } else if (p.expiration_date <= cutoffDate) {
        clearCondition.run(p.id, 'expired');
        if (!hasUnread.get(p.id, 'expiring_soon')) {
          insertNotif.run(
            p.id,
            'expiring_soon',
            `Nearing Expiration: ${p.name}`,
            `${p.name} (${p.product_code}) expires on ${p.expiration_date} (within ${alertDays} days).`,
            'warning'
          );
        }
      } else {
        clearCondition.run(p.id, 'expired');
        clearCondition.run(p.id, 'expiring_soon');
      }
    }
  }
}

export function logActivity(
  db: DatabaseSync,
  userId: number | null,
  username: string,
  actionType: string,
  description: string
): void {
  db.prepare(
    'INSERT INTO activity_logs (user_id, username, action_type, description) VALUES (?, ?, ?, ?)'
  ).run(userId, username, actionType, description);
}
