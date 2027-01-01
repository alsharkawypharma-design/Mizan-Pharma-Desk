import { describe, expect, it } from 'vitest';
import { expiryStatus, formatMinorStock, formatPiasters, formatSignedMinorStock, piastersFromInput } from '../shared/units';

describe('الوحدات والفلوس والصلاحية (أرقام صحيحة)', () => {
  it('يعرض الرصيد بصيغة الكبرى:الصغرى', () => {
    expect(formatMinorStock(7, 3)).toBe('2:1');
    expect(formatMinorStock(1, 3)).toBe('0:1');
    expect(formatMinorStock(6, 3)).toBe('2:0');
    expect(formatMinorStock(0, 3)).toBe('0:0');
    expect(formatMinorStock(36, 3)).toBe('12:0');
    expect(formatSignedMinorStock(-4, 3)).toBe('-1:1');
    expect(formatSignedMinorStock(4, 3)).toBe('+1:1');
  });

  it('يحوّل السعر بالجنيه إلى قروش صحيحة بدون كسور عشرية', () => {
    expect(piastersFromInput('15.50')).toBe(1550);
    expect(piastersFromInput('15.5')).toBe(1550);
    expect(piastersFromInput('0')).toBe(0);
    expect(piastersFromInput(' 12.75 ')).toBe(1275);
    expect(piastersFromInput('12.345')).toBeNull();
    expect(piastersFromInput('-5')).toBeNull();
    expect(piastersFromInput('abc')).toBeNull();
    expect(formatPiasters(1550)).toBe('15.50');
    expect(formatPiasters(5)).toBe('0.05');
    expect(formatPiasters(0)).toBe('0.00');
  });

  it('يحدّد حالة الصلاحية بالأشهر الصحيحة', () => {
    const today = new Date('2026-12-30T00:00:00Z');
    expect(expiryStatus('2026-12-29', today)).toBe('expired');
    expect(expiryStatus('2026-12-30', today)).toBe('near');
    expect(expiryStatus('2027-06-30', today)).toBe('near');
    expect(expiryStatus('2027-07-01', today)).toBe('ok');
    expect(expiryStatus('2028-06-30', today)).toBe('ok');
  });
});
