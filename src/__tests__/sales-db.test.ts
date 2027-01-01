import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { closeDatabase, getDatabase, initDatabase } from '../main/database';
import { quoteCashSale, saveCashSale } from '../main/database/sales';
import { getShiftWorkspaceData, openShift } from '../main/database/shifts';
import type { AuthUser } from '../shared/permissions';

function tempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mizan-sales-'));
  return { dir, dbPath: path.join(dir, 'mizan.sqlite'), backupDir: path.join(dir, 'backups') };
}

const manager: AuthUser = { id: 1, fullName: 'Manager', username: 'admin', role: 'manager', maxDiscountPiasters: 0 };
const cashier: AuthUser = { id: 2, fullName: 'Cashier', username: 'user1', role: 'cashier', maxDiscountPiasters: 5000 };

function seedItem(nameAr: string, salePricePiasters: number, unitsPerMajor = 3): number {
  const db = getDatabase();
  db.prepare(
    `INSERT INTO items (name_ar, major_unit_name, minor_unit_name, units_per_major, sale_price_piasters, sale_price_2_piasters)
     VALUES (?, 'علبة', 'شريط', ?, ?, ?)`,
  ).run(nameAr, unitsPerMajor, salePricePiasters, salePricePiasters);
  return (db.prepare('SELECT id FROM items WHERE name_ar = ?').get(nameAr) as { id: number }).id;
}

function addStock(itemId: number, batchNumber: string, expiryDate: string, quantityMinor: number, costPiasters: number): number {
  const db = getDatabase();
  const info = db.prepare(
    `INSERT INTO batches (item_id, batch_number, expiry_date, sale_price_piasters, cost_price_piasters)
     VALUES (?, ?, ?, 0, ?)`,
  ).run(itemId, batchNumber, expiryDate, costPiasters);
  const batchId = Number(info.lastInsertRowid);
  db.prepare(
    `INSERT INTO stock_movements (item_id, batch_id, movement_type, quantity_delta, document_type, created_at, created_by_user_id)
     VALUES (?, ?, 'opening', ?, 'opening_balance', ?, ?)`,
  ).run(itemId, batchId, quantityMinor, new Date().toISOString(), manager.id);
  return batchId;
}

