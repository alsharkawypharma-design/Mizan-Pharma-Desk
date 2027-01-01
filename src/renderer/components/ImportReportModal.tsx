import { CircleCheck, FileSpreadsheet, X } from 'lucide-react';
import type { ImportReport, ImportRowIssue } from '../../shared/import';

interface ImportReportModalProps {
  report: ImportReport;
  onClose: () => void;
}

function IssueTable({ title, rows }: { title: string; rows: ImportRowIssue[] }) {
  if (!rows.length) return null;
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-[11px] font-extrabold text-slate-700 dark:text-slate-200">{title} ({rows.length})</p>
      <div className="max-h-40 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
        <table className="w-full text-right text-[11px]">
          <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
            <tr>
              <th className="px-2 py-1">الصف</th>
              <th className="px-2 py-1">الاسم</th>
              <th className="px-2 py-1">السبب</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((row, index) => (
              <tr key={`${row.row}-${index}`} className="font-semibold text-slate-800 dark:text-slate-200">
                <td className="px-2 py-1" dir="ltr">{row.row}</td>
                <td className="px-2 py-1">{row.name || '—'}</td>
                <td className="px-2 py-1 text-rose-700 dark:text-rose-300">{row.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ImportReportModal({ report, onClose }: ImportReportModalProps) {
  const skipped = report.duplicates.length + report.invalid.length;
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-report-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-700">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
            <h3 id="import-report-title" className="text-sm font-extrabold text-slate-900 dark:text-white">
              تقرير استيراد الأصناف
            </h3>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg bg-slate-100 px-3 py-2 dark:bg-slate-800">
              <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">صفوف البيانات</p>
              <p className="text-base font-extrabold text-slate-900 dark:text-white">{report.totalRows}</p>
            </div>
            <div className="rounded-lg bg-emerald-50 px-3 py-2 dark:bg-emerald-950/50">
              <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">تمت الإضافة</p>
              <p className="text-base font-extrabold text-emerald-800 dark:text-emerald-200">{report.added}</p>
            </div>
            <div className="rounded-lg bg-amber-50 px-3 py-2 dark:bg-amber-950/50">
              <p className="text-[10px] font-bold text-amber-700 dark:text-amber-300">مكرر / متخطّى</p>
              <p className="text-base font-extrabold text-amber-800 dark:text-amber-200">{skipped}</p>
            </div>
            <div className="rounded-lg bg-sky-50 px-3 py-2 dark:bg-sky-950/50">
              <p className="text-[10px] font-bold text-sky-700 dark:text-sky-300">عمود الرصيد المُتجاهل</p>
              <p className="text-base font-extrabold text-sky-800 dark:text-sky-200">{report.ignoredBalanceRows}</p>
            </div>
          </div>

          <p className="mt-3 rounded-lg bg-emerald-50/70 px-3 py-2 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
            <CircleCheck className="ml-1 inline h-3.5 w-3.5" />
            كل صنف جديد له سعران للبيع متساويان بسعر الملف، وبدون رصيد أو تشغيلات (تُسجَّل الحركات لاحقاً عند الشراء أو رصيد أول المدة).
          </p>

          <IssueTable title="مكرر أو باركود متعارض (لم يُضف)" rows={report.duplicates} />
          <IssueTable title="صفوف غير صالحة (لم تُضف)" rows={report.invalid} />

          {report.addedNames.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                أسماء الأصناف المضافة ({report.addedNames.length})
              </summary>
              <div className="mt-2 max-h-40 overflow-auto rounded-lg border border-slate-200 p-2 text-[11px] text-slate-700 dark:border-slate-700 dark:text-slate-300">
                {report.addedNames.map((name, index) => (
                  <div key={`${name}-${index}`} className="py-0.5">{name}</div>
                ))}
              </div>
            </details>
          )}
        </div>

        <div className="flex shrink-0 justify-end border-t border-slate-200 px-5 py-3 dark:border-slate-700">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-emerald-600 px-5 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700"
          >
            إغلاق التقرير
          </button>
        </div>
      </div>
    </div>
  );
}
