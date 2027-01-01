import { describe, expect, it } from 'vitest';
import {
  allocateSaleFefo,
  moveSearchHighlight,
  nextSaleInvoiceNumber,
  resolveBarcodeEnterAction,
  type AvailableBatch,
  type ItemForSale,
} from '../shared/sales';

const today = new Date('2027-01-01T10:00:00Z');

const items = new Map<number, ItemForSale>([
  [1, { id: 1, nameAr: 'علبة دواء', salePricePiasters: 1050, unitsPerMajor: 3, majorUnitName: 'علبة', minorUnitName: 'شريط' }],
  [2, { id: 2, nameAr: 'دواء آخر', salePricePiasters: 500, unitsPerMajor: 1, majorUnitName: 'علبة', minorUnitName: 'علبة' }],
]);

const available: AvailableBatch[] = [
  { batchId: 10, itemId: 1, batchNumber: 'B-LATE', expiryDate: '2029-06-01', costPricePiasters: 400, stockMinor: 5 },
  { batchId: 11, itemId: 1, batchNumber: 'AUTO-123', expiryDate: '2027-03-01', costPricePiasters: 350, stockMinor: 2 },
  { batchId: 12, itemId: 1, batchNumber: 'B-EXPIRED', expiryDate: '2026-12-01', costPricePiasters: 100, stockMinor: 50 },
];

describe('sales FEFO allocation (task 9)', () => {
  it('consumes nearest expiry first, uses item card price, and hides internal batch numbers', () => {
    const quote = allocateSaleFefo([{ itemId: 1, quantityMinor: 4 }], items, available, today);
    expect(quote.ok).toBe(true);
    expect(quote.lines).toHaveLength(2);
    expect(quote.lines[0]).toMatchObject({
      batchId: 11,
      batchNumberDisplay: '—',
      expiryDate: '2027-03-01',
      quantityMinor: 2,
      unitPricePiasters: 1050,
      unitCostPiasters: 350,
      lineNetPiasters: 2100,
      nearExpiry: true,
    });
    expect(quote.lines[1]).toMatchObject({
      batchId: 10,
      batchNumberDisplay: 'B-LATE',
      quantityMinor: 2,
      unitCostPiasters: 400,
      lineNetPiasters: 2100,
      nearExpiry: false,
    });
    expect(quote.subtotalPiasters).toBe(4200);
    expect(quote.warnings).toEqual(['«علبة دواء» من تشغيلة قريبة الانتهاء (2027-03-01)']);
  });

  it('aggregates duplicate cart lines for the same item before checking stock', () => {
    const quote = allocateSaleFefo(
      [{ itemId: 1, quantityMinor: 4 }, { itemId: 1, quantityMinor: 4 }],
      items,
      available,
      today,
    );
    expect(quote.ok).toBe(false);
    // المتاح غير المنتهي = 7 فقط (2 + 5)، وليس 50 من التشغيلة المنتهية
    expect(quote.error).toContain('المتاح 2:1');
  });

  it('rejects expired-only stock, zero quantities, and unknown items', () => {
    expect(allocateSaleFefo([{ itemId: 2, quantityMinor: 1 }], items, available, today).ok).toBe(false);
    expect(allocateSaleFefo([{ itemId: 1, quantityMinor: 0 }], items, available, today).error).toContain('الكمية');
    expect(allocateSaleFefo([{ itemId: 99, quantityMinor: 1 }], items, available, today).error).toContain('غير موجود');
    expect(allocateSaleFefo([], items, available, today).error).toContain('أضف صنفاً');
  });

  it('generates sequential sale invoice numbers', () => {
    expect(nextSaleInvoiceNumber(0)).toBe('SI-000001');
    expect(nextSaleInvoiceNumber(41)).toBe('SI-000042');
  });
});

describe('POS barcode Enter and arrow navigation (surgical change)', () => {
  it('opens the search results immediately when Enter is pressed with an empty barcode field', () => {
    expect(resolveBarcodeEnterAction('', 0, 0)).toEqual({ kind: 'search', query: '' });
  });

  it('searches immediately when a query exists but results have not arrived yet', () => {
    expect(resolveBarcodeEnterAction('  باراسيتامول  ', 0, 0)).toEqual({ kind: 'search', query: 'باراسيتامول' });
  });

  it('selects the highlighted result when results are already shown', () => {
    expect(resolveBarcodeEnterAction('', 5, 2)).toEqual({ kind: 'select', index: 2 });
    expect(resolveBarcodeEnterAction('PAR', 3, 9)).toEqual({ kind: 'select', index: 2 });
  });

  it('moves highlight with arrow keys within bounds', () => {
    expect(moveSearchHighlight(0, -1, 5)).toBe(0);
    expect(moveSearchHighlight(0, 1, 5)).toBe(1);
    expect(moveSearchHighlight(4, 1, 5)).toBe(4);
    expect(moveSearchHighlight(2, -1, 5)).toBe(1);
    expect(moveSearchHighlight(0, 1, 0)).toBe(0);
  });
});
