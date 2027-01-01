/** صيغة العرض «الوحدة الكبرى:الصغرى» مثال: 7 شرايط وعلبة = 3 شرايط => 2:1 */
export function formatMinorStock(minorUnits: number, unitsPerMajor: number): string {
  const ratio = Math.max(1, Math.trunc(unitsPerMajor));
  const safeMinor = Math.trunc(minorUnits);
  const sign = safeMinor < 0 ? '-' : '';
  const abs = Math.abs(safeMinor);
  const major = Math.trunc(abs / ratio);
  const remainder = Math.trunc(abs % ratio);
  return `${sign}${major}:${remainder}`;
}

export function formatSignedMinorStock(minorUnits: number, unitsPerMajor: number): string {
  const safeMinor = Math.trunc(minorUnits);
  const sign = safeMinor > 0 ? '+' : '';
  return `${sign}${formatMinorStock(safeMinor, unitsPerMajor)}`;
}

/** تحويل نص السعر بالجنيه (مثلاً 15.50) إلى قروش صحيحة بدون Float */
export function piastersFromInput(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const [pounds, decimals = ''] = trimmed.split('.');
  return Number(pounds) * 100 + Number(decimals.padEnd(2, '0'));
}

export function formatPiasters(piasters: number): string {
  const sign = piasters < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(piasters));
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** حالة الصلاحية: منتهي، قريب (خلال 6 شهور)، أو سليم — حساب بالأشهر الصحيحة */
export function expiryStatus(expiryDate: string, today = new Date()): 'expired' | 'near' | 'ok' {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiryDate.trim());
  if (!match) return 'near';
  const expYear = Number(match[1]);
  const expMonth = Number(match[2]);
  const expDay = Number(match[3]);
  const todayYear = today.getUTCFullYear();
  const todayMonth = today.getUTCMonth() + 1;
  const todayDay = today.getUTCDate();

  if (
    expYear < todayYear ||
    (expYear === todayYear && expMonth < todayMonth) ||
    (expYear === todayYear && expMonth === todayMonth && expDay < todayDay)
  ) {
    return 'expired';
  }
  const monthsAhead = (expYear - todayYear) * 12 + (expMonth - todayMonth);
  return monthsAhead <= 6 ? 'near' : 'ok';
}
