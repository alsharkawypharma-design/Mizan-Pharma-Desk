import type { DatabaseSync } from 'node:sqlite';
import type { Migration } from './001_initial_schema';

/**
 * كل صنف له سعران للبيع (قرار المستخدم):
 * عند الاستيراد أو الإضافة يبدأ السعر الثاني مساوياً للسعر الأول،
 * والمستخدم يقدر يعدّل أي واحد منهما ويختار أيهما وقت البيع.
 * السعر 1 هو sale_price_piasters (العمود الأصلي)، والسعر 2 sale_price_2_piasters.
 */
const SQL = `
ALTER TABLE items
  ADD COLUMN sale_price_2_piasters INTEGER NOT NULL DEFAULT 0 CHECK (sale_price_2_piasters >= 0);

UPDATE items SET sale_price_2_piasters = sale_price_piasters;

ALTER TABLE item_price_history
  ADD COLUMN price_slot INTEGER NOT NULL DEFAULT 1 CHECK (price_slot IN (1, 2));
`;

export const twoSalePricesMigration: Migration = {
  version: 6,
  name: '006_two_sale_prices',
  up: (db: DatabaseSync) => {
    db.exec(SQL);
  },
};
