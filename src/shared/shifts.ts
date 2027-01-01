export type ShiftStatus = 'open' | 'closed';

export type TreasuryMovementType =
  | 'opening'
  | 'sale_cash'
  | 'collection'
  | 'deposit'
  | 'refund_cash'
  | 'expense'
  | 'supplier_payment'
  | 'withdrawal';

export const TREASURY_LABEL_AR: Record<TreasuryMovementType, string> = {
  opening: 'رصيد بداية الشيفت',
  sale_cash: 'مبيعات نقدية',
  collection: 'تحصيل',
  deposit: 'إيداع',
  refund_cash: 'مرتجع نقدي',
  expense: 'مصروف',
  supplier_payment: 'دفعة مورد من الدرج',
  withdrawal: 'سحب',
};

export const MANUAL_TREASURY_TYPES: TreasuryMovementType[] = ['expense', 'deposit', 'withdrawal'];

export interface ShiftRow {
  id: number;
  userId: number;
  userName: string;
  openingBalancePiasters: number;
  expectedBalancePiasters: number | null;
  actualBalancePiasters: number | null;
  differencePiasters: number | null;
  status: ShiftStatus;
  openedAt: string;
  closedAt: string | null;
}

export interface TreasuryMovementRow {
  id: number;
  movementType: TreasuryMovementType;
  amountPiasters: number;
  note: string;
  createdAt: string;
  createdBy: string;
}

export interface BusinessDayRow {
  id: number;
  businessDate: string;
  startedAt: string;
  closedAt: string | null;
  totalShifts: number;
  notes: string;
}

export interface ShiftWorkspaceData {
  currentShift: ShiftRow | null;
  openBusinessDay: BusinessDayRow | null;
  movements: TreasuryMovementRow[];
  todayShifts: ShiftRow[];
  canCloseDay: boolean;
  expectedBalancePiasters: number | null;
}

export interface OpenShiftInput {
  openingBalancePiasters: number;
}

export interface AddTreasuryInput {
  movementType: 'expense' | 'deposit' | 'withdrawal';
  amountPiasters: number;
  note?: string;
}

export interface CloseShiftInput {
  actualBalancePiasters: number;
}

export interface CloseDayResult {
  ok: boolean;
  error?: string;
  summary?: {
    businessDate: string;
    totalShifts: number;
    totalExpectedPiasters: number;
    totalActualPiasters: number;
    totalDifferencePiasters: number;
  };
}

export interface ShiftActionResult {
  ok: boolean;
  error?: string;
  shiftId?: number;
  movementId?: number;
}

export function treasurySignedAmount(type: TreasuryMovementType, absPiasters: number): number {
  const abs = Math.abs(Math.trunc(absPiasters));
  switch (type) {
    case 'opening':
    case 'sale_cash':
    case 'collection':
    case 'deposit':
      return abs;
    case 'refund_cash':
    case 'expense':
    case 'supplier_payment':
    case 'withdrawal':
      return -abs;
  }
}

export function isCashIn(type: TreasuryMovementType): boolean {
  return treasurySignedAmount(type, 1) > 0;
}

export function computeExpectedBalance(movements: Array<{ amountPiasters: number }>): number {
  let sum = 0;
  for (const m of movements) sum += Math.trunc(m.amountPiasters);
  return sum;
}
