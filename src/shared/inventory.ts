import { displayBatchNumber } from './purchases';
import { formatMinorStock, formatSignedMinorStock } from './units';

export type MovementType =
  | 'opening'
  | 'purchase'
  | 'sale'
  | 'sale_return'
  | 'purchase_return'
  | 'damage'
  | 'expiry'
  | 'stocktaking'
  | 'adjustment';

export const MOVEMENT_LABEL_AR: Record<MovementType, string> = {
  opening: 'رصيد أول المدة',
  purchase: 'شراء',
  sale: 'بيع',
  sale_return: 'مرتجع بيع',
  purchase_return: 'مرتجع شراء',
  damage: 'تالف',
  expiry: 'انتهاء صلاحية',
  stocktaking: 'جرد',
  adjustment: 'تعديل رصيد',
};

export const SLOW_MOVING_DAYS = 90;

export interface OpeningStockInput {
  itemId: number;
  /** YYYY-MM-DD أو MM/YYYY أو الاختصار 229 */
  expiryDate: string;
  /** اختياري؛ يُنشأ معرّف داخلي مخفي عند تركه فارغاً */
  batchNumber?: string;
  quantityMinor: number;
  /** اختياري؛ بالقروش، الافتراضي 0 */
  costPricePiasters?: number;
  /** اختياري؛ بالقروش، الافتراضي سعر بيع الصنف */
  salePricePiasters?: number;
  note?: string;
}

export interface SaveOpeningResult {
  ok: boolean;
  movementId?: number;
  error?: string;
}

export interface InventoryMovementRow {
  id: number;
  createdAt: string;
  itemId: number;
  itemName: string;
  unitsPerMajor: number;
  batchNumber: string;
  expiryDate: string;
  movementType: MovementType;
  quantityDelta: number;
  quantityDeltaDisplay: string;
  balanceAfterMinor: number;
  balanceAfterDisplay: string;
  batchBalanceAfterMinor: number;
  batchBalanceAfterDisplay: string;
  documentType: string;
  documentId: number | null;
  note: string;
  createdBy: string;
  deviceName: string;
}

export type InventoryAlertKind = 'shortage' | 'expired' | 'expiry_3m' | 'expiry_6m' | 'slow_moving';

export const ALERT_LABEL_AR: Record<InventoryAlertKind, string> = {
  shortage: 'نواقص',
  expired: 'منتهي الصلاحية',
  expiry_3m: 'قرب الانتهاء (خلال 3 شهور)',
  expiry_6m: 'قرب الانتهاء (خلال 6 شهور)',
  slow_moving: 'راكد (90 يوم بدون صرف)',
};

export interface InventoryAlert {
  kind: InventoryAlertKind;
  severity: 'high' | 'medium' | 'low';
  itemId: number;
  itemName: string;
  stockMinor: number;
  detail: string;
}

export interface InventoryAlertItemInput {
  itemId: number;
  nameAr: string;
  stockMinor: number;
  reorderLevelMinor: number;
  /** أقرب صلاحية بين التشغيلات التي لها رصيد > 0 */
  nearestExpiry: string | null;
  /** آخر حركة منصرف (بيع/تالف/انتهاء) */
  lastOutgoingAt: string | null;
  /** أول حركة للصنف (يُستخدم كمرجع لو لم يصرف منه شيء بعد) */
  firstMovementAt: string | null;
}

export interface InventoryWorkspaceData {
  movements: InventoryMovementRow[];
  totalMovements: number;
  alerts: InventoryAlert[];
  /** الأصناف التي لا تملك أي حركة بعد، ويُسمح لها بإدخال رصيد أول المدة */
  eligibleForOpening: Array<{ itemId: number; nameAr: string; salePricePiasters: number }>;
}

export type ExpiryWindow = 'expired' | 'within_3' | 'within_6' | 'ok';

