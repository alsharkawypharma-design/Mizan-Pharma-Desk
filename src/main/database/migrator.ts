import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { initialMigration, type Migration } from './migrations/001_initial_schema';
import { defaultUsersMigration } from './migrations/002_default_users';
import { cashierDisplayNameMigration } from './migrations/003_cashier_display_name';
import { itemPriceHistoryMigration } from './migrations/004_item_price_history';
import { demoItemsMigration } from './migrations/005_demo_items';
import { twoSalePricesMigration } from './migrations/006_two_sale_prices';
import { purchaseLineNetCostMigration } from './migrations/007_purchase_line_net_cost';

const MIGRATIONS: Migration[] = [
  initialMigration,
  defaultUsersMigration,
  cashierDisplayNameMigration,
  itemPriceHistoryMigration,
  demoItemsMigration,
  twoSalePricesMigration,
  purchaseLineNetCostMigration,
];

export interface MigrationResult {
  applied: number[];
  backups: string[];
  currentVersion: number;
}

function nextBackupPath(backupDir: string, version: number): string {
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (let attempt = 0; ; attempt += 1) {
    const name = `mizan-backup-before-v${version}-${stamp}${attempt ? `-${attempt}` : ''}.sqlite`;
    const candidate = path.join(backupDir, name);
    if (!fs.existsSync(candidate)) return candidate;
  }
}

function createBackup(db: DatabaseSync, backupPath: string): void {
  const escaped = backupPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
}

export function getSchemaVersion(db: DatabaseSync): number {
  const row = db
    .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')
    .get() as { version: number } | undefined;
  return row?.version ?? 0;
}

export function runMigrations(db: DatabaseSync, backupDir: string): MigrationResult {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`);

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version')
    .all() as Array<{ version: number }>;
  const appliedSet = new Set(appliedRows.map((row) => row.version));
  const backups: string[] = [];
  const applied: number[] = [];

  for (const migration of MIGRATIONS) {
    if (appliedSet.has(migration.version)) continue;

    // القاعدة 5: نسخة احتياطية قبل أي تغيير على قاعدة البيانات
    const backupPath = nextBackupPath(backupDir, migration.version);
    createBackup(db, backupPath);
    backups.push(backupPath);

    db.exec('BEGIN IMMEDIATE');
    try {
      migration.up(db);
      db
        .prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)')
        .run(migration.version, migration.name);
      db.exec('COMMIT');
      applied.push(migration.version);
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const fkIssues = db.prepare('PRAGMA foreign_key_check').all();
  if (fkIssues.length > 0) {
    throw new Error(`فشل فحص المفاتيح الخارجية: ${JSON.stringify(fkIssues)}`);
  }

  return { applied, backups, currentVersion: getSchemaVersion(db) };
}
