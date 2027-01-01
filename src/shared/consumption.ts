import { formatMinorStock } from './units';
import type { ConsumptionSummary, MonthlyConsumptionRow } from './items';

export interface MovementSample {
  createdAt: string;
  movementType: string;
  quantityDelta: number;
}

export interface BalanceSample {
  id: number;
  /** عند عرض حركات أكثر من صنف واحد يُستخدم لفصل رصيد كل صنف */
  itemId?: number;
  batchId: number;
  quantityDelta: number;
}

function monthIndex(month: string): number {
  const [year, mm] = month.split('-').map(Number);
  return year * 12 + (mm - 1);
}

function indexToMonth(index: number): string {
  const year = Math.floor(index / 12);
  const mm = (index % 12) + 1;
  return `${year}-${String(mm).padStart(2, '0')}`;
}

/**
 * معدل الصرف الشهري يُحسب من حركات المخزون فقط (بدون أعمدة أرصدة):
 * المنصرف = مجموع الكميات الخارجة (سالب) بصرف النظر عن نوع الحركة.
 * الوارد = مجموع الكميات الداخلة (موجب).
 * المتوسط = إجمالي المنصرف ÷ عدد الشهور من أول حركة لآخر حركة (تقريب لصحيح).
 */
export function buildMonthlyConsumption(
  samples: MovementSample[],
  unitsPerMajor: number,
  currentStockMinor: number,
): { rows: MonthlyConsumptionRow[]; summary: ConsumptionSummary } {
  const byMonth = new Map<string, { consumedMinor: number; purchasedMinor: number; damagedMinor: number }>();
  let minIndex = Number.POSITIVE_INFINITY;
  let maxIndex = Number.NEGATIVE_INFINITY;

  for (const sample of samples) {
    const month = sample.createdAt.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    const delta = Math.trunc(sample.quantityDelta);
    const entry = byMonth.get(month) ?? { consumedMinor: 0, purchasedMinor: 0, damagedMinor: 0 };
    if (delta < 0) {
      entry.consumedMinor += -delta;
      if (sample.movementType === 'damage' || sample.movementType === 'expiry') {
        entry.damagedMinor += -delta;
      }
    } else if (delta > 0) {
      entry.purchasedMinor += delta;
    }
    byMonth.set(month, entry);
    const index = monthIndex(month);
    minIndex = Math.min(minIndex, index);
    maxIndex = Math.max(maxIndex, index);
  }

  if (!Number.isFinite(minIndex)) {
    return {
      rows: [],
      summary: {
        averageConsumedMinor: 0,
        averageConsumedDisplay: formatMinorStock(0, unitsPerMajor),
        coverageMonths: null,
        totalConsumedMinor: 0,
        totalPurchasedMinor: 0,
      },
    };
  }

  const monthCount = maxIndex - minIndex + 1;
  let totalConsumedMinor = 0;
  let totalPurchasedMinor = 0;
  for (let index = minIndex; index <= maxIndex; index += 1) {
    for (const entry of [byMonth.get(indexToMonth(index))]) {
      if (entry) {
        totalConsumedMinor += entry.consumedMinor;
        totalPurchasedMinor += entry.purchasedMinor;
      }
    }
  }
  const averageConsumedMinor = Math.round(totalConsumedMinor / monthCount);

  const rows: MonthlyConsumptionRow[] = [];
  for (let index = minIndex; index <= maxIndex; index += 1) {
    const month = indexToMonth(index);
    const entry = byMonth.get(month) ?? { consumedMinor: 0, purchasedMinor: 0, damagedMinor: 0 };
    rows.push({
      month,
      consumedMinor: entry.consumedMinor,
      consumedDisplay: formatMinorStock(entry.consumedMinor, unitsPerMajor),
      purchasedMinor: entry.purchasedMinor,
      purchasedDisplay: formatMinorStock(entry.purchasedMinor, unitsPerMajor),
      damagedMinor: entry.damagedMinor,
      averageConsumedMinor,
      percentOfAverage: averageConsumedMinor > 0
        ? Math.round((entry.consumedMinor * 100) / averageConsumedMinor)
        : 0,
    });
  }

  return {
    rows,
    summary: {
      averageConsumedMinor,
      averageConsumedDisplay: formatMinorStock(averageConsumedMinor, unitsPerMajor),
      coverageMonths: averageConsumedMinor > 0
        ? Math.floor(currentStockMinor / averageConsumedMinor)
        : null,
      totalConsumedMinor,
      totalPurchasedMinor,
    },
  };
}

/** رصيد الصنف ورصيد التشغيلة بعد كل حركة، بالترتيب الزمني */
export function computeRunningBalances(
  samples: BalanceSample[],
): Map<number, { itemBalanceMinor: number; batchBalanceMinor: number }> {
  const result = new Map<number, { itemBalanceMinor: number; batchBalanceMinor: number }>();
  const itemBalances = new Map<number, number>();
  const batchBalances = new Map<number, number>();
  for (const sample of samples) {
    const delta = Math.trunc(sample.quantityDelta);
    const itemKey = sample.itemId ?? 0;
    const itemBalanceMinor = (itemBalances.get(itemKey) ?? 0) + delta;
    itemBalances.set(itemKey, itemBalanceMinor);
    const batchBalanceMinor = (batchBalances.get(sample.batchId) ?? 0) + delta;
    batchBalances.set(sample.batchId, batchBalanceMinor);
    result.set(sample.id, { itemBalanceMinor, batchBalanceMinor });
  }
  return result;
}
