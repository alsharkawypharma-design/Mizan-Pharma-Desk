import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  canApplyDiscount,
  effectiveMaxDiscountPiasters,
  hasPermission,
  ROLE_LABEL_AR,
} from '../shared/permissions';
import { authenticate } from '../main/database/auth';
import { closeDatabase, initDatabase } from '../main/database';
import { getSchemaVersion, runMigrations } from '../main/database/migrator';
import { openDatabase } from '../main/database/connection';

let tempDir: string;
let dbPath: string;
let backupDir: string;
const openConnections: DatabaseSync[] = [];

function connect(): DatabaseSync {
  const conn = openDatabase(dbPath);
  openConnections.push(conn);
  return conn;
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mizan-auth-test-'));
  dbPath = path.join(tempDir, 'mizan.sqlite');
  backupDir = path.join(tempDir, 'backups');
  initDatabase({ dbPath, backupDir });
});

afterEach(() => {
  for (const conn of openConnections) {
    try {
      conn.close();
    } catch {
      // أُغلق الاتصال بالفعل
    }
  }
  openConnections.length = 0;
  closeDatabase();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function users(db: ReturnType<typeof openDatabase>) {
  return db.prepare('SELECT username, password_hash, role, max_discount_piasters FROM users ORDER BY id').all() as Array<{
    username: string;
    password_hash: string;
    role: string;
    max_discount_piasters: number;
  }>;
}

describe('المهمة 3: المستخدمين والدخول والصلاحيات', () => {
  it('ينشئ المدير والكاشير الافتراضيين بكلمات سر مشفّرة', () => {
    const db = connect();
    const rows = users(db);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ username: 'admin', role: 'manager' });
    expect(rows[1]).toMatchObject({ username: 'user1', role: 'cashier', max_discount_piasters: 5000 });
    for (const row of rows) {
      expect(row.password_hash).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
      expect(row.password_hash).not.toContain('admin');
      expect(row.password_hash).not.toContain('user');
    }
    db.close();
  });

  it('يتحقق من الدخول ويسجل محاولة ناجحة في سجل المراجعة', () => {
    const db = connect();
    const admin = authenticate(db, 'admin', 'admin', 'POS-1');
    expect(admin).toMatchObject({ user: { username: 'admin', role: 'manager' } });
    expect('password_hash' in (admin as { user: object }).user).toBe(false);

    const cashier = authenticate(db, 'user1', 'user', 'POS-1');
    expect(cashier).toMatchObject({ user: { username: 'user1', fullName: 'كاشير 1', role: 'cashier' } });

    expect(authenticate(db, 'admin', 'wrong')).toEqual({ error: 'اسم المستخدم أو كلمة السر غير صحيح' });
    expect(authenticate(db, 'unknown', 'admin')).toEqual({ error: 'اسم المستخدم أو كلمة السر غير صحيح' });
    expect(authenticate(db, 'ADMIN', 'admin')).toMatchObject({ user: { role: 'manager' } });

    const logs = db.prepare("SELECT user_id, action, device_name FROM audit_log WHERE action = 'auth.login'").all();
    expect(logs).toHaveLength(3);
    expect(logs[0]).toEqual({ user_id: 1, action: 'auth.login', device_name: 'POS-1' });
    db.close();
  });

  it('يمنع الكاشير من رؤية الأرباح والتكلفة (اختبار القبول)', () => {
    expect(ROLE_LABEL_AR.cashier).toBe('كاشير');
    expect(hasPermission('cashier', 'sell')).toBe(true);
    expect(hasPermission('cashier', 'viewProfitOrCost')).toBe(false);
    expect(hasPermission('cashier', 'editPriceOrStock')).toBe(false);
    expect(hasPermission('cashier', 'purchase')).toBe(false);
    expect(hasPermission('cashier', 'return')).toBe(false);

    expect(hasPermission('pharmacist', 'purchase')).toBe(true);
    expect(hasPermission('pharmacist', 'return')).toBe(true);
    expect(hasPermission('pharmacist', 'viewProfitOrCost')).toBe(false);

    expect(hasPermission('manager', 'viewProfitOrCost')).toBe(true);
    expect(hasPermission('manager', 'editPriceOrStock')).toBe(true);
    expect(hasPermission('manager', 'manageUsers')).toBe(true);
  });

  it('يحترم حدود الخصم بالقروش حسب الدور', () => {
    expect(effectiveMaxDiscountPiasters('cashier', 5000)).toBe(5000);
    expect(canApplyDiscount('cashier', 5000, 5000)).toBe(true);
    expect(canApplyDiscount('cashier', 5000, 5001)).toBe(false);
    expect(canApplyDiscount('pharmacist', 20000, 15000)).toBe(true);
    expect(canApplyDiscount('manager', 0, 1_000_000)).toBe(true);
  });

  it('لا يكرر المستخدمين عند إعادة تشغيل الهجرات ويأخذ نسخة احتياطية قبل كل هجرة', () => {
    const db = connect();
    expect(getSchemaVersion(db)).toBe(7);
    const result = runMigrations(db, backupDir);
    expect(result.applied).toEqual([]);
    expect(users(db)).toHaveLength(2);
    db.close();

    const backups = fs.readdirSync(backupDir).filter((name) => name.endsWith('.sqlite'));
    expect(backups).toHaveLength(7);
    expect(backups.some((name) => name.includes('before-v3'))).toBe(true);
    expect(backups.some((name) => name.includes('before-v5'))).toBe(true);
    expect(backups.some((name) => name.includes('before-v6'))).toBe(true);
    expect(backups.some((name) => name.includes('before-v7'))).toBe(true);
  });

  it('يمنع دخول مستخدم معطّل', () => {
    const db = connect();
    db.exec("UPDATE users SET is_active = 0 WHERE username = 'user1'");
    expect(authenticate(db, 'user1', 'user')).toEqual({ error: 'اسم المستخدم أو كلمة السر غير صحيح' });
    db.close();
  });
});
