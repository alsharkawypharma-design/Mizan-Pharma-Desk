import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { closeDatabase, getDatabase, initDatabase } from '../main/database';
import {
  addTreasuryMovement,
  closeBusinessDay,
  closeShift,
  getShiftWorkspaceData,
  openShift,
} from '../main/database/shifts';
import type { AuthUser } from '../shared/permissions';

function tempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mizan-shifts-'));
  return { dir, dbPath: path.join(dir, 'mizan.sqlite'), backupDir: path.join(dir, 'backups') };
}

const manager: AuthUser = { id: 1, fullName: 'Manager', username: 'admin', role: 'manager', maxDiscountPiasters: 0 };
const cashier: AuthUser = { id: 2, fullName: 'Cashier', username: 'user1', role: 'cashier', maxDiscountPiasters: 5000 };

describe('shifts DB (task 8)', () => {
  const ctx: { dir?: string } = {};
  afterEach(() => {
    closeDatabase();
    if (ctx.dir) fs.rmSync(ctx.dir, { recursive: true, force: true });
  });

  it('expected balance matches manual calculation and actual/difference are stored on handover', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();

    const opened = openShift(db, cashier, { openingBalancePiasters: 50000 }, 'test-device');
    expect(opened.ok).toBe(true);
    expect(typeof opened.shiftId).toBe('number');

    expect(addTreasuryMovement(db, cashier, { movementType: 'deposit', amountPiasters: 10000, note: 'إيداع' }, 'test-device').ok).toBe(true);
    expect(addTreasuryMovement(db, cashier, { movementType: 'expense', amountPiasters: 2550, note: 'مصروف' }, 'test-device').ok).toBe(true);
    expect(addTreasuryMovement(db, cashier, { movementType: 'withdrawal', amountPiasters: 5000 }, 'test-device').ok).toBe(true);

    let data = getShiftWorkspaceData(db);
    expect(data.currentShift?.openingBalancePiasters).toBe(50000);
    expect(data.expectedBalancePiasters).toBe(52450); // 500 + 100 - 25.50 - 50 = 524.50
    expect(data.openBusinessDay).not.toBeNull();
    expect(data.canCloseDay).toBe(false);

    // منع فتح شيفت ثانٍ أثناء وجود شيفت مفتوح
    const second = openShift(db, manager, { openingBalancePiasters: 1000 });
    expect(second.ok).toBe(false);
    expect(second.error).toContain('شيفت مفتوح');

    // منع تقفيل اليوم وفيه شيفت مفتوح
    const earlyClose = closeBusinessDay(db, cashier);
    expect(earlyClose.ok).toBe(false);
    expect(earlyClose.error).toContain('شيفت مفتوح');

    // الفرق = الفعلي - المتوقع
    const closed = closeShift(db, cashier, { actualBalancePiasters: 52000 }, 'test-device');
    expect(closed.ok).toBe(true);
    data = getShiftWorkspaceData(db);
    expect(data.currentShift).toBeNull();
    expect(data.todayShifts[0].expectedBalancePiasters).toBe(52450);
    expect(data.todayShifts[0].actualBalancePiasters).toBe(52000);
    expect(data.todayShifts[0].differencePiasters).toBe(-450);
    expect(data.canCloseDay).toBe(true);

    // الكاشير يملك صلاحية تقفيل اليوم (حسب اختيار المستخدم)
    const dayClose = closeBusinessDay(db, cashier, 'test-device');
    expect(dayClose.ok).toBe(true);
    expect(dayClose.summary).toEqual({
      businessDate: expect.any(String),
      totalShifts: 1,
      totalExpectedPiasters: 52450,
      totalActualPiasters: 52000,
      totalDifferencePiasters: -450,
    });
  });

  it('aggregates multiple shifts in one business day (even across midnight)', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();

    expect(openShift(db, cashier, { openingBalancePiasters: 10000 }).ok).toBe(true);
    expect(addTreasuryMovement(db, cashier, { movementType: 'expense', amountPiasters: 2000 }).ok).toBe(true);
    // 100 - 20 = 80
    expect(closeShift(db, cashier, { actualBalancePiasters: 8000 }).ok).toBe(true);

    expect(openShift(db, manager, { openingBalancePiasters: 8000 }).ok).toBe(true);
    expect(addTreasuryMovement(db, manager, { movementType: 'deposit', amountPiasters: 1500 }).ok).toBe(true);
    // 80 + 15 = 95
    expect(closeShift(db, manager, { actualBalancePiasters: 9500 }).ok).toBe(true);

    const data = getShiftWorkspaceData(db);
    expect(data.todayShifts).toHaveLength(2);
    expect(data.canCloseDay).toBe(true);

    const result = closeBusinessDay(db, manager);
    expect(result.ok).toBe(true);
    expect(result.summary?.totalShifts).toBe(2);
    expect(result.summary?.totalExpectedPiasters).toBe(17500);
    expect(result.summary?.totalActualPiasters).toBe(17500);
    expect(result.summary?.totalDifferencePiasters).toBe(0);
  });

  it('rejects movements and closing when no shift is open', () => {
    const { dir, dbPath, backupDir } = tempDbPath();
    ctx.dir = dir;
    initDatabase({ dbPath, backupDir });
    const db = getDatabase();

    expect(addTreasuryMovement(db, cashier, { movementType: 'expense', amountPiasters: 100 }).ok).toBe(false);
    expect(closeShift(db, cashier, { actualBalancePiasters: 0 }).ok).toBe(false);
    expect(closeBusinessDay(db, cashier).ok).toBe(false);
    expect(openShift(db, cashier, { openingBalancePiasters: -1 }).ok).toBe(false);
    expect(addTreasuryMovement(db, cashier, { movementType: 'withdrawal', amountPiasters: 0 }).ok).toBe(false);
  });
});
