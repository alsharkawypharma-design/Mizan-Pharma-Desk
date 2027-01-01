import type { DatabaseSync } from 'node:sqlite';

export interface Migration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

const AUDIT_COLUMNS = `
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_by_user_id INTEGER REFERENCES users(id),
  shift_id INTEGER REFERENCES shifts(id),
  device_name TEXT NOT NULL DEFAULT ''
`;

const SCHEMA_SQL = `
-- ============================================================
-- القواعد الأساسية (README قسم 3):
-- * الفلوس كلها قروش كأرقام صحيحة INTEGER (ممنوع REAL/FLOAT)
-- * المخزون بأصغر وحدة كرقم صحيح، والرصيد = مجموع الحركات فقط
-- * الفواتير المحفوظة غير قابلة للتعديل أو الحذف (التصحيح بمرتجع/إلغاء مسجل)
-- * كل عملية مسجل عليها المستخدم والوقت والشيفت والجهاز
-- ============================================================

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('cashier', 'pharmacist', 'manager')),
  max_discount_piasters INTEGER NOT NULL DEFAULT 0 CHECK (max_discount_piasters >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  opening_balance_piasters INTEGER NOT NULL CHECK (opening_balance_piasters >= 0),
  expected_balance_piasters INTEGER,
  actual_balance_piasters INTEGER,
  difference_piasters INTEGER,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opened_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  closed_at TEXT,
  device_name TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX idx_shifts_single_open ON shifts(status) WHERE status = 'open';

CREATE TABLE business_days (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_date TEXT NOT NULL UNIQUE,
  started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  closed_at TEXT,
  total_shifts INTEGER NOT NULL DEFAULT 0 CHECK (total_shifts >= 0),
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL DEFAULT '',
  short_code TEXT UNIQUE COLLATE NOCASE,
  active_ingredient TEXT NOT NULL DEFAULT '',
  strength TEXT NOT NULL DEFAULT '',
  dosage_form TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  major_unit_name TEXT NOT NULL DEFAULT 'علبة',
  minor_unit_name TEXT NOT NULL DEFAULT 'شريط',
  units_per_major INTEGER NOT NULL DEFAULT 1 CHECK (units_per_major > 0),
  sale_price_piasters INTEGER NOT NULL DEFAULT 0 CHECK (sale_price_piasters >= 0),
  reorder_level_minor INTEGER NOT NULL DEFAULT 0 CHECK (reorder_level_minor >= 0),
  shelf_location TEXT NOT NULL DEFAULT '',
  is_refrigerated INTEGER NOT NULL DEFAULT 0 CHECK (is_refrigerated IN (0, 1)),
  is_schedule INTEGER NOT NULL DEFAULT 0 CHECK (is_schedule IN (0, 1)),
  is_disabled INTEGER NOT NULL DEFAULT 0 CHECK (is_disabled IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
-- ممنوع إضافة عمود رصيد هنا: الرصيد يُحسب من stock_movements فقط

CREATE TABLE item_barcodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id),
  barcode TEXT NOT NULL UNIQUE,
  gtin TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1))
);
CREATE INDEX idx_item_barcodes_item ON item_barcodes(item_id);

CREATE TABLE customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  credit_limit_piasters INTEGER NOT NULL DEFAULT 0 CHECK (credit_limit_piasters >= 0),
  opening_balance_piasters INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  payment_terms_days INTEGER NOT NULL DEFAULT 0 CHECK (payment_terms_days >= 0),
  opening_balance_piasters INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id),
  batch_number TEXT NOT NULL,
  expiry_date TEXT NOT NULL,
  sale_price_piasters INTEGER NOT NULL CHECK (sale_price_piasters >= 0),
  cost_price_piasters INTEGER NOT NULL CHECK (cost_price_piasters >= 0),
  gtin TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (item_id, batch_number)
);
CREATE INDEX idx_batches_fefo ON batches(item_id, expiry_date);

CREATE TABLE tracked_packages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gtin TEXT NOT NULL,
  serial_number TEXT NOT NULL,
  batch_id INTEGER NOT NULL REFERENCES batches(id),
  status TEXT NOT NULL DEFAULT 'in_stock'
    CHECK (status IN ('in_stock', 'partial_sold', 'sold', 'returned', 'damaged')),
  sold_strips INTEGER NOT NULL DEFAULT 0 CHECK (sold_strips >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (gtin, serial_number)
);

CREATE TABLE sale_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_number TEXT NOT NULL UNIQUE,
  customer_id INTEGER REFERENCES customers(id),
  cashier_user_id INTEGER NOT NULL REFERENCES users(id),
  subtotal_piasters INTEGER NOT NULL CHECK (subtotal_piasters >= 0),
  discount_piasters INTEGER NOT NULL DEFAULT 0
    CHECK (discount_piasters >= 0 AND discount_piasters <= subtotal_piasters),
  net_piasters INTEGER NOT NULL CHECK (net_piasters = subtotal_piasters - discount_piasters),
  payment_method TEXT NOT NULL
    CHECK (payment_method IN ('cash', 'credit', 'card', 'wallet', 'split')),
  paid_piasters INTEGER NOT NULL DEFAULT 0 CHECK (paid_piasters >= 0),
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'voided')),
  printed_at TEXT,
  ${AUDIT_COLUMNS}
);

CREATE TABLE sale_invoice_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES sale_invoices(id),
  line_number INTEGER NOT NULL CHECK (line_number > 0),
  item_id INTEGER NOT NULL REFERENCES items(id),
  batch_id INTEGER NOT NULL REFERENCES batches(id),
  quantity_minor INTEGER NOT NULL CHECK (quantity_minor > 0),
  unit_price_piasters INTEGER NOT NULL CHECK (unit_price_piasters >= 0),
  unit_cost_piasters INTEGER NOT NULL CHECK (unit_cost_piasters >= 0),
  line_discount_piasters INTEGER NOT NULL DEFAULT 0 CHECK (line_discount_piasters >= 0),
  line_net_piasters INTEGER NOT NULL
    CHECK (line_net_piasters = quantity_minor * unit_price_piasters - line_discount_piasters
           AND line_net_piasters >= 0),
  tracked_package_id INTEGER REFERENCES tracked_packages(id),
  UNIQUE (invoice_id, line_number)
);
CREATE INDEX idx_sale_lines_item ON sale_invoice_lines(item_id);
CREATE INDEX idx_sale_lines_batch ON sale_invoice_lines(batch_id);

CREATE TABLE purchase_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_number TEXT NOT NULL UNIQUE,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  supplier_invoice_number TEXT NOT NULL DEFAULT '',
  subtotal_piasters INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_piasters >= 0),
  discount_piasters INTEGER NOT NULL DEFAULT 0 CHECK (discount_piasters >= 0),
  net_cost_piasters INTEGER NOT NULL DEFAULT 0 CHECK (net_cost_piasters >= 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted', 'voided')),
  posted_at TEXT,
  posted_by_user_id INTEGER REFERENCES users(id),
  ${AUDIT_COLUMNS}
);

CREATE TABLE purchase_invoice_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES purchase_invoices(id),
  line_number INTEGER NOT NULL CHECK (line_number > 0),
  item_id INTEGER NOT NULL REFERENCES items(id),
  batch_id INTEGER REFERENCES batches(id),
  batch_number TEXT NOT NULL,
  expiry_date TEXT NOT NULL,
  quantity_minor INTEGER NOT NULL CHECK (quantity_minor > 0),
  bonus_quantity_minor INTEGER NOT NULL DEFAULT 0 CHECK (bonus_quantity_minor >= 0),
  discount_piasters INTEGER NOT NULL DEFAULT 0 CHECK (discount_piasters >= 0),
  unit_cost_piasters INTEGER NOT NULL CHECK (unit_cost_piasters >= 0),
  unit_sale_price_piasters INTEGER NOT NULL CHECK (unit_sale_price_piasters >= 0),
  gtin TEXT,
  UNIQUE (invoice_id, line_number)
);

CREATE TABLE return_headers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  return_number TEXT NOT NULL UNIQUE,
  return_type TEXT NOT NULL CHECK (return_type IN ('sale', 'purchase')),
  original_invoice_id INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  refund_method TEXT NOT NULL
    CHECK (refund_method IN ('cash', 'customer_credit', 'supplier_credit')),
  total_piasters INTEGER NOT NULL CHECK (total_piasters >= 0),
  ${AUDIT_COLUMNS}
);

CREATE TABLE return_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  return_id INTEGER NOT NULL REFERENCES return_headers(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  batch_id INTEGER NOT NULL REFERENCES batches(id),
  quantity_minor INTEGER NOT NULL CHECK (quantity_minor > 0),
  unit_price_piasters INTEGER NOT NULL CHECK (unit_price_piasters >= 0),
  unit_cost_piasters INTEGER NOT NULL CHECK (unit_cost_piasters >= 0),
  line_discount_piasters INTEGER NOT NULL DEFAULT 0 CHECK (line_discount_piasters >= 0),
  condition TEXT NOT NULL DEFAULT 'saleable'
    CHECK (condition IN ('saleable', 'damaged', 'expired')),
  tracked_package_id INTEGER REFERENCES tracked_packages(id)
);
CREATE INDEX idx_return_lines_return ON return_lines(return_id);

CREATE TABLE stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id),
  batch_id INTEGER NOT NULL REFERENCES batches(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'opening', 'purchase', 'sale', 'sale_return', 'purchase_return',
    'damage', 'expiry', 'stocktaking', 'adjustment'
  )),
  quantity_delta INTEGER NOT NULL CHECK (quantity_delta != 0),
  document_type TEXT NOT NULL,
  document_id INTEGER,
  note TEXT NOT NULL DEFAULT '',
  ${AUDIT_COLUMNS}
);
CREATE INDEX idx_stock_movements_item_batch ON stock_movements(item_id, batch_id, id);
CREATE INDEX idx_stock_movements_doc ON stock_movements(document_type, document_id);

CREATE TABLE customer_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  entry_type TEXT NOT NULL
    CHECK (entry_type IN ('sale_credit', 'payment', 'sale_return', 'adjustment')),
  amount_piasters INTEGER NOT NULL CHECK (amount_piasters != 0),
  document_type TEXT NOT NULL,
  document_id INTEGER,
  note TEXT NOT NULL DEFAULT '',
  ${AUDIT_COLUMNS}
);
CREATE INDEX idx_customer_ledger_customer ON customer_ledger(customer_id, id);

CREATE TABLE supplier_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  entry_type TEXT NOT NULL
    CHECK (entry_type IN ('purchase_credit', 'payment', 'purchase_return', 'adjustment')),
  amount_piasters INTEGER NOT NULL CHECK (amount_piasters != 0),
  document_type TEXT NOT NULL,
  document_id INTEGER,
  note TEXT NOT NULL DEFAULT '',
  ${AUDIT_COLUMNS}
);
CREATE INDEX idx_supplier_ledger_supplier ON supplier_ledger(supplier_id, id);

CREATE TABLE treasury_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'opening', 'sale_cash', 'collection', 'deposit', 'refund_cash',
    'expense', 'supplier_payment', 'withdrawal'
  )),
  amount_piasters INTEGER NOT NULL CHECK (amount_piasters != 0),
  reference_type TEXT NOT NULL DEFAULT '',
  reference_id INTEGER,
  note TEXT NOT NULL DEFAULT '',
  ${AUDIT_COLUMNS}
);
CREATE INDEX idx_treasury_shift ON treasury_movements(shift_id, id);

CREATE TABLE stocktaking_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('full', 'shelf', 'category')),
  scope_value TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
  notes TEXT NOT NULL DEFAULT '',
  approved_by_user_id INTEGER REFERENCES users(id),
  approved_at TEXT,
  ${AUDIT_COLUMNS}
);

CREATE TABLE stocktaking_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES stocktaking_sessions(id),
  item_id INTEGER NOT NULL REFERENCES items(id),
  batch_id INTEGER REFERENCES batches(id),
  counted_minor INTEGER NOT NULL CHECK (counted_minor >= 0),
  expected_minor INTEGER NOT NULL CHECK (expected_minor >= 0),
  difference_minor INTEGER NOT NULL GENERATED ALWAYS AS (counted_minor - expected_minor) STORED,
  UNIQUE (session_id, item_id, batch_id)
);

CREATE TABLE stock_adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id),
  batch_id INTEGER NOT NULL REFERENCES batches(id),
  reason TEXT NOT NULL
    CHECK (reason IN ('damaged', 'expired', 'shortage', 'surplus', 'entry_error')),
  quantity_delta INTEGER NOT NULL CHECK (quantity_delta != 0),
  note TEXT NOT NULL DEFAULT '',
  ${AUDIT_COLUMNS}
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  shift_id INTEGER REFERENCES shifts(id),
  device_name TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_audit_log_created ON audit_log(created_at, id);

-- ============================================================
-- الأرصدة المحسوبة (لا تُخزن أبداً كأعمدة)
-- ============================================================

CREATE VIEW v_item_stock AS
SELECT i.id AS item_id,
       i.name_ar,
       COALESCE(SUM(sm.quantity_delta), 0) AS stock_minor,
       i.reorder_level_minor
FROM items AS i
LEFT JOIN stock_movements AS sm ON sm.item_id = i.id
GROUP BY i.id;

CREATE VIEW v_batch_stock AS
SELECT b.id AS batch_id,
       b.item_id,
       b.batch_number,
       b.expiry_date,
       COALESCE(SUM(sm.quantity_delta), 0) AS stock_minor
FROM batches AS b
LEFT JOIN stock_movements AS sm ON sm.batch_id = b.id
GROUP BY b.id;

CREATE VIEW v_customer_balance AS
SELECT c.id AS customer_id,
       c.name,
       c.opening_balance_piasters + COALESCE(SUM(cl.amount_piasters), 0) AS balance_piasters
FROM customers AS c
LEFT JOIN customer_ledger AS cl ON cl.customer_id = c.id
GROUP BY c.id;

CREATE VIEW v_supplier_balance AS
SELECT s.id AS supplier_id,
       s.name,
       s.opening_balance_piasters + COALESCE(SUM(sl.amount_piasters), 0) AS balance_piasters
FROM suppliers AS s
LEFT JOIN supplier_ledger AS sl ON sl.supplier_id = s.id
GROUP BY s.id;

CREATE VIEW v_treasury_balance AS
SELECT COALESCE(SUM(amount_piasters), 0) AS balance_piasters
FROM treasury_movements;

-- ============================================================
-- حماية المستندات المحفوظة من التعديل والحذف (README قسم 3)
-- ============================================================

CREATE TRIGGER trg_sale_invoices_no_delete
BEFORE DELETE ON sale_invoices
BEGIN
  SELECT RAISE(ABORT, 'فاتورة البيع المحفوظة لا تُحذف');
END;

CREATE TRIGGER trg_sale_invoices_guard_update
BEFORE UPDATE ON sale_invoices
WHEN NOT (
  OLD.status = 'posted' AND NEW.status = 'voided'
  AND NEW.invoice_number = OLD.invoice_number
  AND NEW.customer_id IS OLD.customer_id
  AND NEW.cashier_user_id = OLD.cashier_user_id
  AND NEW.shift_id = OLD.shift_id
  AND NEW.subtotal_piasters = OLD.subtotal_piasters
  AND NEW.discount_piasters = OLD.discount_piasters
  AND NEW.net_piasters = OLD.net_piasters
  AND NEW.payment_method = OLD.payment_method
  AND NEW.paid_piasters = OLD.paid_piasters
  AND NEW.created_at = OLD.created_at
  AND NEW.created_by_user_id IS OLD.created_by_user_id
  AND NEW.device_name = OLD.device_name
)
BEGIN
  SELECT RAISE(ABORT, 'فاتورة البيع المحفوظة لا تُعدّل إلا بإلغاء مسجل');
END;

CREATE TRIGGER trg_sale_lines_no_update
BEFORE UPDATE ON sale_invoice_lines
BEGIN
  SELECT RAISE(ABORT, 'سطور فاتورة البيع المحفوظة لا تُعدّل');
END;

CREATE TRIGGER trg_sale_lines_no_delete
BEFORE DELETE ON sale_invoice_lines
BEGIN
  SELECT RAISE(ABORT, 'سطور فاتورة البيع المحفوظة لا تُحذف');
END;

CREATE TRIGGER trg_purchase_invoices_guard_update
BEFORE UPDATE ON purchase_invoices
WHEN NOT (
  (OLD.status = 'draft' AND NEW.status IN ('draft', 'posted'))
  OR (OLD.status = 'posted' AND NEW.status = 'voided')
)
BEGIN
  SELECT RAISE(ABORT, 'فاتورة الشراء المعتمدة لا تُعدّل إلا بإلغاء مسجل');
END;

CREATE TRIGGER trg_purchase_invoices_no_delete
BEFORE DELETE ON purchase_invoices
WHEN OLD.status != 'draft'
BEGIN
  SELECT RAISE(ABORT, 'فاتورة الشراء المعتمدة لا تُحذف');
END;

CREATE TRIGGER trg_purchase_lines_guard_update
BEFORE UPDATE ON purchase_invoice_lines
WHEN (SELECT status FROM purchase_invoices WHERE id = OLD.invoice_id) != 'draft'
BEGIN
  SELECT RAISE(ABORT, 'سطور فاتورة شراء معتمدة لا تُعدّل');
END;

CREATE TRIGGER trg_purchase_lines_guard_delete
BEFORE DELETE ON purchase_invoice_lines
WHEN (SELECT status FROM purchase_invoices WHERE id = OLD.invoice_id) != 'draft'
BEGIN
  SELECT RAISE(ABORT, 'سطور فاتورة شراء معتمدة لا تُحذف');
END;

CREATE TRIGGER trg_stock_movements_no_update
BEFORE UPDATE ON stock_movements
BEGIN
  SELECT RAISE(ABORT, 'حركات المخزون سجل غير قابل للتعديل');
END;

CREATE TRIGGER trg_stock_movements_no_delete
BEFORE DELETE ON stock_movements
BEGIN
  SELECT RAISE(ABORT, 'حركات المخزون سجل غير قابل للحذف');
END;

CREATE TRIGGER trg_customer_ledger_no_update
BEFORE UPDATE ON customer_ledger
BEGIN
  SELECT RAISE(ABORT, 'حركات العملاء سجل غير قابل للتعديل');
END;

CREATE TRIGGER trg_customer_ledger_no_delete
BEFORE DELETE ON customer_ledger
BEGIN
  SELECT RAISE(ABORT, 'حركات العملاء سجل غير قابل للحذف');
END;

CREATE TRIGGER trg_supplier_ledger_no_update
BEFORE UPDATE ON supplier_ledger
BEGIN
  SELECT RAISE(ABORT, 'حركات الموردين سجل غير قابل للتعديل');
END;

CREATE TRIGGER trg_supplier_ledger_no_delete
BEFORE DELETE ON supplier_ledger
BEGIN
  SELECT RAISE(ABORT, 'حركات الموردين سجل غير قابل للحذف');
END;

CREATE TRIGGER trg_treasury_movements_no_update
BEFORE UPDATE ON treasury_movements
BEGIN
  SELECT RAISE(ABORT, 'حركات الخزنة سجل غير قابل للتعديل');
END;

CREATE TRIGGER trg_treasury_movements_no_delete
BEFORE DELETE ON treasury_movements
BEGIN
  SELECT RAISE(ABORT, 'حركات الخزنة سجل غير قابل للحذف');
END;

CREATE TRIGGER trg_audit_log_no_update
BEFORE UPDATE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'سجل المراجعة غير قابل للتعديل');
END;

CREATE TRIGGER trg_audit_log_no_delete
BEFORE DELETE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'سجل المراجعة غير قابل للحذف');
END;
`;

export const initialMigration: Migration = {
  version: 1,
  name: '001_initial_schema',
  up: (db) => {
    db.exec(SCHEMA_SQL);
  },
};
