import { Clock3, Phone, Store, Wifi } from 'lucide-react';
import { formatTime } from '../lib/format';
import type { AppConfig } from '../types';

interface StatusBarProps {
  pharmacy: AppConfig['pharmacy'];
  statusBar: AppConfig['statusBar'];
  now: Date;
}

export function StatusBar({ pharmacy, statusBar, now }: StatusBarProps) {
  return (
    <div
      className="flex h-8 shrink-0 items-center justify-between gap-4 bg-slate-800 px-4 text-[11px] font-semibold text-slate-200 dark:bg-slate-950"
      aria-label="شريط الحالة"
    >
      <div className="flex items-center gap-2">
        <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
          <Wifi className="h-3 w-3" />
          {statusBar.connectedLabel} | {statusBar.connectedLabelEn}
        </span>
        <span className="flex items-center gap-1">
          <Phone className="h-3 w-3 text-slate-400" />
          {pharmacy.phone}
        </span>
        <span className="flex items-center gap-1">
          <Store className="h-3 w-3 text-slate-400" />
          {pharmacy.name}
        </span>
      </div>

      <div className="flex items-center gap-1 tabular-nums">
        <Clock3 className="h-3 w-3 text-emerald-400" />
        {formatTime(now)}
      </div>
    </div>
  );
}
