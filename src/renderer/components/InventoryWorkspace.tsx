import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Boxes, History, PackageCheck, RefreshCw, Save, X } from 'lucide-react';
import {
  ALERT_LABEL_AR,
  MOVEMENT_LABEL_AR,
  type InventoryAlertKind,
  type InventoryWorkspaceData,
} from '../../shared/inventory';
import { formatPiasters } from '../../shared/units';

interface Props {
  canEditOpening: boolean;
  onClose: () => void;
}

type Tab = 'alerts' | 'movements' | 'opening';

const ALERT_BADGE: Record<InventoryAlertKind, string> = {
  shortage: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  expired: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  expiry_3m: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  expiry_6m: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-300',
  slow_moving: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export function InventoryWorkspace({ canEditOpening, onClose }: Props) {
  const [data, setData] = useState<InventoryWorkspaceData | null>(null);
  const [tab, setTab] = useState<Tab>('alerts');
  const [alertFilter, setAlertFilter] = useState<InventoryAlertKind | 'all'>('all');
  const [movementQuery, setMovementQuery] = useState('');
  const [itemId, setItemId] = useState<number>(0);
  const [quantity, setQuantity] = useState('');
  const [expiry, setExpiry] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [costPrice, setCostPrice] = useState('0.00');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!window.mizanInventory) return;
    setBusy(true);
    try {
      const next = await window.mizanInventory.list();
      setData(next);
      setItemId((current) => current || next.eligibleForOpening[0]?.itemId || 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل حركة المخزون');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const alerts = useMemo(
    () => (data?.alerts ?? []).filter((a) => alertFilter === 'all' || a.kind === alertFilter),
    [data, alertFilter],
  );
  const alertCounts = useMemo(() => {
    const counts: Record<InventoryAlertKind, number> = {
      shortage: 0, expired: 0, expiry_3m: 0, expiry_6m: 0, slow_moving: 0,
    };
    for (const a of data?.alerts ?? []) counts[a.kind] += 1;
    return counts;
  }, [data]);

  const movements = useMemo(() => {
    const q = movementQuery.trim().toLowerCase();
    if (!q) return data?.movements ?? [];
    return (data?.movements ?? []).filter((m) =>
      m.itemName.toLowerCase().includes(q)
      || m.batchNumber.toLowerCase().includes(q)
      || (MOVEMENT_LABEL_AR[m.movementType] ?? m.movementType).includes(q)
      || m.createdBy.toLowerCase().includes(q),
    );
  }, [data, movementQuery]);

  const selectedItem = data?.eligibleForOpening.find((i) => i.itemId === itemId) ?? null;

  const saveOpening = async () => {
    if (!window.mizanInventory) return;
    setError(''); setMessage('');
    if (!itemId) return setError('لا يوجد صنف جاهز لرصيد أول المدة (كل الأصناف لها حركات مسجّلة)');
    setBusy(true);
    try {
      const result = await window.mizanInventory.saveOpening({
        itemId,
        quantityMinor: Number(quantity),
        expiryDate: expiry,
        batchNumber: batchNumber.trim(),
        costPricePiasters: Number(costPrice || 0),
        note: note.trim(),
      });
      if (!result.ok) return setError(result.error ?? 'تعذر تسجيل رصيد أول المدة');
      setMessage('تم تسجيل رصيد أول المدة، والرصيد الآن = مجموع الحركات.');
      setQuantity(''); setExpiry(''); setBatchNumber(''); setCostPrice('0.00'); setNote('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 p-3 sm:p-5" dir="rtl">
      <div className="mx-auto flex h-full max-w-[1600px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-2xl dark:border-slate-700 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-amber-100 p-2 text-amber-700 dark:bg-amber-950 dark:text-amber-300"><Boxes className="h-5 w-5" /></div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">حركة الصنف والتنبيهات</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">الرصيد = مجموع الحركات فقط، ولا يُكتب يدوياً أبداً</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void load()} className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"><RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} /></button>
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"><X className="h-4 w-4" /></button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-white px-4 py-2 dark:border-slate-700 dark:bg-slate-900">
          <button type="button" onClick={() => setTab('alerts')} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${tab === 'alerts' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
            <AlertTriangle className="h-3.5 w-3.5" />التنبيهات ({data?.alerts.length ?? 0})
          </button>
          <button type="button" onClick={() => setTab('movements')} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${tab === 'movements' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
            <History className="h-3.5 w-3.5" />حركة الصنف ({data?.totalMovements ?? 0})
          </button>
          {canEditOpening && (
            <button type="button" onClick={() => setTab('opening')} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${tab === 'opening' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
              <PackageCheck className="h-3.5 w-3.5" />رصيد أول المدة ({data?.eligibleForOpening.length ?? 0})
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-3">
          {tab === 'alerts' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setAlertFilter('all')} className={`rounded-full px-3 py-1 text-[11px] font-bold ${alertFilter === 'all' ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'}`}>الكل ({data?.alerts.length ?? 0})</button>
                {(Object.keys(ALERT_LABEL_AR) as InventoryAlertKind[]).map((kind) => (
                  <button key={kind} type="button" onClick={() => setAlertFilter(kind)} className={`rounded-full px-3 py-1 text-[11px] font-bold ${alertFilter === kind ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'}`}>
                    {ALERT_LABEL_AR[kind]} ({alertCounts[kind]})
                  </button>
                ))}
              </div>
              <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                <table className="w-full text-right text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <tr><th className="px-3 py-2">النوع</th><th className="px-3 py-2">الصنف</th><th className="px-3 py-2">الرصيد (كبرى:صغرى)</th><th className="px-3 py-2">التفاصيل</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {alerts.map((a, i) => (
                      <tr key={`${a.itemId}-${a.kind}-${i}`}>
                        <td className="px-3 py-2"><span className={`rounded px-2 py-0.5 font-bold ${ALERT_BADGE[a.kind]}`}>{ALERT_LABEL_AR[a.kind]}</span></td>
                        <td className="px-3 py-2 font-bold text-slate-800 dark:text-slate-100">{a.itemName}</td>
                        <td className="px-3 py-2" dir="ltr">{a.stockMinor}</td>
                        <td className="px-3 py-2 text-slate-500 dark:text-slate-400">{a.detail}</td>
                      </tr>
                    ))}
                    {!alerts.length && <tr><td colSpan={4} className="px-3 py-8 text-center text-slate-400">لا توجد تنبيهات لهذا التصنيف.</td></tr>}
                  </tbody>
                </table>
              </section>
            </div>
          )}

          {tab === 'movements' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input value={movementQuery} onChange={(e) => setMovementQuery(e.target.value)} placeholder="ابحث باسم الصنف، التشغيلة، نوع الحركة، أو المستخدم" className="w-full max-w-md rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-900" />
                <span className="text-[11px] text-slate-500">يُعرض آخر {data?.movements.length ?? 0} من أصل {data?.totalMovements ?? 0} حركة، والرصيد محسوب من كل الحركات</span>
              </div>
              <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                <div className="overflow-auto">
                  <table className="w-full whitespace-nowrap text-right text-[11px]">
                    <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <tr>
                        <th className="px-2 py-2">التاريخ</th><th className="px-2 py-2">الصنف</th><th className="px-2 py-2">التشغيلة</th>
                        <th className="px-2 py-2">الصلاحية</th><th className="px-2 py-2">الحركة</th><th className="px-2 py-2">الكمية</th>
                        <th className="px-2 py-2">رصيد الصنف بعدها</th><th className="px-2 py-2">رصيد التشغيلة</th>
                        <th className="px-2 py-2">المستخدم</th><th className="px-2 py-2">ملاحظة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {movements.map((m) => (
                        <tr key={m.id}>
                          <td className="px-2 py-1.5" dir="ltr">{m.createdAt.slice(0, 16).replace('T', ' ')}</td>
                          <td className="px-2 py-1.5 font-bold text-slate-800 dark:text-slate-100">{m.itemName}</td>
                          <td className="px-2 py-1.5" dir="ltr">{m.batchNumber || '—'}</td>
                          <td className="px-2 py-1.5" dir="ltr">{m.expiryDate ? m.expiryDate.slice(0, 7) : '—'}</td>
                          <td className="px-2 py-1.5">{MOVEMENT_LABEL_AR[m.movementType] ?? m.movementType}</td>
                          <td className={`px-2 py-1.5 font-extrabold ${m.quantityDelta > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`} dir="ltr">{m.quantityDeltaDisplay}</td>
                          <td className="px-2 py-1.5 font-bold" dir="ltr">{m.balanceAfterDisplay}</td>
                          <td className="px-2 py-1.5" dir="ltr">{m.batchBalanceAfterDisplay}</td>
                          <td className="px-2 py-1.5 text-slate-500">{m.createdBy}</td>
                          <td className="px-2 py-1.5 text-slate-500">{m.note || '—'}</td>
                        </tr>
                      ))}
                      {!movements.length && <tr><td colSpan={10} className="px-3 py-8 text-center text-slate-400">لا توجد حركات مطابقة.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {tab === 'opening' && canEditOpening && (
            <section className="mx-auto max-w-2xl space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
              <div>
                <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">تسجيل رصيد أول المدة</h3>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">يُسمح فقط للأصناف التي لم تُسجّل لها أي حركة بعد، ويُضاف كحركة «رصيد أول المدة» تلقائياً (للمدير فقط).</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 sm:col-span-2">الصنف
                  <select id="opening-item" value={itemId} onChange={(e) => setItemId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800">
                    {!data?.eligibleForOpening.length && <option value={0}>لا توجد أصناف بلا حركات</option>}
                    {(data?.eligibleForOpening ?? []).map((i) => <option key={i.itemId} value={i.itemId}>{i.nameAr} — جمهور {formatPiasters(i.salePricePiasters)} ج</option>)}
                  </select>
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">الكمية (وحدة صغرى)
                  <input id="opening-qty" type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" inputMode="numeric" />
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">تاريخ الصلاحية (229 = 02/2029)
                  <input id="opening-expiry" value={expiry} onChange={(e) => setExpiry(e.target.value)} placeholder="229 أو 02/2029" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" />
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">رقم التشغيلة (اختياري)
                  <input id="opening-batch" value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} placeholder="يمكن تجاهله" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" />
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">التكلفة (ج.م، اختياري)
                  <input id="opening-cost" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" />
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 sm:col-span-2">ملاحظة (اختياري)
                  <input id="opening-note" value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" />
                </label>
              </div>
              {selectedItem && <p className="text-[11px] text-slate-500">سعر الجمهور الثابت لهذا الصنف: <span className="font-bold" dir="ltr">{formatPiasters(selectedItem.salePricePiasters)} ج.م</span></p>}
              <button id="opening-save" type="button" disabled={busy || !itemId} onClick={() => void saveOpening()} className="flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                <Save className="h-3.5 w-3.5" />تسجيل رصيد أول المدة
              </button>
            </section>
          )}

          {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">{error}</p>}
          {message && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{message}</p>}
        </div>
      </div>
    </div>
  );
}
