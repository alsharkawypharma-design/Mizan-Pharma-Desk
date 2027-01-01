import { describe, expect, it } from 'vitest';
import { allocatePurchaseLineCosts, effectivePurchaseUnitCostPiasters, parseExpiryInput } from '../shared/purchases';

describe('parseExpiryInput', () => {
  it('parses MM/YYYY', () => {
    expect(parseExpiryInput('02/2029')).toBe('2029-02-01');
    expect(parseExpiryInput('11/2029')).toBe('2029-11-01');
  });

  it('parses short form like 229 and 1129', () => {
    expect(parseExpiryInput('229')).toBe('2029-02-01');
    expect(parseExpiryInput('1129')).toBe('2029-11-01');
  });

  it('rejects invalid month', () => {
    expect(parseExpiryInput('1329')).toBeNull();
    expect(parseExpiryInput('00/2029')).toBeNull();
  });
});

describe('allocatePurchaseLineCosts (bonus + discount)', () => {
  it('distributes discount over qty+bonus and keeps net exact (README task 6)', () => {
    // سعر الجمهور 10 ج (1000 قرش)، سعر الشراء 4.5 ج (450 قرش)، كمية 10 + بونص 2
    // الخصم = (1000 − 450) × 10 = 5500 قرش؛ الإجمالي = 10000؛ الصافي = 4500
    // تكلفة الوحدة = 4500 / 12 = 375 قرش، ومجموع التكلفة على كل الوحدات = 4500
    const alloc = allocatePurchaseLineCosts({
      quantityMinor: 10,
      bonusQuantityMinor: 2,
      discountPiasters: 5500,
      unitSalePricePiasters: 1000,
    });
    expect(alloc).not.toBeNull();
    expect(alloc?.grossPiasters).toBe(10000);
    expect(alloc?.netPiasters).toBe(4500);
    expect(alloc?.totalUnits).toBe(12);
    expect(alloc?.unitCosts.reduce((a, b) => a + b, 0)).toBe(4500);
    expect(alloc?.unitCosts.every((c) => c === 375)).toBe(true);
    expect(effectivePurchaseUnitCostPiasters({
      quantityMinor: 10,
      bonusQuantityMinor: 2,
      discountPiasters: 5500,
      unitSalePricePiasters: 1000,
    })).toBe(375);
  });

  it('matches README example: public 10, purchase 5 => discount 5 per unit', () => {
    // الخصم الذي يُحسب تلقائياً عند إدخال سعر الشراء 5 ج مقابل جمهور 10 ج لكمية 10
    const discount = (1000 - 500) * 10;
    const alloc = allocatePurchaseLineCosts({
      quantityMinor: 10,
      bonusQuantityMinor: 0,
      discountPiasters: discount,
      unitSalePricePiasters: 1000,
    });
    expect(discount).toBe(5000);
    expect(alloc?.netPiasters).toBe(5000);
    expect(alloc?.unitCosts).toEqual(Array(10).fill(500));
  });

  it('handles indivisible piasters without losing money', () => {
    // 3 وحدات + 1 بونص = 4 وحدات، إجمالي 600 قرش − خصم 500 = صافي 100 قرش => 25 لكل وحدة
    const alloc = allocatePurchaseLineCosts({
      quantityMinor: 3,
      bonusQuantityMinor: 1,
      discountPiasters: 500,
      unitSalePricePiasters: 200,
    });
    expect(alloc?.netPiasters).toBe(100);
    expect(alloc?.unitCosts.reduce((a, b) => a + b, 0)).toBe(100);
    expect(alloc?.unitCosts).toEqual([25, 25, 25, 25]);
  });

  it('distributes rounding remainder exactly when piasters do not divide evenly', () => {
    // 10 + 2 بونص = 12 وحدة، إجمالي 10000 − خصم 5000 = 5000 قرش => 8 وحدات × 417 + 4 × 416 = 5000
    const alloc = allocatePurchaseLineCosts({
      quantityMinor: 10,
      bonusQuantityMinor: 2,
      discountPiasters: 5000,
      unitSalePricePiasters: 1000,
    });
    expect(alloc?.unitCosts.reduce((a, b) => a + b, 0)).toBe(5000);
    expect(alloc?.unitCosts.filter((c) => c === 417)).toHaveLength(8);
    expect(alloc?.unitCosts.filter((c) => c === 416)).toHaveLength(4);
  });

  it('rejects discount larger than gross', () => {
    expect(
      allocatePurchaseLineCosts({
        quantityMinor: 2,
        bonusQuantityMinor: 0,
        discountPiasters: 500,
        unitSalePricePiasters: 100,
      }),
    ).toBeNull();
  });
});
