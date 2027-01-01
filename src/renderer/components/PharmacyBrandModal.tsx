import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2, X } from 'lucide-react';
import { readLogoFile } from '../lib/pharmacyBrand';
import type { PharmacyBrand } from '../types';

interface PharmacyBrandModalProps {
  open: boolean;
  brand: PharmacyBrand;
  onSave: (brand: PharmacyBrand) => boolean;
  onClose: () => void;
}

export function PharmacyBrandModal({ open, brand, onSave, onClose }: PharmacyBrandModalProps) {
  const [name, setName] = useState(brand.name);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(brand.logoDataUrl);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(brand.name);
    setLogoDataUrl(brand.logoDataUrl);
    setError('');
  }, [open, brand]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      setLogoDataUrl(await readLogoFile(file));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ما قدرناش نقرأ الصورة');
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('اكتب اسم الصيدلية أولاً');
      return;
    }
    if (!onSave({ name: trimmed, logoDataUrl })) {
      setError('مساحة الحفظ ممتلئة، جرّب لوجو أصغر');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pharmacy-brand-title"
      >
        <div className="flex items-center justify-between gap-3">
          <h3
            id="pharmacy-brand-title"
            className="text-base font-extrabold text-slate-900 dark:text-white"
          >
            بيانات الصيدلية
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="mt-4 block text-xs font-bold text-slate-700 dark:text-slate-200">
          اسم الصيدلية
          <input
            type="text"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError('');
            }}
            maxLength={60}
            autoFocus
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:focus:ring-emerald-950"
          />
        </label>

        <div className="mt-4">
          <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">
            لوجو الصيدلية
          </span>
          <div className="mt-2 flex items-center gap-3">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
              {logoDataUrl ? (
                <img src={logoDataUrl} alt="لوجو الصيدلية" className="h-full w-full object-contain" />
              ) : (
                <span className="text-[10px] text-slate-400">بدون لوجو</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
                aria-label="اختيار ملف اللوجو"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                اختيار لوجو
              </button>
              {logoDataUrl && (
                <button
                  type="button"
                  onClick={() => setLogoDataUrl(null)}
                  className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  إزالة
                </button>
              )}
            </div>
          </div>
        </div>

        {error && <p className="mt-3 text-xs font-semibold text-rose-600 dark:text-rose-400">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-1.5 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            إلغاء
          </button>
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white transition-colors hover:bg-emerald-700"
          >
            حفظ
          </button>
        </div>
      </form>
    </div>
  );
}
