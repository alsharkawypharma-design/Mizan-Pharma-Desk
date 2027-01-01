export interface ParsedBarcode {
  kind: 'datamatrix' | 'barcode';
  /** القيمة اللي بنبحث بيها: GTIN في Data Matrix أو الباركود العادي */
  query: string;
  gtin?: string;
  serial?: string;
  batchNumber?: string;
  expiryDate?: string;
}

/** السكانر أحياناً بيكتب أرقام عربية/فارسية لما تكون لغة الكيبورد عربي */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

function expiryFromYYMMDD(value: string): string | undefined {
  if (!/^\d{6}$/.test(value)) return undefined;
  const yy = Number(value.slice(0, 2));
  const mm = Number(value.slice(2, 4));
  const dd = Number(value.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return undefined;
  return `${2000 + yy}-${value.slice(2, 4)}-${value.slice(4, 6)}`;
}

/**
 * فصل بيانات GS1 Data Matrix (AI 01 GTIN، 21 مسلسل، 17 صلاحية، 10 تشغيلة).
 * فاصل GS هو ASCII 29 (\x1d) بين الحقول، وندعم كمان المسح بدون فواصل.
 */
export function parseScanInput(raw: string): ParsedBarcode {
  const clean = normalizeDigits(raw).trim();
  const start = /^[\x1d\s]*01(\d{14})/.exec(clean);
  if (!start) {
    return { kind: 'barcode', query: clean.replace(/\s+/g, '') };
  }

  const gtin = start[1];
  let rest = clean.slice(start[0].length);
  let serial: string | undefined;
  let expiryDate: string | undefined;
  let batchNumber: string | undefined;

  if (rest.includes('\x1d')) {
    for (const segment of rest.split(/\x1d+/)) {
      const part = segment.replace(/\s+/g, '');
      const ai = part.slice(0, 2);
      const value = part.slice(2);
      if (ai === '17' && /^\d{6}$/.test(value)) expiryDate = expiryFromYYMMDD(value);
      else if (ai === '21' && value) serial = value;
      else if (ai === '10' && value) batchNumber = value;
    }
  } else {
    rest = rest.replace(/\s+/g, '');
    while (rest.length > 0) {
      const ai = rest.slice(0, 2);
      if (ai === '17' && /^\d{6}$/.test(rest.slice(2, 8))) {
        expiryDate = expiryFromYYMMDD(rest.slice(2, 8));
        rest = rest.slice(8);
      } else if (ai === '21') {
        const match = /^21(.*?)(?=17\d{6}|10(?!\d{6}$)|$)/.exec(rest);
        serial = match?.[1] || undefined;
        rest = rest.slice(2 + (match?.[1]?.length ?? 0));
        if (!rest) break;
      } else if (ai === '10') {
        batchNumber = rest.slice(2) || undefined;
        break;
      } else {
        break;
      }
    }
  }

  return { kind: 'datamatrix', query: gtin, gtin, serial, expiryDate, batchNumber };
}
