import os from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import { parseScanInput, normalizeDigits } from '../../shared/barcode';
import { buildMonthlyConsumption, computeRunningBalances } from '../../shared/consumption';
import type {
  BatchInfo,
  ItemDetails,
  ItemInput,
  ItemSaveResult,
  ItemSearchResponse,
  ItemSummary,
  MovementTotals,
  PriceHistoryEntry,
  SearchMode,
  StockMovementRow,
} from '../../shared/items';
import { normalizeItemName } from '../../shared/import';
import { hasPermission, type AuthUser } from '../../shared/permissions';
import { expiryStatus, formatMinorStock, formatSignedMinorStock, piastersFromInput } from '../../shared/units';

interface ItemRow {
  id: number;
  name_ar: string;
  name_en: string;
  short_code: string | null;
  active_ingredient: string;
  strength: string;
  dosage_form: string;
  company: string;
  category: string;
  major_unit_name: string;
  minor_unit_name: string;
  units_per_major: number;
  sale_price_piasters: number;
  sale_price_2_piasters: number;
  reorder_level_minor: number;
  shelf_location: string;
  is_refrigerated: number;
  is_schedule: number;
  is_disabled: number;
  created_at: string;
  updated_at: string;
  stock_minor: number;
  nearest_expiry: string | null;
  barcodes_csv: string | null;
}

const ITEM_SELECT = `
  SELECT i.*,
         COALESCE(s.stock_minor, 0) AS stock_minor,
         (SELECT MIN(b.expiry_date) FROM batches b
            WHERE b.item_id = i.id
              AND COALESCE((SELECT SUM(sm.quantity_delta) FROM stock_movements sm WHERE sm.batch_id = b.id), 0) > 0
         ) AS nearest_expiry,
         (SELECT GROUP_CONCAT(ib.barcode, ',') FROM item_barcodes ib WHERE ib.item_id = i.id) AS barcodes_csv
  FROM items i
  LEFT JOIN v_item_stock s ON s.item_id = i.id
`;

