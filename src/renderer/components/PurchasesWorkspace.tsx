import { useCallback, useEffect, useMemo, useState } from 'react';
import { PackagePlus, Plus, RefreshCw, Save, Truck, X } from 'lucide-react';
import type { ItemSummary } from '../../shared/items';
import type {
  PurchaseInvoiceInput,
  PurchaseInvoiceSummary,
  PurchaseLineInput,
  Supplier,
  SupplierInput,
} from '../../shared/purchases';
import { allocatePurchaseLineCosts, parseExpiryInput } from '../../shared/purchases';
import { formatPiasters, piastersFromInput } from '../../shared/units';

interface Props {
  onClose: () => void;
}

type DraftLine = {
  item: ItemSummary | null;
  itemQuery: string;
  quantity: string;
  bonus: string;
  unitPurchasePrice: string;
  discount: string;
  unitSalePrice: string;
  expiry: string;
  batchNumber: string;
  priceMode: 'purchase' | 'discount';
};

function emptyLine(): DraftLine {
  return {
    item: null,
    itemQuery: '',
    quantity: '',
    bonus: '0',
    unitPurchasePrice: '',
    discount: '0',
    unitSalePrice: '',
    expiry: '',
    batchNumber: '',
    // الافتراضي إدخال الخصم حتى ينتقل Enter: كمية → بونص → خصم → صلاحية
    priceMode: 'discount',
  };
}

function normalizeExpiryDisplay(raw: string): string {
  const clean = raw.trim();
  const parsed = parseExpiryInput(clean);
  if (!parsed) return clean;
  return `${parsed.slice(5, 7)}/${parsed.slice(0, 4)}`;
}

function toMinor(value: string): number | null {
  const n = Number(value.trim());
  if (!Number.isInteger(n) || n < 0) return null;
  return n;
}

