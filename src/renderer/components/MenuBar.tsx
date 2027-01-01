import type { AppConfig, MenuItemConfig } from '../types';

interface MenuBarProps {
  items: AppConfig['topMenus'];
  onSelect: (item: MenuItemConfig) => void;
}

export function MenuBar({ items, onSelect }: MenuBarProps) {
  return (
    <nav
      className="no-scrollbar flex h-10 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-900"
      aria-label="القوائم العلوية"
    >
      {items
        .filter((item) => item.visible)
        .map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item)}
            className="shrink-0 rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-emerald-50 hover:text-emerald-800 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-emerald-300"
          >
            {item.label}
          </button>
        ))}
    </nav>
  );
}
