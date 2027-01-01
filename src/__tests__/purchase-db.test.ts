import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initDatabase, closeDatabase, getDatabase } from '../main/database';
import { saveSupplier, savePurchaseInvoice, getPurchaseWorkspaceData } from '../main/database/purchases';
import type { AuthUser } from '../shared/permissions';

function tempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mizan-purchase-'));
  return { dir, dbPath: path.join(dir, 'mizan.sqlite'), backupDir: path.join(dir, 'backups') };
}

const manager: AuthUser = { id: 1, fullName: 'Manager', username: 'admin', role: 'manager', maxDiscountPiasters: 0 };
const cashier: AuthUser = { id: 2, fullName: 'Cashier', username: 'user1', role: 'cashier', maxDiscountPiasters: 5000 };

function seedItem(db = getDatabase()) {
  db.prepare(
    `INSERT INTO items (name_ar, major_unit_name, minor_unit_name, units_per_major, sale_price_piasters, sale_price_2_piasters)
     VALUES ('صنف اختبار', 'علبة', 'شريط', 3, 1000, 1000)`,
  ).run();
  const row = db.prepare('SELECT id FROM items WHERE name_ar = ?').get('صنف اختبار') as { id: number };
  return row.id;
}

describe('purchase DB (task 6)', () => {
  const ctx: { dir?: string } = {};
  afterEach(() => {
    closeDatabase();
    if (ctx.dir) fs.rmSync(ctx.dir, { recursive: true, force: true });
  });

  it('posts invoice: stock increases by qty+bonus and cost is net/total units', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem(db);

    const supplier = saveSupplier(db, manager, { name: 'مورد 1', phone: '', paymentTermsDays: 0, openingBalancePiasters: 0 });
    expect(supplier.ok).toBe(true);

    const result = savePurchaseInvoice(
      db,
      manager,
      {
        supplierId: supplier.supplierId!,
        supplierInvoiceNumber: 'INV-1',
        lines: [
          {
            itemId,
            batchNumber: 'B-1',
            expiryDate: '2029-02-01',
            quantityMinor: 10,
            bonusQuantityMinor: 2,
            // جمهور 10 ج، شراء 4.5 ج => خصم (1000−450)*10 = 5500 قرش، صافي 4500 على 12 وحدة
            discountPiasters: 5500,
            unitPurchasePricePiasters: 450,
            unitSalePricePiasters: 1000,
            gtin: '6221234567890',
          },
        ],
      },
      'post',
      'test-device',
    );
    expect(result.ok).toBe(true);

    const stock = db.prepare('SELECT stock_minor FROM v_item_stock WHERE item_id = ?').get(itemId) as { stock_minor: number };
    expect(stock.stock_minor).toBe(12); // qty + bonus

    const batch = db.prepare('SELECT cost_price_piasters, sale_price_piasters FROM batches WHERE item_id = ?').get(itemId) as {
      cost_price_piasters: number;
      sale_price_piasters: number;
    };
    // net 4500 / 12 units = 375 piasters per minor unit
    expect(batch.cost_price_piasters).toBe(375);
    expect(batch.sale_price_piasters).toBe(1000);

    const movement = db.prepare(`SELECT quantity_delta, movement_type FROM stock_movements WHERE item_id = ?`).get(itemId) as {
      quantity_delta: number;
      movement_type: string;
    };
    expect(movement.movement_type).toBe('purchase');
    expect(movement.quantity_delta).toBe(12);

    expect(result.invoiceId).toBeTypeOf('number');
    const invoice = db.prepare('SELECT status, net_cost_piasters, subtotal_piasters, discount_piasters FROM purchase_invoices WHERE id = ?').get(result.invoiceId as number) as any;
    expect(invoice.status).toBe('posted');
    expect(invoice.subtotal_piasters).toBe(10000);
    expect(invoice.discount_piasters).toBe(5500);
    expect(invoice.net_cost_piasters).toBe(4500);

    const ledger = db.prepare('SELECT amount_piasters, entry_type FROM supplier_ledger WHERE document_id = ?').get(result.invoiceId as number) as {
      amount_piasters: number;
      entry_type: string;
    };
    expect(ledger.entry_type).toBe('purchase_credit');
    expect(ledger.amount_piasters).toBe(4500);
  });

  it('draft does not move stock; posting creates movement', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem(db);
    const supplier = saveSupplier(db, manager, { name: 'مورد 2', phone: '', paymentTermsDays: 0, openingBalancePiasters: 0 });

    const draft = savePurchaseInvoice(
      db,
      manager,
      {
        supplierId: supplier.supplierId!,
        supplierInvoiceNumber: '',
        lines: [
          {
            itemId,
            batchNumber: 'B-2',
            expiryDate: '2029-05-01',
            quantityMinor: 5,
            bonusQuantityMinor: 1,
            discountPiasters: 2500, // (1000−500) × 5، وسعر الجمهور ثابت من بطاقة الصنف
            unitPurchasePricePiasters: 500,
            unitSalePricePiasters: 1000,
          },
        ],
      },
      'draft',
    );
    expect(draft.ok).toBe(true);
    const stock = db.prepare('SELECT stock_minor FROM v_item_stock WHERE item_id = ?').get(itemId) as { stock_minor: number };
    expect(stock.stock_minor).toBe(0);
    const moves = db.prepare('SELECT COUNT(*) AS n FROM stock_movements WHERE item_id = ?').get(itemId) as { n: number };
    expect(moves.n).toBe(0);
  });

  it('rejects cashier (no purchase permission)', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const res = saveSupplier(db, cashier, { name: 'x', phone: '', paymentTermsDays: 0, openingBalancePiasters: 0 });
    expect(res.ok).toBe(false);
  });

  it('rejects discount greater than line gross', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem(db);
    const supplier = saveSupplier(db, manager, { name: 'مورد 3', phone: '', paymentTermsDays: 0, openingBalancePiasters: 0 });
    const result = savePurchaseInvoice(
      db,
      manager,
      {
        supplierId: supplier.supplierId!,
        supplierInvoiceNumber: '',
        lines: [
          {
            itemId,
            batchNumber: 'B-3',
            expiryDate: '2029-05-01',
            quantityMinor: 2,
            bonusQuantityMinor: 0,
            discountPiasters: 99999,
            unitPurchasePricePiasters: 1000,
            unitSalePricePiasters: 1000,
          },
        ],
      },
      'post',
    );
    expect(result.ok).toBe(false);
  });

  it('allows empty batch number with an internal batch, and hides it from the workspace', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem(db);
    const supplier = saveSupplier(db, manager, { name: 'مورد 4', phone: '', paymentTermsDays: 0, openingBalancePiasters: 0 });
    const result = savePurchaseInvoice(
      db,
      manager,
      {
        supplierId: supplier.supplierId!,
        supplierInvoiceNumber: '',
        lines: [
          {
            itemId,
            batchNumber: '',
            expiryDate: '2029-05-01',
            quantityMinor: 10,
            bonusQuantityMinor: 2,
            discountPiasters: 5500,
            unitPurchasePricePiasters: 450,
            unitSalePricePiasters: 1000,
          },
        ],
      },
      'post',
    );
    expect(result.ok).toBe(true);
    const stock = db.prepare('SELECT stock_minor FROM v_item_stock WHERE item_id = ?').get(itemId) as { stock_minor: number };
    expect(stock.stock_minor).toBe(12);
    const batch = db.prepare('SELECT batch_number, cost_price_piasters FROM batches WHERE item_id = ?').get(itemId) as {
      batch_number: string;
      cost_price_piasters: number;
    };
    expect(batch.batch_number.startsWith('AUTO-')).toBe(true);
    expect(batch.cost_price_piasters).toBe(375);
    const workspace = db.prepare('SELECT batch_number FROM purchase_invoice_lines WHERE invoice_id = ?').get(result.invoiceId as number) as { batch_number: string };
    expect(workspace.batch_number.startsWith('AUTO-')).toBe(true);
    const list = getPurchaseWorkspaceData(db);
    expect(list.invoices[0].lines[0].batchNumber).toBe('');
  });

  it('rejects changing the public sale price inside a purchase invoice', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem(db);
    const supplier = saveSupplier(db, manager, { name: 'مورد 5', phone: '', paymentTermsDays: 0, openingBalancePiasters: 0 });
    const result = savePurchaseInvoice(
      db,
      manager,
      {
        supplierId: supplier.supplierId!,
        supplierInvoiceNumber: '',
        lines: [
          {
            itemId,
            batchNumber: 'B-5',
            expiryDate: '2029-05-01',
            quantityMinor: 10,
            bonusQuantityMinor: 0,
            discountPiasters: 0,
            unitPurchasePricePiasters: 800,
            unitSalePricePiasters: 800, // بطاقة الصنف 1000 قرش
          },
        ],
      },
      'post',
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain('سعر الجمهور ثابت');
  });
});
