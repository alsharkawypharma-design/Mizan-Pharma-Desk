import type { DatabaseSync } from 'node:sqlite';
import type { Migration } from './001_initial_schema';

export const cashierDisplayNameMigration: Migration = {
  version: 3,
  name: '003_cashier_display_name',
  up: (db: DatabaseSync) => {
    db.prepare("UPDATE users SET full_name = 'كاشير 1' WHERE username = 'user1' AND full_name = 'كاشير'").run();
  },
};