describe('cash sales DB (task 9)', () => {
  const ctx: { dir?: string } = {};
  afterEach(() => {
    closeDatabase();
    if (ctx.dir) fs.rmSync(ctx.dir, { recursive: true, force: true });
  });

  it('posts a full cash invoice with FEFO, item card price, stock, treasury and shift link', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem('باراسيتامول', 810, 3);
    const nearBatch = addStock(itemId, 'NEAR', '2027-03-01', 2, 350);
    const farBatch = addStock(itemId, 'FAR', '2029-06-01', 5, 400);

    expect(openShift(db, cashier, { openingBalancePiasters: 50000 }, 'test-device').ok).toBe(true);

    const quote = quoteCashSale(db, { lines: [{ itemId, quantityMinor: 4 }] });
    expect(quote.ok).toBe(true);
    expect(quote.subtotalPiasters).toBe(3240); // 4 × 810 بالقروش، بدون تقريب
    expect(quote.lines.map((l) => l.batchId)).toEqual([nearBatch, farBatch]);

    const result = saveCashSale(db, cashier, { lines: [{ itemId, quantityMinor: 4 }] }, 'test-device');
    expect(result.ok).toBe(true);
    expect(result.invoiceNumber).toBe('SI-000001');
    expect(result.netPiasters).toBe(3240);

    const invoice = db.prepare('SELECT * FROM sale_invoices WHERE id = ?').get(result.invoiceId!) as any;
    expect(invoice).toMatchObject({
      invoice_number: 'SI-000001',
      cashier_user_id: cashier.id,
      subtotal_piasters: 3240,
      discount_piasters: 0,
      net_piasters: 3240,
      payment_method: 'cash',
      paid_piasters: 3240,
      status: 'posted',
      created_by_user_id: cashier.id,
      device_name: 'test-device',
    });
    expect(typeof invoice.shift_id).toBe('number');

    const lines = db.prepare('SELECT * FROM sale_invoice_lines WHERE invoice_id = ? ORDER BY line_number').all(result.invoiceId!) as any[];
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ batch_id: nearBatch, quantity_minor: 2, unit_price_piasters: 810, unit_cost_piasters: 350, line_net_piasters: 1620 });
    expect(lines[1]).toMatchObject({ batch_id: farBatch, quantity_minor: 2, unit_price_piasters: 810, unit_cost_piasters: 400, line_net_piasters: 1620 });

    const movements = db.prepare(`SELECT batch_id, quantity_delta, movement_type, document_type, document_id, shift_id FROM stock_movements WHERE document_type = 'sale_invoice' ORDER BY id`).all() as any[];
    expect(movements).toHaveLength(2);
    expect(movements.map((m) => m.quantity_delta)).toEqual([-2, -2]);
    expect(movements.every((m) => m.movement_type === 'sale' && m.document_id === result.invoiceId && m.shift_id === invoice.shift_id)).toBe(true);

    const treasury = db.prepare(`SELECT * FROM treasury_movements WHERE reference_type = 'sale_invoice'`).all() as any[];
    expect(treasury).toHaveLength(1);
    expect(treasury[0]).toMatchObject({
      movement_type: 'sale_cash',
      amount_piasters: 3240,
      reference_type: 'sale_invoice',
      reference_id: result.invoiceId,
      shift_id: invoice.shift_id,
    });
    expect((db.prepare(`SELECT COUNT(*) AS n FROM treasury_movements WHERE movement_type = 'opening'`).get() as any).n).toBe(1);

    const shiftData = getShiftWorkspaceData(db);
    // رصيد البداية 500 + البيع 32.40 = 532.40
    expect(shiftData.expectedBalancePiasters).toBe(53240);
    expect((db.prepare('SELECT stock_minor FROM v_item_stock WHERE item_id = ?').get(itemId) as any).stock_minor).toBe(3);
  });

  it('refuses to sell without an open shift and leaves no partial records', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem('صنف', 1000, 1);
    addStock(itemId, 'B1', '2029-01-01', 5, 400);

    const denied = saveCashSale(db, cashier, { lines: [{ itemId, quantityMinor: 1 }] }, 'test-device');
    expect(denied.ok).toBe(false);
    expect(denied.error).toContain('شيفت');
    expect((db.prepare('SELECT COUNT(*) AS n FROM sale_invoices').get() as any).n).toBe(0);
    expect((db.prepare(`SELECT COUNT(*) AS n FROM stock_movements WHERE movement_type = 'sale' AND document_type = 'sale_invoice'`).get() as any).n).toBe(0);
    expect((db.prepare(`SELECT COUNT(*) AS n FROM treasury_movements WHERE movement_type = 'sale_cash'`).get() as any).n).toBe(0);
  });

  it('rolls back atomically when stock is insufficient or item is disabled', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem('صنف', 1000, 1);
    addStock(itemId, 'B1', '2029-01-01', 2, 400);
    expect(openShift(db, cashier, { openingBalancePiasters: 1000 }).ok).toBe(true);

    const tooMuch = saveCashSale(db, cashier, {
      lines: [{ itemId, quantityMinor: 1 }, { itemId, quantityMinor: 2 }],
    });
    expect(tooMuch.ok).toBe(false);
    expect(tooMuch.error).toContain('الرصيد غير كافٍ');
    expect((db.prepare('SELECT COUNT(*) AS n FROM sale_invoices').get() as any).n).toBe(0);
    expect((db.prepare('SELECT stock_minor FROM v_item_stock WHERE item_id = ?').get(itemId) as any).stock_minor).toBe(2);

    db.prepare('UPDATE items SET is_disabled = 1 WHERE id = ?').run(itemId);
    const disabled = saveCashSale(db, cashier, { lines: [{ itemId, quantityMinor: 1 }] });
    expect(disabled.ok).toBe(false);
    expect(disabled.error).toContain('غير موجود');
    expect((db.prepare('SELECT COUNT(*) AS n FROM sale_invoices').get() as any).n).toBe(0);
  });

  it('skips expired batches completely and allows cashier, pharmacist and manager to sell', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();
    const itemId = seedItem('منتهي', 250, 1);
    addStock(itemId, 'OLD', '2026-01-01', 10, 100);
    expect(openShift(db, manager, { openingBalancePiasters: 1000 }).ok).toBe(true);

    const expiredQuote = quoteCashSale(db, { lines: [{ itemId, quantityMinor: 1 }] });
    expect(expiredQuote.ok).toBe(false);
    expect(expiredQuote.error).toContain('الرصيد غير كافٍ');
    expect(saveCashSale(db, manager, { lines: [{ itemId, quantityMinor: 1 }] }).ok).toBe(false);
    expect((db.prepare('SELECT COUNT(*) AS n FROM sale_invoices').get() as any).n).toBe(0);

    // إضافة رصيد صالح يجعل البيع ينجح لأي دور يملك صلاحية sell (بما فيها الصيدلي)
    addStock(itemId, 'GOOD', '2029-01-01', 3, 100);
    const info = db.prepare(
      `INSERT INTO users (full_name, username, password_hash, role, max_discount_piasters)
       VALUES ('صيدلي', 'pharm1', 'x', 'pharmacist', 20000)`,
    ).run();
    const pharmacist: AuthUser = { ...manager, id: Number(info.lastInsertRowid), fullName: 'صيدلي', username: 'pharm1', role: 'pharmacist', maxDiscountPiasters: 20000 };
    const ok = saveCashSale(db, pharmacist, { lines: [{ itemId, quantityMinor: 1 }] }, 'test-device');
    expect(ok.ok).toBe(true);
    expect(ok.netPiasters).toBe(250);
    expect((db.prepare('SELECT stock_minor FROM v_item_stock WHERE item_id = ?').get(itemId) as any).stock_minor).toBe(12);
  });
});
