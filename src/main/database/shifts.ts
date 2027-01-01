import os from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import { hasPermission, type AuthUser } from '../../shared/permissions';
import {
  computeExpectedBalance,
  treasurySignedAmount,
  type AddTreasuryInput,
  type BusinessDayRow,
  type CloseDayResult,
  type CloseShiftInput,
  type OpenShiftInput,
  type ShiftActionResult,
  type ShiftRow,
  type ShiftWorkspaceData,
  type TreasuryMovementRow,
  type TreasuryMovementType,
} from '../../shared/shifts';

function err(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

function getOpenShift(db: DatabaseSync): ShiftRow | null {
  const row = db.prepare(`
    SELECT s.id, s.user_id, u.full_name AS user_name, s.opening_balance_piasters,
           s.expected_balance_piasters, s.actual_balance_piasters, s.difference_piasters,
           s.status, s.opened_at, s.closed_at
    FROM shifts s
    JOIN users u ON u.id = s.user_id
    WHERE s.status = 'open'
    ORDER BY s.id DESC
    LIMIT 1
  `).get() as Record<string, unknown> | undefined;
  return row ? mapShift(row) : null;
}

function mapShift(row: Record<string, unknown>): ShiftRow {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    userName: String(row.user_name ?? ''),
    openingBalancePiasters: Number(row.opening_balance_piasters ?? 0),
    expectedBalancePiasters: row.expected_balance_piasters == null ? null : Number(row.expected_balance_piasters),
    actualBalancePiasters: row.actual_balance_piasters == null ? null : Number(row.actual_balance_piasters),
    differencePiasters: row.difference_piasters == null ? null : Number(row.difference_piasters),
    status: row.status === 'closed' ? 'closed' : 'open',
    openedAt: String(row.opened_at ?? ''),
    closedAt: row.closed_at == null ? null : String(row.closed_at),
  };
}

function mapBusinessDay(row: Record<string, unknown>): BusinessDayRow {
  return {
    id: Number(row.id),
    businessDate: String(row.business_date ?? ''),
    startedAt: String(row.started_at ?? ''),
    closedAt: row.closed_at == null ? null : String(row.closed_at),
    totalShifts: Number(row.total_shifts ?? 0),
    notes: String(row.notes ?? ''),
  };
}

function getOpenBusinessDay(db: DatabaseSync): BusinessDayRow | null {
  const row = db.prepare(`
    SELECT id, business_date, started_at, closed_at, total_shifts, notes
    FROM business_days
    WHERE closed_at IS NULL
    ORDER BY id DESC
    LIMIT 1
  `).get() as Record<string, unknown> | undefined;
  return row ? mapBusinessDay(row) : null;
}

function getActiveShiftId(db: DatabaseSync): number | null {
  const row = db.prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`).get() as
    | { id: number }
    | undefined;
  return row?.id ?? null;
}

function audit(
  db: DatabaseSync,
  user: AuthUser,
  action: string,
  entityType: string,
  entityId: number | null,
  before: unknown,
  after: unknown,
  deviceName: string,
): void {
  db.prepare(`
    INSERT INTO audit_log (user_id, action, entity_type, entity_id, before_json, after_json, shift_id, device_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    user.id,
    action,
    entityType,
    entityId,
    before ? JSON.stringify(before) : null,
    after ? JSON.stringify(after) : null,
    getActiveShiftId(db),
    deviceName,
  );
}

function localBusinessDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function listMovementsForShift(db: DatabaseSync, shiftId: number): TreasuryMovementRow[] {
  const rows = db.prepare(`
    SELECT t.id, t.movement_type, t.amount_piasters, t.note, t.created_at, COALESCE(u.full_name, '') AS created_by
    FROM treasury_movements t
    LEFT JOIN users u ON u.id = t.created_by_user_id
    WHERE t.shift_id = ?
    ORDER BY t.id DESC
  `).all(shiftId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    movementType: String(r.movement_type) as TreasuryMovementType,
    amountPiasters: Number(r.amount_piasters ?? 0),
    note: String(r.note ?? ''),
    createdAt: String(r.created_at ?? ''),
    createdBy: String(r.created_by ?? ''),
  }));
}

