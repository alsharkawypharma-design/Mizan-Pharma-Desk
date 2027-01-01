# PROJECT_MAP — Mizan Pharma Desk

خريطة مختصرة لمسارات المشروع تُحدَّث مع كل تعديل جراحي.

## البنية
- `src/main/database/` — SQLite (`node:sqlite`)، الهجرات في `migrations/` (المخطط الحالي `v7`)، ومنطق الأصناف/المشتريات/المخزون/الشيفتات/البيع.
- `src/shared/` — المنطق النقي المشترك بين Main وRenderer (الوحدات والقروش، الصلاحيات، FEFO، حسابات الشيفت، قرار Enter بالباركود).
- `src/main/index.ts` + `src/preload/index.ts` — جسور IPC (`mizan*`).
- `src/renderer/App.tsx` + `src/renderer/components/` — واجهة عربية RTL (Electron + React + Tailwind).
- `src/__tests__/` — اختبارات Vitest (منطق + قاعدة بيانات على نسخ معزولة).

## التعديل الجراحي الحالي: فتح البحث بـ Enter عند غياب الباركود
**الهدف:** في نقطة البيع، عندما تكون خانة الباركود مفعّلة ولا يوجد باركود للصنف، الضغط على `Enter` يفتح قائمة البحث فوراً، والتنقّل بالأسهم، والاختيار بـ `Enter`.

| الملف | الدور | الحالة |
|---|---|---|
| `src/shared/sales.ts` | `resolveBarcodeEnterAction` + `moveSearchHighlight` (طبقة Shared، قرار/حدود نظيفة) | مضاف |
| `src/renderer/components/SalesWorkspace.tsx` | `fetchResults` موحّدة (DRY)، ربط `Enter` بالبحث الفوري + `console.info`، استخدام `moveSearchHighlight` و`scrollIntoView` للصف المميّز | معدّل |
| `src/__tests__/sales.test.ts` | اختبارات TDD لقرار `Enter` والتنقّل بالأسهم | مضاف |
| `src/main/database/sales.ts` | حفظ الفاتورة النقدية/FEFO (لم يُلمس) | دون تغيير |
| `src/main/database/migrations/001_initial_schema.ts` | المخطط `v7` (لم يُلمس، لا migration جديدة) | دون تغيير |

**السلوك المحفوظ:** مسح الباركود أو الكتابة يظل كما هو؛ القائمة تظهر فوراً عند `Enter` على خانة فارغة (أو قبل وصول نتائج نص مكتوب)، والأسهم تتحرك داخل حدود النتائج، و`Enter` يختار الصنف المميّز ثم ينتقل للكمية.

**Logging:** `[Mizan Pharma] POS barcode Enter: open search` عند فتح البحث بالـ `Enter`.

**Deprecated:** لا يوجد كود مهمل ناتج عن هذا التعديل.
