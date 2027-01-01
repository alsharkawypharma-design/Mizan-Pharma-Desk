import os from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import { normalizeDigits } from '../../shared/barcode';
import { hasPermission, type AuthUser } from '../../shared/permissions';
import {
  allocatePurchaseLineCosts,
  displayBatchNumber,
  INTERNAL_BATCH_PREFIX,
  parseExpiryInput,
  type PurchaseInvoiceInput,
  type PurchaseInvoiceSummary,
  type PurchaseLineInput,
  type PurchaseLineSummary,
  type PurchaseListResult,
  type SavePurchaseResult,
  type SaveSupplierResult,
  type Supplier,
  type SupplierInput,
} from '../../shared/purchases';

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
  entityId: number | null,
  before: unknown,
  after: unknown,
  deviceName: string,
): void {
  db.prepare(`
    INSERT INTO audit_log (user_id, action, entity_type, entity_id, before_json, after_json, shift_id, device_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    user.id,
    action,
    entityType,
    entityId,
    before ? JSON.stringify(before) : null,
    after ? JSON.stringify(after) : null,
    getActiveShiftId(db),
    deviceName,
  );
}

function mapSupplier(row: Record<string, unknown>): Supplier {
  return {
    id: Number(row.id),
    name: String(row.name),
    phone: String(row.phone ?? ''),
    paymentTermsDays: Number(row.payment_terms_days ?? 0),
    openingBalancePiasters: Number(row.opening_balance_piasters ?? 0),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  };
}

export function listSuppliers(db: DatabaseSync): Supplier[] {
  const rows = db.prepare('SELECT * FROM suppliers ORDER BY name COLLATE NOCASE, id').all() as Array<Record<string, unknown>>;
  return rows.map(mapSupplier);
}

export function saveSupplier(
  db: DatabaseSync,
  user: AuthUser,
  input: SupplierInput,
  supplierId?: number,
  deviceName = os.hostname(),
): SaveSupplierResult {
  if (!hasPermission(user.role, 'purchase')) {
    return { ok: false, error: 'لا تملك صلاحية إدارة الموردين' };
  }
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'اكتب اسم المورد' };
  const phone = (input.phone ?? '').trim();
  const paymentTermsDays = Math.trunc(Number(input.paymentTermsDays ?? 0));
  const openingBalancePiasters = Math.trunc(Number(input.openingBalancePiasters ?? 0));
  if (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0) {
    return { ok: false, error: 'مدة السداد لازم تكون رقم صحيح لا يقل عن صفر' };
  }
  if (!Number.isInteger(openingBalancePiasters)) {
    return { ok: false, error: 'الرصيد الافتتاحي غير صالح' };
  }

  try {
    if (supplierId === undefined) {
      const info = db.prepare(`
        INSERT INTO suppliers (name, phone, payment_terms_days, opening_balance_piasters)
        VALUES (?, ?, ?, ?)
      `).run(name, phone, paymentTermsDays, openingBalancePiasters);
      const id = Number(info.lastInsertRowid);
      audit(db, user, 'supplier.create', 'supplier', id, null, { name, phone, paymentTermsDays, openingBalancePiasters }, deviceName);
      return { ok: true, supplierId: id };
    }
    const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplierId) as Record<string, unknown> | undefined;
    if (!existing) return { ok: false, error: 'المورد غير موجود' };
    db.prepare(`
      UPDATE suppliers SET name = ?, phone = ?, payment_terms_days = ?, opening_balance_piasters = ?,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ?
    `).run(name, phone, paymentTermsDays, openingBalancePiasters, supplierId);
    audit(db, user, 'supplier.update', 'supplier', supplierId, existing, { name, phone, paymentTermsDays, openingBalancePiasters }, deviceName);
    return { ok: true, supplierId };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'تعذر حفظ المورد' };
  }
}

function nextInvoiceNumber(db: DatabaseSync): string {
  const row = db.prepare(`SELECT MAX(id) AS max_id FROM purchase_invoices`).get() as { max_id: number | null };
  const next = (row.max_id ?? 0) + 1;
  return `PI-${String(next).padStart(6, '0')}`;
}

function normalizeLine(input: PurchaseLineInput): PurchaseLineInput & { expiryDateIso: string; batchNumber: string } {
  const batchNumber = (input.batchNumber ?? '').trim();
  const expiryDateIso = parseExpiryInput(input.expiryDate) ?? '';
  return {
    ...input,
    batchNumber,
    expiryDateIso,
    quantityMinor: Math.trunc(Number(input.quantityMinor)),
    bonusQuantityMinor: Math.trunc(Number(input.bonusQuantityMinor ?? 0)),
    discountPiasters: Math.trunc(Number(input.discountPiasters ?? 0)),
    unitPurchasePricePiasters: Math.trunc(Number(input.unitPurchasePricePiasters)),
    unitSalePricePiasters: Math.trunc(Number(input.unitSalePricePiasters)),
    gtin: normalizeDigits((input.gtin ?? '').trim()) || undefined,
  };
}

function validateLine(db: DatabaseSync, line: ReturnType<typeof normalizeLine>, index: number): string | null {
  const item = db.prepare('SELECT id, name_ar, is_disabled, sale_price_piasters FROM items WHERE id = ?').get(line.itemId) as
    | { id: number; name_ar: string; is_disabled: number; sale_price_piasters: number }
    | undefined;
  if (!item) return `البند ${index + 1}: الصنف غير موجود`;
  if (item.is_disabled) return `البند ${index + 1}: الصنف «${item.name_ar}» موقوف`;
  if (!parseExpiryInput(line.expiryDate)) return `البند ${index + 1}: تاريخ الصلاحية غير صحيح (اكتب 229 أو 02/2029)`;
  if (!Number.isInteger(line.quantityMinor) || line.quantityMinor <= 0) return `البند ${index + 1}: الكمية لازم تكون أكبر من صفر`;
  if (!Number.isInteger(line.bonusQuantityMinor) || line.bonusQuantityMinor < 0) return `البند ${index + 1}: البونص لازم يكون صفر أو أكثر`;
  if (!Number.isInteger(line.discountPiasters) || line.discountPiasters < 0) return `البند ${index + 1}: الخصم غير صحيح`;
  if (!Number.isInteger(line.unitPurchasePricePiasters) || line.unitPurchasePricePiasters < 0) return `البند ${index + 1}: سعر الشراء غير صحيح`;
  if (!Number.isInteger(line.unitSalePricePiasters) || line.unitSalePricePiasters < 0) return `البند ${index + 1}: سعر البيع غير صحيح`;
  if (line.unitSalePricePiasters !== Number(item.sale_price_piasters)) {
    return `البند ${index + 1}: سعر الجمهور ثابت من بطاقة الصنف ولا يُغيّر في الفاتورة`;
  }
  if (line.unitPurchasePricePiasters > line.unitSalePricePiasters) {
    return `البند ${index + 1}: سعر الشراء لا يمكن أن يزيد عن سعر الجمهور`;
  }
  const alloc = allocatePurchaseLineCosts(line);
  if (!alloc) return `البند ${index + 1}: الخصم أكبر من قيمة الكمية`;
  // سعر الشراء والخصم وجهان لفرق السعر نفسه: الخصم = (الجمهور − الشراء) × الكمية
  const expectedDiscount = (line.unitSalePricePiasters - line.unitPurchasePricePiasters) * line.quantityMinor;
  if (Math.abs(line.discountPiasters - expectedDiscount) > line.quantityMinor) {
    return `البند ${index + 1}: الخصم لا يطابق فرق سعر الجمهور وسعر الشراء`;
  }
  return null;
}

export function listPurchaseInvoices(db: DatabaseSync): PurchaseInvoiceSummary[] {
  const invoices = db.prepare(`
    SELECT pi.*, s.name AS supplier_name
    FROM purchase_invoices pi
    JOIN suppliers s ON s.id = pi.supplier_id
    ORDER BY pi.id DESC
    LIMIT 100
  `).all() as Array<Record<string, unknown>>;

  const lineStmt = db.prepare(`
    SELECT pil.*, i.name_ar AS item_name
    FROM purchase_invoice_lines pil
    JOIN items i ON i.id = pil.item_id
    WHERE pil.invoice_id = ?
    ORDER BY pil.line_number
  `);

  return invoices.map((row) => {
    const lines = (lineStmt.all(Number(row.id)) as Array<Record<string, unknown>>).map((line): PurchaseLineSummary => {
      const qty = Number(line.quantity_minor);
      const bonus = Number(line.bonus_quantity_minor);
      const discount = Number(line.discount_piasters);
      const unitCost = Number(line.unit_cost_piasters);
      const gross = qty * unitCost + discount; // display fallback; exact net stored below
      const lineNet = Number(line.line_net_cost_piasters ?? (gross - discount));
      return {
        id: Number(line.id),
        lineNumber: Number(line.line_number),
        itemId: Number(line.item_id),
        itemName: String(line.item_name),
        batchNumber: displayBatchNumber(String(line.batch_number)),
        expiryDate: String(line.expiry_date),
        quantityMinor: qty,
        bonusQuantityMinor: bonus,
        discountPiasters: discount,
        unitCostPiasters: unitCost,
        unitSalePricePiasters: Number(line.unit_sale_price_piasters),
        lineGrossPiasters: lineNet + discount,
        lineNetPiasters: lineNet,
        lineTotalUnitsMinor: qty + bonus,
      };
    });
    return {
      id: Number(row.id),
      invoiceNumber: String(row.invoice_number),
      supplierId: Number(row.supplier_id),
      supplierName: String(row.supplier_name),
      supplierInvoiceNumber: String(row.supplier_invoice_number ?? ''),
      subtotalPiasters: Number(row.subtotal_piasters),
      discountPiasters: Number(row.discount_piasters),
      netCostPiasters: Number(row.net_cost_piasters),
      status: row.status as PurchaseInvoiceSummary['status'],
      createdAt: String(row.created_at),
      postedAt: row.posted_at ? String(row.posted_at) : null,
      lines,
    };
  });
}

export function getPurchaseWorkspaceData(db: DatabaseSync): PurchaseListResult {
  return { suppliers: listSuppliers(db), invoices: listPurchaseInvoices(db) };
}

export function savePurchaseInvoice(
  db: DatabaseSync,
  user: AuthUser,
  input: PurchaseInvoiceInput,
  mode: 'draft' | 'post',
  deviceName = os.hostname(),
): SavePurchaseResult {
  if (!hasPermission(user.role, 'purchase')) {
    return { ok: false, error: 'لا تملك صلاحية فواتير المشتريات' };
  }
  const supplier = db.prepare('SELECT id FROM suppliers WHERE id = ?').get(input.supplierId) as { id: number } | undefined;
  if (!supplier) return { ok: false, error: 'اختر المورد أولاً' };
  if (!Array.isArray(input.lines) || input.lines.length === 0) return { ok: false, error: 'أضف بنداً واحداً على الأقل' };

  const normalized = input.lines.map(normalizeLine);
  for (let i = 0; i < normalized.length; i += 1) {
    const error = validateLine(db, normalized[i], i);
    if (error) return { ok: false, error };
  }

  const invoiceNumber = nextInvoiceNumber(db);
  let subtotalPiasters = 0;
  let discountPiasters = 0;
  let netCostPiasters = 0;
  const prepared = normalized.map((line, index) => {
    const lineNumber = index + 1;
    const alloc = allocatePurchaseLineCosts(line)!;
    subtotalPiasters += alloc.grossPiasters;
    discountPiasters += line.discountPiasters;
    netCostPiasters += alloc.netPiasters;
    // رقم التشغيلة اختياري؛ عند تركه فارغاً نُنشئ معرّفاً داخلياً فريداً للتتبع دون إظهاره للمستخدم
    const batchNumber = line.batchNumber || `${INTERNAL_BATCH_PREFIX}${invoiceNumber}-${lineNumber}`;
    return { ...line, batchNumber, alloc, lineNumber };
  });

  const now = new Date().toISOString();
  const shiftId = getActiveShiftId(db);

  db.exec('BEGIN IMMEDIATE');
  try {
    // ننشئ الفاتورة كمسودة أولاً حتى تسمح triggers بإضافة البنود، ثم نعتمدها عند الحاجة.
    const invoiceInfo = db.prepare(`
      INSERT INTO purchase_invoices (
        invoice_number, supplier_id, supplier_invoice_number, subtotal_piasters, discount_piasters, net_cost_piasters,
        status, posted_at, posted_by_user_id, created_at, created_by_user_id, shift_id, device_name
      ) VALUES (?, ?, ?, ?, ?, ?, 'draft', NULL, NULL, ?, ?, ?, ?)
    `).run(
      invoiceNumber,
      input.supplierId,
      (input.supplierInvoiceNumber ?? '').trim(),
      subtotalPiasters,
      discountPiasters,
      netCostPiasters,
      now,
      user.id,
      shiftId,
      deviceName,
    );
    const invoiceId = Number(invoiceInfo.lastInsertRowid);

    const insertLine = db.prepare(`
      INSERT INTO purchase_invoice_lines (
        invoice_id, line_number, item_id, batch_id, batch_number, expiry_date,
        quantity_minor, bonus_quantity_minor, discount_piasters,
        unit_cost_piasters, line_net_cost_piasters, unit_sale_price_piasters, gtin
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const findBatch = db.prepare('SELECT id, cost_price_piasters, sale_price_piasters, gtin FROM batches WHERE item_id = ? AND batch_number = ?');
    const insertBatch = db.prepare(`
      INSERT INTO batches (item_id, batch_number, expiry_date, sale_price_piasters, cost_price_piasters, gtin)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const updateBatch = db.prepare(`
      UPDATE batches SET expiry_date = ?, sale_price_piasters = ?, cost_price_piasters = ?, gtin = COALESCE(?, gtin)
      WHERE id = ?
    `);
    const insertMovement = db.prepare(`
      INSERT INTO stock_movements (item_id, batch_id, movement_type, quantity_delta, document_type, document_id, note, created_at, created_by_user_id, shift_id, device_name)
      VALUES (?, ?, 'purchase', ?, 'purchase_invoice', ?, '', ?, ?, ?, ?)
    `);

    for (const line of prepared) {
      const existingBatch = findBatch.get(line.itemId, line.batchNumber) as
        | { id: number; cost_price_piasters: number; sale_price_piasters: number; gtin: string | null }
        | undefined;
      let batchId: number;
      const unitCost = line.alloc.unitCosts[0] ?? 0;
      if (existingBatch) {
        batchId = Number(existingBatch.id);
        // تحديث سعر/تكلفة/صلاحية التشغيلة عند ورود فاتورة (أحدث تكلفة شراء فعلية).
        updateBatch.run(line.expiryDateIso, line.unitSalePricePiasters, unitCost, line.gtin ?? null, batchId);
      } else {
        const batchInfo = insertBatch.run(
          line.itemId,
          line.batchNumber,
          line.expiryDateIso,
          line.unitSalePricePiasters,
          unitCost,
          line.gtin ?? null,
        );
        batchId = Number(batchInfo.lastInsertRowid);
      }

      insertLine.run(
        invoiceId,
        line.lineNumber,
        line.itemId,
        batchId,
        line.batchNumber,
        line.expiryDateIso,
        line.quantityMinor,
        line.bonusQuantityMinor,
        line.discountPiasters,
        unitCost,
        line.alloc.netPiasters,
        line.unitSalePricePiasters,
        line.gtin ?? null,
      );

      if (mode === 'post') {
        // الرصيد يزيد بالكمية + البونص (وحدات صغرى) وتُحسب التكلفة على الإجمالي.
        insertMovement.run(
          line.itemId,
          batchId,
          line.alloc.totalUnits,
          invoiceId,
          now,
          user.id,
          shiftId,
          deviceName,
        );
      }
    }

    if (mode === 'post') {
      db.prepare(`
        UPDATE purchase_invoices
        SET status = 'posted', posted_at = ?, posted_by_user_id = ?
        WHERE id = ? AND status = 'draft'
      `).run(now, user.id, invoiceId);

      db.prepare(`
        INSERT INTO supplier_ledger (supplier_id, entry_type, amount_piasters, document_type, document_id, note, created_at, created_by_user_id, shift_id, device_name)
        VALUES (?, 'purchase_credit', ?, 'purchase_invoice', ?, ?, ?, ?, ?, ?)
      `).run(
        input.supplierId,
        netCostPiasters,
        invoiceId,
        (input.supplierInvoiceNumber ?? '').trim() ? `فاتورة مورد ${input.supplierInvoiceNumber}` : 'فاتورة مشتريات',
        now,
        user.id,
        shiftId,
        deviceName,
      );
    }

    audit(
      db,
      user,
      mode === 'post' ? 'purchase.post' : 'purchase.draft',
      'purchase_invoice',
      invoiceId,
      null,
      { invoiceNumber, supplierId: input.supplierId, netCostPiasters, lines: prepared.length, mode },
      deviceName,
    );

    db.exec('COMMIT');
    return { ok: true, invoiceId };
  } catch (error) {
    db.exec('ROLLBACK');
    return { ok: false, error: error instanceof Error ? error.message : 'تعذر حفظ فاتورة المشتريات' };
  }
}
