import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Keyboard, PauseCircle, PlayCircle, Search, Trash2, X } from 'lucide-react';
import type { ItemSummary } from '../../shared/items';
import { moveSearchHighlight, resolveBarcodeEnterAction, type SaleCartLine, type SaleQuoteResult } from '../../shared/sales';
import { formatMinorStock, formatPiasters } from '../../shared/units';

interface Props {
  onClose: () => void;
}

type UnitMode = 'major' | 'minor';
type HeldInvoice = { id: number; createdAt: string; lines: SaleCartLine[] };
type ConfirmMode = 'clear' | 'hold' | null;

const HELD_KEY = 'mizan-pos-held-invoices';

function loadHeld(): HeldInvoice[] {
  try {
    const raw = window.localStorage.getItem(HELD_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHeld(list: HeldInvoice[]): void {
  try {
    window.localStorage.setItem(HELD_KEY, JSON.stringify(list));
  } catch {
    // تخزين مؤقت غير متاح — لا يوقف البيع
  }
}

export function SalesWorkspace({ onClose }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ItemSummary[]>([]);
  const [highlight, setHighlight] = useState(0);
  const [selected, setSelected] = useState<ItemSummary | null>(null);
  const [quantity, setQuantity] = useState('');
  const [unitMode, setUnitMode] = useState<UnitMode>('minor');
  const [cart, setCart] = useState<SaleCartLine[]>([]);
  const [cartLabels, setCartLabels] = useState<Map<number, ItemSummary>>(new Map());
  const [quote, setQuote] = useState<SaleQuoteResult | null>(null);
  const [held, setHeld] = useState<HeldInvoice[]>(() => loadHeld());
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<ConfirmMode>(null);
  const [busy, setBusy] = useState(false);
  const [shiftOpen, setShiftOpen] = useState<boolean | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);
  const searchTokenRef = useRef(0);

  const focusSearch = useCallback(() => {
    setSelected(null);
    setQuery('');
    setResults([]);
    setHighlight(0);
    setQuantity('');
    window.setTimeout(() => searchRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    focusSearch();
    void window.mizanShifts?.workspace().then((data) => setShiftOpen(!!data.currentShift)).catch(() => setShiftOpen(false));
  }, [focusSearch]);

  useEffect(() => {
    saveHeld(held);
  }, [held]);

  const fetchResults = useCallback((trimmed: string): Promise<ItemSummary[]> => {
    return (window.mizanItems?.search(trimmed, 'all', false) ?? Promise.resolve({ items: [] }))
      .then((res) => res.items.slice(0, 8))
      .catch(() => []);
  }, []);

  // بحث فوري أثناء الكتابة (باركود/اسم/مادة/سعر/كود)
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || selected) {
      setResults([]);
      return;
    }
    let active = true;
    const token = ++searchTokenRef.current;
    const timer = window.setTimeout(() => {
      void fetchResults(trimmed).then((items) => {
        if (!active || token !== searchTokenRef.current) return;
        setResults(items);
        setHighlight(0);
      });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, selected, fetchResults]);

  // عرض سعر ووصف الفاتورة من FEFO قبل الحفظ
  useEffect(() => {
    if (cart.length === 0) {
      setQuote(null);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void window.mizanSales?.quote({ lines: cart }).then((q) => {
        if (active) setQuote(q);
      }).catch(() => {
        if (active) setQuote(null);
      });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [cart]);

  const addLine = useCallback((item: ItemSummary, qtyMinor: number) => {
    if (!Number.isInteger(qtyMinor) || qtyMinor <= 0) {
      setError('الكمية غير صحيحة');
      return;
    }
    setCartLabels((prev) => new Map(prev).set(item.id, item));
    setCart((prev) => {
      const existing = prev.find((l) => l.itemId === item.id);
      if (existing) {
        return prev.map((l) => l.itemId === item.id ? { ...l, quantityMinor: l.quantityMinor + qtyMinor } : l);
      }
      return [...prev, { itemId: item.id, quantityMinor: qtyMinor }];
    });
    setError('');
    setMessage('');
    focusSearch();
  }, [focusSearch]);

  const commitQuantity = useCallback(() => {
    if (!selected) return;
    // ترك الكمية فارغة والضغط Enter يعني 1 (أسرع للكيبورد بدون ما تلصق الأرقام بـ 1 الافتراضية)
    const n = quantity.trim() === '' ? 1 : Number(quantity.trim());
    if (!Number.isFinite(n) || n <= 0) {
      setError('أدخل كمية صحيحة أكبر من صفر');
      return;
    }
    const factor = unitMode === 'major' ? selected.unitsPerMajor : 1;
    const qtyMinor = Math.round(n * factor);
    if (!Number.isInteger(qtyMinor) || Math.abs(n * factor - qtyMinor) > 1e-6) {
      setError('الكمية لا تقبل التحويل إلى أصغر وحدة بشكل صحيح');
      return;
    }
    addLine(selected, qtyMinor);
  }, [selected, quantity, unitMode, addLine]);

  const selectItem = useCallback((item: ItemSummary) => {
    if (item.isDisabled) {
      setError('الصنف موقوف');
      return;
    }
    if (item.stockMinor <= 0) {
      setError(`الرصيد غير كافٍ لـ «${item.nameAr}»`);
      return;
    }
    setSelected(item);
    setQuantity('');
    setQuery('');
    setResults([]);
    setError('');
    window.setTimeout(() => quantityRef.current?.focus(), 0);
  }, []);

  const holdInvoice = useCallback(() => {
    if (cart.length === 0) return;
    const item: HeldInvoice = {
      id: Date.now(),
      createdAt: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }),
      lines: cart,
    };
    setHeld((prev) => [item, ...prev]);
    setCart([]);
    setCartLabels(new Map());
    setQuote(null);
    setConfirm(null);
    setMessage('تم تعليق الفاتورة — ابدأ فاتورة جديدة أو استعدها من القائمة');
    focusSearch();
  }, [cart, focusSearch]);

  const clearInvoice = useCallback(() => {
    setCart([]);
    setCartLabels(new Map());
    setQuote(null);
    setConfirm(null);
    setMessage('');
    setError('');
    focusSearch();
  }, [focusSearch]);

  const saveCash = useCallback(async () => {
    if (busy || cart.length === 0) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await window.mizanSales?.saveCash({ lines: cart });
      if (!result) {
        setError('خدمة البيع غير متاحة');
        return;
      }
      if (!result.ok) {
        setError(result.error ?? 'تعذر حفظ الفاتورة');
        return;
      }
      setMessage(`تم حفظ الفاتورة ${result.invoiceNumber} — الإجمالي ${formatPiasters(result.netPiasters ?? 0)} ج.م نقداً`);
      setCart([]);
      setCartLabels(new Map());
      setQuote(null);
      setShiftOpen(true);
      focusSearch();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر حفظ الفاتورة');
    } finally {
      setBusy(false);
    }
  }, [busy, cart, focusSearch]);

  const onGlobalKeyDown = useCallback((event: KeyboardEvent) => {
    // تأكيد التعليق/الإلغاء أولاً حتى لا تتعارض Enter مع اختصارات F-keys
    if (confirm) {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (confirm === 'hold') holdInvoice();
        else clearInvoice();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setConfirm(null);
        return;
      }
      return;
    }
    if (event.key === 'F2') {
      event.preventDefault();
      searchRef.current?.focus();
      return;
    }
    if (event.key === 'F3') {
      event.preventDefault();
      setUnitMode((m) => (m === 'minor' ? 'major' : 'minor'));
      if (selected) window.setTimeout(() => quantityRef.current?.focus(), 0);
      return;
    }
    if (event.key === 'F6') {
      event.preventDefault();
      if (cart.length > 0) {
        setConfirm('hold');
      } else {
        setMessage('لا توجد فاتورة لتعليقها');
      }
      return;
    }
    if (event.key === 'F9') {
      event.preventDefault();
      void saveCash();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (cart.length > 0 || selected || query) {
        setConfirm('clear');
      } else {
        onClose();
      }
    }
  }, [saveCash, cart.length, selected, query, confirm, onClose, holdInvoice, clearInvoice]);

  useEffect(() => {
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [onGlobalKeyDown]);

  const totalPiasters = quote?.ok ? quote.subtotalPiasters : 0;
  const cartRows = useMemo(() => cart.map((line) => ({
    ...line,
    item: cartLabels.get(line.itemId),
  })), [cart, cartLabels]);

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-40 flex flex-col bg-slate-100 p-3 dark:bg-slate-950"
      role="dialog"
      aria-modal="true"
      aria-label="نقطة البيع"
    >
      <div className="mb-2 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Keyboard className="h-5 w-5 text-emerald-600" />
          <h2 className="text-base font-extrabold">نقطة البيع — فاتورة نقدي</h2>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-300">
            الوحدة: {unitMode === 'major' ? 'كبرى (F3)' : 'صغرى (F3)'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          title="إغلاق (Esc)"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {shiftOpen === false && (
        <div className="mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          لا يوجد شيفت مفتوح. افتح شيفت من «حضور وانصراف» قبل البيع.
        </div>
      )}
      {error && <div className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">{error}</div>}
      {message && <div className="mb-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{message}</div>}
      {quote && !quote.ok && quote.error && (
        <div className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">{quote.error}</div>
      )}
      {quote?.warnings.length ? (
        <div className="mb-2 flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{quote.warnings.join(' · ')}</span>
        </div>
      ) : null}
      {confirm && (
        <div className="mb-2 flex items-center gap-3 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold dark:border-slate-600 dark:bg-slate-900">
          <span>{confirm === 'hold' ? 'تعليق الفاتورة وفتح فاتورة جديدة؟' : 'إلغاء الفاتورة الحالية؟'}</span>
          <button type="button" onClick={() => confirm === 'hold' ? holdInvoice() : clearInvoice()} className="rounded bg-rose-600 px-2.5 py-1 text-white">نعم (Enter)</button>
          <button type="button" onClick={() => setConfirm(null)} className="rounded bg-slate-200 px-2.5 py-1 text-slate-800 dark:bg-slate-700 dark:text-slate-100">لا (Esc)</button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[1fr_320px]">
        <div className="flex min-h-0 flex-col gap-2">
          <div className="relative rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlight((i) => moveSearchHighlight(i, 1, results.length));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlight((i) => moveSearchHighlight(i, -1, results.length));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const action = resolveBarcodeEnterAction(query, results.length, highlight);
                    if (action.kind === 'select') {
                      selectItem(results[action.index]);
                    } else {
                      const token = ++searchTokenRef.current;
                      console.info('[Mizan Pharma] POS barcode Enter: open search', { query: action.query });
                      void fetchResults(action.query).then((items) => {
                        if (token !== searchTokenRef.current) return;
                        setResults(items);
                        setHighlight(0);
                      });
                    }
                  }
                }}
                placeholder="امسح الباركود أو ابحث بالاسم / المادة / الكود / السعر (F2)"
                className="w-full bg-transparent text-sm font-semibold outline-none"
                autoFocus
              />
            </div>
            {results.length > 0 && !selected && (
              <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
                {results.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    ref={(el) => { if (index === highlight) el?.scrollIntoView?.({ block: 'nearest' }); }}
                    onMouseEnter={() => setHighlight(index)}
                    onClick={() => selectItem(item)}
                    className={`flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-right text-xs last:border-0 dark:border-slate-800 ${index === highlight ? 'bg-emerald-50 dark:bg-emerald-950' : ''}`}
                  >
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-100">{item.nameAr}</div>
                      <div className="text-[10px] text-slate-500">
                        {item.company} · رف {item.shelfLocation || '—'} · صلاحية {item.nearestExpiry ?? '—'}
                        {item.expiryStatus === 'expired' && <span className="mr-1 font-bold text-rose-600">منتهي</span>}
                        {item.expiryStatus === 'near' && <span className="mr-1 font-bold text-amber-600">قريب الانتهاء</span>}
                      </div>
                    </div>
                    <div className="shrink-0 text-left">
                      <div className="font-extrabold text-emerald-700 dark:text-emerald-300">{formatPiasters(item.salePricePiasters)} ج.م</div>
                      <div className="text-[10px] text-slate-500">رصيد {item.stockDisplay}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {selected && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50/60 p-3 dark:border-emerald-800 dark:bg-emerald-950/40">
              <div className="flex-1 text-xs">
                <div className="font-extrabold">{selected.nameAr}</div>
                <div className="text-slate-500">
                  سعر الجمهور {formatPiasters(selected.salePricePiasters)} ج.م · الرصيد {selected.stockDisplay} · الصلاحية {selected.nearestExpiry ?? '—'}
                </div>
              </div>
              <input
                ref={quantityRef}
                dir="ltr"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitQuantity();
                  }
                }}
                className="w-24 rounded-lg border border-emerald-400 bg-white px-2 py-1.5 text-center text-sm font-bold dark:bg-slate-800"
                aria-label="الكمية"
                placeholder="1"
              />
              <span className="text-xs font-bold">{unitMode === 'major' ? selected.majorUnitName : selected.minorUnitName}</span>
              <button
                type="button"
                onClick={commitQuantity}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                إضافة (Enter)
              </button>
              <button type="button" onClick={focusSearch} className="rounded-lg bg-slate-200 px-2 py-1.5 text-xs dark:bg-slate-700">
                إلغاء
              </button>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <table className="w-full text-right text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-950">
                <tr>
                  <th className="px-3 py-2">الصنف</th>
                  <th className="px-3 py-2">الكمية</th>
                  <th className="px-3 py-2">سعر الجمهور</th>
                  <th className="px-3 py-2">الإجمالي</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {cartRows.map((row) => (
                  <tr key={row.itemId} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-3 py-2 font-semibold">{row.item?.nameAr ?? `صنف #${row.itemId}`}</td>
                    <td className="px-3 py-2" dir="ltr">
                      {row.item ? formatMinorStock(row.quantityMinor, row.item.unitsPerMajor) : row.quantityMinor}
                      {' '}{row.item?.minorUnitName ?? ''}
                    </td>
                    <td className="px-3 py-2" dir="ltr">{formatPiasters(row.item?.salePricePiasters ?? 0)}</td>
                    <td className="px-3 py-2 font-bold" dir="ltr">
                      {formatPiasters(row.quantityMinor * (row.item?.salePricePiasters ?? 0))}
                    </td>
                    <td className="px-2 py-2">
                      <button
                        type="button"
                        onClick={() => setCart((prev) => prev.filter((l) => l.itemId !== row.itemId))}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="حذف السطر"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
                {cartRows.length === 0 && (
                  <tr><td colSpan={5} className="px-3 py-10 text-center text-slate-400">امسح باركود أو ابحث عن صنف لبدء الفاتورة</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
          <div className="text-sm font-extrabold">ملخص الفاتورة</div>
          <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
            <div className="text-[11px] text-slate-500">الإجمالي النقدي</div>
            <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-300" dir="ltr">
              {formatPiasters(totalPiasters)} <span className="text-xs font-semibold">ج.م</span>
            </div>
          </div>
          <button
            type="button"
            disabled={busy || cart.length === 0 || !quote?.ok || shiftOpen === false}
            onClick={() => void saveCash()}
            className="rounded-lg bg-emerald-600 px-3 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            حفظ نقدي (F9)
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={() => setConfirm('hold')}
              className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-amber-500 px-2 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              <PauseCircle className="h-3.5 w-3.5" /> تعليق (F6)
            </button>
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={() => setConfirm('clear')}
              className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-200 px-2 py-2 text-xs font-bold text-slate-700 disabled:opacity-40 dark:bg-slate-700 dark:text-slate-100"
            >
              <X className="h-3.5 w-3.5" /> إلغاء (Esc)
            </button>
          </div>
          <div className="mt-1 border-t border-slate-200 pt-2 dark:border-slate-700">
            <div className="mb-1 flex items-center justify-between text-xs font-bold">
              <span>الفواتير المعلّقة ({held.length})</span>
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto">
              {held.map((h) => (
                <div key={h.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-2 py-1.5 text-[11px] dark:border-slate-800">
                  <span>{h.createdAt} — {h.lines.length} أصناف</span>
                  <button
                    type="button"
                    onClick={() => {
                      setCart(h.lines);
                      setHeld((prev) => prev.filter((x) => x.id !== h.id));
                      setMessage('تمت استعادة الفاتورة المعلّقة');
                      setConfirm(null);
                    }}
                    className="inline-flex items-center gap-1 rounded bg-sky-600 px-2 py-1 font-bold text-white"
                  >
                    <PlayCircle className="h-3 w-3" /> استعادة
                  </button>
                </div>
              ))}
              {held.length === 0 && <div className="py-2 text-center text-slate-400">لا توجد فواتير معلّقة</div>}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-2 rounded-lg bg-slate-200/70 px-3 py-1.5 text-center text-[11px] font-semibold text-slate-600 dark:bg-slate-900 dark:text-slate-300">
        F2 بحث · F3 تبديل الوحدة (كبرى/صغرى) · Enter بعد اختيار الصنف ثم الكمية · F6 تعليق · F9 حفظ نقدي · Esc إلغاء
      </div>
    </div>
  );
}
