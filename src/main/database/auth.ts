import os from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import type { AuthUser, Role } from '../../shared/permissions';
import { hashPassword, verifyPassword } from './password';

interface UserRow {
  id: number;
  full_name: string;
  username: string;
  password_hash: string;
  role: Role;
  max_discount_piasters: number;
  is_active: number;
}

const DEFAULT_USERS: Array<{
  fullName: string;
  username: string;
  password: string;
  role: Role;
  maxDiscountPiasters: number;
}> = [
  { fullName: 'مدير النظام', username: 'admin', password: 'admin', role: 'manager', maxDiscountPiasters: 0 },
  { fullName: 'كاشير 1', username: 'user1', password: 'user', role: 'cashier', maxDiscountPiasters: 5000 },
];

export function seedDefaultUsers(db: DatabaseSync): void {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO users (full_name, username, password_hash, role, max_discount_piasters, is_active)
    VALUES (?, ?, ?, ?, ?, 1)
  `);
  for (const user of DEFAULT_USERS) {
    insert.run(user.fullName, user.username, hashPassword(user.password), user.role, user.maxDiscountPiasters);
  }
}

export function authenticate(
  db: DatabaseSync,
  username: string,
  password: string,
  deviceName: string = os.hostname(),
): { user: AuthUser } | { error: string } {
  const cleanUsername = username.trim();
  if (!cleanUsername || !password) {
    return { error: 'اكتب اسم المستخدم وكلمة السر' };
  }

  const row = db
    .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
    .get(cleanUsername) as UserRow | undefined;

  if (!row || !row.is_active || !verifyPassword(password, row.password_hash)) {
    return { error: 'اسم المستخدم أو كلمة السر غير صحيح' };
  }

  const user: AuthUser = {
    id: row.id,
    fullName: row.full_name,
    username: row.username,
    role: row.role,
    maxDiscountPiasters: row.max_discount_piasters,
  };

  db.prepare(`
    INSERT INTO audit_log (user_id, action, entity_type, entity_id, after_json, device_name)
    VALUES (?, 'auth.login', 'user', ?, ?, ?)
  `).run(user.id, user.id, JSON.stringify({ username: user.username, role: user.role }), deviceName);

  return { user };
}