function listShiftsForDay(db: DatabaseSync, day: BusinessDayRow): ShiftRow[] {
  const rows = db.prepare(`
    SELECT s.id, s.user_id, u.full_name AS user_name, s.opening_balance_piasters,
           s.expected_balance_piasters, s.actual_balance_piasters, s.difference_piasters,
           s.status, s.opened_at, s.closed_at
    FROM shifts s
    JOIN users u ON u.id = s.user_id
    WHERE s.opened_at >= ?
      AND (? IS NULL OR s.opened_at <= ?)
    ORDER BY s.id DESC
  `).all(day.startedAt, day.closedAt, day.closedAt) as Array<Record<string, unknown>>;
  return rows.map(mapShift);
}

/** تُستخدم في نقطة البيع: ممنوع البيع من غير شيفت مفتوح (README 5.8) */
export function getOpenShiftId(db: DatabaseSync): number | null {
  const row = db.prepare(`SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1`).get() as
    | { id: number }
    | undefined;
  return row?.id ?? null;
}

export function hasOpenShift(db: DatabaseSync): boolean {
  return getOpenShiftId(db) !== null;
}

export function getShiftWorkspaceData(db: DatabaseSync): ShiftWorkspaceData {
  const currentShift = getOpenShift(db);
  const openBusinessDay = getOpenBusinessDay(db);
  const day = openBusinessDay ?? db.prepare(`
    SELECT id, business_date, started_at, closed_at, total_shifts, notes
    FROM business_days ORDER BY id DESC LIMIT 1
  `).get() as Record<string, unknown> | undefined;
  const mappedDay = day ? mapBusinessDay(day as Record<string, unknown>) : null;
  const movements = currentShift ? listMovementsForShift(db, currentShift.id) : [];
  const expectedBalancePiasters = currentShift ? computeExpectedBalance(movements) : null;
  const todayShifts = openBusinessDay ? listShiftsForDay(db, openBusinessDay) : (mappedDay ? listShiftsForDay(db, mappedDay) : []);
  const canCloseDay = !!openBusinessDay && !currentShift && todayShifts.every((s) => s.status === 'closed');
  return { currentShift, openBusinessDay, movements, todayShifts, canCloseDay, expectedBalancePiasters };
}

export function ensureOpenBusinessDay(db: DatabaseSync, user: AuthUser, deviceName = os.hostname()): BusinessDayRow | { error: string } {
  const existing = getOpenBusinessDay(db);
  if (existing) return existing;
  // يوم العمل يُفتح بـ «حضور أول شيفت» ويُقفل بـ «تقفيل اليوم»، بدون ربط بساعة معيّنة.
  // لو أُقفل يوم سابق في نفس اليوم الميلادي (مثلاً 2 صباحاً) ثم فُتح يوم عمل جديد،
  // نضيف لاحقة جلسة حتى لا نتجاوز قيد UNIQUE ولا نعدّل سجل اليوم المقفول.
  const baseDate = localBusinessDate();
  let date = baseDate;
  let suffix = 2;
  const exists = db.prepare(`SELECT 1 FROM business_days WHERE business_date = ?`);
  while (exists.get(date)) {
    date = `${baseDate}#${suffix}`;
    suffix += 1;
  }
  const info = db.prepare(`
    INSERT INTO business_days (business_date, notes)
    VALUES (?, '')
  `).run(date);
  const id = Number(info.lastInsertRowid);
  audit(db, user, 'business_day.open', 'business_day', id, null, { businessDate: date }, deviceName);
  const row = db.prepare(`SELECT id, business_date, started_at, closed_at, total_shifts, notes FROM business_days WHERE id = ?`).get(id) as Record<string, unknown>;
  return mapBusinessDay(row);
}

