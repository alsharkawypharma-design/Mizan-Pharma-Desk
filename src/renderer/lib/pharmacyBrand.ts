import { appConfig } from './config';
import type { PharmacyBrand } from '../types';

const STORAGE_KEY = 'mizan.pharmacyBrand.v1';
export const MAX_LOGO_BYTES = 1_500_000;

export function defaultPharmacyBrand(): PharmacyBrand {
  return { name: appConfig.header.rightTitle, logoDataUrl: null };
}

export function isValidLogoDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/.test(value)
  );
}

export function loadPharmacyBrand(): PharmacyBrand {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultPharmacyBrand();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaultPharmacyBrand();
    const record = parsed as Record<string, unknown>;
    const fallback = defaultPharmacyBrand();
    return {
      name:
        typeof record.name === 'string' && record.name.trim()
          ? record.name
          : fallback.name,
      logoDataUrl: isValidLogoDataUrl(record.logoDataUrl) ? record.logoDataUrl : null,
    };
  } catch {
    return defaultPharmacyBrand();
  }
}

export function savePharmacyBrand(brand: PharmacyBrand): boolean {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        name: brand.name.trim() || defaultPharmacyBrand().name,
        logoDataUrl: brand.logoDataUrl,
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function readLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('الملف لازم يكون صورة'));
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      reject(new Error('حجم الصورة كبير، اختار صورة أصغر من 1.5 ميجابايت'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (isValidLogoDataUrl(reader.result)) {
        resolve(reader.result);
      } else {
        reject(new Error('ما قدرناش نقرأ الصورة'));
      }
    };
    reader.onerror = () => reject(new Error('ما قدرناش نقرأ الصورة'));
    reader.readAsDataURL(file);
  });
}
