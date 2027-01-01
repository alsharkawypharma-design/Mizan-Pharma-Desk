import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './connection';
import { getSchemaVersion, runMigrations, type MigrationResult } from './migrator';

let instance: DatabaseSync | null = null;

export interface DatabaseInitOptions {
  dbPath: string;
  backupDir: string;
}

export interface DatabaseStatus {
  path: string;
  schemaVersion: number;
  tableCount: number;
  viewCount: number;
  triggerCount: number;
  integrityCheck: string;
  migration?: MigrationResult;
}

function countObjects(db: DatabaseSync, type: 'table' | 'view' | 'trigger'): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%'`)
    .get(type) as { n: number };
  return row.n;
}

export function getDatabaseStatus(
  dbPath: string,
  db: DatabaseSync = getDatabase(),
  migration?: MigrationResult,
): DatabaseStatus {
  const row = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string } | undefined;
  return {
    path: dbPath,
    schemaVersion: getSchemaVersion(db),
    tableCount: countObjects(db, 'table'),
    viewCount: countObjects(db, 'view'),
    triggerCount: countObjects(db, 'trigger'),
    integrityCheck: row?.integrity_check ?? 'unknown',
    migration,
  };
}

export function initDatabase(options: DatabaseInitOptions): DatabaseStatus {
  closeDatabase();
  const db = openDatabase(options.dbPath);
  try {
    const migration = runMigrations(db, options.backupDir);
    instance = db;
    return getDatabaseStatus(options.dbPath, db, migration);
  } catch (error) {
    db.close();
    throw error;
  }
}

export function getDatabase(): DatabaseSync {
  if (!instance) throw new Error('قاعدة البيانات غير مهيأة');
  return instance;
}

export function closeDatabase(): void {
  if (instance) {
    instance.close();
    instance = null;
  }
}
