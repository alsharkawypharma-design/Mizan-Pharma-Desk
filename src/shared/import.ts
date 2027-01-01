import { normalizeDigits } from './barcode';
import { piastersFromInput } from './units';

export const IMPORT_TEMPLATE_HEADERS = [
  'الباركود',
  'الاسم',
  'السعر',
  'الوحدة',
  'الشركة',
  'المادة الفعالة',
  'الرصيد',
] as const;

export const IMPORT_TEMPLATE_SAMPLE = [
  '6221000000011',
  'باراسيتامول 500 ملجم',
  '15.50',
  '3',
  'أبوت',
  'Paracetamol',
  '',
];

export interface ImportCandidate {
  /** رقم الصف في ملف Excel (أول صف عناوين = 1) */
  rowNumber: number;
  nameAr: string;
  salePricePiasters: number;
  unitsPerMajor: number;
  company: string;
  activeIngredient: string;
  barcodes: string[];
  hasBalanceValue: boolean;
}

export interface ImportInvalidRow {
  row: number;
  name: string;
  reason: string;
}

export interface ParsedImportSheet {
  headers: string[];
  candidates: ImportCandidate[];
  invalidRows: ImportInvalidRow[];
  ignoredBalanceRows: number;
  missingColumns: string[];
  error?: string;
}

export interface ImportRowIssue {
  row: number;
  name: string;
  reason: string;
}

export interface ImportReport {
  totalRows: number;
  added: number;
  duplicates: ImportRowIssue[];
  invalid: ImportRowIssue[];
  ignoredBalanceRows: number;
  addedNames: string[];
  headers: string[];
}

export interface ImportResult {
  ok: boolean;
  report: ImportReport;
  error?: string;
  canceled?: boolean;
  filePath?: string;
}

/** تنظيف اسم الصنف للمقارنة (منع التكرار بالاسم): شيل المسافات الزايدة وحالة الحروف */
export function normalizeItemName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLocaleLowerCase('ar');
}

/** يقبل 15.50 و 15,50 و 1,250.00 ويحوّلها لقروش صحيحة */
export function parseImportPrice(raw: string): number | null {
  let value = normalizeDigits(raw).trim();
  if (!value) return null;
  if (value.includes(',') && value.includes('.')) {
    value = value.lastIndexOf(',') > value.lastIndexOf('.')
      ? value.replace(/\./g, '').replace(',', '.')
      : value.replace(/,/g, '');
  } else if (value.includes(',')) {
    value = value.replace(',', '.');
  }
  return piastersFromInput(value);
}

export function normalizeHeader(raw: string): string {
  return raw.replace(/^\uFEFF/, '').replace(/\s+/g, ' ').trim();
}

export function splitBarcodes(raw: string): string[] {
  return raw
    .split(/[\s,،;؛|]+/)
    .map((part) => normalizeDigits(part.trim()))
    .filter(Boolean);
}

function findIndex(headers: string[], names: string[]): number {
  return headers.findIndex((header) => names.includes(header));
}

/**
 * تحويل صفوف الشيت (أول صف عناوين) إلى أصناف جاهزة للإدراج.
 * عمود «الرصيد» موجود في الشيت لكنه يُتجاهل تماماً (ممنوع كتابة الرصيد بإيده).
 */
export function parseImportRows(rows: string[][]): ParsedImportSheet {
  const firstNonEmpty = rows.findIndex((row) => row.some((cell) => cell.trim() !== ''));
  if (firstNonEmpty < 0) {
    return {
      headers: [],
      candidates: [],
      invalidRows: [],
      ignoredBalanceRows: 0,
      missingColumns: [...IMPORT_TEMPLATE_HEADERS],
      error: 'ملف Excel فارغ',
    };
  }

  const rawHeaders = rows[firstNonEmpty].map((cell) => normalizeHeader(cell));
  let lastHeaderIndex = rawHeaders.length - 1;
  while (lastHeaderIndex >= 0 && rawHeaders[lastHeaderIndex] === '') lastHeaderIndex -= 1;
  const headers = rawHeaders.slice(0, lastHeaderIndex + 1);
  const nameIdx = findIndex(headers, ['الاسم', 'اسم الصنف']);
  const priceIdx = findIndex(headers, ['السعر', 'سعر البيع']);
  const unitsIdx = findIndex(headers, ['الوحدة', 'الوحدات']);
  const companyIdx = findIndex(headers, ['الشركة']);
  const ingredientIdx = findIndex(headers, ['المادة الفعالة']);
  const balanceIdx = findIndex(headers, ['الرصيد']);
  const barcodeIndexes = headers
    .map((header, index) => (/^(الباركود|باركود)/.test(header) ? index : -1))
    .filter((index) => index >= 0);

  const missingColumns: string[] = [];
  if (nameIdx < 0) missingColumns.push('الاسم');
  if (priceIdx < 0) missingColumns.push('السعر');
  if (unitsIdx < 0) missingColumns.push('الوحدة');
  if (missingColumns.length > 0) {
    return {
      headers,
      candidates: [],
      invalidRows: [],
      ignoredBalanceRows: 0,
      missingColumns,
      error: `أعمدة ناقصة في الصف الأول: ${missingColumns.join('، ')}. استخدم نموذج Excel المرفق.`,
    };
  }

  const cell = (row: string[], index: number): string => (index >= 0 ? (row[index] ?? '').trim() : '');
  const candidates: ImportCandidate[] = [];
  const invalidRows: ImportInvalidRow[] = [];
  let ignoredBalanceRows = 0;

  for (let i = firstNonEmpty + 1; i < rows.length; i += 1) {
    const row = rows[i];
    const rowNumber = i + 1;
    const nameAr = cell(row, nameIdx);
    const priceRaw = cell(row, priceIdx);
    const unitsRaw = cell(row, unitsIdx);
    const balanceRaw = cell(row, balanceIdx);
    const hasBalanceValue = Boolean(balanceRaw);
    if (hasBalanceValue) ignoredBalanceRows += 1;

    const isEmpty = row.every((value) => !value.trim());
    if (isEmpty) continue;

    if (!nameAr) {
      invalidRows.push({ row: rowNumber, name: '', reason: 'الاسم فارغ' });
      continue;
    }
    const salePricePiasters = parseImportPrice(priceRaw);
    if (salePricePiasters === null) {
      invalidRows.push({ row: rowNumber, name: nameAr, reason: `السعر غير صحيح: «${priceRaw}»` });
      continue;
    }
    const units = normalizeDigits(unitsRaw).trim();
    const unitsPerMajor = /^\d+$/.test(units) ? Number(units) : 0;
    if (!Number.isSafeInteger(unitsPerMajor) || unitsPerMajor <= 0) {
      invalidRows.push({ row: rowNumber, name: nameAr, reason: `عدد الوحدات للعلبة غير صحيح: «${unitsRaw}»` });
      continue;
    }

    const barcodes = [...new Set(barcodeIndexes.flatMap((index) => splitBarcodes(cell(row, index))))];
    candidates.push({
      rowNumber,
      nameAr,
      salePricePiasters,
      unitsPerMajor,
      company: cell(row, companyIdx),
      activeIngredient: cell(row, ingredientIdx),
      barcodes,
      hasBalanceValue,
    });
  }

  return { headers, candidates, invalidRows, ignoredBalanceRows, missingColumns };
}
