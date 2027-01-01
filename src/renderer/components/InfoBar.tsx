import { CalendarDays, Globe2, Hash, LogIn, LogOut, Phone, Store } from 'lucide-react';
import { ROLE_LABEL_AR, type AuthUser } from '../../shared/permissions';
import type { AppConfig } from '../types';

interface InfoBarProps {
  pharmacy: AppConfig['pharmacy'];
  loginLabel: string;
  dateText: string;
  user: AuthUser | null;
  onLogin: () => void;
  onLogout: () => void;
}

export function InfoBar({ pharmacy, loginLabel, dateText, user, onLogin, onLogout }: InfoBarProps) {
  const fields = [
    { icon: Hash, label: 'كود الصيدلية', value: pharmacy.code },
    { icon: Globe2, label: 'الدولة', value: pharmacy.country },
    { icon: Store, label: 'اسم الصيدلية', value: pharmacy.name },
    { icon: Phone, label: 'الهاتف', value: pharmacy.phone },
    { icon: CalendarDays, label: 'التاريخ', value: dateText },
  ];

  return (
    <section
      className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-emerald-100 bg-emerald-50/70 px-4 dark:border-slate-700 dark:bg-slate-800/70"
      aria-label="بيانات الصيدلية"
    >
      <div className="flex min-w-0 items-center gap-4 overflow-hidden">
        {fields.map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex shrink-0 items-center gap-1.5 text-xs">
            <Icon className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
            <span className="text-slate-500 dark:text-slate-400">{label}:</span>
            <span className="font-bold text-slate-800 dark:text-slate-100">{value}</span>
          </div>
        ))}
      </div>

      {user ? (
        <div className="flex shrink-0 items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-slate-800 shadow-sm dark:bg-slate-900 dark:text-slate-100">
            {user.fullName}
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              {ROLE_LABEL_AR[user.role]}
            </span>
          </span>
          <button
            type="button"
            onClick={onLogout}
            title="تسجيل الخروج"
            className="flex items-center gap-1 rounded-lg bg-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:bg-rose-100 hover:text-rose-700 dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-rose-950 dark:hover:text-rose-300"
          >
            <LogOut className="h-3.5 w-3.5" />
            خروج
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={onLogin}
          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700"
        >
          <LogIn className="h-3.5 w-3.5" />
          {loginLabel}
        </button>
      )}
    </section>
  );
}
