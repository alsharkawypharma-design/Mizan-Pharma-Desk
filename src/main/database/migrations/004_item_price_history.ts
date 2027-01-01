import type { DatabaseSync } from 'node:sqlite';
import type { Migration } from './001_initial_schema';

const SQL = `
CREATE TABLE item_price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id),
  old_price_piasters INTEGER NOT NULL CHECK (old_price_piasters >= 0),
  new_price_piasters INTEGER NOT NULL CHECK (new_price_piasters >= 0),
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  changed_by_user_id INTEGER REFERENCES users(id),
  shift_id INTEGER REFERENCES shifts(id),
  device_name TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_item_price_history_item ON item_price_history(item_id, id);

CREATE TRIGGER trg_item_price_history_no_update
BEFORE UPDATE ON item_price_history
BEGIN
  SELECT RAISE(ABORT, 'سجل تغيير الأسعار غير قابل للتعديل');
END;

CREATE TRIGGER trg_item_price_history_no_delete
BEFORE DELETE ON item_price_history
BEGIN
  SELECT RAISE(ABORT, 'سجل تغيير الأسعار غير قابل للحذف');
END;
`;

export const itemPriceHistoryMigration: Migration = {
  version: 4,
  name: '004_item_price_history',
  up: (db: DatabaseSync) => {
    db.exec(SQL);
  },
};
