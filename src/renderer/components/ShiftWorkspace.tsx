import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, CalendarCheck2, Clock3, RefreshCw, Save, X } from 'lucide-react';
import { TREASURY_LABEL_AR, type AddTreasuryInput } from '../../shared/shifts';
import { formatPiasters, piastersFromInput } from '../../shared/units';

interface Props {
  initialTab?: 'open' | 'handover' | 'day-close';
  onClose: () => void;
}

type Tab = 'open' | 'handover' | 'day-close';

const TYPE_LABEL: Record<AddTreasuryInput['movementType'], string> = {
  expense: 'مصروف',
  deposit: 'إيداع',
  withdrawal: 'سحب',
};

function formatBusinessDate(value: string): string {
  const [date, session] = value.split('#');
  return session ? `${date} (جلسة ${session})` : date;
}

export function ShiftWorkspace({ initialTab = 'open', onClose }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [data, setData] = useState<Awaited<ReturnType<NonNullable<Window['mizanShifts']>['workspace']>> | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const [openingInput, setOpeningInput] = useState('0');
  const [movementType, setMovementType] = useState<AddTreasuryInput['movementType']>('expense');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementNote, setMovementNote] = useState('');
  const [actualInput, setActualInput] = useState('');
  const [revealedExpected, setRevealedExpected] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!window.mizanShifts) return;
    try {
      const next = await window.mizanShifts.workspace();
      setData(next);
      setTab((current) => {
        if (current === 'open' && next.currentShift) return 'handover';
        if (current === 'handover' && !next.currentShift) return 'open';
        return current;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل بيانات الشيفت');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setRevealedExpected(null);
  }, [data?.currentShift?.id]);

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>, success: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await fn();
      if (!result.ok) {
        setError(result.error ?? 'تعذر تنفيذ العملية');
        return;
      }
      setMessage(success);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تنفيذ العملية');
    } finally {
      setBusy(false);
    }
  };

  const handleOpen = () => {
    const opening = piastersFromInput(openingInput);
    if (opening === null) {
      setError('أدخل رصيد بداية صحيح (مثال: 500 أو 500.50)');
      return;
    }
    void run(() => window.mizanShifts!.open({ openingBalancePiasters: opening }), 'تم فتح الشيفت');
  };

  const handleAddMovement = () => {
    const amount = piastersFromInput(movementAmount);
    if (amount === null || amount <= 0) {
      setError('أدخل مبلغاً صحيحاً أكبر من صفر');
      return;
    }
    void run(
      () => window.mizanShifts!.addTreasury({ movementType, amountPiasters: amount, note: movementNote }),
      'تم حفظ حركة الخزنة',
    ).then(() => {
      setMovementAmount('');
      setMovementNote('');
    });
  };

  const handleCloseShift = () => {
    const actual = piastersFromInput(actualInput);
    if (actual === null) {
      setError('أدخل الرصيد الفعلي قبل عرض المتوقع');
      return;
    }
    if (revealedExpected === null || data?.expectedBalancePiasters !== revealedExpected) {
      setRevealedExpected(data?.expectedBalancePiasters ?? 0);
      setError('');
      return;
    }
    void run(() => window.mizanShifts!.close({ actualBalancePiasters: actual }), 'تم تسليم الشيفت');
  };

  const handleCloseDay = () => {
    void run(() => window.mizanShifts!.closeDay(), 'تم تقفيل يوم العمل');
  };

  const currentShift = data?.currentShift ?? null;
  const movements = data?.movements ?? [];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="الشيفت والخزنة"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <Clock3 className="h-5 w-5 text-amber-600" />
            <h2 className="text-base font-extrabold">الشيفت والخزنة</h2>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="تحديث"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="إغلاق"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex gap-1 border-b border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-700 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => setTab('open')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold ${tab === 'open' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'}`}
          >
            حضور وفتح شيفت
          </button>
          <button
            type="button"
            onClick={() => setTab('handover')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold ${tab === 'handover' ? 'bg-sky-600 text-white' : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'}`}
          >
            تسليم الشيفت والخزنة
          </button>
          <button
            type="button"
            onClick={() => setTab('day-close')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold ${tab === 'day-close' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800'}`}
          >
            تقفيل يوم العمل
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {error && <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300">{error}</div>}
          {message && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{message}</div>}

          {tab === 'open' && (
            <section className="mx-auto max-w-lg space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <h3 className="text-sm font-extrabold">فتح شيفت جديد</h3>
              {currentShift ? (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  الشيفت الحالي مفتوح للمستخدم «{currentShift.userName}» برصيد بداية {formatPiasters(currentShift.openingBalancePiasters)} ج.م.
                  سلّم الشيفت من تبويب «تسليم الشيفت» قبل فتح شيفت جديد.
                </p>
              ) : (
                <>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    رصيد بداية الدرج (ج.م)
                    <input
                      dir="ltr"
                      value={openingInput}
                      onChange={(e) => setOpeningInput(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleOpen}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    <Clock3 className="h-4 w-4" /> حضور وفتح الشيفت
                  </button>
                </>
              )}
            </section>
          )}

          {tab === 'handover' && (
            <div className="grid gap-4 md:grid-cols-2">
              <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <h3 className="text-sm font-extrabold">حركة الخزنة</h3>
                {currentShift ? (
                  <>
                    <p className="text-xs text-slate-500">شيفت #{currentShift.id} — {currentShift.userName}</p>
                    <div className="grid grid-cols-3 gap-2">
                      {(['expense', 'deposit', 'withdrawal'] as const).map((type) => (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setMovementType(type)}
                          className={`rounded-lg border px-2 py-1.5 text-xs font-bold ${movementType === type ? 'border-sky-600 bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300' : 'border-slate-200 text-slate-600 dark:border-slate-600 dark:text-slate-300'}`}
                        >
                          {TYPE_LABEL[type]}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        dir="ltr"
                        placeholder="المبلغ (ج.م)"
                        value={movementAmount}
                        onChange={(e) => setMovementAmount(e.target.value)}
                        className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-800"
                      />
                      <input
                        placeholder="ملاحظة (اختياري)"
                        value={movementNote}
                        onChange={(e) => setMovementNote(e.target.value)}
                        className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-800"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleAddMovement}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" /> حفظ الحركة
                    </button>
                    <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-100 dark:border-slate-800">
                      <table className="w-full text-right text-[11px]">
                        <thead className="bg-slate-50 text-slate-500 dark:bg-slate-950">
                          <tr>
                            <th className="px-2 py-1.5">النوع</th>
                            <th className="px-2 py-1.5">المبلغ</th>
                            <th className="px-2 py-1.5">ملاحظة</th>
                          </tr>
                        </thead>
                        <tbody>
                          {movements.map((m) => (
                            <tr key={m.id} className="border-t border-slate-100 dark:border-slate-800">
                              <td className="px-2 py-1.5">{TREASURY_LABEL_AR[m.movementType]}</td>
                              <td className="px-2 py-1.5" dir="ltr">{formatPiasters(m.amountPiasters)}</td>
                              <td className="px-2 py-1.5 text-slate-500">{m.note || '—'}</td>
                            </tr>
                          ))}
                          {!movements.length && <tr><td colSpan={3} className="px-2 py-6 text-center text-slate-400">لا توجد حركات بعد</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500">لا يوجد شيفت مفتوح. افتح شيفت من تبويب «حضور وفتح شيفت».</p>
                )}
              </section>

              <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <h3 className="text-sm font-extrabold">تسليم الشيفت</h3>
                {!currentShift ? (
                  <p className="text-xs text-slate-500">لا يوجد شيفت مفتوح لتسليمه.</p>
                ) : (
                  <>
                    <p className="text-[11px] text-slate-500">عدّ الفعلي واكتبه أولاً قبل عرض الرصيد المتوقع.</p>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      الرصيد الفعلي في الدرج (ج.م)
                      <input
                        dir="ltr"
                        value={actualInput}
                        onChange={(e) => {
                          setActualInput(e.target.value);
                          setRevealedExpected(null);
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800"
                      />
                    </label>
                    {revealedExpected !== null && (
                      <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950">
                        <div>المتوقع: <span className="font-bold" dir="ltr">{formatPiasters(revealedExpected)}</span> ج.م</div>
                        <div>
                          الفرق:{' '}
                          <span className={`font-bold ${piastersFromInput(actualInput) !== revealedExpected ? 'text-rose-600' : 'text-emerald-600'}`} dir="ltr">
                            {formatPiasters((piastersFromInput(actualInput) ?? 0) - revealedExpected)}
                          </span>{' '}
                          ج.م
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleCloseShift}
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
                    >
                      <ArrowLeftRight className="h-4 w-4" />
                      {revealedExpected === null ? 'احسب المتوقع والفرق' : 'تأكيد تسليم الشيفت'}
                    </button>
                  </>
                )}
              </section>
            </div>
          )}

          {tab === 'day-close' && (
            <section className="mx-auto max-w-lg space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <h3 className="text-sm font-extrabold">تقفيل يوم العمل</h3>
              <p className="text-xs text-slate-500">
                يوم العمل يبدأ بفتح أول شيفت وينتهي بتقفيل اليوم (حتى لو امتد بعد منتصف الليل). لا يتم التقفيل وفيه شيفت مفتوح.
              </p>
              {data?.openBusinessDay && (
                <div className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-950">
                  يوم العمل الحالي: <span className="font-bold">{formatBusinessDate(data.openBusinessDay.businessDate)}</span>
                  {' — '}عدد الشيفتات: {data.todayShifts.length}
                </div>
              )}
              {data?.todayShifts.length ? (
                <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-100 dark:border-slate-800">
                  <table className="w-full text-right text-[11px]">
                    <thead className="bg-slate-50 text-slate-500 dark:bg-slate-950">
                      <tr>
                        <th className="px-2 py-1.5">المستخدم</th>
                        <th className="px-2 py-1.5">الحالة</th>
                        <th className="px-2 py-1.5">المتوقع</th>
                        <th className="px-2 py-1.5">الفعلي</th>
                        <th className="px-2 py-1.5">الفرق</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.todayShifts.map((s) => (
                        <tr key={s.id} className="border-t border-slate-100 dark:border-slate-800">
                          <td className="px-2 py-1.5">{s.userName}</td>
                          <td className="px-2 py-1.5">{s.status === 'open' ? 'مفتوح' : 'مُسلّم'}</td>
                          <td className="px-2 py-1.5" dir="ltr">{s.expectedBalancePiasters == null ? '—' : formatPiasters(s.expectedBalancePiasters)}</td>
                          <td className="px-2 py-1.5" dir="ltr">{s.actualBalancePiasters == null ? '—' : formatPiasters(s.actualBalancePiasters)}</td>
                          <td className="px-2 py-1.5" dir="ltr">{s.differencePiasters == null ? '—' : formatPiasters(s.differencePiasters)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              <button
                type="button"
                disabled={busy || !data?.canCloseDay}
                onClick={handleCloseDay}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-40"
              >
                <CalendarCheck2 className="h-4 w-4" /> تقفيل اليوم
              </button>
              {!data?.canCloseDay && data?.openBusinessDay && (
                <p className="text-[11px] text-rose-600">سلّم كل الشيفتات المفتوحة أولاً.</p>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
