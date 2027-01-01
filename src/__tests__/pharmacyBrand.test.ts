import { describe, expect, it } from 'vitest';
import { appConfig } from '../renderer/lib/config';
import { defaultPharmacyBrand, isValidLogoDataUrl } from '../renderer/lib/pharmacyBrand';

describe('بيانات الصيدلية القابلة للتعديل', () => {
  it('يبدأ باسم الصيدلية من ملف الإعدادات وبدون لوجو مخصص', () => {
    expect(defaultPharmacyBrand()).toEqual({
      name: appConfig.header.rightTitle,
      logoDataUrl: null,
    });
  });

  it('يقبل فقط صوراً بصيغة data URL صالحة', () => {
    expect(isValidLogoDataUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isValidLogoDataUrl('data:text/plain;base64,SGVsbG8=')).toBe(false);
    expect(isValidLogoDataUrl('https://example.com/logo.png')).toBe(false);
    expect(isValidLogoDataUrl(null)).toBe(false);
  });
});