export function openShift(
  db: DatabaseSync,
  user: AuthUser,
  input: OpenShiftInput,
  deviceName = os.hostname(),
): ShiftActionResult {
  if (!hasPermission(user.role, 'shift')) return err('لا تملك صلاحية تنفيذ هذه العملية');
  const opening = Math.trunc(Number(input.openingBalancePiasters));
  if (!Number.isInteger(opening) || opening < 0) return err('رصيد بداية الشيفت غير صحيح');

  const tx = db.prepare('BEGIN IMMEDIATE');
  const commit = db.prepare('COMMIT');
  const rollback = db.prepare('ROLLBACK');
  tx.run();
  try {
    const existing = getOpenShift(db);
    if (existing) {
      rollback.run();
      return err('يوجد شيفت مفتوح بالفعل. سلّم الشيفت الحالي أولاً.');
    }
    const day = ensureOpenBusinessDay(db, user, deviceName);
    if ('error' in day) {
      rollback.run();
      return err(day.error);
    }

    const info = db.prepare(`
      INSERT INTO shifts (user_id, opening_balance_piasters, status, device_name)
      VALUES (?, ?, 'open', ?)
    `).run(user.id, opening, deviceName);
    const shiftId = Number(info.lastInsertRowid);

    // رصيد البداية يُسجَّل كحركة خزنة افتتاحية (موجب) حتى يكون المتوقع = مجموع الحركات.
    db.prepare(`
      INSERT INTO treasury_movements (movement_type, amount_piasters, reference_type, reference_id, note, created_by_user_id, shift_id, device_name)
      VALUES ('opening', ?, 'shift', ?, 'رصيد بداية الشيفت', ?, ?, ?)
    `).run(opening, shiftId, user.id, shiftId, deviceName);

    audit(db, user, 'shift.open', 'shift', shiftId, null, { openingBalancePiasters: opening, businessDate: day.businessDate }, deviceName);
    commit.run();
    return { ok: true, shiftId };
  } catch (e) {
    try { rollback.run(); } catch { /* ignore */ }
    return err(e instanceof Error ? e.message : 'تعذر فتح الشيفت');
  }
}

export function addTreasuryMovement(
  db: DatabaseSync,
  user: AuthUser,
  input: AddTreasuryInput,
  deviceName = os.hostname(),
): ShiftActionResult {
  if (!hasPermission(user.role, 'shift')) return err('لا تملك صلاحية تنفيذ هذه العملية');
  const type = input.movementType;
  if (type !== 'expense' && type !== 'deposit' && type !== 'withdrawal') {
    return err('نوع الحركة غير مدعوم');
  }
  const amount = Math.trunc(Number(input.amountPiasters));
  if (!Number.isInteger(amount) || amount <= 0) return err('المبلغ يجب أن يكون أكبر من صفر');
  const note = (input.note ?? '').trim().slice(0, 300);

  const tx = db.prepare('BEGIN IMMEDIATE');
  const commit = db.prepare('COMMIT');
  const rollback = db.prepare('ROLLBACK');
  tx.run();
  try {
    const shift = getOpenShift(db);
    if (!shift) {
      rollback.run();
      return err('لا يوجد شيفت مفتوح. افتح شيفت أولاً.');
    }
    const signed = treasurySignedAmount(type, amount);
    const info = db.prepare(`
      INSERT INTO treasury_movements (movement_type, amount_piasters, reference_type, reference_id, note, created_by_user_id, shift_id, device_name)
      VALUES (?, ?, 'manual', NULL, ?, ?, ?, ?)
    `).run(type, signed, note, user.id, shift.id, deviceName);
    const movementId = Number(info.lastInsertRowid);
    audit(db, user, 'treasury.add', 'treasury_movement', movementId, null, { type, amountPiasters: signed, shiftId: shift.id, note }, deviceName);
    commit.run();
    return { ok: true, movementId };
  } catch (e) {
    try { rollback.run(); } catch { /* ignore */ }
    return err(e instanceof Error ? e.message : 'تعذر حفظ الحركة');
  }
}

