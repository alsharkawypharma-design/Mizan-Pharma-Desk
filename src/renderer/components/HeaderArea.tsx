import { Pencil } from 'lucide-react';
import logoUrl from '../../../assets/mizan-logo.jpeg';
import { getIcon } from '../lib/icons';
import type { AppConfig, PharmacyBrand } from '../types';

interface HeaderAreaProps {
  header: AppConfig['header'];
  app: AppConfig['app'];
  brand: PharmacyBrand;
  onEditBrand: () => void;
}

export function HeaderArea({ header, app, brand, onEditBrand }: HeaderAreaProps) {
  const RightIcon = getIcon(header.rightIcon);

  return (
    <section
      className="flex min-h-0 flex-[0.85] items-center justify-between rounded-2xl border border-slate-200/80 bg-white/80 px-6 shadow-sm backdrop-blur dark:border-slate-700 dark:bg-slate-900/70"
      aria-label="ترويسة البرنامج"
    >
      <button
        type="button"
        onClick={onEditBrand}
        title="اضغط لتعديل اسم الصيدلية واللوجو"
        className="group flex items-center gap-3 rounded-xl p-1 text-right transition-colors hover:bg-slate-50 dark:hover:bg-slate-800"
      >
        <span className="relative flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 text-white shadow-md sm:h-14 sm:w-14">
          {brand.logoDataUrl ? (
            <img
              src={brand.logoDataUrl}
              alt="لوجو الصيدلية"
              className="h-full w-full bg-white object-contain"
            />
          ) : (
            <RightIcon className="h-7 w-7 sm:h-8 sm:w-8" />
          )}
          <Pencil className="absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 rounded-full bg-slate-900/70 p-0.5 text-white opacity-0 transition-opacity group-hover:opacity-100" />
        </span>
        <span>
          <span className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            بيانات الصيدلية
          </span>
          <span className="block text-xl font-extrabold text-slate-800 dark:text-white sm:text-2xl">
            {brand.name}
          </span>
        </span>
      </button>

      <div className="flex items-center gap-3">
        <div className="text-left">
          <h2 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            {header.leftTitle}
          </h2>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {header.leftSubtitle} {app.version}
          </p>
        </div>
        <img
          src={logoUrl}
          alt={app.name}
          className="h-14 w-14 rounded-xl object-contain shadow-sm ring-1 ring-slate-200 dark:ring-slate-700 sm:h-16 sm:w-16"
        />
      </div>
    </section>
  );
}
