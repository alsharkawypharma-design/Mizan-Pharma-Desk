import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Ban,
  BarChart3,
  Boxes,
  CalendarClock,
  History,
  Layers,
  Package,
  Pencil,
  ShoppingCart,
  Tags,
  TrendingDown,
  Truck,
} from 'lucide-react';
import type { ItemDetails, StockMovementRow } from '../../shared/items';
import { displayBatchNumber } from '../../shared/purchases';
import { formatPiasters } from '../../shared/units';

export type MovementFilter = 'all' | 'sale' | 'purchase';

interface ItemDetailsViewProps {
  details: ItemDetails;
  canEdit: boolean;
  onBack: () => void;
  onEdit: () => void;
  onToggleDisabled: () => void;
  onSelectItem: (itemId: number) => void;
}

const MOVEMENT_LABEL_AR: Record<string, string> = {
  opening: 'رصيد أول المدة',
  purchase: 'شراء',
  sale: 'بيع',
  sale_return: 'مرتجع بيع',
  purchase_return: 'مرتجع شراء',
  damage: 'تالف',
  expiry: 'انتهاء صلاحية',
  stocktaking: 'جرد',
  adjustment: 'تعديل رصيد',
};

const EXPIRY_LABEL_AR = {
  expired: { text: 'منتهي', className: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' },
  near: { text: 'قريب الانتهاء', className: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  ok: { text: 'سليم', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  none: { text: 'لا توجد تشغيلات', className: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400' },
};

const SALE_TYPES = new Set(['sale', 'sale_return']);
const PURCHASE_TYPES = new Set(['purchase', 'purchase_return']);

function InfoCell({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-800/50">
      <dt className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 text-xs font-bold text-slate-900 dark:text-slate-100">{value || '—'}</dd>
    </div>
  );
}

function Card({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof Package;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <h3 className="mb-3 flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-slate-100">
        <Icon className="h-4 w-4 text-emerald-600" />
        {title}
      </h3>
      {children}
    </section>
  );
}

export function ItemDetailsView({
  details,
  canEdit,
  onBack,
  onEdit,
  onToggleDisabled,
  onSelectItem,
}: ItemDetailsViewProps) {
  const [movementFilter, setMovementFilter] = useState<MovementFilter>('all');
  const { item, batches, alternatives, priceHistory, movements, movementTotals, monthlyConsumption, consumptionSummary } = details;
  const expiry = EXPIRY_LABEL_AR[item.expiryStatus];

  const filteredMovements = useMemo(() => {
    if (movementFilter === 'sale') return movements.filter((row) => SALE_TYPES.has(row.movementType));
    if (movementFilter === 'purchase') return movements.filter((row) => PURCHASE_TYPES.has(row.movementType));
    return movements;
  }, [movements, movementFilter]);

  const totals = movementTotals[movementFilter];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-gradient-to-l from-emerald-50 to-white px-4 py-2.5 dark:border-emerald-900 dark:from-emerald-950/40 dark:to-slate-900">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            رجوع
          </button>
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">{item.nameAr}</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400" dir="ltr">
              {item.nameEn || item.shortCode || `#${item.id}`}
            </p>
          </div>
          <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${expiry.className}`}>
            {item.isDisabled ? 'موقوف' : expiry.text}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white">
            الرصيد: {item.stockDisplay}
          </span>
          <span className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
            سعر 1: {formatPiasters(item.salePricePiasters)} · سعر 2: {formatPiasters(item.salePrice2Piasters)}
          </span>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={onEdit}
                className="flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <Pencil className="h-3.5 w-3.5" />
                تعديل
              </button>
              <button
                type="button"
                onClick={onToggleDisabled}
                className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-300"
              >
                <Ban className="h-3.5 w-3.5" />
                {item.isDisabled ? 'تشغيل' : 'إيقاف'}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto pl-1 lg:grid-cols-2">
        <Card title="كل معلومات الصنف" icon={Boxes}>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <InfoCell label="الاسم العربي" value={item.nameAr} />
            <InfoCell label="الاسم الإنجليزي" value={item.nameEn} />
            <InfoCell label="الكود المختصر" value={item.shortCode} />
            <InfoCell label="المادة الفعالة" value={item.activeIngredient} />
            <InfoCell label="التركيز" value={item.strength} />
            <InfoCell label="الشكل الدوائي" value={item.dosageForm} />
            <InfoCell label="الشركة" value={item.company} />
            <InfoCell label="المجموعة" value={item.category} />
            <InfoCell label="مكان الرف" value={item.shelfLocation} />
            <InfoCell label="الوحدة الكبرى" value={item.majorUnitName} />
            <InfoCell label="الوحدة الصغرى" value={item.minorUnitName} />
            <InfoCell label="التحويل" value={`1 ${item.majorUnitName} = ${item.unitsPerMajor} ${item.minorUnitName}`} />
            <InfoCell label="سعر البيع 1" value={`${formatPiasters(item.salePricePiasters)} ج.م`} />
            <InfoCell label="سعر البيع 2" value={`${formatPiasters(item.salePrice2Piasters)} ج.م`} />
            <InfoCell label="حد الطلب" value={`${item.reorderLevelDisplay} (${item.reorderLevelMinor} ${item.minorUnitName})`} />
            <InfoCell label="ثلاجة" value={item.isRefrigerated ? 'نعم' : 'لا'} />
            <InfoCell label="جدول" value={item.isSchedule ? 'نعم' : 'لا'} />
            <InfoCell label="الحالة" value={item.isDisabled ? 'موقوف' : 'نشط'} />
            <InfoCell label="الصلاحية الأقرب" value={item.nearestExpiry ?? '—'} />
            <InfoCell label="تاريخ الإضافة" value={item.createdAt.slice(0, 10)} />
            <InfoCell label="آخر تعديل" value={item.updatedAt.slice(0, 10)} />
          </dl>
          <div className="mt-3">
            <p className="mb-1.5 flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
              <Tags className="h-3.5 w-3.5 text-emerald-600" />
              الباركودات و GTIN
            </p>
            <div className="flex flex-wrap gap-1.5">
              {item.barcodes.length ? (
                item.barcodes.map((barcode) => (
                  <span
                    key={barcode}
                    dir="ltr"
                    className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {barcode}
                  </span>
                ))
              ) : (
                <span className="text-[11px] text-slate-400">لا توجد باركودات مسجلة</span>
              )}
            </div>
          </div>
        </Card>

        <Card title="التشغيلات والصلاحية" icon={CalendarClock}>
          {batches.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-[11px]">
                <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-2 py-1.5">التشغيلة</th>
                    <th className="px-2 py-1.5">الصلاحية</th>
                    <th className="px-2 py-1.5">الرصيد</th>
                    <th className="px-2 py-1.5">البيع</th>
                    {batches.some((b) => b.costPricePiasters !== null) && <th className="px-2 py-1.5">التكلفة</th>}
                    <th className="px-2 py-1.5">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {batches.map((batch) => (
                    <tr key={batch.id} className="font-semibold text-slate-800 dark:text-slate-200">
                      <td className="px-2 py-1.5 font-mono" dir="ltr">{displayBatchNumber(batch.batchNumber) || '—'}</td>
                      <td className="px-2 py-1.5" dir="ltr">{batch.expiryDate}</td>
                      <td className="px-2 py-1.5">{batch.stockDisplay}</td>
                      <td className="px-2 py-1.5">{formatPiasters(batch.salePricePiasters)}</td>
                      {batches.some((b) => b.costPricePiasters !== null) && (
                        <td className="px-2 py-1.5">{batch.costPricePiasters === null ? '—' : formatPiasters(batch.costPricePiasters)}</td>
                      )}
                      <td className="px-2 py-1.5">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${EXPIRY_LABEL_AR[batch.status].className}`}>
                          {EXPIRY_LABEL_AR[batch.status].text}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-400">لا توجد تشغيلات مسجلة لهذا الصنف بعد.</p>
          )}
        </Card>

        <Card title="البدائل بنفس المادة الفعالة" icon={Layers}>
          {alternatives.length ? (
            <div className="flex flex-wrap gap-2">
              {alternatives.map((alt) => (
                <button
                  key={alt.id}
                  type="button"
                  onClick={() => onSelectItem(alt.id)}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-right text-[11px] font-bold text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                >
                  <span>{alt.nameAr}</span>
                  <span className="mr-2 text-[10px] opacity-75">الرصيد {alt.stockDisplay}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400">لا توجد بدائل مسجلة بنفس المادة الفعالة.</p>
          )}
        </Card>

        <Card title="سجل تغيير الأسعار" icon={History}>
          {priceHistory.length ? (
            <div className="max-h-40 overflow-y-auto">
              <table className="w-full text-right text-[11px]">
                <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-2 py-1.5">التاريخ</th>
                    <th className="px-2 py-1.5">السعر</th>
                    <th className="px-2 py-1.5">السعر السابق</th>
                    <th className="px-2 py-1.5">السعر الجديد</th>
                    <th className="px-2 py-1.5">المستخدم</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {priceHistory.map((entry) => (
                    <tr key={entry.id} className="font-semibold text-slate-800 dark:text-slate-200">
                      <td className="px-2 py-1.5" dir="ltr">{entry.changedAt.replace('T', ' ').slice(0, 16)}</td>
                      <td className="px-2 py-1.5">سعر {entry.priceSlot}</td>
                      <td className="px-2 py-1.5">{formatPiasters(entry.oldPricePiasters)}</td>
                      <td className="px-2 py-1.5 text-emerald-700 dark:text-emerald-300">{formatPiasters(entry.newPricePiasters)}</td>
                      <td className="px-2 py-1.5">{entry.changedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-400">لا توجد تغييرات أسعار مسجلة.</p>
          )}
        </Card>

        <Card title="متابعة حركة البيع والشراء" icon={TrendingDown}>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {(
              [
                { key: 'all', label: 'كل الحركات', icon: History },
                { key: 'sale', label: 'حركة البيع', icon: ShoppingCart },
                { key: 'purchase', label: 'حركة الشراء', icon: Truck },
              ] as const
            ).map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => setMovementFilter(key)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors ${
                  movementFilter === key
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
          <div className="mb-3 grid grid-cols-3 gap-2">
            <div className="rounded-lg bg-emerald-50 px-2.5 py-2 dark:bg-emerald-950/50">
              <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">الوارد</p>
              <p className="text-xs font-extrabold text-emerald-800 dark:text-emerald-200">{totals.incomingDisplay}</p>
            </div>
            <div className="rounded-lg bg-rose-50 px-2.5 py-2 dark:bg-rose-950/50">
              <p className="text-[10px] font-bold text-rose-700 dark:text-rose-300">المنصرف</p>
              <p className="text-xs font-extrabold text-rose-800 dark:text-rose-200">{totals.outgoingDisplay}</p>
            </div>
            <div className="rounded-lg bg-slate-100 px-2.5 py-2 dark:bg-slate-800">
              <p className="text-[10px] font-bold text-slate-600 dark:text-slate-300">عدد الحركات</p>
              <p className="text-xs font-extrabold text-slate-800 dark:text-slate-100">{totals.rowsCount}</p>
            </div>
          </div>
          {filteredMovements.length ? (
            <div className="max-h-64 overflow-auto">
              <table className="w-full text-right text-[11px]">
                <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-2 py-1.5">التاريخ</th>
                    <th className="px-2 py-1.5">النوع</th>
                    <th className="px-2 py-1.5">التشغيلة</th>
                    <th className="px-2 py-1.5">الكمية</th>
                    <th className="px-2 py-1.5">رصيد الصنف</th>
                    <th className="px-2 py-1.5">رصيد التشغيلة</th>
                    <th className="px-2 py-1.5">المستخدم</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredMovements.map((row: StockMovementRow) => (
                    <tr key={row.id} className="font-semibold text-slate-800 dark:text-slate-200">
                      <td className="px-2 py-1.5 whitespace-nowrap" dir="ltr">{row.createdAt.replace('T', ' ').slice(0, 16)}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        {MOVEMENT_LABEL_AR[row.movementType] ?? row.movementType}
                        <span className="mr-1 text-[9px] text-slate-400">{row.documentType}</span>
                      </td>
                      <td className="px-2 py-1.5 font-mono" dir="ltr">{displayBatchNumber(row.batchNumber) || '—'}</td>
                      <td className={`px-2 py-1.5 ${row.quantityDelta > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>
                        {row.quantityDeltaDisplay}
                      </td>
                      <td className="px-2 py-1.5">{row.balanceAfterDisplay}</td>
                      <td className="px-2 py-1.5">{row.batchBalanceAfterDisplay}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{row.createdBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-400">لا توجد حركات في هذا التصنيف.</p>
          )}
        </Card>

        <Card title="تقرير معدلات الصرف لكل شهر" icon={BarChart3}>
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg bg-emerald-50 px-2.5 py-2 dark:bg-emerald-950/50">
              <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">متوسط الصرف الشهري</p>
              <p className="text-xs font-extrabold text-emerald-800 dark:text-emerald-200">{consumptionSummary.averageConsumedDisplay}</p>
            </div>
            <div className="rounded-lg bg-sky-50 px-2.5 py-2 dark:bg-sky-950/50">
              <p className="text-[10px] font-bold text-sky-700 dark:text-sky-300">أشهر التغطية</p>
              <p className="text-xs font-extrabold text-sky-800 dark:text-sky-200">
                {consumptionSummary.coverageMonths === null ? '—' : consumptionSummary.coverageMonths}
              </p>
            </div>
            <div className="rounded-lg bg-rose-50 px-2.5 py-2 dark:bg-rose-950/50">
              <p className="text-[10px] font-bold text-rose-700 dark:text-rose-300">إجمالي المنصرف</p>
              <p className="text-xs font-extrabold text-rose-800 dark:text-rose-200">
                {consumptionSummary.totalConsumedMinor} {item.minorUnitName}
              </p>
            </div>
            <div className="rounded-lg bg-slate-100 px-2.5 py-2 dark:bg-slate-800">
              <p className="text-[10px] font-bold text-slate-600 dark:text-slate-300">إجمالي الوارد</p>
              <p className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                {consumptionSummary.totalPurchasedMinor} {item.minorUnitName}
              </p>
            </div>
          </div>
          {monthlyConsumption.length ? (
            <div className="max-h-64 overflow-auto">
              <table className="w-full text-right text-[11px]">
                <thead className="bg-slate-50 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-2 py-1.5">الشهر</th>
                    <th className="px-2 py-1.5">الوارد</th>
                    <th className="px-2 py-1.5">معدل الصرف</th>
                    <th className="px-2 py-1.5">منه تالف/منتهي</th>
                    <th className="px-2 py-1.5">متوسط (صغرى)</th>
                    <th className="px-2 py-1.5">نسبة المتوسط</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {monthlyConsumption.map((row) => (
                    <tr key={row.month} className="font-semibold text-slate-800 dark:text-slate-200">
                      <td className="px-2 py-1.5 font-mono" dir="ltr">{row.month}</td>
                      <td className="px-2 py-1.5">{row.purchasedDisplay}</td>
                      <td className="px-2 py-1.5 text-rose-700 dark:text-rose-300">{row.consumedDisplay}</td>
                      <td className="px-2 py-1.5">{formatPiasters(row.damagedMinor)}</td>
                      <td className="px-2 py-1.5">{row.averageConsumedMinor}</td>
                      <td className="px-2 py-1.5">{row.percentOfAverage}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-400">لا توجد حركات تكفي لحساب معدل الصرف الشهري.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
