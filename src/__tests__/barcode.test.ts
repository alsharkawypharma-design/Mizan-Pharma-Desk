import { describe, expect, it } from 'vitest';
import { normalizeDigits, parseScanInput } from '../shared/barcode';

describe('قراءة الباركود العادي و Data Matrix', () => {
  it('يقرأ الباركود العادي ويوحّد الأرقام العربية والفارسية', () => {
    expect(normalizeDigits('٦٢٢١٠٠٠٠٠٠٠١١')).toBe('6221000000011');
    expect(normalizeDigits('۶۲۲۱۰۰۰۰۰۰۰۱۱')).toBe('6221000000011');
    expect(parseScanInput(' 6221000000011 ')).toEqual({ kind: 'barcode', query: '6221000000011' });
  });

  it('يفصل بيانات GS1 Data Matrix الأربعة', () => {
    const raw = '\x1d0112345678901234\x1d21SN-9988\x1d17281231\x1d10BATCH-77';
    expect(parseScanInput(raw)).toEqual({
      kind: 'datamatrix',
      query: '12345678901234',
      gtin: '12345678901234',
      serial: 'SN-9988',
      expiryDate: '2028-12-31',
      batchNumber: 'BATCH-77',
    });
  });

  it('يتعامل مع Data Matrix بدون فاصل GS في البداية وبدون فواصل بين الحقول', () => {
    const parsed = parseScanInput('01062210000000111729063021ABC123');
    expect(parsed.kind).toBe('datamatrix');
    expect(parsed.gtin).toBe('06221000000011');
    expect(parsed.expiryDate).toBe('2029-06-30');
    expect(parsed.serial).toBe('ABC123');
  });

  it('لا يعتبر نصاً عادياً كود Data Matrix ناقصاً', () => {
    expect(parseScanInput('PAR500').kind).toBe('barcode');
    expect(parseScanInput('01555').kind).toBe('barcode');
  });
});