/** تصنيف الصلاحية: منتهي / خلال 3 شهور / خلال 6 شهور / سليم */
export function expiryWindow(expiryDate: string, today = new Date()): ExpiryWindow {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiryDate.trim());
  if (!match) return 'within_3';
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return 'within_3';
  const ty = today.getUTCFullYear();
  const tm = today.getUTCMonth() + 1;
  const td = today.getUTCDate();
  const monthsAhead = (y - ty) * 12 + (m - tm);
  if (monthsAhead < 0 || (monthsAhead === 0 && d < td)) return 'expired';
  if (monthsAhead <= 3) return 'within_3';
  if (monthsAhead <= 6) return 'within_6';
  return 'ok';
}

function daysSince(isoDate: string, today: Date): number {
  const parsed = Date.parse(isoDate.replace(' ', 'T') + (isoDate.includes('Z') ? '' : 'Z'));
  if (!Number.isFinite(parsed)) return 0;
  const todayMs = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const dayMs = Date.UTC(new Date(parsed).getUTCFullYear(), new Date(parsed).getUTCMonth(), new Date(parsed).getUTCDate());
  return Math.max(0, Math.floor((todayMs - dayMs) / 86_400_000));
}

/** تنبيهات النواقص والصلاحية (3 و6 شهور) والأصناف الراكدة */
export function buildInventoryAlerts(
  items: InventoryAlertItemInput[],
  today = new Date(),
  slowMovingDays = SLOW_MOVING_DAYS,
): InventoryAlert[] {
  const alerts: InventoryAlert[] = [];
  for (const item of items) {
    if (item.stockMinor <= item.reorderLevelMinor) {
      alerts.push({
        kind: 'shortage',
        severity: 'high',
        itemId: item.itemId,
        itemName: item.nameAr,
        stockMinor: item.stockMinor,
        detail: item.stockMinor === 0
          ? 'نفد الرصيد'
          : `الرصيد لا يتجاوز حد الطلب (${item.reorderLevelMinor})`,
      });
    }
    if (item.stockMinor > 0 && item.nearestExpiry) {
      const window = expiryWindow(item.nearestExpiry, today);
      if (window === 'expired' || window === 'within_3' || window === 'within_6') {
        const kind: InventoryAlertKind = window === 'expired' ? 'expired' : window === 'within_3' ? 'expiry_3m' : 'expiry_6m';
        alerts.push({
          kind,
          severity: window === 'within_6' ? 'medium' : 'high',
          itemId: item.itemId,
          itemName: item.nameAr,
          stockMinor: item.stockMinor,
          detail: `${ALERT_LABEL_AR[kind]} (${item.nearestExpiry.slice(0, 7)})`,
        });
      }
    }
    if (item.stockMinor > 0) {
      const reference = item.lastOutgoingAt ?? item.firstMovementAt;
      if (reference) {
        const days = daysSince(reference, today);
        if (days >= slowMovingDays) {
          alerts.push({
            kind: 'slow_moving',
            severity: 'low',
            itemId: item.itemId,
            itemName: item.nameAr,
            stockMinor: item.stockMinor,
            detail: `لم يُصرف منه منذ ${days} يوم`,
          });
        }
      }
    }
  }
  const order: Record<InventoryAlert['severity'], number> = { high: 0, medium: 1, low: 2 };
  return alerts.sort((a, b) => order[a.severity] - order[b.severity] || a.itemName.localeCompare(b.itemName, 'ar'));
}

export function movementDisplay(movement: Omit<InventoryMovementRow, 'quantityDeltaDisplay' | 'balanceAfterDisplay' | 'batchBalanceAfterDisplay'>): InventoryMovementRow {
  return {
    ...movement,
    batchNumber: displayBatchNumber(movement.batchNumber),
    quantityDeltaDisplay: formatSignedMinorStock(movement.quantityDelta, movement.unitsPerMajor),
    balanceAfterDisplay: formatMinorStock(movement.balanceAfterMinor, movement.unitsPerMajor),
    batchBalanceAfterDisplay: formatMinorStock(movement.batchBalanceAfterMinor, movement.unitsPerMajor),
  };
}
