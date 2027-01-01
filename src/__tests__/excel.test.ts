import { describe, expect, it } from 'vitest';
import { buildTemplateXlsx, readSpreadsheet } from '../main/import/excel';
import { IMPORT_TEMPLATE_HEADERS, parseImportRows, parseImportPrice } from '../shared/import';
import { buildXlsx } from './helpers/xlsxBuilder';

describe('المهمة 5: قراءة Excel وتحليل صفوف الاستيراد', () => {
  it('يقرأ نموذج Excel المرفق بالعناوين العربية بالظبط', () => {
    const template = buildTemplateXlsx();
    const rows = readSpreadsheet(template, 'mizan-items-template.xlsx');
    expect(rows[0]).toEqual([...IMPORT_TEMPLATE_HEADERS]);
    expect(rows).toHaveLength(1);
    expect(parseImportRows(rows).candidates).toEqual([]);
  });

  it('يقرأ XLSX مضغوط بـ sharedStrings (نفس شكل ملفات Excel) مع عناوين وصفوف عربية', () => {
    const rows = [
      [...IMPORT_TEMPLATE_HEADERS],
      ['6221000000011', 'باراسيتامول 500 ملجم', '15.50', '3', 'أبوت', 'Paracetamol', '3:1'],
      ['6221000000028', 'أموكسيسيلين 1 جم', '45', '2', 'Glaxo', 'Amoxicillin', ''],
    ];
    const trimmed = rows.map((row) => {
      const copy = [...row];
      while (copy.length && copy[copy.length - 1] === '') copy.pop();
      return copy;
    });
    const parsed = readSpreadsheet(buildXlsx(rows, true), 'items.xlsx');
    expect(parsed).toEqual(trimmed);
    expect(readSpreadsheet(buildXlsx(rows, false), 'stored.xlsx')).toEqual(trimmed);
  });

  it('يقرأ CSV عربي بفواصل أو فاصلة منقوطة مع BOM', () => {
    const csv = '\uFEFFالباركود,الاسم,السعر,الوحدة,الشركة,المادة الفعالة,الرصيد\r\n' +
      '6221000000011,"باراسيتامول, 500 ملجم",15.50,3,أبوت,Paracetamol,3:1\r\n';
    const rows = readSpreadsheet(Buffer.from(csv, 'utf8'), 'items.csv');
    expect(rows[0][0]).toBe('الباركود');
    expect(rows[1][1]).toBe('باراسيتامول, 500 ملجم');
    expect(parseImportRows(rows).candidates[0]).toMatchObject({
      nameAr: 'باراسيتامول, 500 ملجم',
      salePricePiasters: 1550,
      unitsPerMajor: 3,
      barcodes: ['6221000000011'],
      hasBalanceValue: true,
    });
  });

  it('يحسب السعر بالقروش صحيحاً من صيغ الجنيه المختلفة', () => {
    expect(parseImportPrice('15.50')).toBe(1550);
    expect(parseImportPrice('15,50')).toBe(1550);
    expect(parseImportPrice('45')).toBe(4500);
    expect(parseImportPrice('1,250.00')).toBe(125000);
    expect(parseImportPrice('12.345')).toBeNull();
    expect(parseImportPrice('')).toBeNull();
  });

  it('يجمع باركودين من خليتين أو من خلية واحدة، ويتجاهل الرصيد تماماً', () => {
    const rows = [
      ['الباركود', 'الباركود 2', 'الاسم', 'السعر', 'الوحدة', 'الشركة', 'المادة الفعالة', 'الرصيد'],
      ['6221000000011', '6221000000099', 'دواء أ', '20.00', '2', 'شركة أ', 'Paracetamol', '3:1'],
      ['6221000000028, 6221000000035', '', 'دواء ب', '10.25', '3', 'شركة ب', '', '0:2'],
      ['', '', 'دواء ج', 'abc', '2', '', '', ''],
      ['', '', 'دواء د', '10.00', '0', '', '', ''],
      ['', '', '', '10.00', '2', '', '', ''],
    ];
    const parsed = parseImportRows(rows);
    expect(parsed.candidates).toHaveLength(2);
    expect(parsed.candidates[0]).toMatchObject({
      nameAr: 'دواء أ',
      salePricePiasters: 2000,
      unitsPerMajor: 2,
      company: 'شركة أ',
      activeIngredient: 'Paracetamol',
      barcodes: ['6221000000011', '6221000000099'],
    });
    expect(parsed.candidates[1].barcodes).toEqual(['6221000000028', '6221000000035']);
    expect(parsed.ignoredBalanceRows).toBe(2);
    expect(parsed.invalidRows.map((r) => r.reason)).toEqual([
      'السعر غير صحيح: «abc»',
      'عدد الوحدات للعلبة غير صحيح: «0»',
      'الاسم فارغ',
    ]);
  });

  it('يرفض الملف الناقص لأعمدة الاسم أو السعر أو الوحدة برسالة واضحة', () => {
    const parsed = parseImportRows([['الباركود', 'الاسم', 'الشركة'], ['123', 'دواء', 'أبوت']]);
    expect(parsed.missingColumns).toEqual(['السعر', 'الوحدة']);
    expect(parsed.error).toMatch(/أعمدة ناقصة/);
    expect(parseImportRows([]).error).toMatch(/فارغ/);
  });
});
