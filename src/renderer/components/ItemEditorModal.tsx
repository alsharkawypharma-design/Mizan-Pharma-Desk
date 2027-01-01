import { useEffect, useState } from 'react';
import { PackagePlus, Save, X } from 'lucide-react';
import type { ItemInput, ItemSummary } from '../../shared/items';
import { formatPiasters } from '../../shared/units';

interface ItemEditorModalProps {
  open: boolean;
  item: ItemSummary | null;
  onSave: (input: ItemInput, itemId?: number) => Promise<string | null>;
  onClose: () => void;
}

function emptyInput(): ItemInput {
  return {
    nameAr: '',
    nameEn: '',
    shortCode: '',
    activeIngredient: '',
    strength: '',
    dosageForm: '',
    company: '',
    category: '',
    majorUnitName: 'علبة',
    minorUnitName: 'شريط',
    unitsPerMajor: 3,
    salePriceInput: '',
    salePrice2Input: '',
    reorderLevelMinor: 0,
    shelfLocation: '',
    isRefrigerated: false,
    isSchedule: false,
    barcodes: [],
  };
}

function fromItem(item: ItemSummary): ItemInput {
  return {
    nameAr: item.nameAr,
    nameEn: item.nameEn,
    shortCode: item.shortCode,
    activeIngredient: item.activeIngredient,
    strength: item.strength,
    dosageForm: item.dosageForm,
    company: item.company,
    category: item.category,
    majorUnitName: item.majorUnitName,
    minorUnitName: item.minorUnitName,
    unitsPerMajor: item.unitsPerMajor,
    salePriceInput: formatPiasters(item.salePricePiasters),
    salePrice2Input: formatPiasters(item.salePrice2Piasters),
    reorderLevelMinor: item.reorderLevelMinor,
    shelfLocation: item.shelfLocation,
    isRefrigerated: item.isRefrigerated,
    isSchedule: item.isSchedule,
    barcodes: item.barcodes,
  };
}

export function ItemEditorModal({ open, item, onSave, onClose }: ItemEditorModalProps) {
  const [form, setForm] = useState<ItemInput>(emptyInput);
  const [barcodeText, setBarcodeText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initial = item ? fromItem(item) : emptyInput();
    setForm(initial);
    setBarcodeText(initial.barcodes.join('\n'));
    setError('');
  }, [open, item]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const set = <K extends keyof ItemInput>(key: K, value: ItemInput[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError('');
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const message = await onSave(
        { ...form, barcodes: barcodeText.split(/[\s,،;؛]+/).filter(Boolean) },
        item?.id,
      );
      if (message) setError(message);
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    'mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:focus:ring-emerald-950';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={() => !busy && onClose()}
      role="presentation"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-editor-title"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <PackagePlus className="h-5 w-5 text-emerald-600" />
            <h3 id="item-editor-title" className="text-sm font-extrabold text-slate-900 dark:text-white">
              {item ? `تعديل الصنف: ${item.nameAr}` : 'إضافة صنف جديد'}
            </h3>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              الاسم العربي *
              <input className={inputClass} value={form.nameAr} onChange={(e) => set('nameAr', e.target.value)} required autoFocus />
            </label>
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              الاسم الإنجليزي
              <input className={inputClass} dir="ltr" value={form.nameEn} onChange={(e) => set('nameEn', e.target.value)} />
            </label>
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              الكود المختصر
              <input className={inputClass} dir="ltr" value={form.shortCode} onChange={(e) => set('shortCode', e.target.value)} />
            </label>
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              المادة الفعالة
              <input className={inputClass} dir="ltr" value={form.activeIngredient} onChange={(e) => set('activeIngredient', e.target.value)} />
            </label>
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              التركيز
              <input className={inputClass} dir="ltr" value={form.strength} onChange={(e) => set('strength', e.target.value)} placeholder="500 mg" />
            </label>
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              الشكل الدوائي
              <input className={inputClass} value={form.dosageForm} onChange={(e) => set('dosageForm', e.target.value)} placeholder="قرص" />
            </label>
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              الشركة
              <input className={inputClass} value={form.company} onChange={(e) => set('company', e.target.value)} />
            </label>
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              المجموعة
              <input className={inputClass} value={form.category} onChange={(e) => set('category', e.target.value)} />
            </label>
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              مكان الرف
              <input className={inputClass} dir="ltr" value={form.shelfLocation} onChange={(e) => set('shelfLocation', e.target.value)} placeholder="A1" />
            </label>
          </div>

          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
            <p className="mb-3 text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300">
              الوحدات والتحويل والسعر
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                الوحدة الكبرى
                <input className={inputClass} value={form.majorUnitName} onChange={(e) => set('majorUnitName', e.target.value)} />
              </label>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                الوحدة الصغرى
                <input className={inputClass} value={form.minorUnitName} onChange={(e) => set('minorUnitName', e.target.value)} />
              </label>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                عدد الصغرى في الكبرى *
                <input
                  className={inputClass}
                  type="number"
                  min={1}
                  step={1}
                  value={form.unitsPerMajor}
                  onChange={(e) => set('unitsPerMajor', Number(e.target.value))}
                />
              </label>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                سعر البيع 1 (ج.م) *
                <input className={inputClass} dir="ltr" inputMode="decimal" value={form.salePriceInput} onChange={(e) => set('salePriceInput', e.target.value)} placeholder="15.50" />
              </label>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                سعر البيع 2 (ج.م)
                <input className={inputClass} dir="ltr" inputMode="decimal" value={form.salePrice2Input} onChange={(e) => set('salePrice2Input', e.target.value)} placeholder="اتركه فارغاً = نفس السعر 1" />
              </label>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                حد الطلب (أصغر وحدة)
                <input className={inputClass} type="number" min={0} step={1} value={form.reorderLevelMinor} onChange={(e) => set('reorderLevelMinor', Number(e.target.value))} />
              </label>
            </div>
            <p className="mt-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              1 {form.majorUnitName || 'علبة'} = {Number(form.unitsPerMajor) || 0} {form.minorUnitName || 'شريط'} · الرصيد يُعرض «الكبرى:الصغرى» · السعران للبيع ويبدأون متساويين عند الاستيراد
            </p>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              الباركودات (واحد في كل سطر، يُمكن إضافة GTIN من 14 رقم)
              <textarea
                className={`${inputClass} font-mono`}
                dir="ltr"
                rows={3}
                value={barcodeText}
                onChange={(e) => {
                  setBarcodeText(e.target.value);
                  setError('');
                }}
                placeholder={'6221000000011\n6221000000099'}
              />
            </label>
            <div className="flex flex-col justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/60">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                <input type="checkbox" checked={form.isRefrigerated} onChange={(e) => set('isRefrigerated', e.target.checked)} className="h-4 w-4 accent-emerald-600" />
                صنف ثلاجة
              </label>
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                <input type="checkbox" checked={form.isSchedule} onChange={(e) => set('isSchedule', e.target.checked)} className="h-4 w-4 accent-emerald-600" />
                صنف جدول
              </label>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                الإيقاف لا يحذف الصنف، ويُسجَّل كل تغيير في سجل المراجعة وسجل الأسعار.
              </p>
            </div>
          </div>

          {error && (
            <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
              {error}
            </p>
          )}
        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-700">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {busy ? 'جارٍ الحفظ...' : 'حفظ الصنف'}
          </button>
        </div>
      </form>
    </div>
  );
}