export function closeShift(
  db: DatabaseSync,
  user: AuthUser,
  input: CloseShiftInput,
  deviceName = os.hostname(),
): ShiftActionResult {
  if (!hasPermission(user.role, 'shift')) return err('لا تملك صلاحية تنفيذ هذه العملية');
  const actual = Math.trunc(Number(input.actualBalancePiasters));
  if (!Number.isInteger(actual) || actual < 0) return err('المبلغ الفعلي غير صحيح');

  const tx = db.prepare('BEGIN IMMEDIATE');
  const commit = db.prepare('COMMIT');
  const rollback = db.prepare('ROLLBACK');
  tx.run();
  try {
    const shift = getOpenShift(db);
    if (!shift) {
      rollback.run();
      return err('لا يوجد شيفت مفتوح');
    }
    const rows = db.prepare(`SELECT amount_piasters FROM treasury_movements WHERE shift_id = ?`).all(shift.id) as Array<{ amount_piasters: number }>;
    const expected = computeExpectedBalance(rows.map((r) => ({ amountPiasters: Number(r.amount_piasters) })));
    const diff = actual - expected;
    db.prepare(`
      UPDATE shifts
      SET expected_balance_piasters = ?, actual_balance_piasters = ?, difference_piasters = ?, status = 'closed', closed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ? AND status = 'open'
    `).run(expected, actual, diff, shift.id);
    audit(db, user, 'shift.close', 'shift', shift.id, { status: 'open' }, { status: 'closed', expectedBalancePiasters: expected, actualBalancePiasters: actual, differencePiasters: diff }, deviceName);
    commit.run();
    return { ok: true, shiftId: shift.id };
  } catch (e) {
    try { rollback.run(); } catch { /* ignore */ }
    return err(e instanceof Error ? e.message : 'تعذر تسليم الشيفت');
  }
}

export function closeBusinessDay(
  db: DatabaseSync,
  user: AuthUser,
  deviceName = os.hostname(),
): CloseDayResult {
  if (!hasPermission(user.role, 'shift')) return { ok: false, error: 'لا تملك صلاحية تنفيذ هذه العملية' };

  const tx = db.prepare('BEGIN IMMEDIATE');
  const commit = db.prepare('COMMIT');
  const rollback = db.prepare('ROLLBACK');
  tx.run();
  try {
    const day = getOpenBusinessDay(db);
    if (!day) {
      rollback.run();
      return { ok: false, error: 'لا يوجد يوم عمل مفتوح' };
    }
    const openShift = getOpenShift(db);
    if (openShift) {
      rollback.run();
      return { ok: false, error: 'لا يمكن تقفيل اليوم وفيه شيفت مفتوح. سلّم الشيفت أولاً.' };
    }
    const shifts = listShiftsForDay(db, day);
    const closed = shifts.filter((s) => s.status === 'closed');
    // only count closed shifts that belong to this day window
    const totalExpectedPiasters = closed.reduce((a, s) => a + (s.expectedBalancePiasters ?? 0), 0);
    const totalActualPiasters = closed.reduce((a, s) => a + (s.actualBalancePiasters ?? 0), 0);
    const totalDifferencePiasters = totalActualPiasters - totalExpectedPiasters;

    db.prepare(`
      UPDATE business_days
      SET closed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), total_shifts = ?
      WHERE id = ? AND closed_at IS NULL
    `).run(closed.length, day.id);

    audit(db, user, 'business_day.close', 'business_day', day.id, { closedAt: null }, {
      closedAt: 'now',
      totalShifts: closed.length,
      totalExpectedPiasters,
      totalActualPiasters,
      totalDifferencePiasters,
    }, deviceName);
    commit.run();
    return {
      ok: true,
      summary: {
        businessDate: day.businessDate,
        totalShifts: closed.length,
        totalExpectedPiasters,
        totalActualPiasters,
        totalDifferencePiasters,
      },
    };
  } catch (e) {
    try { rollback.run(); } catch { /* ignore */ }
    return { ok: false, error: e instanceof Error ? e.message : 'تعذر تقفيل اليوم' };
  }
}
