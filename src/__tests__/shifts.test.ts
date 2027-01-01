import { describe, expect, it } from 'vitest';
import { computeExpectedBalance, treasurySignedAmount } from '../shared/shifts';

describe('shifts money helpers', () => {
  it('signs cash-in and cash-out movements in piasters', () => {
    expect(treasurySignedAmount('opening', 50000)).toBe(50000);
    expect(treasurySignedAmount('sale_cash', 1250)).toBe(1250);
    expect(treasurySignedAmount('collection', 300)).toBe(300);
    expect(treasurySignedAmount('deposit', 700)).toBe(700);
    expect(treasurySignedAmount('expense', 450)).toBe(-450);
    expect(treasurySignedAmount('supplier_payment', 900)).toBe(-900);
    expect(treasurySignedAmount('withdrawal', 1000)).toBe(-1000);
    expect(treasurySignedAmount('refund_cash', 200)).toBe(-200);
  });

  it('computes expected balance matching a manual sum', () => {
    // بداية 500.00 + إيداع 100.00 - مصروف 25.50 - سحب 50.00 = 524.50
    const movements = [
      { amountPiasters: 50000 },
      { amountPiasters: 10000 },
      { amountPiasters: -2550 },
      { amountPiasters: -5000 },
    ];
    expect(computeExpectedBalance(movements)).toBe(52450);
    expect(computeExpectedBalance(movements) / 100).toBe(524.5);
  });
});
