import type { DatabaseSync } from 'node:sqlite';
import type { Migration } from './001_initial_schema';

/**
 * إجمالي تكلفة بند المشتريات بعد الخصم (بالقروش) بدقة صحيحة.
 * unit_cost_piasters يخزن تكلفة الوحدة (floor) للعرض، لكن المجموع الدقيق = line_net_cost_piasters.
 */
const SQL = `
ALTER TABLE purchase_invoice_lines
  ADD COLUMN line_net_cost_piasters INTEGER NOT NULL DEFAULT 0 CHECK (line_net_cost_piasters >= 0);

UPDATE purchase_invoice_lines
SET line_net_cost_piasters = MAX(0, quantity_minor * unit_cost_piasters - discount_piasters)
WHERE line_net_cost_piasters = 0;
`;

export const purchaseLineNetCostMigration: Migration = {
  version: 7,
  name: '007_purchase_line_net_cost',
  up: (db: DatabaseSync) => {
    db.exec(SQL);
  },
};
