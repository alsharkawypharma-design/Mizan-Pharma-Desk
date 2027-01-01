import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Barcode,
  CircleCheck,
  Eye,
  FileDown,
  PackageSearch,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type { ImportReport, ImportResult } from '../../shared/import';
import type { ItemInput, ItemSearchResponse, ItemSummary, SearchMode } from '../../shared/items';
import { formatPiasters } from '../../shared/units';
import { ImportReportModal } from './ImportReportModal';
import { ItemDetailsView } from './ItemDetailsView';
import { ItemEditorModal } from './ItemEditorModal';

type SearchGroup = 'all' | 'barcode' | 'datamatrix' | 'text';
type TextField = 'name' | 'price' | 'ingredient' | 'shortCode';

interface ItemsWorkspaceProps {
  canEdit: boolean;
  onClose: () => void;
}

const EXPIRY_BADGE = {
  expired: { text: 'منتهي', className: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' },
  near: { text: 'قريب', className: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  ok: { text: 'سليم', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  none: { text: '—', className: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400' },
};

const GROUP_LABELS: Array<{ key: SearchGroup; label: string; icon: typeof Search }> = [
  { key: 'all', label: 'بحث شامل', icon: Search },
  { key: 'barcode', label: 'باركود عادي', icon: Barcode },
  { key: 'datamatrix', label: 'Data Matrix', icon: QrCode },
  { key: 'text', label: 'بحث بالتفاصيل', icon: ScanLine },
];

const TEXT_FIELDS: Array<{ key: TextField; label: string; placeholder: string }> = [
  { key: 'name', label: 'الاسم', placeholder: 'اكتب الاسم العربي أو الإنجليزي...' },
  { key: 'price', label: 'السعر', placeholder: 'اكتب السعر بالجنيه مثلاً 15.50...' },
  { key: 'ingredient', label: 'المادة الفعالة', placeholder: 'اكتب المادة الفعالة...' },
  { key: 'shortCode', label: 'الكود المختصر', placeholder: 'اكتب الكود المختصر...' },
];

export function ItemsWorkspace({ canEdit, onClose }: ItemsWorkspaceProps) {
  const [group, setGroup] = useState<SearchGroup>('all');
  const [textField, setTextField] = useState<TextField>('name');
  const [query, setQuery] = useState('');
  const [includeDisabled, setIncludeDisabled] = useState(false);
  const [response, setResponse] = useState<ItemSearchResponse>({ items: [] });
  const [detailsId, setDetailsId] = useState<number | null>(null);
  const [details, setDetails] = useState<Awaited<ReturnType<NonNullable<Window['mizanItems']>['getDetails']>>>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ItemSummary | null>(null);
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const [importError, setImportError] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const effectiveMode: SearchMode = group === 'text' ? textField : group;

  const runSearch = useCallback(
    async (mode: SearchMode = effectiveMode, text: string = query, withDisabled: boolean = includeDisabled) => {
      if (!window.mizanItems) {
        setError('خدمة الأصناف غير متاحة');
        return;
      }
      setLoading(true);
      try {
        const result = await window.mizanItems.search(text, mode, withDisabled);
        setResponse(result);
        setError('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر البحث');
      } finally {
        setLoading(false);
      }
    },
    [effectiveMode, query, includeDisabled],
  );

  useEffect(() => {
    void runSearch('all', '');
    // تحميل القائمة الأولية مرة واحدة عند فتح الشاشة
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (importReport) setImportReport(null);
      else if (!editorOpen) {
        if (detailsId !== null) {
          setDetailsId(null);
          setDetails(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailsId, editorOpen, importReport, onClose]);

  const loadDetails = async (itemId: number) => {
    if (!window.mizanItems) return;
    setLoading(true);
    try {
      const result = await window.mizanItems.getDetails(itemId);
      setDetails(result);
      setDetailsId(result ? itemId : null);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الصنف');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (input: ItemInput, itemId?: number): Promise<string | null> => {
    if (!window.mizanItems) return 'خدمة الأصناف غير متاحة';
    const result = await window.mizanItems.save(input, itemId);
    if (!result.ok || !result.itemId) return result.error ?? 'تعذر حفظ الصنف';
    setEditorOpen(false);
    await runSearch();
    await loadDetails(result.itemId);
    return null;
  };

  const handleToggleDisabled = async (item: ItemSummary) => {
    if (!window.mizanItems) return;
    const result = await window.mizanItems.setDisabled(item.id, !item.isDisabled);
    if (!result.ok) {
      setError(result.error ?? 'تعذر تحديث حالة الصنف');
      return;
    }
    await runSearch();
    if (detailsId === item.id) await loadDetails(item.id);
  };

  const handleImportTemplate = async () => {
    if (!window.mizanItems) return;
    setImportError('');
    const result = await window.mizanItems.importTemplate();
    if (!result.ok && !result.canceled) setImportError(result.error ?? 'تعذر تنزيل النموذج');
  };

  const handleImportFile = async (filePath?: string) => {
    if (!window.mizanItems) return;
    setImporting(true);
    setImportError('');
    try {
      const result: ImportResult = await window.mizanItems.importFile(filePath);
      if (result.canceled) return;
      if (!result.ok) {
        setImportError(result.error ?? 'تعذر استيراد الملف');
        return;
      }
      setImportReport(result.report);
      setDetailsId(null);
      setDetails(null);
      await runSearch();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'تعذر استيراد الملف');
    } finally {
      setImporting(false);
    }
  };

  const placeholder = group === 'text'
    ? TEXT_FIELDS.find((field) => field.key === textField)?.placeholder ?? ''
    : group === 'datamatrix'
      ? 'الصق محتوى Data Matrix (مثال: \x1d011234567890123421SERIAL1728123110BATCH01)...'
      : group === 'barcode'
        ? 'امسح أو اكتب الباركود / GTIN...'
        : 'اكتب الاسم، السعر، المادة الفعالة، الكود المختصر أو الباركود...';

  return (
    <div
      className="fixed inset-x-0 bottom-0 top-9 z-40 flex flex-col bg-slate-100 p-3 dark:bg-slate-950"
      dir="rtl"
      aria-label="الأصناف والبحث"
    >
      {details && detailsId !== null ? (
        <ItemDetailsView
          details={details}
          canEdit={canEdit}
          onBack={() => {
            setDetailsId(null);
            setDetails(null);
          }}
          onEdit={() => {
            setEditingItem(details.item);
            setEditorOpen(true);
          }}
          onToggleDisabled={() => void handleToggleDisabled(details.item)}
          onSelectItem={(id) => void loadDetails(id)}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <PackageSearch className="h-5 w-5 text-emerald-600" />
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">الأصناف والبحث</h2>
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                {response.items.length} صنف
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleImportTemplate()}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    نموذج Excel
                  </button>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => void handleImportFile()}
                    className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-sky-700 disabled:opacity-60"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {importing ? 'جارٍ الاستيراد...' : 'استيراد Excel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingItem(null);
                      setEditorOpen(true);
                    }}
                    className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    إضافة صنف
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق شاشة الأصناف"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void runSearch();
            }}
            className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap gap-1.5">
                {GROUP_LABELS.map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setGroup(key);
                      if (query.trim()) void runSearch(key === 'text' ? textField : key, query);
                    }}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                      group === key
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>
              {group === 'text' && (
                <select
                  value={textField}
                  onChange={(event) => {
                    const next = event.target.value as TextField;
                    setTextField(next);
                    if (query.trim()) void runSearch(next, query);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                  aria-label="حقل البحث"
                >
                  {TEXT_FIELDS.map((field) => (
                    <option key={field.key} value={field.key}>{field.label}</option>
                  ))}
                </select>
              )}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <div className="flex min-w-[240px] flex-1 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-100 dark:border-slate-600 dark:bg-slate-800 dark:focus-within:ring-emerald-950">
                <Search className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={placeholder}
                  autoFocus
                  className="w-full bg-transparent text-xs font-semibold text-slate-900 outline-none dark:text-white"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      void runSearch(effectiveMode, '');
                    }}
                    aria-label="مسح البحث"
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={loading}
                className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-700 disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                بحث
              </button>
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={includeDisabled}
                  onChange={(event) => {
                    setIncludeDisabled(event.target.checked);
                    void runSearch(effectiveMode, query, event.target.checked);
                  }}
                  className="h-3.5 w-3.5 accent-emerald-600"
                />
                عرض الموقوف
              </label>
            </div>

            {response.scanned?.kind === 'datamatrix' && (
              <div className="mt-2 flex flex-wrap gap-2 rounded-lg bg-sky-50 px-3 py-1.5 text-[11px] font-bold text-sky-800 dark:bg-sky-950 dark:text-sky-200" dir="ltr">
                <span>Data Matrix</span>
                {response.scanned.gtin && <span>GTIN: {response.scanned.gtin}</span>}
                {response.scanned.serial && <span>Serial: {response.scanned.serial}</span>}
                {response.scanned.batchNumber && <span>Batch: {response.scanned.batchNumber}</span>}
                {response.scanned.expiryDate && <span>Expiry: {response.scanned.expiryDate}</span>}
              </div>
            )}
            {response.message && (
              <p className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                {response.message}
              </p>
            )}
            {error && (
              <p className="mt-2 rounded-lg bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                {error}
              </p>
            )}
            {importError && (
              <p className="mt-2 rounded-lg bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                {importError}
              </p>
            )}
          </form>

          <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900">
            {response.items.length ? (
              <table className="w-full text-right text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[11px] font-extrabold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2">الصنف</th>
                    <th className="px-3 py-2">المادة الفعالة / الكود</th>
                    <th className="px-3 py-2">السعر 1 / السعر 2</th>
                    <th className="px-3 py-2">الرصيد (كبرى:صغرى)</th>
                    <th className="px-3 py-2">الصلاحية الأقرب</th>
                    <th className="px-3 py-2">الرف</th>
                    <th className="px-3 py-2">الباركود</th>
                    <th className="px-3 py-2">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {response.items.map((item) => (
                    <tr
                      key={item.id}
                      className="cursor-pointer font-semibold text-slate-800 transition-colors hover:bg-emerald-50/60 dark:text-slate-200 dark:hover:bg-emerald-950/30"
                      onClick={() => void loadDetails(item.id)}
                    >
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <span>{item.nameAr}</span>
                          {item.isDisabled && (
                            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                              موقوف
                            </span>
                          )}
                          {item.isSchedule && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                              جدول
                            </span>
                          )}
                        </div>
                        {item.nameEn && <div className="text-[10px] text-slate-400" dir="ltr">{item.nameEn}</div>}
                      </td>
                      <td className="px-3 py-2 text-[11px]">
                        <div dir="ltr">{item.activeIngredient || '—'}</div>
                        {item.shortCode && <div className="font-mono text-[10px] text-slate-400" dir="ltr">{item.shortCode}</div>}
                      </td>
                      <td className="px-3 py-2 font-extrabold text-emerald-700 dark:text-emerald-300" dir="ltr">
                        <div>{formatPiasters(item.salePricePiasters)}</div>
                        <div className="text-[10px] font-semibold text-slate-400">2: {formatPiasters(item.salePrice2Piasters)}</div>
                      </td>
                      <td className="px-3 py-2 font-extrabold" dir="ltr">{item.stockDisplay}</td>
                      <td className="px-3 py-2">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${EXPIRY_BADGE[item.expiryStatus].className}`} dir="ltr">
                          {item.nearestExpiry ?? '—'}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono" dir="ltr">{item.shelfLocation || '—'}</td>
                      <td className="px-3 py-2 font-mono text-[10px]" dir="ltr">{item.barcodes[0] ?? '—'}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1" onClick={(event) => event.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => void loadDetails(item.id)}
                            title="صفحة الصنف"
                            className="flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-300"
                          >
                            <Eye className="h-3 w-3" />
                            تفاصيل
                          </button>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingItem(item);
                                  setEditorOpen(true);
                                }}
                                title="تعديل"
                                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleDisabled(item)}
                                title={item.isDisabled ? 'تشغيل' : 'إيقاف'}
                                className="rounded-md p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950"
                              >
                                {item.isDisabled ? <CircleCheck className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-400">
                <PackageSearch className="h-8 w-8 opacity-40" />
                لا توجد أصناف مطابقة للبحث
              </div>
            )}
          </div>
        </div>
      )}

      <ItemEditorModal
        open={editorOpen}
        item={editingItem}
        onSave={handleSave}
        onClose={() => setEditorOpen(false)}
      />
      {importReport && (
        <ImportReportModal report={importReport} onClose={() => setImportReport(null)} />
      )}
    </div>
  );
}
