export type Role = 'cashier' | 'pharmacist' | 'manager';

export interface AuthUser {
  id: number;
  fullName: string;
  username: string;
  role: Role;
  maxDiscountPiasters: number;
}

export type LoginResult =
  | { ok: true; user: AuthUser }
  | { ok: false; error: string };

export type Permission =
  | 'sell'
  | 'viewItems'
  | 'shift'
  | 'return'
  | 'purchase'
  | 'editPriceOrStock'
  | 'viewProfitOrCost'
  | 'manageUsers';

export const ROLE_LABEL_AR: Record<Role, string> = {
  cashier: 'كاشير',
  pharmacist: 'صيدلي',
  manager: 'مدير',
};

// القسم 6 من README.md (اقتراح): الأرباح والتكلفة وتعديل السعر/الرصيد للمدير فقط
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  cashier: ['sell', 'viewItems', 'shift'],
  pharmacist: ['sell', 'viewItems', 'shift', 'return', 'purchase'],
  manager: [
    'sell',
    'viewItems',
    'shift',
    'return',
    'purchase',
    'editPriceOrStock',
    'viewProfitOrCost',
    'manageUsers',
  ],
};

// حدود الخصم المقترحة بالقروش (المدير مفتوح)
export const ROLE_DISCOUNT_CAP_PIASTERS: Record<Role, number> = {
  cashier: 5000,
  pharmacist: 20000,
  manager: Number.MAX_SAFE_INTEGER,
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * الحد الأقصى المسموح للخصم بالقروش.
 * maxDiscountPiasters = 0 للمدير يعني «مفتوح» حسب جدول الصلاحيات.
 */
export function effectiveMaxDiscountPiasters(role: Role, maxDiscountPiasters: number): number {
  if (role === 'manager') return ROLE_DISCOUNT_CAP_PIASTERS.manager;
  return Math.min(ROLE_DISCOUNT_CAP_PIASTERS[role], Math.max(0, maxDiscountPiasters));
}

export function canApplyDiscount(
  role: Role,
  maxDiscountPiasters: number,
  discountPiasters: number,
): boolean {
  return discountPiasters >= 0 && discountPiasters <= effectiveMaxDiscountPiasters(role, maxDiscountPiasters);
}

export const MENU_REQUIRED_PERMISSION: Record<string, Permission> = {
  finance: 'viewProfitOrCost',
  reports: 'viewProfitOrCost',
  purchases: 'purchase',
  settings: 'manageUsers',
};

export const GRID_REQUIRED_PERMISSION: Record<string, Permission> = {
  sales: 'sell',
  purchases: 'purchase',
  attendance: 'shift',
  'shift-handover': 'shift',
  'day-close': 'shift',
};

export const DENIED_MESSAGE_AR = 'لا تملك صلاحية تنفيذ هذه العملية';

export function menuPermission(menuId: string): Permission | undefined {
  return MENU_REQUIRED_PERMISSION[menuId];
}

export function gridPermission(gridId: string): Permission | undefined {
  return GRID_REQUIRED_PERMISSION[gridId];
}
