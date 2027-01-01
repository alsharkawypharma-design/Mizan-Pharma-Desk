import { describe, expect, it } from 'vitest';
import { buildInventoryAlerts, expiryWindow, SLOW_MOVING_DAYS, type InventoryAlertItemInput } from '../shared/inventory';

const today = new Date('2026-12-31T12:00:00Z');

function item(overrides: Partial<InventoryAlertItemInput> = {}): InventoryAlertItemInput {
  return {
    itemId: 1,
    nameAr: 'صنف اختبار',
    stockMinor: 20,
    reorderLevelMinor: 5,
    nearestExpiry: '2028-01-01',
    lastOutgoingAt: '2026-12-20T10:00:00Z',
    firstMovementAt: '2026-10-01T10:00:00Z',
    ...overrides,
  };
}

describe('expiryWindow', () => {
  it('classifies expired, within 3 months, within 6 months and ok', () => {
    expect(expiryWindow('2026-12-30', today)).toBe('expired');
    expect(expiryWindow('2026-12-31', today)).toBe('within_3');
    expect(expiryWindow('2027-03-31', today)).toBe('within_3');
    expect(expiryWindow('2027-04-01', today)).toBe('within_6');
    expect(expiryWindow('2027-06-30', today)).toBe('within_6');
    expect(expiryWindow('2027-07-01', today)).toBe('ok');
  });
});

describe('buildInventoryAlerts', () => {
  it('flags zero stock and stock at or below reorder level', () => {
    const alerts = buildInventoryAlerts([
      item({ itemId: 1, nameAr: 'نافد', stockMinor: 0 }),
      item({ itemId: 2, nameAr: 'حد الطلب', stockMinor: 5, reorderLevelMinor: 5 }),
    ], today);
    expect(alerts).toHaveLength(2);
    expect(alerts.every((a) => a.kind === 'shortage')).toBe(true);
    expect(alerts.find((a) => a.itemId === 1)?.detail).toBe('نفد الرصيد');
    expect(alerts.find((a) => a.itemId === 2)?.detail).toContain('حد الطلب');
  });

  it('flags expired and near expiry (3 and 6 months) only for items with stock', () => {
    const alerts = buildInventoryAlerts([
      item({ itemId: 1, nearestExpiry: '2026-11-01' }),
      item({ itemId: 2, nearestExpiry: '2027-02-01' }),
      item({ itemId: 3, nearestExpiry: '2027-05-01' }),
      item({ itemId: 4, stockMinor: 0, nearestExpiry: '2026-11-01' }),
    ], today);
    expect(alerts).toHaveLength(4);
    expect(alerts).toEqual(expect.arrayContaining([
      expect.objectContaining({ itemId: 1, kind: 'expired' }),
      expect.objectContaining({ itemId: 2, kind: 'expiry_3m' }),
      expect.objectContaining({ itemId: 3, kind: 'expiry_6m' }),
      expect.objectContaining({ itemId: 4, kind: 'shortage' }),
    ]));
  });

  it(`flags slow moving after ${SLOW_MOVING_DAYS} days without outgoing movement`, () => {
    const alerts = buildInventoryAlerts([
      item({ itemId: 1, lastOutgoingAt: '2026-09-01T10:00:00Z' }), // > 90 يوم
      item({ itemId: 2, lastOutgoingAt: '2026-12-01T10:00:00Z' }), // حديث
      item({ itemId: 3, lastOutgoingAt: null, firstMovementAt: '2026-08-01T10:00:00Z' }), // لم يُصرف منذ أول حركة
      item({ itemId: 4, lastOutgoingAt: null, firstMovementAt: '2026-12-25T10:00:00Z' }), // مُدخل حديثاً
    ], today);
    expect(alerts.filter((a) => a.kind === 'slow_moving').map((a) => a.itemId)).toEqual([1, 3]);
  });
});
