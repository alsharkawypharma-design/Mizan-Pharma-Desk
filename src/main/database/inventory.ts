import os from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import { computeRunningBalances } from '../../shared/consumption';
import {
  buildInventoryAlerts,
  movementDisplay,
  type InventoryAlertItemInput,
  type InventoryMovementRow,
  type InventoryWorkspaceData,
  type MovementType,
  type OpeningStockInput,
  type SaveOpeningResult,
} from '../../shared/inventory';
import { hasPermission, type AuthUser } from '../../shared/permissions';
import { INTERNAL_BATCH_PREFIX, parseExpiryInput } from '../../shared/purchases';

function getActiveShiftId(db: DatabaseSync): number | null {
  const row = db.prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`).get() as
    | { id: number }
    | undefined;
  return row?.id ?? null;
}

function audit(
  db: DatabaseSync,
  user: AuthUser,
  action: string,
  entityType: string,
  entityId: number,
  after: unknown,
  deviceName: string,
): void {
  db.prepare(`
    INSERT INTO audit_log (user_id, action, entity_type, entity_id, before_json, after_json, shift_id, device_name)
    VALUES (?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(user.id, action, entityType, entityId, JSON.stringify(after), getActiveShiftId(db), deviceName);
}

interface RawMovement {
  id: number;
  created_at: string;
  batch_id: number;
  item_id: number;
  item_name: string;
  units_per_major: number;
  batch_number: string;
  expiry_date: string;
  movement_type: MovementType;
  quantity_delta: number;
  document_type: string;
  document_id: number | null;
  note: string;
  created_by: string;
  device_name: string;
}

const MOVEMENT_LIMIT = 300;

export function getInventoryWorkspaceData(db: DatabaseSync): InventoryWorkspaceData {
  const allRows = db.prepare(`
    SELECT sm.id, sm.created_at, sm.batch_id, sm.item_id, i.name_ar AS item_name, i.units_per_major,
           COALESCE(b.batch_number, '') AS batch_number, COALESCE(b.expiry_date, '') AS expiry_date,
           sm.movement_type, sm.quantity_delta, sm.document_type, sm.document_id, sm.note,
           COALESCE(u.full_name, '') AS created_by, sm.device_name
    FROM stock_movements sm
    JOIN items i ON i.id = sm.item_id
    JOIN batches b ON b.id = sm.batch_id
    LEFT JOIN users u ON u.id = sm.created_by_user_id
    ORDER BY sm.created_at, sm.id
  `).all() as unknown as RawMovement[];

  // الرصيد بعد كل حركة يُحسب من كل الحركات، حتى لو عرضنا آخر 300 حركة فقط
  const balances = computeRunningBalances(
    allRows.map((r) => ({ id: r.id, itemId: r.item_id, batchId: r.batch_id, quantityDelta: r.quantity_delta })),
  );
  const movements: InventoryMovementRow[] = allRows.slice(-MOVEMENT_LIMIT).map((r) => {
    const balance = balances.get(r.id) ?? { itemBalanceMinor: 0, batchBalanceMinor: 0 };
    return movementDisplay({
      id: r.id,
      createdAt: r.created_at,
      itemId: r.item_id,
      itemName: r.item_name,
      unitsPerMajor: r.units_per_major,
      batchNumber: r.batch_number,
      expiryDate: r.expiry_date,
      movementType: r.movement_type,
      quantityDelta: r.quantity_delta,
      balanceAfterMinor: balance.itemBalanceMinor,
      batchBalanceAfterMinor: balance.batchBalanceMinor,
      documentType: r.document_type,
      documentId: r.document_id,
      note: r.note,
      createdBy: r.created_by || 'نظام',
      deviceName: r.device_name,
    });
  });

  const itemRows = db.prepare(`
    SELECT i.id AS item_id, i.name_ar, i.reorder_level_minor, COALESCE(s.stock_minor, 0) AS stock_minor
    FROM items i
    LEFT JOIN v_item_stock s ON s.item_id = i.id
    WHERE i.is_disabled = 0
  `).all() as Array<{ item_id: number; name_ar: string; reorder_level_minor: number; stock_minor: number }>;

  const nearestExpiryRows = db.prepare(`
    SELECT b.item_id, MIN(b.expiry_date) AS nearest_expiry
    FROM batches b
    JOIN v_batch_stock v ON v.batch_id = b.id
    WHERE v.stock_minor > 0
    GROUP BY b.item_id
  `).all() as Array<{ item_id: number; nearest_expiry: string }>;
  const nearestExpiry = new Map(nearestExpiryRows.map((r) => [r.item_id, r.nearest_expiry]));

  const timingRows = db.prepare(`
    SELECT item_id,
           MIN(created_at) AS first_movement_at,
           MAX(CASE WHEN quantity_delta < 0 THEN created_at END) AS last_outgoing_at
    FROM stock_movements
    GROUP BY item_id
  `).all() as Array<{ item_id: number; first_movement_at: string; last_outgoing_at: string | null }>;
  const timing = new Map(timingRows.map((r) => [r.item_id, r]));

  const alertInputs: InventoryAlertItemInput[] = itemRows.map((r) => ({
    itemId: r.item_id,
    nameAr: r.name_ar,
    stockMinor: Number(r.stock_minor),
    reorderLevelMinor: Number(r.reorder_level_minor),
    nearestExpiry: nearestExpiry.get(r.item_id) ?? null,
    firstMovementAt: timing.get(r.item_id)?.first_movement_at ?? null,
    lastOutgoingAt: timing.get(r.item_id)?.last_outgoing_at ?? null,
  }));

  const eligibleForOpening = db.prepare(`
    SELECT i.id AS item_id, i.name_ar, i.sale_price_piasters
    FROM items i
    WHERE i.is_disabled = 0
      AND NOT EXISTS (SELECT 1 FROM stock_movements sm WHERE sm.item_id = i.id)
    ORDER BY i.name_ar COLLATE NOCASE, i.id
  `).all() as Array<{ item_id: number; name_ar: string; sale_price_piasters: number }>;

  return {
    movements,
    totalMovements: allRows.length,
    alerts: buildInventoryAlerts(alertInputs),
    eligibleForOpening: eligibleForOpening.map((r) => ({
      itemId: r.item_id,
      nameAr: r.name_ar,
      salePricePiasters: Number(r.sale_price_piasters),
    })),
  };
}

export function saveOpeningStock(
  db: DatabaseSync,
  user: AuthUser,
  input: OpeningStockInput,
  deviceName = os.hostname(),
): SaveOpeningResult {
  if (!hasPermission(user.role, 'editPriceOrStock')) {
    return { ok: false, error: 'رصيد أول المدة متاح للمدير فقط' };
  }
  const itemId = Math.trunc(Number(input.itemId));
  const quantityMinor = Math.trunc(Number(input.quantityMinor));
  const costPricePiasters = Math.trunc(Number(input.costPricePiasters ?? 0));
  const expiryDateIso = parseExpiryInput(String(input.expiryDate ?? '')) ?? '';
  if (!Number.isInteger(itemId) || itemId <= 0) return { ok: false, error: 'اختر الصنف أولاً' };
  if (!Number.isInteger(quantityMinor) || quantityMinor <= 0) return { ok: false, error: 'كمية رصيد أول المدة لازم تكون أكبر من صفر' };
  if (!expiryDateIso) return { ok: false, error: 'تاريخ الصلاحية غير صحيح (مثال 229 أو 02/2029)' };
  if (!Number.isInteger(costPricePiasters) || costPricePiasters < 0) return { ok: false, error: 'التكلفة غير صحيحة' };
  const note = String(input.note ?? '').trim();

  const item = db.prepare('SELECT id, name_ar, is_disabled, sale_price_piasters FROM items WHERE id = ?').get(itemId) as
    | { id: number; name_ar: string; is_disabled: number; sale_price_piasters: number }
    | undefined;
  if (!item) return { ok: false, error: 'الصنف غير موجود' };
  if (item.is_disabled) return { ok: false, error: `الصنف «${item.name_ar}» موقوف` };

  const salePricePiasters = input.salePricePiasters === undefined
    ? Number(item.sale_price_piasters)
    : Math.trunc(Number(input.salePricePiasters));
  if (!Number.isInteger(salePricePiasters) || salePricePiasters < 0) return { ok: false, error: 'سعر البيع غير صحيح' };

  const batchNumber = String(input.batchNumber ?? '').trim() || `${INTERNAL_BATCH_PREFIX}OPEN-${itemId}`;
  const now = new Date().toISOString();
  const shiftId = getActiveShiftId(db);

  db.exec('BEGIN IMMEDIATE');
  try {
    const movementCount = db.prepare('SELECT COUNT(*) AS n FROM stock_movements WHERE item_id = ?').get(itemId) as { n: number };
    if (Number(movementCount.n) > 0) {
      throw new Error('رصيد أول المدة يُسمح فقط قبل تسجيل أي حركة للصنف');
    }
    const existingBatch = db.prepare('SELECT id FROM batches WHERE item_id = ? AND batch_number = ?').get(itemId, batchNumber) as
      | { id: number }
      | undefined;
    let batchId: number;
    if (existingBatch) {
      batchId = Number(existingBatch.id);
      db.prepare('UPDATE batches SET expiry_date = ?, sale_price_piasters = ?, cost_price_piasters = ? WHERE id = ?')
        .run(expiryDateIso, salePricePiasters, costPricePiasters, batchId);
    } else {
      const info = db.prepare(`
        INSERT INTO batches (item_id, batch_number, expiry_date, sale_price_piasters, cost_price_piasters)
        VALUES (?, ?, ?, ?, ?)
      `).run(itemId, batchNumber, expiryDateIso, salePricePiasters, costPricePiasters);
      batchId = Number(info.lastInsertRowid);
    }

    const movement = db.prepare(`
      INSERT INTO stock_movements (
        item_id, batch_id, movement_type, quantity_delta, document_type, document_id, note,
        created_at, created_by_user_id, shift_id, device_name
      ) VALUES (?, ?, 'opening', ?, 'opening', NULL, ?, ?, ?, ?, ?)
    `).run(itemId, batchId, quantityMinor, note, now, user.id, shiftId, deviceName);
    const movementId = Number(movement.lastInsertRowid);

    audit(db, user, 'inventory.opening', 'stock_movement', movementId, {
      itemId,
      batchId,
      quantityMinor,
      expiryDateIso,
      costPricePiasters,
      salePricePiasters,
      note,
    }, deviceName);

    db.exec('COMMIT');
    return { ok: true, movementId };
  } catch (error) {
    db.exec('ROLLBACK');
    return { ok: false, error: error instanceof Error ? error.message : 'تعذر تسجيل رصيد أول المدة' };
  }
}
