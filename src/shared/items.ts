import type { ParsedBarcode } from './barcode';

export type SearchMode = 'all' | 'barcode' | 'datamatrix' | 'name' | 'ingredient' | 'shortCode' | 'price';

export interface ItemInput {
  nameAr: string;
  nameEn: string;
  shortCode: string;
  activeIngredient: string;
  strength: string;
  dosageForm: string;
  company: string;
  category: string;
  majorUnitName: string;
  minorUnitName: string;
  unitsPerMajor: number;
  salePriceInput: string;
  /** السعر الثاني للبيع، يبدأ مساوياً للأول عند الاستيراد أو الإضافة */
  salePrice2Input: string;
  reorderLevelMinor: number;
  shelfLocation: string;
  isRefrigerated: boolean;
  isSchedule: boolean;
  barcodes: string[];
}

export interface ItemSummary {
  id: number;
  nameAr: string;
  nameEn: string;
  shortCode: string;
  activeIngredient: string;
  strength: string;
  dosageForm: string;
  company: string;
  category: string;
  majorUnitName: string;
  minorUnitName: string;
  unitsPerMajor: number;
  salePricePiasters: number;
  salePrice2Piasters: number;
  reorderLevelMinor: number;
  reorderLevelDisplay: string;
  shelfLocation: string;
  isRefrigerated: boolean;
  isSchedule: boolean;
  isDisabled: boolean;
  stockMinor: number;
  stockDisplay: string;
  nearestExpiry: string | null;
  expiryStatus: 'expired' | 'near' | 'ok' | 'none';
  barcodes: string[];
  createdAt: string;
  updatedAt: string;
}

export interface BatchInfo {
  id: number;
  batchNumber: string;
  expiryDate: string;
  salePricePiasters: number;
  /** التكلفة للمدير فقط، وnull لغيره */
  costPricePiasters: number | null;
  gtin: string;
  stockMinor: number;
  stockDisplay: string;
  status: 'expired' | 'near' | 'ok';
}

export interface PriceHistoryEntry {
  id: number;
  priceSlot: 1 | 2;
  oldPricePiasters: number;
  newPricePiasters: number;
  changedAt: string;
  changedBy: string;
}

export interface StockMovementRow {
  id: number;
  createdAt: string;
  movementType: string;
  quantityDelta: number;
  quantityDeltaDisplay: string;
  balanceAfterMinor: number;
  balanceAfterDisplay: string;
  batchBalanceAfterMinor: number;
  batchBalanceAfterDisplay: string;
  batchNumber: string;
  expiryDate: string;
  documentType: string;
  documentId: number | null;
  note: string;
  createdBy: string;
  deviceName: string;
}

export interface MonthlyConsumptionRow {
  month: string;
  consumedMinor: number;
  consumedDisplay: string;
  purchasedMinor: number;
  purchasedDisplay: string;
  damagedMinor: number;
  averageConsumedMinor: number;
  /** نسبة الشهر من متوسط الصرف كعدد صحيح (مئوية) */
  percentOfAverage: number;
}

export interface ConsumptionSummary {
  averageConsumedMinor: number;
  averageConsumedDisplay: string;
  /** عدد الشهور المتوقعة لتغطية الرصيد الحالي، أو null لو مفيش صرف */
  coverageMonths: number | null;
  totalConsumedMinor: number;
  totalPurchasedMinor: number;
}

export interface MovementGroupTotals {
  rowsCount: number;
  incomingMinor: number;
  outgoingMinor: number;
  incomingDisplay: string;
  outgoingDisplay: string;
}

export interface MovementTotals {
  all: MovementGroupTotals;
  sale: MovementGroupTotals;
  purchase: MovementGroupTotals;
}

export interface ItemDetails {
  item: ItemSummary;
  batches: BatchInfo[];
  alternatives: ItemSummary[];
  priceHistory: PriceHistoryEntry[];
  movements: StockMovementRow[];
  movementTotals: MovementTotals;
  monthlyConsumption: MonthlyConsumptionRow[];
  consumptionSummary: ConsumptionSummary;
}

export interface ItemSearchResponse {
  items: ItemSummary[];
  scanned?: ParsedBarcode;
  message?: string;
}

export interface ItemSaveResult {
  ok: boolean;
  itemId?: number;
  error?: string;
}
