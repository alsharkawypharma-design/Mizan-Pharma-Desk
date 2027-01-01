import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { closeDatabase, getDatabaseStatus, initDatabase } from '../main/database';
import { openDatabase } from '../main/database/connection';

let tempDir: string;
let dbPath: string;
let backupDir: string;
let db: DatabaseSync;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mizan-db-test-'));
  dbPath = path.join(tempDir, 'mizan.sqlite');
  backupDir = path.join(tempDir, 'backups');
  db = openDatabase(dbPath);
});

afterEach(() => {
  try {
    db.close();
  } catch {
    // أُغلق الاتصال داخل الاختبار بالفعل
  }
  closeDatabase();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

const REQUIRED_TABLES = [
  'users',
  'shifts',
  'business_days',
  'items',
  'item_barcodes',
  'item_price_history',
  'batches',
  'tracked_packages',
  'sale_invoices',
  'sale_invoice_lines',
  'purchase_invoices',
  'purchase_invoice_lines',
  'return_headers',
  'return_lines',
  'stock_movements',
  'customers',
  'suppliers',
  'customer_ledger',
  'supplier_ledger',
  'treasury_movements',
  'stocktaking_sessions',
  'stocktaking_lines',
  'stock_adjustments',
  'settings',
  'audit_log',
];

function seedBase(db: DatabaseSync): void {
  db.exec(`
    INSERT INTO shifts (user_id, opening_balance_piasters, device_name) VALUES (1, 100000, 'POS-1');
    INSERT INTO items (name_ar, units_per_major, sale_price_piasters) VALUES ('دواء تجريبي', 3, 1500);
    INSERT INTO batches (item_id, batch_number, expiry_date, sale_price_piasters, cost_price_piasters)
      VALUES ((SELECT id FROM items WHERE name_ar = 'دواء تجريبي'), 'B1', '2028-12-31', 1500, 1000);
    INSERT INTO customers (name, credit_limit_piasters, opening_balance_piasters) VALUES ('عميل', 500000, 5000);
    INSERT INTO suppliers (name, opening_balance_piasters) VALUES ('مورد', 0);
  `);
}

describe('المهمة 2: قاعدة البيانات من الصفر', () => {
  it('تنشئ كل الجداول المطلوبة والـ Views من غير أخطاء', () => {
    // نُغلق الاتصال المؤقت ونستخدم initDatabase لتشغيل الهجرة
    db.close();
    const status = initDatabase({ dbPath, backupDir });
    db = openDatabase(dbPath);

    expect(status.integrityCheck).toBe('ok');
    expect(status.schemaVersion).toBe(7);
    const tables = (
      db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all() as Array<{ name: string }>
    ).map((row) => row.name);

    for (const table of REQUIRED_TABLES) {
      expect(tables).toContain(table);
    }
    expect(status.viewCount).toBe(5);
    expect(tables).toContain('schema_migrations');
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('تفرض الأرقام الصحيحة للفلوس والكميات وممنوع تخزين الأرصدة', () => {
    db.close();
    initDatabase({ dbPath, backupDir });
    db = openDatabase(dbPath);

    const columns = db.prepare('PRAGMA table_info(items)').all() as Array<{ name: string; type: string }>;
    expect(columns.some((col) => /stock|balance/i.test(col.name))).toBe(false);

    const allTables = (
      db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).all() as Array<{ name: string }>
    ).map((row) => row.name);

    for (const table of allTables) {
      const cols = db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ type: string }>;
      for (const col of cols) {
        expect(col.type.toUpperCase()).not.toMatch(/REAL|FLOAT|DOUBLE/);
      }
    }

    expect(db.prepare(`SELECT type FROM pragma_table_info('sale_invoice_lines') WHERE name='unit_price_piasters'`).get()).toEqual({ type: 'INTEGER' });
    expect(db.prepare(`SELECT type FROM pragma_table_info('sale_invoice_lines') WHERE name='unit_cost_piasters'`).get()).toEqual({ type: 'INTEGER' });
    expect(db.prepare(`SELECT type FROM pragma_table_info('stock_movements') WHERE name='quantity_delta'`).get()).toEqual({ type: 'INTEGER' });
  });

  it('تحسب الأرصدة من الحركات بالصحيح (كميات وفلوس)', () => {
    db.close();
    initDatabase({ dbPath, backupDir });
    db = openDatabase(dbPath);
    seedBase(db);

    db.exec(`
      INSERT INTO stock_movements (item_id, batch_id, movement_type, quantity_delta, document_type, created_by_user_id, shift_id)
        VALUES ((SELECT id FROM items WHERE name_ar = 'دواء تجريبي'), (SELECT id FROM batches WHERE batch_number = 'B1'), 'opening', 10, 'opening', 1, 1),
               ((SELECT id FROM items WHERE name_ar = 'دواء تجريبي'), (SELECT id FROM batches WHERE batch_number = 'B1'), 'sale', -3, 'sale_invoice', 1, 1);
      INSERT INTO customer_ledger (customer_id, entry_type, amount_piasters, document_type, created_by_user_id, shift_id)
        VALUES (1, 'sale_credit', 12000, 'sale_invoice', 1, 1),
               (1, 'payment', -2000, 'treasury_movement', 1, 1);
      INSERT INTO supplier_ledger (supplier_id, entry_type, amount_piasters, document_type, created_by_user_id, shift_id)
        VALUES (1, 'purchase_credit', 8000, 'purchase_invoice', 1, 1),
               (1, 'payment', -3000, 'treasury_movement', 1, 1);
      INSERT INTO treasury_movements (movement_type, amount_piasters, created_by_user_id, shift_id)
        VALUES ('opening', 100000, 1, 1),
               ('sale_cash', 25000, 1, 1),
               ('expense', -4000, 1, 1),
               ('supplier_payment', -6000, 1, 1);
    `);

    expect(db.prepare("SELECT stock_minor FROM v_item_stock WHERE item_id = (SELECT id FROM items WHERE name_ar = 'دواء تجريبي')").get()).toEqual({ stock_minor: 7 });
    expect(db.prepare("SELECT stock_minor FROM v_batch_stock WHERE batch_id = (SELECT id FROM batches WHERE batch_number = 'B1')").get()).toEqual({ stock_minor: 7 });
    expect(db.prepare('SELECT balance_piasters FROM v_customer_balance WHERE customer_id = 1').get()).toEqual({ balance_piasters: 15000 });
    expect(db.prepare('SELECT balance_piasters FROM v_supplier_balance WHERE supplier_id = 1').get()).toEqual({ balance_piasters: 5000 });
    expect(db.prepare('SELECT balance_piasters FROM v_treasury_balance').get()).toEqual({ balance_piasters: 115000 });
  });

  it('يمنع تعديل أو حذف الفواتير المحفوظة وحركات المخزون', () => {
    db.close();
    initDatabase({ dbPath, backupDir });
    db = openDatabase(dbPath);
    seedBase(db);

    db.exec(`
      INSERT INTO sale_invoices (invoice_number, cashier_user_id, subtotal_piasters, discount_piasters, net_piasters, payment_method, paid_piasters, created_by_user_id, shift_id)
        VALUES ('INV-1', 1, 1500, 0, 1500, 'cash', 1500, 1, 1);
      INSERT INTO sale_invoice_lines (invoice_id, line_number, item_id, batch_id, quantity_minor, unit_price_piasters, unit_cost_piasters, line_net_piasters)
        VALUES (1, 1, (SELECT id FROM items WHERE name_ar = 'دواء تجريبي'), (SELECT id FROM batches WHERE batch_number = 'B1'), 1, 1500, 1000, 1500);
      INSERT INTO purchase_invoices (invoice_number, supplier_id, status, created_by_user_id, shift_id)
        VALUES ('PUR-1', 1, 'draft', 1, 1);
      INSERT INTO purchase_invoice_lines (invoice_id, line_number, item_id, batch_number, expiry_date, quantity_minor, unit_cost_piasters, unit_sale_price_piasters)
        VALUES (1, 1, (SELECT id FROM items WHERE name_ar = 'دواء تجريبي'), 'B2', '2029-01-01', 10, 1000, 1500);
    `);

    expect(() => db.exec('DELETE FROM sale_invoices WHERE id = 1')).toThrow(/لا تُحذف/);
    expect(() => db.exec('UPDATE sale_invoices SET net_piasters = 100 WHERE id = 1')).toThrow(/لا تُعدّل/);
    expect(() => db.exec('UPDATE sale_invoice_lines SET quantity_minor = 2 WHERE id = 1')).toThrow(/لا تُعدّل/);
    expect(() => db.exec('DELETE FROM sale_invoice_lines WHERE id = 1')).toThrow(/لا تُحذف/);

    // الإلغاء المسجل مسموح به كتغيير حالة فقط
    expect(() => db.exec("UPDATE sale_invoices SET status = 'voided' WHERE id = 1")).not.toThrow();

    // تعديل مسودة الشراء مسموح، وبعد الاعتماد يُمنع
    expect(() => db.exec('UPDATE purchase_invoice_lines SET quantity_minor = 12 WHERE id = 1')).not.toThrow();
    db.exec("UPDATE purchase_invoices SET status = 'posted' WHERE id = 1");
    expect(() => db.exec('UPDATE purchase_invoice_lines SET quantity_minor = 13 WHERE id = 1')).toThrow(/لا تُعدّل/);
    expect(() => db.exec('DELETE FROM purchase_invoices WHERE id = 1')).toThrow(/لا تُحذف/);

    db.exec(`INSERT INTO stock_movements (item_id, batch_id, movement_type, quantity_delta, document_type)
      VALUES ((SELECT id FROM items WHERE name_ar = 'دواء تجريبي'), (SELECT id FROM batches WHERE batch_number = 'B1'), 'opening', 5, 'opening')`);
    expect(() => db.exec('UPDATE stock_movements SET quantity_delta = 6 WHERE id = 1')).toThrow(/غير قابل للتعديل/);
    expect(() => db.exec('DELETE FROM stock_movements WHERE id = 1')).toThrow(/غير قابل للحذف/);
  });

  it('يعمل نسخة احتياطية قبل الهجرة ولا يعيد تطبيقها عند إعادة التشغيل', () => {
    db.close();
    const first = initDatabase({ dbPath, backupDir });
    expect(first.migration?.applied).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(first.migration?.backups).toHaveLength(7);
    expect(fs.existsSync(first.migration!.backups[0])).toBe(true);

    const backupCheck = openDatabase(first.migration!.backups[0]);
    expect(backupCheck.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
    backupCheck.close();

    closeDatabase();
    const second = initDatabase({ dbPath, backupDir });
    expect(second.migration?.applied).toEqual([]);
    expect(second.migration?.backups).toHaveLength(0);
    expect(second.schemaVersion).toBe(7);
    expect(getDatabaseStatus(dbPath).tableCount).toBe(REQUIRED_TABLES.length + 1);
  });

  it('يفعّل المفاتيح الخارجية ويرفض الحفظ الجزئي للفاتورة', () => {
    db.close();
    initDatabase({ dbPath, backupDir });
    db = openDatabase(dbPath);
    seedBase(db);

    expect(db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
    expect(() => {
      db.exec('BEGIN');
      try {
        db.exec(`INSERT INTO sale_invoices (invoice_number, cashier_user_id, subtotal_piasters, net_piasters, payment_method, created_by_user_id, shift_id)
          VALUES ('INV-2', 1, 1500, 1500, 'cash', 1, 1)`);
        db.exec(`INSERT INTO sale_invoice_lines (invoice_id, line_number, item_id, batch_id, quantity_minor, unit_price_piasters, unit_cost_piasters, line_net_piasters)
          VALUES (1, 1, 999, 1, 1, 1500, 1000, 1500)`);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }).toThrow();

    expect(db.prepare('SELECT COUNT(*) AS n FROM sale_invoices').get()).toEqual({ n: 0 });
  });
});