function summarize(row: ItemRow): ItemSummary {
  return {
    id: row.id,
    nameAr: row.name_ar,
    nameEn: row.name_en,
    shortCode: row.short_code ?? '',
    activeIngredient: row.active_ingredient,
    strength: row.strength,
    dosageForm: row.dosage_form,
    company: row.company,
    category: row.category,
    majorUnitName: row.major_unit_name,
    minorUnitName: row.minor_unit_name,
    unitsPerMajor: row.units_per_major,
    salePricePiasters: row.sale_price_piasters,
    salePrice2Piasters: row.sale_price_2_piasters,
    reorderLevelMinor: row.reorder_level_minor,
    reorderLevelDisplay: formatMinorStock(row.reorder_level_minor, row.units_per_major),
    shelfLocation: row.shelf_location,
    isRefrigerated: Boolean(row.is_refrigerated),
    isSchedule: Boolean(row.is_schedule),
    isDisabled: Boolean(row.is_disabled),
    stockMinor: row.stock_minor,
    stockDisplay: formatMinorStock(row.stock_minor, row.units_per_major),
    nearestExpiry: row.nearest_expiry,
    expiryStatus: row.nearest_expiry ? expiryStatus(row.nearest_expiry) : 'none',
    barcodes: row.barcodes_csv ? row.barcodes_csv.split(',').filter(Boolean) : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function runItemQuery(
  db: DatabaseSync,
  where: string,
  params: Array<string | number | null> = [],
): ItemSummary[] {
  const rows = db
    .prepare(`${ITEM_SELECT} WHERE ${where} ORDER BY i.name_ar, i.id LIMIT 100`)
    .all(...params) as unknown as ItemRow[];
  return rows.map(summarize);
}

export function listItems(db: DatabaseSync, includeDisabled = false): ItemSummary[] {
  return runItemQuery(db, includeDisabled ? '1 = 1' : 'i.is_disabled = 0');
}

export function getItemSummary(db: DatabaseSync, itemId: number): ItemSummary | null {
  const row = db.prepare(`${ITEM_SELECT} WHERE i.id = ?`).get(itemId) as ItemRow | undefined;
  return row ? summarize(row) : null;
}

function barcodeWhere(column: string): string {
  return `EXISTS (SELECT 1 FROM item_barcodes ib WHERE ib.item_id = i.id AND (${column}))`;
}

function searchByBarcode(db: DatabaseSync, query: string, includeDisabled: boolean): ItemSummary[] {
  const exact = normalizeDigits(query).replace(/\s+/g, '');
  const disabled = includeDisabled ? '' : ' AND i.is_disabled = 0';
  const where = `(${barcodeWhere('ib.barcode = ? OR ib.gtin = ?')}
    OR EXISTS (SELECT 1 FROM batches b WHERE b.item_id = i.id AND b.gtin = ?))${disabled}`;
  return runItemQuery(db, where, [exact, exact, exact]);
}

function searchByGtin(db: DatabaseSync, gtin: string, includeDisabled: boolean): ItemSummary[] {
  const disabled = includeDisabled ? '' : ' AND i.is_disabled = 0';
  // GTIN-14 غالباً بيكون مسبوق بصفر قبل باركود EAN-13
  const candidates = [...new Set([gtin, gtin.replace(/^0+/, '')])];
  const placeholders = candidates.map(() => '?').join(', ');
  const where = `(${barcodeWhere(`ib.gtin IN (${placeholders}) OR ib.barcode IN (${placeholders})`)}
    OR EXISTS (SELECT 1 FROM batches b WHERE b.item_id = i.id AND b.gtin IN (${placeholders})))${disabled}`;
  return runItemQuery(db, where, [...candidates, ...candidates, ...candidates]);
}

function searchByPrice(db: DatabaseSync, query: string, includeDisabled: boolean): ItemSummary[] {
  const clean = normalizeDigits(query).trim();
  const disabled = includeDisabled ? '' : ' AND i.is_disabled = 0';
  const exact = piastersFromInput(clean);
  if (exact !== null) {
    return runItemQuery(db, `(i.sale_price_piasters = ? OR i.sale_price_2_piasters = ?)${disabled}`, [exact, exact]);
  }
  if (/^\d{1,9}(?:\.\d{0,2})?$/.test(clean)) {
    const [pounds, decimals = ''] = clean.split('.');
    const cents = Number(pounds) * 100 + Number(decimals.padEnd(2, '0'));
    return runItemQuery(db, `(i.sale_price_piasters = ? OR i.sale_price_2_piasters = ?)${disabled}`, [cents, cents]);
  }
  return runItemQuery(
    db,
    `(CAST(i.sale_price_piasters AS TEXT) LIKE ? OR CAST(i.sale_price_2_piasters AS TEXT) LIKE ?)${disabled}`,
    [`%${clean}%`, `%${clean}%`],
  );
}

export function searchItems(
  db: DatabaseSync,
  query: string,
  mode: SearchMode = 'all',
  includeDisabled = false,
): ItemSearchResponse {
  const trimmed = normalizeDigits(query).trim();
  if (!trimmed) {
    return { items: listItems(db, includeDisabled).slice(0, 50) };
  }

  const like = `%${trimmed}%`;
  const disabled = includeDisabled ? '' : ' AND i.is_disabled = 0';

  if (mode === 'datamatrix') {
    const scanned = parseScanInput(trimmed);
    if (scanned.kind !== 'datamatrix' || !scanned.gtin) {
      return {
        items: [],
        scanned,
        message: 'كود Data Matrix غير مكتمل: لازم يحتوي على GTIN (01)',
      };
    }
    return { items: searchByGtin(db, scanned.gtin, includeDisabled), scanned };
  }

  if (mode === 'barcode') {
    return { items: searchByBarcode(db, trimmed, includeDisabled) };
  }

  if (mode === 'price') {
    return { items: searchByPrice(db, trimmed, includeDisabled) };
  }

  if (mode === 'name') {
    return { items: runItemQuery(db, `(i.name_ar LIKE ? OR i.name_en LIKE ?)${disabled}`, [like, like]) };
  }

  if (mode === 'ingredient') {
    return { items: runItemQuery(db, `i.active_ingredient LIKE ?${disabled}`, [like]) };
  }

  if (mode === 'shortCode') {
    return { items: runItemQuery(db, `i.short_code LIKE ?${disabled}`, [like]) };
  }

  // البحث الشامل: Data Matrix / باركود / اسم / سعر / مادة فعالة / كود مختصر
  const scanned = parseScanInput(trimmed);
  if (scanned.kind === 'datamatrix' && scanned.gtin) {
    return { items: searchByGtin(db, scanned.gtin, includeDisabled), scanned };
  }
  if (/^\d{8,20}$/.test(trimmed)) {
    const byBarcode = searchByBarcode(db, trimmed, includeDisabled);
    if (byBarcode.length > 0) return { items: byBarcode };
  }
  const priceMatches = /^\d{1,9}(?:\.\d{1,2})?$/.test(trimmed) ? searchByPrice(db, trimmed, includeDisabled) : [];
  const textMatches = runItemQuery(db, `(
    i.name_ar LIKE ? OR i.name_en LIKE ? OR i.short_code LIKE ?
    OR i.active_ingredient LIKE ? OR i.company LIKE ? OR i.category LIKE ? OR i.shelf_location LIKE ?
    OR ${barcodeWhere('ib.barcode LIKE ? OR ib.gtin LIKE ?')}
  )${disabled}`, [like, like, like, like, like, like, like, like, like]);

  const seen = new Set<number>();
  const items = [...textMatches, ...priceMatches].filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  return { items };
}

interface BatchRow {
  id: number;
  batch_number: string;
  expiry_date: string;
  sale_price_piasters: number;
  cost_price_piasters: number;
  gtin: string | null;
  stock_minor: number;
}

interface MovementRow {
  id: number;
  created_at: string;
  movement_type: string;
  quantity_delta: number;
  batch_id: number;
  batch_number: string | null;
  expiry_date: string | null;
  document_type: string;
  document_id: number | null;
  note: string;
  created_by: string | null;
  device_name: string;
}

export function getItemDetails(
  db: DatabaseSync,
  itemId: number,
  canViewCost: boolean,
): ItemDetails | null {
  const item = getItemSummary(db, itemId);
  if (!item) return null;

  const batchRows = db.prepare(`
    SELECT b.*, COALESCE(v.stock_minor, 0) AS stock_minor
    FROM batches b
    LEFT JOIN v_batch_stock v ON v.batch_id = b.id
    WHERE b.item_id = ?
    ORDER BY b.expiry_date, b.id
  `).all(itemId) as unknown as BatchRow[];

  const batches: BatchInfo[] = batchRows.map((row) => ({
    id: row.id,
    batchNumber: row.batch_number,
    expiryDate: row.expiry_date,
    salePricePiasters: row.sale_price_piasters,
    costPricePiasters: canViewCost ? row.cost_price_piasters : null,
    gtin: row.gtin ?? '',
    stockMinor: row.stock_minor,
    stockDisplay: formatMinorStock(row.stock_minor, item.unitsPerMajor),
    status: expiryStatus(row.expiry_date),
  }));

  const alternatives = item.activeIngredient
    ? runItemQuery(db, `i.active_ingredient = ? COLLATE NOCASE AND i.id != ? AND i.is_disabled = 0`, [
        item.activeIngredient,
        itemId,
      ])
    : [];

  const historyRows = db.prepare(`
    SELECT h.*, COALESCE(u.full_name, '') AS changed_by
    FROM item_price_history h
    LEFT JOIN users u ON u.id = h.changed_by_user_id
    WHERE h.item_id = ?
    ORDER BY h.id DESC
    LIMIT 50
  `).all(itemId) as Array<{
    id: number;
    price_slot: number;
    old_price_piasters: number;
    new_price_piasters: number;
    changed_at: string;
    changed_by: string;
  }>;

  const priceHistory: PriceHistoryEntry[] = historyRows.map((row) => ({
    id: row.id,
    priceSlot: row.price_slot === 2 ? 2 : 1,
    oldPricePiasters: row.old_price_piasters,
    newPricePiasters: row.new_price_piasters,
    changedAt: row.changed_at,
    changedBy: row.changed_by || 'نظام',
  }));

  const movementRows = db.prepare(`
    SELECT sm.*,
           COALESCE(b.batch_number, '') AS batch_number,
           COALESCE(b.expiry_date, '') AS expiry_date,
           COALESCE(u.full_name, '') AS created_by
    FROM stock_movements sm
    LEFT JOIN batches b ON b.id = sm.batch_id
    LEFT JOIN users u ON u.id = sm.created_by_user_id
    WHERE sm.item_id = ?
    ORDER BY sm.created_at, sm.id
  `).all(itemId) as unknown as MovementRow[];

  const balances = computeRunningBalances(
    movementRows.map((row) => ({ id: row.id, itemId, batchId: row.batch_id, quantityDelta: row.quantity_delta })),
  );

  const movements: StockMovementRow[] = movementRows.map((row) => {
    const balance = balances.get(row.id) ?? { itemBalanceMinor: 0, batchBalanceMinor: 0 };
    return {
      id: row.id,
      createdAt: row.created_at,
      movementType: row.movement_type,
      quantityDelta: row.quantity_delta,
      quantityDeltaDisplay: formatSignedMinorStock(row.quantity_delta, item.unitsPerMajor),
      balanceAfterMinor: balance.itemBalanceMinor,
      balanceAfterDisplay: formatMinorStock(balance.itemBalanceMinor, item.unitsPerMajor),
      batchBalanceAfterMinor: balance.batchBalanceMinor,
      batchBalanceAfterDisplay: formatMinorStock(balance.batchBalanceMinor, item.unitsPerMajor),
      batchNumber: row.batch_number ?? '',
      expiryDate: row.expiry_date ?? '',
      documentType: row.document_type,
      documentId: row.document_id,
      note: row.note,
      createdBy: row.created_by || 'نظام',
      deviceName: row.device_name,
    };
  });

  const { rows: monthlyConsumption, summary: consumptionSummary } = buildMonthlyConsumption(
    movementRows.map((row) => ({
      createdAt: row.created_at,
      movementType: row.movement_type,
      quantityDelta: row.quantity_delta,
    })),
    item.unitsPerMajor,
    item.stockMinor,
  );

  const movementTotals = buildMovementTotals(movementRows, item.unitsPerMajor);

  return {
    item,
    batches,
    alternatives,
    priceHistory,
    movements,
    movementTotals,
    monthlyConsumption,
    consumptionSummary,
  };
}

const SALE_MOVEMENT_TYPES = new Set(['sale', 'sale_return']);
const PURCHASE_MOVEMENT_TYPES = new Set(['purchase', 'purchase_return']);

function buildMovementTotals(
  rows: MovementRow[],
  unitsPerMajor: number,
): MovementTotals {
  const empty = () => ({ rowsCount: 0, incomingMinor: 0, outgoingMinor: 0 });
  const groups = {
    all: empty(),
    sale: empty(),
    purchase: empty(),
  };
  for (const row of rows) {
    const targets = [groups.all];
    if (SALE_MOVEMENT_TYPES.has(row.movement_type)) targets.push(groups.sale);
    if (PURCHASE_MOVEMENT_TYPES.has(row.movement_type)) targets.push(groups.purchase);
    for (const group of targets) {
      group.rowsCount += 1;
      if (row.quantity_delta > 0) group.incomingMinor += row.quantity_delta;
      if (row.quantity_delta < 0) group.outgoingMinor += -row.quantity_delta;
    }
  }
  const finish = (group: { rowsCount: number; incomingMinor: number; outgoingMinor: number }) => ({
    rowsCount: group.rowsCount,
    incomingMinor: group.incomingMinor,
    outgoingMinor: group.outgoingMinor,
    incomingDisplay: formatMinorStock(group.incomingMinor, unitsPerMajor),
    outgoingDisplay: formatMinorStock(group.outgoingMinor, unitsPerMajor),
  });
  return { all: finish(groups.all), sale: finish(groups.sale), purchase: finish(groups.purchase) };
}

function getActiveShiftId(db: DatabaseSync): number | null {
  const row = db.prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`).get() as
    | { id: number }
    | undefined;
  return row?.id ?? null;
}

function writeAudit(
  db: DatabaseSync,
  user: AuthUser,
  action: string,
  entityId: number,
  before: unknown,
  after: unknown,
  deviceName: string,
): void {
  db.prepare(`
    INSERT INTO audit_log (user_id, action, entity_type, entity_id, before_json, after_json, shift_id, device_name)
    VALUES (?, ?, 'item', ?, ?, ?, ?, ?)
  `).run(
    user.id,
    action,
    entityId,
    before ? JSON.stringify(before) : null,
    after ? JSON.stringify(after) : null,
    getActiveShiftId(db),
    deviceName,
  );
}

/** منع تكرار الاسم بعد تنظيف المسافات الزايدة وحالة الحروف */
export function isUniqueNormalizedName(db: DatabaseSync, nameAr: string, itemId?: number): boolean {
  const normalized = normalizeItemName(nameAr);
  const rows = db.prepare('SELECT id, name_ar FROM items').all() as Array<{ id: number; name_ar: string }>;
  return !rows.some((row) => row.id !== itemId && normalizeItemName(row.name_ar) === normalized);
}

function cleanBarcodes(raw: string[]): string[] {
  const seen = new Set<string>();
  for (const entry of raw) {
    for (const part of entry.split(/[\s,،;؛]+/)) {
      const barcode = normalizeDigits(part.trim());
      if (barcode) seen.add(barcode);
    }
  }
  return [...seen];
}

export function saveItem(
  db: DatabaseSync,
  user: AuthUser,
  input: ItemInput,
  itemId?: number,
  deviceName: string = os.hostname(),
): ItemSaveResult {
  if (!hasPermission(user.role, 'editPriceOrStock')) {
    return { ok: false, error: 'لا تملك صلاحية تعديل الأصناف أو الأسعار' };
  }
  const nameAr = input.nameAr.trim();
  const unitsPerMajor = Math.trunc(Number(input.unitsPerMajor));
  const reorderLevelMinor = Math.trunc(Number(input.reorderLevelMinor));
  const salePricePiasters = piastersFromInput(input.salePriceInput);
  const salePrice2Input = input.salePrice2Input?.trim() ?? '';
  const salePrice2Piasters = salePrice2Input ? piastersFromInput(salePrice2Input) : salePricePiasters;

  if (!nameAr) return { ok: false, error: 'اكتب الاسم العربي للصنف' };
  if (!Number.isInteger(unitsPerMajor) || unitsPerMajor <= 0) {
    return { ok: false, error: 'معامل التحويل لازم يكون عدد صحيح أكبر من صفر' };
  }
  if (salePricePiasters === null) {
    return { ok: false, error: 'اكتب سعر البيع 1 صحيح بالجنيه (مثلاً 15.50)' };
  }
  if (salePrice2Piasters === null) {
    return { ok: false, error: 'اكتب سعر البيع 2 صحيح بالجنيه (مثلاً 15.50)' };
  }
  if (!Number.isInteger(reorderLevelMinor) || reorderLevelMinor < 0) {
    return { ok: false, error: 'حد الطلب لازم يكون عدد صحيح لا يقل عن صفر' };
  }

  const barcodes = cleanBarcodes(input.barcodes);
  const barcodeSet = db.prepare('SELECT item_id FROM item_barcodes WHERE barcode = ?');
  for (const barcode of barcodes) {
    const owner = barcodeSet.get(barcode) as { item_id: number } | undefined;
    if (owner && owner.item_id !== itemId) {
      return { ok: false, error: `الباركود ${barcode} مسجل لصنف آخر` };
    }
  }
  if (!isUniqueNormalizedName(db, nameAr, itemId)) {
    return { ok: false, error: 'اسم الصنف مسجل بالفعل' };
  }

  const fields = {
    name_ar: nameAr,
    name_en: input.nameEn.trim(),
    short_code: input.shortCode.trim() || null,
    active_ingredient: input.activeIngredient.trim(),
    strength: input.strength.trim(),
    dosage_form: input.dosageForm.trim(),
    company: input.company.trim(),
    category: input.category.trim(),
    major_unit_name: input.majorUnitName.trim() || 'علبة',
    minor_unit_name: input.minorUnitName.trim() || 'شريط',
    units_per_major: unitsPerMajor,
    sale_price_piasters: salePricePiasters,
    sale_price_2_piasters: salePrice2Piasters,
    reorder_level_minor: reorderLevelMinor,
    shelf_location: input.shelfLocation.trim(),
    is_refrigerated: input.isRefrigerated ? 1 : 0,
    is_schedule: input.isSchedule ? 1 : 0,
  };

  db.exec('BEGIN IMMEDIATE');
  try {
    let targetId = itemId ?? 0;
    let before: unknown = null;
    if (itemId !== undefined) {
      const existing = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId) as Record<string, unknown> | undefined;
      if (!existing) throw new Error('الصنف غير موجود');
      before = existing;
      db.prepare(`
        UPDATE items SET
          name_ar = ?, name_en = ?, short_code = ?, active_ingredient = ?, strength = ?,
          dosage_form = ?, company = ?, category = ?, major_unit_name = ?, minor_unit_name = ?,
          units_per_major = ?, sale_price_piasters = ?, sale_price_2_piasters = ?,
          reorder_level_minor = ?, shelf_location = ?,
          is_refrigerated = ?, is_schedule = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?
      `).run(
        fields.name_ar, fields.name_en, fields.short_code, fields.active_ingredient, fields.strength,
        fields.dosage_form, fields.company, fields.category, fields.major_unit_name, fields.minor_unit_name,
        fields.units_per_major, fields.sale_price_piasters, fields.sale_price_2_piasters,
        fields.reorder_level_minor, fields.shelf_location,
        fields.is_refrigerated, fields.is_schedule, itemId,
      );
      const insertHistory = db.prepare(`
        INSERT INTO item_price_history (item_id, price_slot, old_price_piasters, new_price_piasters, changed_by_user_id, shift_id, device_name)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const shiftId = getActiveShiftId(db);
      const oldPrice1 = Number(existing.sale_price_piasters);
      const oldPrice2 = Number(existing.sale_price_2_piasters ?? oldPrice1);
      if (oldPrice1 !== salePricePiasters) {
        insertHistory.run(itemId, 1, oldPrice1, salePricePiasters, user.id, shiftId, deviceName);
      }
      if (oldPrice2 !== salePrice2Piasters) {
        insertHistory.run(itemId, 2, oldPrice2, salePrice2Piasters, user.id, shiftId, deviceName);
      }
      db.prepare('DELETE FROM item_barcodes WHERE item_id = ?').run(itemId);
    } else {
      const inserted = db.prepare(`
        INSERT INTO items (
          name_ar, name_en, short_code, active_ingredient, strength, dosage_form,
          company, category, major_unit_name, minor_unit_name, units_per_major,
          sale_price_piasters, sale_price_2_piasters, reorder_level_minor, shelf_location,
          is_refrigerated, is_schedule
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        fields.name_ar, fields.name_en, fields.short_code, fields.active_ingredient, fields.strength,
        fields.dosage_form, fields.company, fields.category, fields.major_unit_name, fields.minor_unit_name,
        fields.units_per_major, fields.sale_price_piasters, fields.sale_price_2_piasters,
        fields.reorder_level_minor, fields.shelf_location,
        fields.is_refrigerated, fields.is_schedule,
      );
      targetId = Number(inserted.lastInsertRowid);
      const insertHistory = db.prepare(`
        INSERT INTO item_price_history (item_id, price_slot, old_price_piasters, new_price_piasters, changed_by_user_id, shift_id, device_name)
        VALUES (?, ?, 0, ?, ?, ?, ?)
      `);
      const shiftId = getActiveShiftId(db);
      insertHistory.run(targetId, 1, salePricePiasters, user.id, shiftId, deviceName);
      insertHistory.run(targetId, 2, salePrice2Piasters, user.id, shiftId, deviceName);
    }

    const insertBarcode = db.prepare('INSERT INTO item_barcodes (item_id, barcode, gtin, is_primary) VALUES (?, ?, ?, ?)');
    barcodes.forEach((barcode, index) => {
      insertBarcode.run(targetId, barcode, /^\d{14}$/.test(barcode) ? barcode : null, index === 0 ? 1 : 0);
    });

    const after = db.prepare('SELECT * FROM items WHERE id = ?').get(targetId);
    writeAudit(db, user, itemId === undefined ? 'item.create' : 'item.update', targetId, before, after, deviceName);
    db.exec('COMMIT');
    return { ok: true, itemId: targetId };
  } catch (error) {
    db.exec('ROLLBACK');
    const message = error instanceof Error ? error.message : 'تعذر حفظ الصنف';
    if (/UNIQUE constraint failed: items\.short_code/i.test(message)) {
      return { ok: false, error: 'الكود المختصر مسجل لصنف آخر' };
    }
    return { ok: false, error: message };
  }
}

export function setItemDisabled(
  db: DatabaseSync,
  user: AuthUser,
  itemId: number,
  disabled: boolean,
  deviceName: string = os.hostname(),
): ItemSaveResult {
  if (!hasPermission(user.role, 'editPriceOrStock')) {
    return { ok: false, error: 'لا تملك صلاحية تعديل الأصناف أو الأسعار' };
  }
  const existing = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId) as Record<string, unknown> | undefined;
  if (!existing) return { ok: false, error: 'الصنف غير موجود' };

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      UPDATE items SET is_disabled = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ?
    `).run(disabled ? 1 : 0, itemId);
    const after = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
    writeAudit(db, user, disabled ? 'item.disable' : 'item.enable', itemId, existing, after, deviceName);
    db.exec('COMMIT');
    return { ok: true, itemId };
  } catch (error) {
    db.exec('ROLLBACK');
    return { ok: false, error: error instanceof Error ? error.message : 'تعذر تحديث حالة الصنف' };
  }
}