export function PurchasesWorkspace({ onClose }: Props) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [invoices, setInvoices] = useState<PurchaseInvoiceSummary[]>([]);
  const [supplierId, setSupplierId] = useState<number>(0);
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [line, setLine] = useState<DraftLine>(emptyLine());
  const [lines, setLines] = useState<PurchaseLineInput[]>([]);
  const [lineLabels, setLineLabels] = useState<Array<{ name: string; batchDisplay: string; unitCost: number; net: number; totalUnits: number }>>([]);
  const [itemResults, setItemResults] = useState<ItemSummary[]>([]);
  const [supplierForm, setSupplierForm] = useState<SupplierInput>({ name: '', phone: '', paymentTermsDays: 0, openingBalancePiasters: 0 });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!window.mizanPurchases) return;
    setBusy(true);
    try {
      const data = await window.mizanPurchases.list();
      setSuppliers(data.suppliers);
      setInvoices(data.invoices);
      if (!supplierId && data.suppliers[0]) setSupplierId(data.suppliers[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل المشتريات');
    } finally {
      setBusy(false);
    }
  }, [supplierId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const searchItems = async (q: string) => {
    setLine((prev) => ({ ...prev, itemQuery: q }));
    if (!window.mizanItems || !q.trim()) { setItemResults([]); return; }
    const res = await window.mizanItems.search(q, 'all', false);
    setItemResults(res.items.slice(0, 8));
  };

  const pickItem = (item: ItemSummary) => {
    // سعر الجمهور ثابت من بطاقة الصنف، ولا يُعدّل في فاتورة المشتريات
    const publicPrice = formatPiasters(item.salePricePiasters);
    setLine((prev) => ({
      ...prev,
      item,
      itemQuery: item.nameAr,
      unitSalePrice: publicPrice,
      unitPurchasePrice: publicPrice,
      discount: '0.00',
    }));
    setItemResults([]);
  };

  // الحساب: الإجمالي = qty * سعر الجمهور، الخصم = (الجمهور − الشراء) * qty،
  // والصافي = الإجمالي − الخصم = qty * سعر الشراء، ثم يُوزّع على (الكمية + البونص).
  // مثال README: جمهور 10، شراء 5، كمية 1 => خصم 5.
  const recalcDiscountOrPurchase = (patch: Partial<DraftLine>) => {
    setLine((prev) => {
      const next = { ...prev, ...patch };
      const qty = toMinor(next.quantity);
      const base = piastersFromInput(next.unitSalePrice); // سعر الجمهور كمرجع
      if (qty !== null && qty > 0 && base !== null) {
        if (next.priceMode === 'purchase') {
          const purchase = piastersFromInput(next.unitPurchasePrice);
          if (purchase !== null) {
            const discount = Math.max(0, (base - purchase) * qty);
            next.discount = formatPiasters(discount);
          }
        } else {
          const discount = piastersFromInput(next.discount);
          if (discount !== null) {
            const purchase = base - Math.round(discount / qty);
            next.unitPurchasePrice = formatPiasters(Math.max(0, purchase));
          }
        }
      }
      return next;
    });
  };

  const linePreview = useMemo(() => {
    const qty = toMinor(line.quantity);
    const bonus = toMinor(line.bonus);
    const purchase = piastersFromInput(line.unitPurchasePrice);
    const discount = piastersFromInput(line.discount);
    const sale = piastersFromInput(line.unitSalePrice);
    const expiry = parseExpiryInput(line.expiry);
    if (qty === null || bonus === null || purchase === null || discount === null || sale === null || !expiry || !line.item) return null;
    if (purchase > sale) return { error: 'سعر الشراء لا يمكن أن يزيد عن سعر الجمهور' as const };
    const alloc = allocatePurchaseLineCosts({ quantityMinor: qty, bonusQuantityMinor: bonus, discountPiasters: discount, unitSalePricePiasters: sale });
    if (!alloc) return { error: 'الخصم أكبر من قيمة الكمية' as const };
    return { ...alloc, expiry, sale };
  }, [line]);

  const addLine = () => {
    setError('');
    if (!line.item) return setError('اختر الصنف أولاً');
    const qty = toMinor(line.quantity);
    const bonus = toMinor(line.bonus);
    const purchase = piastersFromInput(line.unitPurchasePrice);
    const discount = piastersFromInput(line.discount);
    const sale = piastersFromInput(line.unitSalePrice);
    const expiry = parseExpiryInput(line.expiry);
    if (qty === null || qty <= 0) return setError('اكتب كمية صحيحة (وحدة صغرى)');
    if (bonus === null) return setError('البونص غير صحيح');
    if (!expiry) return setError('تاريخ الصلاحية غير صحيح (مثال 229 أو 02/2029)');
    if (purchase === null) return setError('سعر الشراء غير صحيح');
    if (discount === null) return setError('الخصم غير صحيح');
    if (sale === null) return setError('سعر البيع غير صحيح');
    if (purchase > sale) return setError('سعر الشراء لا يمكن أن يزيد عن سعر الجمهور');
    const alloc = allocatePurchaseLineCosts({ quantityMinor: qty, bonusQuantityMinor: bonus, discountPiasters: discount, unitSalePricePiasters: sale });
    if (!alloc) return setError('الخصم أكبر من قيمة الكمية');

    const next: PurchaseLineInput = {
      itemId: line.item.id,
      batchNumber: line.batchNumber.trim(),
      expiryDate: expiry,
      quantityMinor: qty,
      bonusQuantityMinor: bonus,
      discountPiasters: discount,
      unitPurchasePricePiasters: purchase,
      unitSalePricePiasters: sale,
    };
    setLines((prev) => [...prev, next]);
    setLineLabels((prev) => [...prev, {
      name: line.item!.nameAr,
      batchDisplay: line.batchNumber.trim() || '—',
      unitCost: alloc.unitCosts[0] ?? 0,
      net: alloc.netPiasters,
      totalUnits: alloc.totalUnits,
    }]);
    setLine(emptyLine());
    setItemResults([]);
  };

  const totals = useMemo(() => {
    return lines.reduce((acc, l) => {
      const alloc = allocatePurchaseLineCosts(l);
      if (!alloc) return acc;
      acc.gross += alloc.grossPiasters;
      acc.discount += l.discountPiasters;
      acc.net += alloc.netPiasters;
      return acc;
    }, { gross: 0, discount: 0, net: 0 });
  }, [lines]);

  const saveInvoice = async (mode: 'draft' | 'post') => {
    if (!window.mizanPurchases) return;
    setError(''); setMessage('');
    if (!supplierId) return setError('اختر المورد أولاً');
    if (lines.length === 0) return setError('أضف بنداً واحداً على الأقل');
    setBusy(true);
    try {
      const input: PurchaseInvoiceInput = { supplierId, supplierInvoiceNumber: supplierInvoiceNumber.trim(), lines };
      const result = await window.mizanPurchases.saveInvoice(input, mode);
      if (!result.ok) return setError(result.error ?? 'تعذر حفظ الفاتورة');
      setMessage(mode === 'post' ? 'تم اعتماد فاتورة المشتريات وتحديث الرصيد والتكلفة.' : 'تم حفظ المسودة.');
      setLines([]); setLineLabels([]); setSupplierInvoiceNumber(''); setLine(emptyLine());
      await load();
    } finally {
      setBusy(false);
    }
  };

  const addSupplier = async () => {
    if (!window.mizanPurchases) return;
    setError(''); setMessage('');
    if (!supplierForm.name.trim()) return setError('اكتب اسم المورد');
    setBusy(true);
    try {
      const result = await window.mizanPurchases.saveSupplier(supplierForm);
      if (!result.ok) return setError(result.error ?? 'تعذر حفظ المورد');
      setMessage('تم حفظ المورد.');
      setSupplierForm({ name: '', phone: '', paymentTermsDays: 0, openingBalancePiasters: 0 });
      await load();
      if (result.supplierId) setSupplierId(result.supplierId);
    } finally { setBusy(false); }
  };

  const onLineKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, nextId: string) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const el = document.getElementById(nextId) as HTMLInputElement | null;
    el?.focus();
    if (nextId === 'purchase-add') addLine();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 p-3 sm:p-5" dir="rtl">
      <div className="mx-auto flex h-full max-w-[1600px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-2xl dark:border-slate-700 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-blue-100 p-2 text-blue-700 dark:bg-blue-950 dark:text-blue-300"><Truck className="h-5 w-5" /></div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">الموردين وفواتير المشتريات</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">اختر المورد أولاً، ثم أدخل البنود. الاعتماد يضيف الرصيد ويحسب التكلفة الفعلية مع البونص.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"><X className="h-4 w-4" /></button>
        </div>

        <div className="grid min-h-0 flex-1 gap-3 overflow-auto p-3 lg:grid-cols-[340px_minmax(0,1fr)]">
          <div className="space-y-3">
            <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <h3 className="mb-2 text-sm font-extrabold text-slate-800 dark:text-slate-100">مورد جديد</h3>
              <div className="space-y-2">
                <input className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" placeholder="اسم المورد" value={supplierForm.name} onChange={(e) => setSupplierForm((p) => ({ ...p, name: e.target.value }))} />
                <div className="grid grid-cols-2 gap-2">
                  <input className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" placeholder="الهاتف" value={supplierForm.phone} onChange={(e) => setSupplierForm((p) => ({ ...p, phone: e.target.value }))} />
                  <input className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" placeholder="مدة السداد (أيام)" value={supplierForm.paymentTermsDays} onChange={(e) => setSupplierForm((p) => ({ ...p, paymentTermsDays: Number(e.target.value) || 0 }))} />
                </div>
                <button type="button" onClick={() => void addSupplier()} disabled={busy} className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-60"><Plus className="h-3.5 w-3.5" />حفظ المورد</button>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">آخر الفواتير</h3><button type="button" onClick={() => void load()} className="text-slate-400 hover:text-slate-700"><RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} /></button></div>
              <div className="max-h-[45vh] space-y-2 overflow-auto">
                {invoices.map((inv) => (
                  <div key={inv.id} className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] dark:border-slate-700">
                    <div className="flex items-center justify-between gap-2"><span className="font-extrabold text-slate-800 dark:text-slate-100" dir="ltr">{inv.invoiceNumber}</span><span className={`rounded px-1.5 py-0.5 font-bold ${inv.status === 'posted' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>{inv.status === 'posted' ? 'معتمدة' : inv.status === 'draft' ? 'مسودة' : 'ملغاة'}</span></div>
                    <div className="mt-1 text-slate-500 dark:text-slate-400">{inv.supplierName}</div>
                    <div className="mt-1 flex justify-between text-slate-700 dark:text-slate-200"><span>الصافي</span><span className="font-bold" dir="ltr">{formatPiasters(inv.netCostPiasters)} ج.م</span></div>
                  </div>
                ))}
                {!invoices.length && <p className="text-xs text-slate-400">لا توجد فواتير بعد.</p>}
              </div>
            </section>
          </div>

          <div className="space-y-3">
            <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <h3 className="mb-2 text-sm font-extrabold text-slate-800 dark:text-slate-100">فاتورة مشتريات</h3>
              <div className="grid gap-2 md:grid-cols-3">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">المورد (أولاً)
                  <select className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" value={supplierId} onChange={(e) => setSupplierId(Number(e.target.value))}>
                    <option value={0}>اختر المورد...</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">رقم فاتورة المورد
                  <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" value={supplierInvoiceNumber} onChange={(e) => setSupplierInvoiceNumber(e.target.value)} placeholder="اختياري" />
                </label>
                <div className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] dark:bg-slate-800">
                  <div className="flex justify-between"><span>الإجمالي</span><span dir="ltr">{formatPiasters(totals.gross)}</span></div>
                  <div className="flex justify-between"><span>الخصم</span><span dir="ltr">{formatPiasters(totals.discount)}</span></div>
                  <div className="flex justify-between font-extrabold text-emerald-700 dark:text-emerald-300"><span>الصافي</span><span dir="ltr">{formatPiasters(totals.net)} ج.م</span></div>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">إضافة بند</h3>
                <div className="flex gap-1 text-[10px] font-bold">
                  <button type="button" onClick={() => setLine((p) => ({ ...p, priceMode: 'purchase' }))} className={`rounded px-2 py-1 ${line.priceMode === 'purchase' ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>إدخال سعر الشراء</button>
                  <button type="button" onClick={() => setLine((p) => ({ ...p, priceMode: 'discount' }))} className={`rounded px-2 py-1 ${line.priceMode === 'discount' ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>إدخال الخصم</button>
                </div>
              </div>
              <div className="grid gap-2 md:grid-cols-4">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 md:col-span-2">الصنف (باركود/بحث)
                  <input id="purchase-item" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" value={line.itemQuery} onChange={(e) => void searchItems(e.target.value)} placeholder="ابحث بالاسم أو الباركود ثم اختر الصنف" onKeyDown={(e) => { if (e.key === 'Enter' && itemResults[0]) { e.preventDefault(); pickItem(itemResults[0]); document.getElementById('purchase-qty')?.focus(); } }} />
                  {itemResults.length > 0 && (
                    <div className="mt-1 max-h-36 overflow-auto rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
                      {itemResults.map((it) => <button key={it.id} type="button" onClick={() => { pickItem(it); window.setTimeout(() => document.getElementById('purchase-qty')?.focus(), 0); }} className="block w-full px-3 py-2 text-right text-[11px] hover:bg-emerald-50 dark:hover:bg-slate-700">{it.nameAr} <span className="text-slate-400" dir="ltr">{formatPiasters(it.salePricePiasters)}</span></button>)}
                    </div>
                  )}
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">رقم التشغيلة (اختياري)
                  <input id="purchase-batch" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" value={line.batchNumber} onChange={(e) => setLine((p) => ({ ...p, batchNumber: e.target.value }))} placeholder="يمكن تجاهله" />
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">الكمية (وحدة صغرى)
                  <input id="purchase-qty" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" value={line.quantity} onChange={(e) => recalcDiscountOrPurchase({ quantity: e.target.value })} onKeyDown={(e) => onLineKeyDown(e, 'purchase-bonus')} inputMode="numeric" />
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">البونص
                  <input id="purchase-bonus" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" value={line.bonus} onChange={(e) => recalcDiscountOrPurchase({ bonus: e.target.value })} onKeyDown={(e) => onLineKeyDown(e, line.priceMode === 'discount' ? 'purchase-discount' : 'purchase-price')} inputMode="numeric" />
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">سعر الشراء للوحدة (ج.م)
                  <input id="purchase-price" className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs dark:bg-slate-800 ${line.priceMode === 'purchase' ? 'border-emerald-400 dark:border-emerald-600' : 'border-slate-300 dark:border-slate-600'}`} value={line.unitPurchasePrice} onChange={(e) => recalcDiscountOrPurchase({ unitPurchasePrice: e.target.value, priceMode: 'purchase' })} onFocus={() => setLine((p) => ({ ...p, priceMode: 'purchase' }))} onKeyDown={(e) => onLineKeyDown(e, 'purchase-expiry')} />
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">الخصم الكلي (ج.م)
                  <input id="purchase-discount" className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs dark:bg-slate-800 ${line.priceMode === 'discount' ? 'border-emerald-400 dark:border-emerald-600' : 'border-slate-300 dark:border-slate-600'}`} value={line.discount} onChange={(e) => recalcDiscountOrPurchase({ discount: e.target.value, priceMode: 'discount' })} onFocus={() => setLine((p) => ({ ...p, priceMode: 'discount' }))} onKeyDown={(e) => onLineKeyDown(e, 'purchase-expiry')} />
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">تاريخ الصلاحية (229 = 02/2029)
                  <input id="purchase-expiry" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-600 dark:bg-slate-800" value={line.expiry} onChange={(e) => setLine((p) => ({ ...p, expiry: e.target.value }))} onBlur={() => setLine((p) => ({ ...p, expiry: normalizeExpiryDisplay(p.expiry) }))} onKeyDown={(e) => onLineKeyDown(e, 'purchase-add')} placeholder="229 أو 02/2029" />
                </label>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">سعر الجمهور (ثابت من الصنف)
                  <input id="purchase-sale" readOnly tabIndex={-1} title="سعر الجمهور ثابت في بطاقة الصنف ولا يتغيّر في كل فاتورة" className="mt-1 w-full cursor-default rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-400" value={line.unitSalePrice} placeholder="يُملأ تلقائياً عند اختيار الصنف" />
                </label>
                <div className="flex items-end">
                  <button id="purchase-add" type="button" onClick={addLine} className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700"><Plus className="h-3.5 w-3.5" />إضافة البند</button>
                </div>
              </div>
              {linePreview && !('error' in linePreview) && (
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  تكلفة الوحدة الفعلية بعد البونص/الخصم: <span className="font-bold text-emerald-700 dark:text-emerald-300" dir="ltr">{formatPiasters(linePreview.unitCosts[0] ?? 0)} ج.م</span>
                  {' · '}إجمالي الوحدات (شامل البونص): <span className="font-bold" dir="ltr">{linePreview.totalUnits}</span>
                  {' · '}صافي البند: <span className="font-bold" dir="ltr">{formatPiasters(linePreview.netPiasters)} ج.م</span>
                </p>
              )}
              {linePreview && 'error' in linePreview && <p className="mt-2 text-[11px] font-bold text-rose-600">{linePreview.error}</p>}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <h3 className="mb-2 text-sm font-extrabold text-slate-800 dark:text-slate-100">بنود الفاتورة</h3>
              <div className="overflow-auto">
                <table className="w-full text-right text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <tr><th className="px-2 py-2">الصنف</th><th className="px-2 py-2">تشغيلة</th><th className="px-2 py-2">صلاحية</th><th className="px-2 py-2">كمية</th><th className="px-2 py-2">بونص</th><th className="px-2 py-2">خصم</th><th className="px-2 py-2">تكلفة/وحدة</th><th className="px-2 py-2">صافي</th><th className="px-2 py-2"></th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {lines.map((l, i) => (
                      <tr key={`${l.itemId}-${i}`}>
                        <td className="px-2 py-2 font-semibold">{lineLabels[i]?.name ?? l.itemId}</td>
                        <td className="px-2 py-2" dir="ltr">{lineLabels[i]?.batchDisplay ?? (l.batchNumber || '—')}</td>
                        <td className="px-2 py-2" dir="ltr">{l.expiryDate.slice(0, 7)}</td>
                        <td className="px-2 py-2" dir="ltr">{l.quantityMinor}</td>
                        <td className="px-2 py-2" dir="ltr">{l.bonusQuantityMinor}</td>
                        <td className="px-2 py-2" dir="ltr">{formatPiasters(l.discountPiasters)}</td>
                        <td className="px-2 py-2 font-bold text-emerald-700 dark:text-emerald-300" dir="ltr">{formatPiasters(lineLabels[i]?.unitCost ?? 0)}</td>
                        <td className="px-2 py-2" dir="ltr">{formatPiasters(lineLabels[i]?.net ?? 0)}</td>
                        <td className="px-2 py-2"><button type="button" onClick={() => { setLines((p) => p.filter((_, idx) => idx !== i)); setLineLabels((p) => p.filter((_, idx) => idx !== i)); }} className="text-rose-500 hover:text-rose-700">حذف</button></td>
                      </tr>
                    ))}
                    {!lines.length && <tr><td colSpan={9} className="px-3 py-6 text-center text-slate-400">لم تُضف بنوداً بعد.</td></tr>}
                  </tbody>
                </table>
              </div>
              {error && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">{error}</p>}
              {message && <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{message}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => void saveInvoice('draft')} className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"><Save className="h-3.5 w-3.5" />حفظ مسودة</button>
                <button type="button" disabled={busy} onClick={() => void saveInvoice('post')} className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"><PackagePlus className="h-3.5 w-3.5" />اعتماد الفاتورة (تحديث الرصيد)</button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
