import type { DatabaseSync } from 'node:sqlite';
import type { Migration } from './001_initial_schema';

interface DemoItem {
  nameAr: string;
  nameEn: string;
  shortCode: string;
  ingredient: string;
  strength: string;
  dosageForm: string;
  company: string;
  category: string;
  unitsPerMajor: number;
  salePrice: number;
  reorderLevel: number;
  shelf: string;
  isSchedule: number;
  barcode: string;
  batchNumber: string;
  expiryDate: string;
  costPrice: number;
  openingMinor: number;
  salesByMonth: number[];
  purchaseByMonth: number[];
}

const DEMO_ITEMS: DemoItem[] = [
  {
    nameAr: 'باراسيتامول 500 ملجم (تجريبي)',
    nameEn: 'Paracetamol 500mg',
    shortCode: 'PAR500',
    ingredient: 'Paracetamol',
    strength: '500 mg',
    dosageForm: 'قرص',
    company: 'أبوت',
    category: 'مسكنات وخافضات حرارة',
    unitsPerMajor: 3,
    salePrice: 1500,
    reorderLevel: 9,
    shelf: 'A1',
    isSchedule: 0,
    barcode: '6221000000011',
    batchNumber: 'P-2026-A',
    expiryDate: '2028-06-30',
    costPrice: 1000,
    openingMinor: 60,
    salesByMonth: [18, 24, 12],
    purchaseByMonth: [0, 30, 0],
  },
  {
    nameAr: 'أموكسيسيلين 1 جم (تجريبي)',
    nameEn: 'Amoxicillin 1g',
    shortCode: 'AMX1G',
    ingredient: 'Amoxicillin',
    strength: '1 g',
    dosageForm: 'كبسولة',
    company: 'Glaxo',
    category: 'مضادات حيوية',
    unitsPerMajor: 2,
    salePrice: 4500,
    reorderLevel: 6,
    shelf: 'B2',
    isSchedule: 1,
    barcode: '6221000000028',
    batchNumber: 'A-2026-B',
    expiryDate: '2027-12-31',
    costPrice: 3200,
    openingMinor: 30,
    salesByMonth: [8, 10, 6],
    purchaseByMonth: [0, 20, 0],
  },
  {
    nameAr: 'باراسيتامول 1000 ملجم (تجريبي)',
    nameEn: 'Paracetamol 1000mg',
    shortCode: 'PAR1000',
    ingredient: 'Paracetamol',
    strength: '1000 mg',
    dosageForm: 'قرص',
    company: 'أبوت',
    category: 'مسكنات وخافضات حرارة',
    unitsPerMajor: 3,
    salePrice: 2200,
    reorderLevel: 6,
    shelf: 'A2',
    isSchedule: 0,
    barcode: '6221000000035',
    batchNumber: 'P-2026-C',
    expiryDate: '2029-03-31',
    costPrice: 1500,
    openingMinor: 24,
    salesByMonth: [5, 9, 4],
    purchaseByMonth: [0, 12, 0],
  },
];

function monthDate(monthsAgo: number, day: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, day, 10, 0, 0))
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);
}

export const demoItemsMigration: Migration = {
  version: 5,
  name: '005_demo_items',
  up: (db: DatabaseSync) => {
    const insertItem = db.prepare(`
      INSERT INTO items (
        name_ar, name_en, short_code, active_ingredient, strength, dosage_form,
        company, category, major_unit_name, minor_unit_name, units_per_major,
        sale_price_piasters, reorder_level_minor, shelf_location,
        is_refrigerated, is_schedule, is_disabled
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'علبة', 'شريط', ?, ?, ?, ?, 0, ?, 0)
    `);
    const insertBarcode = db.prepare('INSERT INTO item_barcodes (item_id, barcode, gtin, is_primary) VALUES (?, ?, ?, 1)');
    const insertBatch = db.prepare(`
      INSERT INTO batches (item_id, batch_number, expiry_date, sale_price_piasters, cost_price_piasters, gtin)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertPriceHistory = db.prepare(`
      INSERT INTO item_price_history (item_id, old_price_piasters, new_price_piasters, changed_by_user_id, device_name)
      VALUES (?, 0, ?, 1, 'DEMO')
    `);
    const insertMovement = db.prepare(`
      INSERT INTO stock_movements (
        item_id, batch_id, movement_type, quantity_delta, document_type,
        created_at, created_by_user_id, device_name
      ) VALUES (?, ?, ?, ?, ?, ?, 1, 'DEMO')
    `);

    for (const item of DEMO_ITEMS) {
      const itemId = Number(insertItem.run(
        item.nameAr, item.nameEn, item.shortCode, item.ingredient, item.strength,
        item.dosageForm, item.company, item.category, item.unitsPerMajor,
        item.salePrice, item.reorderLevel, item.shelf, item.isSchedule,
      ).lastInsertRowid);

      insertBarcode.run(itemId, item.barcode, item.barcode);
      insertPriceHistory.run(itemId, item.salePrice);

      const batchId = Number(insertBatch.run(
        itemId, item.batchNumber, item.expiryDate, item.salePrice, item.costPrice, item.barcode,
      ).lastInsertRowid);

      insertMovement.run(itemId, batchId, 'opening', item.openingMinor, 'opening', monthDate(3, 1));
      for (let index = 0; index < 3; index += 1) {
        const monthsAgo = 2 - index;
        const purchased = item.purchaseByMonth[index];
        const sold = item.salesByMonth[index];
        if (purchased > 0) {
          insertMovement.run(itemId, batchId, 'purchase', purchased, 'demo_purchase', monthDate(monthsAgo, 3));
        }
        if (sold > 0) {
          insertMovement.run(itemId, batchId, 'sale', -sold, 'demo_sale', monthDate(monthsAgo, 15));
        }
      }
    }
  },
};
