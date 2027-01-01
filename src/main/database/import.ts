import os from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import {
  normalizeItemName,
  parseImportRows,
  type ImportReport,
  type ImportResult,
  type ImportRowIssue,
} from '../../shared/import';
import { hasPermission, type AuthUser } from '../../shared/permissions';

function emptyReport(): ImportReport {
  return {
    totalRows: 0,
    added: 0,
    duplicates: [],
    invalid: [],
    ignoredBalanceRows: 0,
    addedNames: [],
    headers: [],
  };
}

/**
 * استيراد أصناف من صفوف Excel/CSV في معاملة واحدة (كلها أو ولا حاجة).
 * - منع التكرار على أساس الاسم (داخل الملف أو الموجود بالفعل).
 * - الباركود المتعارض يُتخطّى ويُبلَّغ عنه.
 * - السعران للبيع يبدأون متساويين بسعر الملف.
 * - عمود «الرصيد» يُتجاهل تماماً: لا تشغيلات ولا حركات مخزون.
 */
export function importItemsFromRows(
  db: DatabaseSync,
  user: AuthUser,
  rows: string[][],
  deviceName: string = os.hostname(),
): ImportResult {
  if (!hasPermission(user.role, 'editPriceOrStock')) {
    return { ok: false, report: emptyReport(), error: 'لا تملك صلاحية استيراد الأصناف' };
  }

  const parsed = parseImportRows(rows);
  if (parsed.error) {
    return { ok: false, report: emptyReport(), error: parsed.error };
  }

  const existingNames = new Set(
    (db.prepare('SELECT name_ar FROM items').all() as Array<{ name_ar: string }>).map((row) =>
      normalizeItemName(row.name_ar),
    ),
  );
  const barcodeOwner = new Map<string, number>();
  for (const row of db.prepare('SELECT barcode, gtin, item_id FROM item_barcodes').all() as Array<{
    barcode: string;
    gtin: string | null;
    item_id: number;
  }>) {
    barcodeOwner.set(row.barcode, row.item_id);
    if (row.gtin) barcodeOwner.set(row.gtin, row.item_id);
  }

  const duplicates: ImportRowIssue[] = [];
  const invalid: ImportRowIssue[] = parsed.invalidRows.map((row) => ({
    row: row.row,
    name: row.name,
    reason: row.reason,
  }));
  const addedNames: string[] = [];
  const shiftRow = db.prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`).get() as
    | { id: number }
    | undefined;
  const shiftId = shiftRow?.id ?? null;

  const insertItem = db.prepare(`
    INSERT INTO items (
      name_ar, name_en, short_code, active_ingredient, strength, dosage_form,
      company, category, major_unit_name, minor_unit_name, units_per_major,
      sale_price_piasters, sale_price_2_piasters, reorder_level_minor, shelf_location,
      is_refrigerated, is_schedule
    ) VALUES (?, '', NULL, ?, '', '', ?, '', 'علبة', 'شريط', ?, ?, ?, 0, '', 0, 0)
  `);
  const insertBarcode = db.prepare('INSERT INTO item_barcodes (item_id, barcode, gtin, is_primary) VALUES (?, ?, ?, ?)');
  const insertHistory = db.prepare(`
    INSERT INTO item_price_history (item_id, price_slot, old_price_piasters, new_price_piasters, changed_by_user_id, shift_id, device_name)
    VALUES (?, ?, 0, ?, ?, ?, ?)
  `);
  const insertAudit = db.prepare(`
    INSERT INTO audit_log (user_id, action, entity_type, entity_id, before_json, after_json, shift_id, device_name)
    VALUES (?, 'item.import', 'item', ?, NULL, ?, ?, ?)
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const candidate of parsed.candidates) {
      const normalizedName = normalizeItemName(candidate.nameAr);
      if (existingNames.has(normalizedName)) {
        duplicates.push({
          row: candidate.rowNumber,
          name: candidate.nameAr,
          reason: 'الاسم موجود بالفعل في البرنامج',
        });
        continue;
      }

      let barcodeConflict: string | null = null;
      for (const barcode of candidate.barcodes) {
        if (barcodeOwner.has(barcode)) {
          barcodeConflict = `الباركود ${barcode} مسجل لصنف آخر`;
          break;
        }
      }
      if (barcodeConflict) {
        duplicates.push({ row: candidate.rowNumber, name: candidate.nameAr, reason: barcodeConflict });
        continue;
      }

      const inserted = insertItem.run(
        candidate.nameAr,
        candidate.activeIngredient,
        candidate.company,
        candidate.unitsPerMajor,
        candidate.salePricePiasters,
        candidate.salePricePiasters, // السعر الثاني للبيع يبدأ مساوياً للأول
      );
      const itemId = Number(inserted.lastInsertRowid);

      candidate.barcodes.forEach((barcode, index) => {
        insertBarcode.run(itemId, barcode, /^\d{14}$/.test(barcode) ? barcode : null, index === 0 ? 1 : 0);
        barcodeOwner.set(barcode, itemId);
      });

      insertHistory.run(itemId, 1, candidate.salePricePiasters, user.id, shiftId, deviceName);
      insertHistory.run(itemId, 2, candidate.salePricePiasters, user.id, shiftId, deviceName);
      insertAudit.run(
        user.id,
        itemId,
        JSON.stringify({
          nameAr: candidate.nameAr,
          company: candidate.company,
          activeIngredient: candidate.activeIngredient,
          unitsPerMajor: candidate.unitsPerMajor,
          salePricePiasters: candidate.salePricePiasters,
          salePrice2Piasters: candidate.salePricePiasters,
          barcodes: candidate.barcodes,
          source: 'excel_import',
          balanceIgnored: candidate.hasBalanceValue,
        }),
        shiftId,
        deviceName,
      );

      existingNames.add(normalizedName);
      addedNames.push(candidate.nameAr);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    return {
      ok: false,
      report: emptyReport(),
      error: error instanceof Error ? error.message : 'تعذر استيراد الأصناف',
    };
  }

  return {
    ok: true,
    report: {
      totalRows: parsed.candidates.length + invalid.length,
      added: addedNames.length,
      duplicates,
      invalid,
      ignoredBalanceRows: parsed.ignoredBalanceRows,
      addedNames,
      headers: parsed.headers,
    },
  };
}
