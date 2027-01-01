import { displayBatchNumber } from './purchases';
import { expiryStatus, formatMinorStock } from './units';

export interface SaleCartLine {
  itemId: number;
  /** الكمية بأصغر وحدة */
  quantityMinor: number;
}

export interface SaveCashSaleInput {
  lines: SaleCartLine[];
}

export interface SaleAllocationLine {
  itemId: number;
  itemNameAr: string;
  batchId: number;
  /** يُعرض «—» للتشغيلات الداخلية المخفية */
  batchNumberDisplay: string;
  expiryDate: string;
  quantityMinor: number;
  quantityDisplay: string;
  /** سعر الجمهور الثابت من بطاقة الصنف */
  unitPricePiasters: number;
  /** تكلفة التشغيلة (للمراجعة/Dashboardلاحقاً) */
  unitCostPiasters: number;
  lineNetPiasters: number;
  nearExpiry: boolean;
  unitsPerMajor: number;
  majorUnitName: string;
  minorUnitName: string;
}

export interface SaleQuoteResult {
  ok: boolean;
  error?: string;
  lines: SaleAllocationLine[];
  subtotalPiasters: number;
  warnings: string[];
}

export interface CashSaleResult {
  ok: boolean;
  invoiceId?: number;
  invoiceNumber?: string;
  netPiasters?: number;
  error?: string;
}

export interface AvailableBatch {
  batchId: number;
  itemId: number;
  batchNumber: string;
  expiryDate: string;
  costPricePiasters: number;
  stockMinor: number;
}

export interface ItemForSale {
  id: number;
  nameAr: string;
  salePricePiasters: number;
  unitsPerMajor: number;
  majorUnitName: string;
  minorUnitName: string;
}

/**
 * توزيع الكميات على التشغيلات حسب FEFO (الأقرب انتهاءً أولاً)، بتجاهل التشغيلات المنتهية.
 * سعر البيع دائماً سعر الجمهور من بطاقة الصنف، ولا يتغيّر حسب التشغيلة.
 */
export function allocateSaleFefo(
  cart: SaleCartLine[],
  itemsById: Map<number, ItemForSale>,
  available: AvailableBatch[],
  today = new Date(),
): SaleQuoteResult {
  if (!Array.isArray(cart) || cart.length === 0) {
    return { ok: false, error: 'أضف صنفاً واحداً على الأقل', lines: [], subtotalPiasters: 0, warnings: [] };
  }

  const batchesByItem = new Map<number, AvailableBatch[]>();
  for (const batch of available) {
    if (expiryStatus(batch.expiryDate, today) === 'expired') continue;
    const list = batchesByItem.get(batch.itemId) ?? [];
    list.push(batch);
    batchesByItem.set(batch.itemId, list);
  }
  for (const list of batchesByItem.values()) {
    list.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.batchId - b.batchId);
  }

  const lines: SaleAllocationLine[] = [];
  const warnings: string[] = [];
  let subtotalPiasters = 0;

  // تجميع الكميات لنفس الصنف حتى لا يتجاوز المجموع الرصيد بسبب تكرار السطر
  const totals = new Map<number, number>();
  for (const entry of cart) {
    const qty = Math.trunc(entry.quantityMinor);
    if (!Number.isInteger(qty) || qty <= 0) {
      return { ok: false, error: 'الكمية يجب أن تكون أكبر من صفر', lines: [], subtotalPiasters: 0, warnings: [] };
    }
    totals.set(entry.itemId, (totals.get(entry.itemId) ?? 0) + qty);
  }

  for (const [itemId, needed] of totals.entries()) {
    const item = itemsById.get(itemId);
    if (!item) return { ok: false, error: 'الصنف غير موجود', lines: [], subtotalPiasters: 0, warnings: [] };
    const batches = batchesByItem.get(itemId) ?? [];
    const totalAvailable = batches.reduce((sum, b) => sum + b.stockMinor, 0);
    if (needed > totalAvailable) {
      return {
        ok: false,
        error: `الرصيد غير كافٍ لـ «${item.nameAr}»: المطلوب ${formatMinorStock(needed, item.unitsPerMajor)}، المتاح ${formatMinorStock(totalAvailable, item.unitsPerMajor)}`,
        lines: [],
        subtotalPiasters: 0,
        warnings: [],
      };
    }

    let remaining = needed;
    for (const batch of batches) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, batch.stockMinor);
      if (take <= 0) continue;
      const lineNet = take * item.salePricePiasters;
      lines.push({
        itemId,
        itemNameAr: item.nameAr,
        batchId: batch.batchId,
        batchNumberDisplay: displayBatchNumber(batch.batchNumber) || '—',
        expiryDate: batch.expiryDate,
        quantityMinor: take,
        quantityDisplay: formatMinorStock(take, item.unitsPerMajor),
        unitPricePiasters: item.salePricePiasters,
        unitCostPiasters: batch.costPricePiasters,
        lineNetPiasters: lineNet,
        nearExpiry: expiryStatus(batch.expiryDate, today) === 'near',
        unitsPerMajor: item.unitsPerMajor,
        majorUnitName: item.majorUnitName,
        minorUnitName: item.minorUnitName,
      });
      subtotalPiasters += lineNet;
      remaining -= take;
    }
  }

  for (const line of lines) {
    if (line.nearExpiry) {
      warnings.push(`«${line.itemNameAr}» من تشغيلة قريبة الانتهاء (${line.expiryDate})`);
    }
  }

  return { ok: true, lines, subtotalPiasters, warnings: [...new Set(warnings)] };
}

export function nextSaleInvoiceNumber(maxId: number): string {
  return `SI-${String(Math.trunc(maxId) + 1).padStart(6, '0')}`;
}

export type BarcodeEnterAction =
  | { kind: 'select'; index: number }
  | { kind: 'search'; query: string };

/** Enter في خانة الباركود: يختار النتيجة المميّزة، أو يفتح البحث فوراً عند عدم وجود نتائج */
export function resolveBarcodeEnterAction(query: string, resultCount: number, highlight: number): BarcodeEnterAction {
  if (resultCount > 0) {
    return { kind: 'select', index: Math.min(Math.max(0, highlight), resultCount - 1) };
  }
  return { kind: 'search', query: query.trim() };
}

/** تحريك التحديد بالأسهم داخل قائمة نتائج البحث */
export function moveSearchHighlight(current: number, delta: -1 | 1, count: number): number {
  if (count <= 0) return 0;
  return Math.min(Math.max(0, current + delta), count - 1);
}
