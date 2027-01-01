import { getIcon } from '../lib/icons';
import type { AppConfig, GridButtonConfig } from '../types';

interface DashboardGridProps {
  items: AppConfig['grid'];
  onSelect: (item: GridButtonConfig) => void;
}

export function DashboardGrid({ items, onSelect }: DashboardGridProps) {
  return (
    <section
      className="grid min-h-0 flex-1 grid-cols-3 grid-rows-3 gap-2.5 sm:gap-3.5"
      aria-label="الشبكة الرئيسية"
    >
      {items
        .filter((item) => item.visible)
        .map((item) => {
          const Icon = getIcon(item.icon);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item)}
              style={{ background: item.gradient }}
              className="group relative flex min-h-0 flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl text-white shadow-md transition-all duration-200 hover:-translate-y-1 hover:shadow-xl focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2 active:translate-y-0 active:scale-[0.99] dark:focus:ring-offset-slate-900"
              aria-label={item.label}
            >
              <span className="pointer-events-none absolute -left-8 -top-8 h-28 w-28 rounded-full bg-white/15 blur-xl transition-transform duration-300 group-hover:scale-150" />
              <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/10 to-transparent" />
              <span className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-white/20 backdrop-blur-sm transition-transform duration-200 group-hover:scale-110 sm:h-16 sm:w-16 lg:h-20 lg:w-20">
                <Icon className="h-7 w-7 sm:h-9 sm:w-9 lg:h-11 lg:w-11" strokeWidth={1.8} />
              </span>
              <span className="relative text-sm font-extrabold sm:text-base lg:text-xl">
                {item.label}
              </span>
            </button>
          );
        })}
    </section>
  );
}
