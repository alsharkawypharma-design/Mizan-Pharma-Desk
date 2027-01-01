import { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import type { AppConfig } from '../types';

interface TitleBarProps {
  app: AppConfig['app'];
}

export function TitleBar({ app }: TitleBarProps) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let active = true;
    void window.mizanWindow?.isMaximized().then((value) => {
      if (active) setMaximized(value);
    });
    return () => {
      active = false;
    };
  }, []);

  const controls = [
    { label: 'تصغير', icon: Minus, onClick: () => window.mizanWindow?.minimize() },
    {
      label: maximized ? 'استعادة' : 'تكبير',
      icon: maximized ? Copy : Square,
      onClick: () => {
        window.mizanWindow?.maximize();
        setMaximized((prev) => !prev);
      },
    },
    { label: 'إغلاق', icon: X, onClick: () => window.mizanWindow?.close(), danger: true },
  ];

  return (
    <header
      className="app-drag flex h-9 shrink-0 items-center justify-between border-b border-slate-200/80 bg-slate-900 px-3 text-slate-100 dark:border-slate-700 dark:bg-slate-950"
      aria-label="شريط عنوان النافذة"
    >
      <div className="flex items-center gap-2 text-xs font-semibold tracking-wide">
        <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
        <span>
          {app.name} - {app.subtitle} {app.version}
        </span>
      </div>

      <div className="no-drag flex items-center gap-1">
        {controls.map(({ label, icon: Icon, onClick, danger }) => (
          <button
            key={label}
            type="button"
            title={label}
            aria-label={label}
            onClick={onClick}
            className={`flex h-7 w-8 items-center justify-center rounded transition-colors ${
              danger ? 'hover:bg-rose-600' : 'hover:bg-slate-700'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>
    </header>
  );
}
