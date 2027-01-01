import { describe, expect, it } from 'vitest';
import { buildMonthlyConsumption, computeRunningBalances } from '../shared/consumption';

describe('معدل الصرف الشهري ورصيد الحركات (حسابات بالصحيح)', () => {
  it('يحسب المنصرف والوارد والمتوسط وأشهر التغطية من الحركات فقط', () => {
    const result = buildMonthlyConsumption(
      [
        { createdAt: '2026-08-01 10:00:00', movementType: 'opening', quantityDelta: 60 },
        { createdAt: '2026-08-15 10:00:00', movementType: 'sale', quantityDelta: -18 },
        { createdAt: '2026-09-03 10:00:00', movementType: 'purchase', quantityDelta: 30 },
        { createdAt: '2026-09-15 10:00:00', movementType: 'sale', quantityDelta: -24 },
        { createdAt: '2026-10-15 10:00:00', movementType: 'sale', quantityDelta: -12 },
      ],
      3,
      36,
    );

    expect(result.rows).toHaveLength(3);
    expect(result.rows[0]).toMatchObject({
      month: '2026-08',
      consumedMinor: 18,
      consumedDisplay: '6:0',
      purchasedMinor: 60,
      purchasedDisplay: '20:0',
      averageConsumedMinor: 18,
      percentOfAverage: 100,
    });
    expect(result.rows[1]).toMatchObject({
      month: '2026-09',
      consumedMinor: 24,
      purchasedMinor: 30,
      percentOfAverage: 133,
    });
    expect(result.rows[2]).toMatchObject({ month: '2026-10', consumedMinor: 12, percentOfAverage: 67 });
    expect(result.summary).toEqual({
      averageConsumedMinor: 18,
      averageConsumedDisplay: '6:0',
      coverageMonths: 2,
      totalConsumedMinor: 54,
      totalPurchasedMinor: 90,
    });
  });

  it('يحتسب الشهور الفارغة ضمن المتوسط ولا يقسم على صفر', () => {
    const result = buildMonthlyConsumption(
      [
        { createdAt: '2026-01-10 09:00:00', movementType: 'purchase', quantityDelta: 20 },
        { createdAt: '2026-01-15 09:00:00', movementType: 'sale', quantityDelta: -10 },
        { createdAt: '2026-03-15 09:00:00', movementType: 'sale', quantityDelta: -14 },
        { createdAt: '2026-03-20 09:00:00', movementType: 'damage', quantityDelta: -2 },
      ],
      3,
      4,
    );
    expect(result.rows.map((row) => row.month)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(result.summary.averageConsumedMinor).toBe(9); // (10 + 0 + 16) ÷ 3 = 8.67 -> 9
    expect(result.summary.coverageMonths).toBe(0);
    expect(result.rows[2].damagedMinor).toBe(2);

    const empty = buildMonthlyConsumption([], 3, 0);
    expect(empty.rows).toEqual([]);
    expect(empty.summary.coverageMonths).toBeNull();
  });

  it('يحسب الرصيد التراكمي للصنف ولكل تشغيلة بعد كل حركة', () => {
    const balances = computeRunningBalances([
      { id: 1, batchId: 10, quantityDelta: 10 },
      { id: 2, batchId: 10, quantityDelta: -3 },
      { id: 3, batchId: 11, quantityDelta: 5 },
      { id: 4, batchId: 10, quantityDelta: -2 },
    ]);
    expect(balances.get(1)).toEqual({ itemBalanceMinor: 10, batchBalanceMinor: 10 });
    expect(balances.get(2)).toEqual({ itemBalanceMinor: 7, batchBalanceMinor: 7 });
    expect(balances.get(3)).toEqual({ itemBalanceMinor: 12, batchBalanceMinor: 5 });
    expect(balances.get(4)).toEqual({ itemBalanceMinor: 10, batchBalanceMinor: 5 });
  });
});
