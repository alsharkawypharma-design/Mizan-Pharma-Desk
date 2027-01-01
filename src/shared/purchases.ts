export interface Supplier {
  id: number;
  name: string;
  phone: string;
  paymentTermsDays: number;
  openingBalancePiasters: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierInput {
  name: string;
  phone: string;
  paymentTermsDays: number;
  openingBalancePiasters: number;
}

export type PurchaseStatus = 'draft' | 'posted' | 'voided';

/** بادئة للتشغيلة الداخلية التي يُنشئها النظام تلقائياً عند ترك حقل التشغيلة فارغاً */
export const INTERNAL_BATCH_PREFIX = 'AUTO-';

/** تُخفي رقم التشغيلة الداخلي عن الواجهة (يُعرض فارغاً/شرطة بدلاً منه) */
export function displayBatchNumber(batchNumber: string): string {
  return batchNumber.startsWith(INTERNAL_BATCH_PREFIX) ? '' : batchNumber;
}

export interface PurchaseLineInput {
  itemId: number;
  /** اختياري؛ إن تُرك فارغاً ينشئ النظام تشغيلة داخلية للتتبع */
  batchNumber?: string;
  /** YYYY-MM-DD */
  expiryDate: string;
  quantityMinor: number;
  bonusQuantityMinor: number;
  /** إجمالي خصم البند بالقروش = (سعر الجمهور − سعر الشراء) × الكمية */
  discountPiasters: number;
  /** سعر شراء الوحدة الصغرى المتفق عليه مع المورد بالقروش (بعد الخصم، قبل توزيع البونص) */
  unitPurchasePricePiasters: number;
  /** سعر جمهور الوحدة الصغرى بالقروش (مرجع الخصم، وسعر بيع التشغيلة) */
  unitSalePricePiasters: number;
  gtin?: string;
}

export interface PurchaseInvoiceInput {
  supplierId: number;
  supplierInvoiceNumber: string;
  lines: PurchaseLineInput[];
}

export interface PurchaseLineSummary {
  id: number;
  lineNumber: number;
  itemId: number;
  itemName: string;
  batchNumber: string;
  expiryDate: string;
  quantityMinor: number;
  bonusQuantityMinor: number;
  discountPiasters: number;
  unitCostPiasters: number;
  unitSalePricePiasters: number;
  lineGrossPiasters: number;
  lineNetPiasters: number;
  lineTotalUnitsMinor: number;
}

export interface PurchaseInvoiceSummary {
  id: number;
  invoiceNumber: string;
  supplierId: number;
  supplierName: string;
  supplierInvoiceNumber: string;
  subtotalPiasters: number;
  discountPiasters: number;
  netCostPiasters: number;
  status: PurchaseStatus;
  createdAt: string;
  postedAt: string | null;
  lines: PurchaseLineSummary[];
}

export interface SaveSupplierResult {
  ok: boolean;
  supplierId?: number;
  error?: string;
}

export interface SavePurchaseResult {
  ok: boolean;
  invoiceId?: number;
  error?: string;
}

export interface PurchaseListResult {
  suppliers: Supplier[];
  invoices: PurchaseInvoiceSummary[];
}

/**
 * تكلفة الوحدة الفعلية (للوحدة الصغرى) بعد توزيع الخصم على الكمية + البونص.
 * المرجع لحساب الخصم هو سعر الجمهور (unitSalePricePiasters):
 * الإجمالي = الكمية × سعر الجمهور، والصافي = الإجمالي − الخصم، ثم يُوزّع الصافي على (الكمية + البونص).
 * مثال README: جمهور 10 ج، شراء 5 ج => خصم 5 ج/وحدة، صافي البند = 5 × الكمية.
 */
export function effectivePurchaseUnitCostPiasters(line: {
  quantityMinor: number;
  bonusQuantityMinor: number;
  discountPiasters: number;
  unitSalePricePiasters: number;
}): number | null {
  const qty = Math.trunc(line.quantityMinor);
  const bonus = Math.trunc(line.bonusQuantityMinor);
  const discount = Math.trunc(line.discountPiasters);
  const publicPrice = Math.trunc(line.unitSalePricePiasters);
  if (!Number.isInteger(qty) || qty <= 0) return null;
  if (!Number.isInteger(bonus) || bonus < 0) return null;
  if (!Number.isInteger(discount) || discount < 0) return null;
  if (!Number.isInteger(publicPrice) || publicPrice < 0) return null;
  const gross = qty * publicPrice;
  if (discount > gross) return null;
  const totalUnits = qty + bonus;
  if (totalUnits <= 0) return null;
  // القروش لا تقبل كسر: نوزع بالباقي على أول الوحدات (دقيق محاسبياً ومجموعه = الصافي)
  return Math.floor((gross - discount) / totalUnits);
}

/** توزيع تكلفة البند الصافية على الوحدات (تشمل البونص) بحيث المجموع = الصافي بالقروش. */
export function allocatePurchaseLineCosts(line: {
  quantityMinor: number;
  bonusQuantityMinor: number;
  discountPiasters: number;
  unitSalePricePiasters: number;
}): { unitCosts: number[]; netPiasters: number; grossPiasters: number; totalUnits: number } | null {
  const qty = Math.trunc(line.quantityMinor);
  const bonus = Math.trunc(line.bonusQuantityMinor);
  const discount = Math.trunc(line.discountPiasters);
  const publicPrice = Math.trunc(line.unitSalePricePiasters);
  if (!Number.isInteger(qty) || qty <= 0) return null;
  if (!Number.isInteger(bonus) || bonus < 0) return null;
  if (!Number.isInteger(discount) || discount < 0) return null;
  if (!Number.isInteger(publicPrice) || publicPrice < 0) return null;
  const grossPiasters = qty * publicPrice;
  if (discount > grossPiasters) return null;
  const netPiasters = grossPiasters - discount;
  const totalUnits = qty + bonus;
  if (totalUnits <= 0) return null;
  const base = Math.floor(netPiasters / totalUnits);
  const remainder = netPiasters - base * totalUnits;
  const unitCosts = Array.from({ length: totalUnits }, (_, index) => base + (index < remainder ? 1 : 0));
  return { unitCosts, netPiasters, grossPiasters, totalUnits };
}

export function parseExpiryInput(raw: string): string | null {
  const clean = raw.trim();
  const mmYyyy = /^(\d{2})\/(\d{4})$/.exec(clean);
  if (mmYyyy) {
    const mm = Number(mmYyyy[1]);
    const yyyy = Number(mmYyyy[2]);
    if (mm < 1 || mm > 12 || yyyy < 2000 || yyyy > 2100) return null;
    return `${yyyy}-${mmYyyy[1]}-01`;
  }
  const short = /^(\d{1,2})(\d{2})$/.exec(clean.replace(/\s+/g, ''));
  if (short) {
    const mm = Number(short[1]);
    const yy = Number(short[2]);
    if (mm < 1 || mm > 12) return null;
    const yyyy = 2000 + yy;
    return `${yyyy}-${String(mm).padStart(2, '0')}-01`;
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (iso) {
    const mm = Number(iso[2]);
    const dd = Number(iso[3]);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
    return clean;
  }
  return null;
}
