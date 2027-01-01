import { describe, expect, it } from 'vitest';
import { appConfig } from '../renderer/lib/config';
import { iconRegistry } from '../renderer/lib/icons';

describe('app.config.json - الواجهة الرئيسية', () => {
  it('يحتوي على اسم البرنامج والإصدار ومسار التشغيل', () => {
    expect(appConfig.app.name).toBe('Mizan Pharma');
    expect(appConfig.app.version).toBe('v1.0');
    expect(appConfig.app.path.length).toBeGreaterThan(0);
  });

  it('يحتوي على شبكة 3×3 بعناصر مرئية وأيقونات معروفة', () => {
    const visible = appConfig.grid.filter((item) => item.visible);
    expect(visible).toHaveLength(9);
    expect(visible.map((item) => item.label)).toEqual([
      'المبيعات',
      'المشتريات',
      'سجل دخولك',
      'حضور وانصراف',
      'تسليم الشيفت',
      'تقفيل اليوم',
      'الأدوية',
      'النواقص',
      'إلغاء الأمر',
    ]);
    for (const item of visible) {
      expect(iconRegistry[item.icon]).toBeDefined();
      expect(item.gradient).toContain('linear-gradient');
      expect(item.action.length).toBeGreaterThan(0);
    }
  });

  it('يحتوي على القوائم العلوية المطلوبة مع خاصية visible', () => {
    expect(appConfig.topMenus.length).toBeGreaterThanOrEqual(20);
    for (const item of appConfig.topMenus) {
      expect(typeof item.visible).toBe('boolean');
      expect(item.label.length).toBeGreaterThan(0);
    }
  });

  it('لا يحتوي على العناصر الممنوعة', () => {
    const serialized = JSON.stringify(appConfig);
    expect(serialized).not.toContain('الدواء بالاسم العلمي');
    expect(serialized).not.toContain('في انتظار تحميل شريط الأسعار');
    expect(serialized).not.toContain('Taskbar');
  });

  it('يضبط الثيم على وضع معروف', () => {
    expect(['light', 'dark']).toContain(appConfig.theme.mode);
  });
});
