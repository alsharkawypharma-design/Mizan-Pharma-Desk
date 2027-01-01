import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, initDatabase } from '../main/database';
import { openDatabase } from '../main/database/connection';
import { importItemsFromRows } from '../main/database/import';
import { readSpreadsheet } from '../main/import/excel';
import { IMPORT_TEMPLATE_HEADERS, normalizeItemName } from '../shared/import';
import type { AuthUser } from '../shared/permissions';
import { formatPiasters } from '../shared/units';
import { buildXlsx } from './helpers/xlsxBuilder';

const manager: AuthUser = {
  id: 1,
  fullName: 'مدير النظام',
  username: 'admin',
  role: 'manager',
  maxDiscountPiasters: 0,
};
const cashier: AuthUser = {
  id: 2,
  fullName: 'كاشير 1',
  username: 'user1',
  role: 'cashier',
  maxDiscountPiasters: 5000,
};

const DEMO_ITEM_COUNT = 3;
const DEMO_MOVEMENTS = 15;

let tempDir: string;
let dbPath: string;
let backupDir: string;
const openConnections: DatabaseSync[] = [];

function getDb(): DatabaseSync {
  const conn = openDatabase(dbPath);
  openConnections.push(conn);
  return conn;
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mizan-import-test-'));
  dbPath = path.join(tempDir, 'mizan.sqlite');
  backupDir = path.join(tempDir, 'backups');
  initDatabase({ dbPath, backupDir });
});

afterEach(() => {
  for (const conn of openConnections) {
    try {
      conn.close();
    } catch {
      // أُغلق الاتصال بالفعل
    }
  }
  openConnections.length = 0;
  closeDatabase();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function makeThousandRows(): string[][] {
  const rows: string[][] = [['الباركود', 'الباركود 2', ...IMPORT_TEMPLATE_HEADERS.slice(1)]];
  for (let i = 1; i <= 1000; i += 1) {
    const suffix = String(i).padStart(5, '0');
    rows.push([
      `622100${suffix}`,
      `622900${suffix}`,
      `دواء استيراد ${i}`,
      formatPiasters(1000 + (i % 50) * 100),
      i % 2 === 0 ? '2' : '3',
      i % 2 === 0 ? 'شركة أ' : 'شركة ب',
      i % 2 === 0 ? 'Paracetamol' : 'Amoxicillin',
      i % 3 === 0 ? '3:1' : '',
    ]);
  }
  return rows;
}

describe('المهمة 5: استيراد الأصناف من Excel', () => {
  it('يستورد ملف 1000 صنف بدون تكرار بالاسم، ويسجّل السعرين متساويين بدون رصيد أو تشغيلات', () => {
    const db = getDb();
    const rows = makeThousandRows();
    // حالات لازم تتخطّى وتظهر في التقرير
    rows.push(['62210099991', '', 'دواء استيراد 1', '12.00', '2', 'شركة أ', 'Paracetamol', '']); // تكرار داخل الملف
    rows.push(['62210099992', '', 'باراسيتامول 500 ملجم (تجريبي)', '12.00', '2', '', '', '']); // موجود في القاعدة
    rows.push(['6221000000011', '', 'صنف بباركود متعارض', '12.00', '2', '', '', '']); // باركود لصنف آخر
    rows.push(['62210099993', '', 'صنف بسعر غلط', 'غير رقم', '2', '', '', '']); // صف غير صالح

    const buffer = buildXlsx(rows, true);
    const parsedRows = readSpreadsheet(buffer, 'mizan-1000.xlsx');
    expect(parsedRows).toHaveLength(rows.length);

    const result = importItemsFromRows(db, manager, parsedRows, 'TEST-PC');
    expect(result.ok).toBe(true);
    expect(result.report.totalRows).toBe(1004);
    expect(result.report.added).toBe(1000);
    expect(result.report.duplicates).toHaveLength(3);
    expect(result.report.invalid).toHaveLength(1);
    expect(result.report.ignoredBalanceRows).toBe(333);
    expect(result.report.duplicates.map((d) => d.reason)).toContain('الاسم موجود بالفعل في البرنامج');
    expect(result.report.duplicates.some((d) => d.reason.includes('6221000000011'))).toBe(true);

    // فحص قاعدة البيانات: عدد الأصناف، عدم التكرار، السعران، الباركودات، عدم وجود حركات
    expect(db.prepare('SELECT COUNT(*) AS n FROM items').get()).toEqual({ n: DEMO_ITEM_COUNT + 1000 });
    const names = (db.prepare('SELECT name_ar FROM items').all() as Array<{ name_ar: string }>).map((r) =>
      normalizeItemName(r.name_ar),
    );
    expect(new Set(names).size).toBe(names.length);
    expect(db.prepare('SELECT COUNT(*) AS n FROM stock_movements').get()).toEqual({ n: DEMO_MOVEMENTS });
    expect(db.prepare('SELECT COUNT(*) AS n FROM batches').get()).toEqual({ n: DEMO_ITEM_COUNT });
    expect(db.prepare('SELECT COUNT(*) AS n FROM item_barcodes').get()).toEqual({ n: DEMO_ITEM_COUNT + 2000 });

    const imported = db.prepare(`
      SELECT name_ar, units_per_major, sale_price_piasters, sale_price_2_piasters,
             major_unit_name, minor_unit_name, reorder_level_minor
      FROM items WHERE name_ar = 'دواء استيراد 2'
    `).get() as {
      name_ar: string;
      units_per_major: number;
      sale_price_piasters: number;
      sale_price_2_piasters: number;
      major_unit_name: string;
      minor_unit_name: string;
      reorder_level_minor: number;
    };
    expect(imported).toEqual({
      name_ar: 'دواء استيراد 2',
      units_per_major: 2,
      sale_price_piasters: 1200,
      sale_price_2_piasters: 1200,
      major_unit_name: 'علبة',
      minor_unit_name: 'شريط',
      reorder_level_minor: 0,
    });

    const barcodes = db.prepare(`
      SELECT ib.barcode FROM item_barcodes ib
      JOIN items i ON i.id = ib.item_id
      WHERE i.name_ar = 'دواء استيراد 2' ORDER BY ib.is_primary DESC, ib.barcode
    `).all() as Array<{ barcode: string }>;
    expect(barcodes.map((b) => b.barcode)).toEqual(['62210000002', '62290000002']);

    expect(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'item.import'").get()).toEqual({ n: 1000 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM item_price_history WHERE price_slot = 2').get()).toEqual({ n: 1000 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM item_price_history WHERE price_slot = 1').get()).toEqual({ n: 1000 + 3 });

    // إعادة استيراد نفس الملف: ما يُضافش ولا صنف
    const repeated = importItemsFromRows(db, manager, parsedRows, 'TEST-PC');
    expect(repeated.ok).toBe(true);
    expect(repeated.report.added).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM items').get()).toEqual({ n: DEMO_ITEM_COUNT + 1000 });
  });

  it('يمنع الكاشير من الاستيراد ولا يغيّر قاعدة البيانات', () => {
    const db = getDb();
    const result = importItemsFromRows(db, cashier, makeThousandRows());
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/صلاحية/);
    expect(db.prepare('SELECT COUNT(*) AS n FROM items').get()).toEqual({ n: DEMO_ITEM_COUNT });
  });
});
