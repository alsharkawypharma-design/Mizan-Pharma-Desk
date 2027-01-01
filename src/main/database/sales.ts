import os from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import { hasPermission, type AuthUser } from '../../shared/permissions';
import {
  allocateSaleFefo,
  nextSaleInvoiceNumber,
  type AvailableBatch,
  type CashSaleResult,
  type ItemForSale,
  type SaleQuoteResult,
  type SaveCashSaleInput,
} from '../../shared/sales';
import { getOpenShiftId } from './shifts';

interface ItemSaleRow {
  id: number;
  name_ar: string;
  sale_price_piasters: number;
  units_per_major: number;
  major_unit_name: string;
  minor_unit_name: string;
}

interface BatchStockRow {
  batch_id: number;
  item_id: number;
  batch_number: string;
  expiry_date: string;
  cost_price_piasters: number;
  stock_minor: number;
}

function loadSaleContext(db: DatabaseSync, itemIds: number[]): {
  itemsById: Map<number, ItemForSale>;
  available: AvailableBatch[];
} {
  const unique = [...new Set(itemIds.map((id) => Math.trunc(id)))].filter((id) => Number.isInteger(id) && id > 0);
  const itemsById = new Map<number, ItemForSale>();
  const available: AvailableBatch[] = [];
  if (unique.length === 0) return { itemsById, available };

  const placeholders = unique.map(() => '?').join(',');
  const itemRows = db.prepare(`
    SELECT id, name_ar, sale_price_piasters, units_per_major, major_unit_name, minor_unit_name
    FROM items
    WHERE is_disabled = 0 AND id IN (${placeholders})
  `).all(...unique) as unknown as ItemSaleRow[];
  for (const row of itemRows) {
    itemsById.set(row.id, {
      id: row.id,
      nameAr: row.name_ar,
      salePricePiasters: Number(row.sale_price_piasters),
      unitsPerMajor: Number(row.units_per_major),
      majorUnitName: row.major_unit_name,
      minorUnitName: row.minor_unit_name,
    });
  }

  const batchRows = db.prepare(`
    SELECT b.id AS batch_id, b.item_id, b.batch_number, b.expiry_date,
           b.cost_price_piasters,
           COALESCE(SUM(sm.quantity_delta), 0) AS stock_minor
    FROM batches b
    LEFT JOIN stock_movements sm ON sm.batch_id = b.id
    WHERE b.item_id IN (${placeholders})
    GROUP BY b.id
  `).all(...unique) as unknown as BatchStockRow[];
  for (const row of batchRows) {
    available.push({
      batchId: row.batch_id,
      itemId: row.item_id,
      batchNumber: row.batch_number,
      expiryDate: row.expiry_date,
      costPricePiasters: Number(row.cost_price_piasters),
      stockMinor: Number(row.stock_minor),
    });
  }
  return { itemsById, available };
}

export function quoteCashSale(db: DatabaseSync, input: SaveCashSaleInput): SaleQuoteResult {
  const lines = Array.isArray(input?.lines) ? input.lines : [];
  const { itemsById, available } = loadSaleContext(db, lines.map((l) => Number(l.itemId)));
  return allocateSaleFefo(lines, itemsById, available);
}

export function saveCashSale(
  db: DatabaseSync,
  user: AuthUser,
  input: SaveCashSaleInput,
  deviceName = os.hostname(),
): CashSaleResult {
  if (!hasPermission(user.role, 'sell')) {
    return { ok: false, error: 'لا تملك صلاحية تنفيذ هذه العملية' };
  }
  const fail = (error: string): CashSaleResult => ({ ok: false, error });

  const tx = db.prepare('BEGIN IMMEDIATE');
  const commit = db.prepare('COMMIT');
  const rollback = db.prepare('ROLLBACK');
  tx.run();
  try {
    const shiftId = getOpenShiftId(db);
    if (shiftId === null) {
      rollback.run();
      return fail('افتح شيفت أولاً قبل البيع');
    }

    const quote = quoteCashSale(db, input);
    if (!quote.ok) {
      rollback.run();
      return fail(quote.error ?? 'تعذر تسجيل الفاتورة');
    }

    const maxRow = db.prepare('SELECT MAX(id) AS max_id FROM sale_invoices').get() as { max_id: number | null };
    const invoiceNumber = nextSaleInvoiceNumber(maxRow.max_id ?? 0);
    const now = new Date().toISOString();
    const netPiasters = quote.subtotalPiasters;

    const info = db.prepare(`
      INSERT INTO sale_invoices (
        invoice_number, cashier_user_id, subtotal_piasters, discount_piasters, net_piasters,
        payment_method, paid_piasters, status, created_at, created_by_user_id, shift_id, device_name
      ) VALUES (?, ?, ?, 0, ?, 'cash', ?, 'posted', ?, ?, ?, ?)
    `).run(invoiceNumber, user.id, netPiasters, netPiasters, netPiasters, now, user.id, shiftId, deviceName);
    const invoiceId = Number(info.lastInsertRowid);

    const insertLine = db.prepare(`
      INSERT INTO sale_invoice_lines (
        invoice_id, line_number, item_id, batch_id, quantity_minor,
        unit_price_piasters, unit_cost_piasters, line_discount_piasters, line_net_piasters
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
    `);
    const insertMovement = db.prepare(`
      INSERT INTO stock_movements (
        item_id, batch_id, movement_type, quantity_delta, document_type, document_id,
        created_at, created_by_user_id, shift_id, device_name
      ) VALUES (?, ?, 'sale', ?, 'sale_invoice', ?, ?, ?, ?, ?)
    `);

    quote.lines.forEach((line, index) => {
      insertLine.run(
        invoiceId,
        index + 1,
        line.itemId,
        line.batchId,
        line.quantityMinor,
        line.unitPricePiasters,
        line.unitCostPiasters,
        line.lineNetPiasters,
      );
      insertMovement.run(
        line.itemId,
        line.batchId,
        -line.quantityMinor,
        invoiceId,
        now,
        user.id,
        shiftId,
        deviceName,
      );
    });

    // الفلوس النقدية تدخل الدرج المرتبط بالشيفت المفتوح (الفيزا والآجل لا يدخلوا الدرج)
    db.prepare(`
      INSERT INTO treasury_movements (
        movement_type, amount_piasters, reference_type, reference_id, note,
        created_at, created_by_user_id, shift_id, device_name
      ) VALUES ('sale_cash', ?, 'sale_invoice', ?, ?, ?, ?, ?, ?)
    `).run(netPiasters, invoiceId, `فاتورة بيع نقدي ${invoiceNumber}`, now, user.id, shiftId, deviceName);

    db.prepare(`
      INSERT INTO audit_log (user_id, action, entity_type, entity_id, after_json, created_at, shift_id, device_name)
      VALUES (?, 'sale.post', 'sale_invoice', ?, ?, ?, ?, ?)
    `).run(
      user.id,
      invoiceId,
      JSON.stringify({ invoiceNumber, netPiasters, lines: quote.lines.length, shiftId }),
      now,
      shiftId,
      deviceName,
    );

    commit.run();
    return { ok: true, invoiceId, invoiceNumber, netPiasters };
  } catch (e) {
    try { rollback.run(); } catch { /* ignore */ }
    return fail(e instanceof Error ? e.message : 'تعذر حفظ فاتورة البيع');
  }
}
