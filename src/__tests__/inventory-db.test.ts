import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initDatabase, closeDatabase, getDatabase } from '../main/database';
import { getInventoryWorkspaceData, saveOpeningStock } from '../main/database/inventory';
import { savePurchaseInvoice, saveSupplier } from '../main/database/purchases';
import type { AuthUser } from '../shared/permissions';

function tempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mizan-inventory-'));
  return { dir, dbPath: path.join(dir, 'mizan.sqlite'), backupDir: path.join(dir, 'backups') };
}

const manager: AuthUser = { id: 1, fullName: 'Manager', username: 'admin', role: 'manager', maxDiscountPiasters: 0 };
const cashier: AuthUser = { id: 2, fullName: 'Cashier', username: 'user1', role: 'cashier', maxDiscountPiasters: 5000 };
const pharmacist: AuthUser = { id: 3, fullName: 'Pharmacist', username: 'pharm', role: 'pharmacist', maxDiscountPiasters: 20000 };

function seedItem(nameAr: string, reorderLevelMinor = 5, salePricePiasters = 1000): number {
  const db = getDatabase();
  db.prepare(
    `INSERT INTO items (name_ar, major_unit_name, minor_unit_name, units_per_major, sale_price_piasters, sale_price_2_piasters, reorder_level_minor)
     VALUES (?, 'علبة', 'شريط', 3, ?, ?, ?)`,
  ).run(nameAr, salePricePiasters, salePricePiasters, reorderLevelMinor);
  return Number((db.prepare('SELECT id FROM items WHERE name_ar = ?').get(nameAr) as { id: number }).id);
}

function isoMonthOffset(months: number): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() + months);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

