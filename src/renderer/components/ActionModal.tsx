import { useEffect } from 'react';
import { MousePointerClick, ShieldAlert, X } from 'lucide-react';
import type { ActionRequest } from '../types';

interface ActionModalProps {
  request: ActionRequest | null;
  onClose: () => void;
}

export function ActionModal({ request, onClose }: ActionModalProps) {
  useEffect(() => {
    if (!request) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [request, onClose]);

  if (!request) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="action-modal-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                request.denied
                  ? 'bg-rose-50 text-rose-600 dark:bg-rose-950 dark:text-rose-300'
                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
              }`}
            >
              {request.denied ? <ShieldAlert className="h-5 w-5" /> : <MousePointerClick className="h-5 w-5" />}
            </span>
            <h3 id="action-modal-title" className="text-base font-extrabold text-slate-900 dark:text-white">
              {request.label}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {request.denied ? (
          <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold leading-relaxed text-rose-700 dark:bg-rose-950 dark:text-rose-300">
            {request.denied}
          </p>
        ) : (
          <>
            <p className="mt-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              هذا القسم جاهز للربط في المهام القادمة. تم تسجيل الأمر المطلوب:
            </p>
            <code
              dir="ltr"
              className="mt-2 block rounded-lg bg-slate-100 px-3 py-2 text-left text-xs font-semibold text-emerald-700 dark:bg-slate-800 dark:text-emerald-300"
            >
              {request.action}
            </code>
          </>
        )}

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-4 py-1.5 text-xs font-bold text-white transition-colors hover:bg-slate-700 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
