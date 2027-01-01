import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDatabase, initDatabase } from '../main/database';
import { openDatabase } from '../main/database/connection';
import { getItemDetails, listItems, saveItem, searchItems, setItemDisabled } from '../main/database/items';
import type { AuthUser } from '../shared/permissions';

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
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mizan-items-test-'));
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

describe('المهمة 4: الأصناف والوحدات والبحث', () => {
  it('يجهّز أصنافاً تجريبية بأرصدة محسوبة من الحركات (كبرى:صغرى)', () => {
    const db = getDb();
    const items = listItems(db);
    expect(items).toHaveLength(3);

    const par500 = items.find((item) => item.shortCode === 'PAR500')!;
    expect(par500.unitsPerMajor).toBe(3);
    expect(par500.majorUnitName).toBe('علبة');
    expect(par500.minorUnitName).toBe('شريط');
    expect(par500.stockMinor).toBe(36); // 60 افتتاحي + 30 شراء − 54 بيع
    expect(par500.stockDisplay).toBe('12:0');
    expect(par500.salePricePiasters).toBe(1500);
    expect(par500.salePrice2Piasters).toBe(1500); // السعران متساويان افتراضياً
    expect(par500.barcodes).toContain('6221000000011');
    expect(par500.shelfLocation).toBe('A1');
  });

  it('البحث بالطرق الأربع: باركود، Data Matrix، اسم/مادة/كود/سعر، وشامل', () => {
    const db = getDb();

    expect(searchItems(db, '6221000000011', 'barcode').items.map((i) => i.shortCode)).toEqual(['PAR500']);
    expect(searchItems(db, '٦٢٢١٠٠٠٠٠٠٠١١', 'barcode').items.map((i) => i.shortCode)).toEqual(['PAR500']);

    const dm = '\x1d0106221000000011\x1d17281231\x1d21SN-123\x1d10LOT-A';
    const dmResult = searchItems(db, dm, 'datamatrix');
    expect(dmResult.items.map((i) => i.shortCode)).toEqual(['PAR500']);
    expect(dmResult.scanned).toMatchObject({
      kind: 'datamatrix',
      gtin: '06221000000011',
      serial: 'SN-123',
      expiryDate: '2028-12-31',
      batchNumber: 'LOT-A',
    });
    expect(searchItems(db, '6221000000011', 'datamatrix').message).toMatch(/Data Matrix/);

    expect(searchItems(db, 'باراسيتامول', 'name').items.map((i) => i.shortCode).sort()).toEqual(['PAR1000', 'PAR500']);
    expect(searchItems(db, 'Paracetamol', 'ingredient').items).toHaveLength(2);
    expect(searchItems(db, 'AMX1G', 'shortCode').items.map((i) => i.shortCode)).toEqual(['AMX1G']);
    expect(searchItems(db, '15.00', 'price').items.map((i) => i.shortCode)).toEqual(['PAR500']);
    expect(searchItems(db, '45.00', 'price').items.map((i) => i.shortCode)).toEqual(['AMX1G']);
    expect(searchItems(db, '22.00', 'all').items.map((i) => i.shortCode)).toEqual(['PAR1000']);
    expect(searchItems(db, '', 'all').items).toHaveLength(3);
  });

  it('صفحة الصنف تحتوي كل المعلومات والتشغيلات والبدائل وحركة البيع والشراء ومعدلات الصرف', () => {
    const db = getDb();
    const details = getItemDetails(db, 1, true)!;

    expect(details.item.nameAr).toContain('باراسيتامول 500');
    expect(details.item.activeIngredient).toBe('Paracetamol');
    expect(details.item.strength).toBe('500 mg');
    expect(details.item.dosageForm).toBe('قرص');
    expect(details.item.company).toBe('أبوت');
    expect(details.item.category).toBe('مسكنات وخافضات حرارة');
    expect(details.item.reorderLevelDisplay).toBe('3:0');
    expect(details.item.barcodes).toEqual(['6221000000011']);
    expect(details.batches).toHaveLength(1);
    expect(details.batches[0]).toMatchObject({ batchNumber: 'P-2026-A', stockMinor: 36, costPricePiasters: 1000 });
    expect(details.alternatives.map((item) => item.shortCode)).toEqual(['PAR1000']);
    // الأصناف التجريبية أُنشئت قبل هجرة السعرين، فسجلها يحمل السعر 1
    expect(details.priceHistory).toHaveLength(1);
    expect(details.priceHistory[0]).toMatchObject({ priceSlot: 1, oldPricePiasters: 0, newPricePiasters: 1500 });

    // أول حركة افتتاحية +30 شراء و -54 بيع = 36، الرصيد التراكمي بعد آخر حركة 36
    expect(details.movements).toHaveLength(5);
    expect(details.movements[0].movementType).toBe('opening');
    expect(details.movements[4].balanceAfterMinor).toBe(36);
    expect(details.movements[4].balanceAfterDisplay).toBe('12:0');
    expect(details.movementTotals.sale.outgoingMinor).toBe(54);
    expect(details.movementTotals.sale.outgoingDisplay).toBe('18:0');
    expect(details.movementTotals.purchase.incomingMinor).toBe(30);
    expect(details.movementTotals.purchase.incomingDisplay).toBe('10:0');

    // أول شهر فيه رصيد افتتاحي فقط (بدون صرف)، ثم 3 شهور بيع: 18 + 24 + 12 = 54
    expect(details.monthlyConsumption.map((row) => row.consumedMinor)).toEqual([0, 18, 24, 12]);
    expect(details.consumptionSummary).toMatchObject({
      averageConsumedMinor: 14, // 54 ÷ 4 شهور ≈ 14
      averageConsumedDisplay: '4:2',
      coverageMonths: 2, // 36 ÷ 14
      totalConsumedMinor: 54,
    });

    // التكلفة مخفية عن غير المدير
    const forCashier = getItemDetails(db, 1, false)!;
    expect(forCashier.batches[0].costPricePiasters).toBeNull();
  });

  it('يضيف ويعدّل صنفاً بالقروش الصحيحة، ويسجّل تغيير السعر والمراجعة، ويمنع التكرار', () => {
    const db = getDb();
    const input = {
      nameAr: 'إيبوبروفين 400 ملجم',
      nameEn: 'Ibuprofen 400mg',
      shortCode: 'IBU400',
      activeIngredient: 'Ibuprofen',
      strength: '400 mg',
      dosageForm: 'قرص',
      company: 'أبوت',
      category: 'مسكنات',
      majorUnitName: 'علبة',
      minorUnitName: 'شريط',
      unitsPerMajor: 3,
      salePriceInput: '12.75',
      salePrice2Input: '12.75',
      reorderLevelMinor: 6,
      shelfLocation: 'C3',
      isRefrigerated: false,
      isSchedule: false,
      barcodes: ['6221000000099', '6221000000099', ' 6221000000105 '],
    };

    const created = saveItem(db, manager, input);
    expect(created.ok).toBe(true);
    const id = created.itemId!;
    const saved = getItemDetails(db, id, true)!;
    expect(saved.item.salePricePiasters).toBe(1275);
    expect(saved.item.salePrice2Piasters).toBe(1275);
    expect(saved.item.barcodes).toEqual(['6221000000099', '6221000000105']);
    expect(saved.priceHistory).toHaveLength(2);
    expect(saved.priceHistory[0]).toMatchObject({ priceSlot: 2, oldPricePiasters: 0, newPricePiasters: 1275, changedBy: 'مدير النظام' });

    // تغيير سعر واحد بس (مثلاً السعر الجديد 15 والقديم 12.75 لسه متاح للبيع)
    const updated = saveItem(db, manager, { ...input, salePriceInput: '15.00' }, id);
    expect(updated.ok).toBe(true);
    const afterUpdate = getItemDetails(db, id, true)!;
    expect(afterUpdate.item.salePricePiasters).toBe(1500);
    expect(afterUpdate.item.salePrice2Piasters).toBe(1275);
    expect(afterUpdate.priceHistory[0]).toMatchObject({ priceSlot: 1, oldPricePiasters: 1275, newPricePiasters: 1500 });
    expect(afterUpdate.priceHistory).toHaveLength(3);
    expect(searchItems(db, '12.75', 'price').items.map((i) => i.id)).toContain(id);
    expect(searchItems(db, '15.00', 'price').items.map((i) => i.id)).toContain(id);

    const audit = db.prepare(`SELECT action FROM audit_log WHERE entity_type = 'item' AND entity_id = ? ORDER BY id`).all(id) as Array<{ action: string }>;
    expect(audit.map((row) => row.action)).toEqual(['item.create', 'item.update']);

    const duplicateBarcode = saveItem(db, manager, { ...input, shortCode: 'IBU401' });
    expect(duplicateBarcode.ok).toBe(false);
    expect(duplicateBarcode.error).toMatch(/الباركود/);

    const duplicateCode = saveItem(db, manager, {
      ...input,
      nameAr: 'إيبوبروفين 400 ملجم (اختبار كود)',
      barcodes: ['6221000000999'],
    });
    expect(duplicateCode.ok).toBe(false);
    expect(duplicateCode.error).toMatch(/الكود المختصر/);

    expect(saveItem(db, manager, {
      ...input,
      nameAr: 'إيبوبروفين 400 ملجم (اختبار سعر)',
      salePriceInput: '12.345',
      shortCode: 'IBU402',
      barcodes: [],
    }).ok).toBe(false);
    expect(saveItem(db, manager, {
      ...input,
      nameAr: 'إيبوبروفين 400 ملجم',
      shortCode: 'IBU403',
      barcodes: [],
    }).error).toMatch(/اسم الصنف مسجل بالفعل/);
  });

  it('يوقف الصنف بدون حذف ويسجّل العملية، وصلاحية التعديل للمدير فقط', () => {
    const db = getDb();
    expect(setItemDisabled(db, cashier, 1, true).ok).toBe(false);

    const result = setItemDisabled(db, manager, 1, true);
    expect(result.ok).toBe(true);
    expect(getItemDetails(db, 1, true)!.item.isDisabled).toBe(true);
    expect(listItems(db).some((item) => item.id === 1)).toBe(false);
    expect(listItems(db, true).some((item) => item.id === 1)).toBe(true);
    expect(searchItems(db, 'PAR500', 'shortCode').items).toHaveLength(0);
    expect(searchItems(db, 'PAR500', 'shortCode', true).items).toHaveLength(1);
    expect(db.prepare('SELECT COUNT(*) AS n FROM items').get()).toEqual({ n: 3 });

    const audit = db.prepare(`SELECT action FROM audit_log WHERE entity_type = 'item' AND entity_id = 1 ORDER BY id DESC LIMIT 1`).get();
    expect(audit).toEqual({ action: 'item.disable' });

    expect(setItemDisabled(db, manager, 1, false).ok).toBe(true);
    expect(getItemDetails(db, 1, true)!.item.isDisabled).toBe(false);
  });
});
