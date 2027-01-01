import { Headphones, Phone, Send } from 'lucide-react';
import logoUrl from '../../../assets/mizan-logo.jpeg';
import type { AppConfig } from '../types';

interface FooterProps {
  app: AppConfig['app'];
  customerService: AppConfig['customerService'];
  footer: AppConfig['footer'];
}

export function Footer({ app, customerService, footer }: FooterProps) {
  return (
    <footer
      className="flex h-11 shrink-0 items-center justify-between gap-4 border-t border-slate-200 bg-white px-4 dark:border-slate-700 dark:bg-slate-900"
      aria-label="الفوتر"
    >
      <div className="flex items-center gap-2 text-left">
        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
          {footer.serviceTitle}
        </span>
        <span className="flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300">
          <Send className="h-3 w-3" />
          {customerService.telegram}
        </span>
        {customerService.phones.map((phone) => (
          <span
            key={phone}
            className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
          >
            <Phone className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
            {phone}
          </span>
        ))}
        <Headphones className="h-3.5 w-3.5 text-slate-400" />
      </div>

      <div className="flex items-center gap-2 text-left">
        <img src={logoUrl} alt={app.name} className="h-7 w-7 rounded-md object-contain" />
        <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
          {app.name}
        </span>
        <span className="text-[11px] text-slate-400">|</span>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          {footer.pathTitle}: {app.path}
        </span>
      </div>
    </footer>
  );
}