describe('inventory DB (task 7)', () => {
  const ctx: { dir?: string } = {};
  afterEach(() => {
    closeDatabase();
    if (ctx.dir) fs.rmSync(ctx.dir, { recursive: true, force: true });
  });

  it('records opening balance as an opening movement and hides its internal batch number', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem('صنف رصيد افتتاحي');

    const res = saveOpeningStock(db, manager, { itemId, quantityMinor: 10, expiryDate: '229', note: 'بداية التشغيل' }, 'test-device');
    expect(res.ok).toBe(true);
    expect(res.movementId).toBeTypeOf('number');

    expect(db.prepare('SELECT stock_minor FROM v_item_stock WHERE item_id = ?').get(itemId)).toEqual({ stock_minor: 10 });
    expect(db.prepare('SELECT stock_minor FROM v_batch_stock WHERE item_id = ?').get(itemId)).toEqual({ stock_minor: 10 });
    const batch = db.prepare('SELECT batch_number, expiry_date, sale_price_piasters, cost_price_piasters FROM batches WHERE item_id = ?').get(itemId) as Record<string, unknown>;
    expect(String(batch.batch_number).startsWith('AUTO-OPEN-')).toBe(true);
    expect(batch.expiry_date).toBe('2029-02-01');
    expect(batch.sale_price_piasters).toBe(1000);
    expect(batch.cost_price_piasters).toBe(0);

    const workspace = getInventoryWorkspaceData(db);
    const itemMovements = workspace.movements.filter((m) => m.itemId === itemId);
    expect(itemMovements).toHaveLength(1);
    expect(itemMovements[0]).toMatchObject({
      movementType: 'opening',
      quantityDelta: 10,
      balanceAfterMinor: 10,
      batchBalanceAfterMinor: 10,
      batchNumber: '',
      note: 'بداية التشغيل',
    });
    expect(workspace.eligibleForOpening.some((i) => i.itemId === itemId)).toBe(false);

    // لا يُسمح برصيد أول المدة بعد تسجيل أي حركة
    const second = saveOpeningStock(db, manager, { itemId, quantityMinor: 5, expiryDate: '229' });
    expect(second.ok).toBe(false);
    expect(second.error).toContain('أي حركة');
  });

  it('allows opening balance for manager only', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem('صنف صلاحية');
    expect(saveOpeningStock(db, cashier, { itemId, quantityMinor: 3, expiryDate: '229' }).ok).toBe(false);
    expect(saveOpeningStock(db, pharmacist, { itemId, quantityMinor: 3, expiryDate: '229' }).ok).toBe(false);
    expect(saveOpeningStock(db, manager, { itemId, quantityMinor: 3, expiryDate: '229' }).ok).toBe(true);
  });

  it('acceptance test: stock equals sum of movements and running balance matches', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem('صنف مجموع الحركات');

    expect(saveOpeningStock(db, manager, { itemId, quantityMinor: 10, expiryDate: isoMonthOffset(12) }).ok).toBe(true);
    const supplier = saveSupplier(db, manager, { name: 'مورد', phone: '', paymentTermsDays: 0, openingBalancePiasters: 0 });
    expect(savePurchaseInvoice(db, manager, {
      supplierId: supplier.supplierId!,
      supplierInvoiceNumber: 'INV-1',
      lines: [{
        itemId,
        batchNumber: '',
        expiryDate: isoMonthOffset(14),
        quantityMinor: 6,
        bonusQuantityMinor: 2,
        discountPiasters: 3000, // (1000−500)*6
        unitPurchasePricePiasters: 500,
        unitSalePricePiasters: 1000,
      }],
    }, 'post').ok).toBe(true);

    const batch = db.prepare('SELECT id FROM batches WHERE item_id = ? AND batch_number NOT LIKE ?').get(itemId, 'AUTO-OPEN-%') as { id: number };
    db.prepare(`
      INSERT INTO stock_movements (item_id, batch_id, movement_type, quantity_delta, document_type, note, created_at)
      VALUES (?, ?, 'sale', -5, 'sale_invoice', 'بيع تجريبي', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    `).run(itemId, batch.id);

    const expected = db.prepare('SELECT SUM(quantity_delta) AS total FROM stock_movements WHERE item_id = ?').get(itemId) as { total: number };
    const view = db.prepare('SELECT stock_minor FROM v_item_stock WHERE item_id = ?').get(itemId) as { stock_minor: number };
    expect(expected.total).toBe(13); // 10 + (6+2) − 5
    expect(view.stock_minor).toBe(expected.total);

    const workspace = getInventoryWorkspaceData(db);
    const itemMovements = workspace.movements.filter((m) => m.itemId === itemId);
    expect(itemMovements.map((m) => m.balanceAfterMinor)).toEqual([10, 18, 13]);
    expect(itemMovements[itemMovements.length - 1].balanceAfterMinor).toBe(view.stock_minor);
  });

  it('builds alerts from real stock, expiry and 90-day slow-moving data', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();

    const shortageId = seedItem('صنف ناقص', 5);
    expect(saveOpeningStock(db, manager, { itemId: shortageId, quantityMinor: 3, expiryDate: isoMonthOffset(12) }).ok).toBe(true);

    const expiredId = seedItem('صنف منتهي', 0);
    expect(saveOpeningStock(db, manager, { itemId: expiredId, quantityMinor: 7, expiryDate: isoMonthOffset(-2) }).ok).toBe(true);

    const slowId = seedItem('صنف راكد', 0);
    const oldDate = new Date();
    oldDate.setUTCDate(oldDate.getUTCDate() - 120);
    const slowBatch = db.prepare(
      `INSERT INTO batches (item_id, batch_number, expiry_date, sale_price_piasters, cost_price_piasters)
       VALUES (?, 'SLOW-1', ?, 1000, 0)`,
    ).run(slowId, isoMonthOffset(12));
    db.prepare(
      `INSERT INTO stock_movements (item_id, batch_id, movement_type, quantity_delta, document_type, created_at)
       VALUES (?, ?, 'opening', 4, 'opening', ?)`,
    ).run(slowId, Number(slowBatch.lastInsertRowid), oldDate.toISOString());

    const alerts = getInventoryWorkspaceData(db).alerts;
    expect(alerts).toEqual(expect.arrayContaining([
      expect.objectContaining({ itemId: shortageId, kind: 'shortage' }),
      expect.objectContaining({ itemId: expiredId, kind: 'expired' }),
      expect.objectContaining({ itemId: slowId, kind: 'slow_moving' }),
    ]));
  });
});
