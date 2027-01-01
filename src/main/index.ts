import { app, BrowserWindow, dialog, ipcMain, session } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ImportResult } from '../shared/import';
import type { InventoryWorkspaceData, OpeningStockInput, SaveOpeningResult } from '../shared/inventory';
import type { ItemInput, ItemSaveResult, ItemSearchResponse, ItemDetails, ItemSummary, SearchMode } from '../shared/items';
import { hasPermission, type AuthUser, type Permission } from '../shared/permissions';
import type {
  AddTreasuryInput,
  CloseDayResult,
  CloseShiftInput,
  OpenShiftInput,
  ShiftActionResult,
  ShiftWorkspaceData,
} from '../shared/shifts';
import type { CashSaleResult, SaleQuoteResult, SaveCashSaleInput } from '../shared/sales';
import { authenticate } from './database/auth';
import { closeDatabase, getDatabase, getDatabaseStatus, initDatabase } from './database';
import { importItemsFromRows } from './database/import';
import { getInventoryWorkspaceData, saveOpeningStock } from './database/inventory';
import { buildTemplateXlsx, readSpreadsheet } from './import/excel';
import {
  getItemDetails,
  listItems,
  saveItem,
  searchItems,
  setItemDisabled,
} from './database/items';
import { getPurchaseWorkspaceData, savePurchaseInvoice, saveSupplier } from './database/purchases';
import {
  addTreasuryMovement,
  closeBusinessDay,
  closeShift,
  getShiftWorkspaceData,
  openShift,
} from './database/shifts';
import { quoteCashSale, saveCashSale } from './database/sales';
import type { PurchaseInvoiceInput, PurchaseListResult, SavePurchaseResult, SaveSupplierResult, SupplierInput } from '../shared/purchases';

const devUrlArg = process.argv.find((arg) => arg.startsWith('--dev-url='));
const DEV_URL = devUrlArg ? devUrlArg.slice('--dev-url='.length) : undefined;

let mainWindow: BrowserWindow | null = null;
let currentUser: AuthUser | null = null;

function applyContentSecurityPolicy(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.url.startsWith('file://')) {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'",
          ],
        },
      });
      return;
    }
    callback({ responseHeaders: details.responseHeaders });
  });
}

const dbPath = path.join(app.getPath('userData'), 'mizan.sqlite');
const backupDir = path.join(app.getPath('userData'), 'backups');

function registerAuthHandlers(): void {
  ipcMain.handle('auth:login', (_event, username: unknown, password: unknown) => {
    if (typeof username !== 'string' || typeof password !== 'string') {
      return { ok: false as const, error: 'بيانات الدخول غير صالحة' };
    }
    const result = authenticate(getDatabase(), username, password);
    if ('error' in result) return { ok: false as const, error: result.error };
    currentUser = result.user;
    return { ok: true as const, user: result.user };
  });

  ipcMain.handle('auth:logout', () => {
    currentUser = null;
  });

  ipcMain.handle('auth:me', () => currentUser);

  ipcMain.handle('auth:has-permission', (_event, permission: unknown) => {
    if (!currentUser || typeof permission !== 'string') return false;
    return hasPermission(currentUser.role, permission as Permission);
  });
}

function requireUser(permission: Permission): AuthUser | { error: string } {
  if (!currentUser) return { error: 'سجّل دخولك أولاً' };
  if (!hasPermission(currentUser.role, permission)) {
    return { error: 'لا تملك صلاحية تنفيذ هذه العملية' };
  }
  return currentUser;
}

function registerItemHandlers(): void {
  ipcMain.handle('items:list', (_event, includeDisabled?: unknown): ItemSummary[] => {
    const user = requireUser('viewItems');
    if ('error' in user) throw new Error(user.error);
    return listItems(getDatabase(), includeDisabled === true);
  });

  ipcMain.handle(
    'items:search',
    (_event, query: unknown, mode?: unknown, includeDisabled?: unknown): ItemSearchResponse => {
      const user = requireUser('viewItems');
      if ('error' in user) throw new Error(user.error);
      const validModes: SearchMode[] = ['all', 'barcode', 'datamatrix', 'name', 'ingredient', 'shortCode', 'price'];
      const searchMode: SearchMode = validModes.includes(mode as SearchMode) ? (mode as SearchMode) : 'all';
      return searchItems(
        getDatabase(),
        typeof query === 'string' ? query : '',
        searchMode,
        includeDisabled === true,
      );
    },
  );

  ipcMain.handle('items:details', (_event, itemId: unknown): ItemDetails | null => {
    const user = requireUser('viewItems');
    if ('error' in user) throw new Error(user.error);
    const id = Number(itemId);
    if (!Number.isInteger(id) || id <= 0) return null;
    return getItemDetails(getDatabase(), id, hasPermission(user.role, 'viewProfitOrCost'));
  });

  ipcMain.handle('items:save', (_event, input: unknown, itemId?: unknown): ItemSaveResult => {
    const user = requireUser('editPriceOrStock');
    if ('error' in user) return { ok: false, error: user.error };
    if (!input || typeof input !== 'object') return { ok: false, error: 'بيانات الصنف غير صالحة' };
    try {
      const id = itemId === undefined ? undefined : Number(itemId);
      if (id !== undefined && (!Number.isInteger(id) || id <= 0)) {
        return { ok: false, error: 'رقم الصنف غير صالح' };
      }
      return saveItem(getDatabase(), user, input as ItemInput, id);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'تعذر حفظ الصنف' };
    }
  });

  ipcMain.handle('items:set-disabled', (_event, itemId: unknown, disabled?: unknown): ItemSaveResult => {
    const user = requireUser('editPriceOrStock');
    if ('error' in user) return { ok: false, error: user.error };
    const id = Number(itemId);
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'رقم الصنف غير صالح' };
    try {
      return setItemDisabled(getDatabase(), user, id, disabled === true);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'تعذر تحديث حالة الصنف' };
    }
  });
}

function registerPurchaseHandlers(): void {
  ipcMain.handle('purchases:list', (): PurchaseListResult => {
    const user = requireUser('purchase');
    if ('error' in user) throw new Error(user.error);
    return getPurchaseWorkspaceData(getDatabase());
  });

  ipcMain.handle('purchases:save-supplier', (_event, input: unknown, supplierId?: unknown): SaveSupplierResult => {
    const user = requireUser('purchase');
    if ('error' in user) return { ok: false, error: user.error };
    if (!input || typeof input !== 'object') return { ok: false, error: 'بيانات المورد غير صالحة' };
    const id = supplierId === undefined ? undefined : Number(supplierId);
    if (id !== undefined && (!Number.isInteger(id) || id <= 0)) return { ok: false, error: 'رقم المورد غير صالح' };
    return saveSupplier(getDatabase(), user, input as SupplierInput, id, os.hostname());
  });

  ipcMain.handle('purchases:save-invoice', (_event, input: unknown, mode?: unknown): SavePurchaseResult => {
    const user = requireUser('purchase');
    if ('error' in user) return { ok: false, error: user.error };
    if (!input || typeof input !== 'object') return { ok: false, error: 'بيانات الفاتورة غير صالحة' };
    const saveMode = mode === 'post' ? 'post' : 'draft';
    return savePurchaseInvoice(getDatabase(), user, input as PurchaseInvoiceInput, saveMode, os.hostname());
  });
}

function registerInventoryHandlers(): void {
  ipcMain.handle('inventory:list', (): InventoryWorkspaceData => {
    const user = requireUser('viewItems');
    if ('error' in user) throw new Error(user.error);
    return getInventoryWorkspaceData(getDatabase());
  });

  ipcMain.handle('inventory:save-opening', (_event, input: unknown): SaveOpeningResult => {
    const user = requireUser('editPriceOrStock');
    if ('error' in user) return { ok: false, error: user.error };
    if (!input || typeof input !== 'object') return { ok: false, error: 'بيانات رصيد أول المدة غير صالحة' };
    return saveOpeningStock(getDatabase(), user, input as OpeningStockInput, os.hostname());
  });
}

function registerShiftHandlers(): void {
  ipcMain.handle('shifts:workspace', (): ShiftWorkspaceData => {
    const user = requireUser('shift');
    if ('error' in user) throw new Error(user.error);
    return getShiftWorkspaceData(getDatabase());
  });

  ipcMain.handle('shifts:open', (_event, input: unknown): ShiftActionResult => {
    const user = requireUser('shift');
    if ('error' in user) return { ok: false, error: user.error };
    if (!input || typeof input !== 'object') return { ok: false, error: 'بيانات فتح الشيفت غير صالحة' };
    return openShift(getDatabase(), user, input as OpenShiftInput, os.hostname());
  });

  ipcMain.handle('shifts:add-treasury', (_event, input: unknown): ShiftActionResult => {
    const user = requireUser('shift');
    if ('error' in user) return { ok: false, error: user.error };
    if (!input || typeof input !== 'object') return { ok: false, error: 'بيانات حركة الخزنة غير صالحة' };
    return addTreasuryMovement(getDatabase(), user, input as AddTreasuryInput, os.hostname());
  });

  ipcMain.handle('shifts:close', (_event, input: unknown): ShiftActionResult => {
    const user = requireUser('shift');
    if ('error' in user) return { ok: false, error: user.error };
    if (!input || typeof input !== 'object') return { ok: false, error: 'بيانات تسليم الشيفت غير صالحة' };
    return closeShift(getDatabase(), user, input as CloseShiftInput, os.hostname());
  });

  ipcMain.handle('shifts:close-day', (): CloseDayResult => {
    const user = requireUser('shift');
    if ('error' in user) return { ok: false, error: user.error };
    return closeBusinessDay(getDatabase(), user, os.hostname());
  });
}

function registerSaleHandlers(): void {
  ipcMain.handle('sales:quote', (_event, input: unknown): SaleQuoteResult => {
    const user = requireUser('sell');
    if ('error' in user) return { ok: false, error: user.error, lines: [], subtotalPiasters: 0, warnings: [] };
    if (!input || typeof input !== 'object') return { ok: false, error: 'بيانات الفاتورة غير صالحة', lines: [], subtotalPiasters: 0, warnings: [] };
    return quoteCashSale(getDatabase(), input as SaveCashSaleInput);
  });

  ipcMain.handle('sales:save-cash', (_event, input: unknown): CashSaleResult => {
    const user = requireUser('sell');
    if ('error' in user) return { ok: false, error: user.error };
    if (!input || typeof input !== 'object') return { ok: false, error: 'بيانات الفاتورة غير صالحة' };
    return saveCashSale(getDatabase(), user, input as SaveCashSaleInput, os.hostname());
  });
}

function registerImportHandlers(): void {
  ipcMain.handle('items:import-template', () => {
    const user = requireUser('editPriceOrStock');
    if ('error' in user) return { ok: false, error: user.error };
    const target = mainWindow
      ? dialog.showSaveDialogSync(mainWindow, {
          title: 'حفظ نموذج استيراد الأصناف',
          defaultPath: path.join(app.getPath('documents'), 'mizan-items-template.xlsx'),
          filters: [{ name: 'ملف Excel', extensions: ['xlsx'] }],
        })
      : undefined;
    if (!target) return { ok: false, canceled: true };
    try {
      fs.writeFileSync(target, buildTemplateXlsx());
      return { ok: true, filePath: target };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'تعذر حفظ النموذج' };
    }
  });

  ipcMain.handle('items:import-file', (_event, filePath?: unknown): ImportResult => {
    const user = requireUser('editPriceOrStock');
    if ('error' in user) return { ok: false, error: user.error, report: emptyImportReport };
    const chosen =
      typeof filePath === 'string' && filePath.trim()
        ? filePath.trim()
        : mainWindow
          ? dialog.showOpenDialogSync(mainWindow, {
              title: 'اختر ملف الأصناف',
              filters: [{ name: 'Excel أو CSV', extensions: ['xlsx', 'csv'] }],
              properties: ['openFile'],
            })?.[0]
          : undefined;
    if (!chosen) return { ok: false, canceled: true, report: emptyImportReport };
    try {
      const extension = path.extname(chosen).toLowerCase();
      if (extension !== '.xlsx' && extension !== '.csv') {
        return { ok: false, error: 'يدعم الاستيراد ملفات .xlsx و .csv فقط', report: emptyImportReport };
      }
      const stat = fs.statSync(chosen);
      if (stat.size > 10 * 1024 * 1024) {
        return { ok: false, error: 'حجم الملف أكبر من 10 ميجابايت', report: emptyImportReport };
      }
      const rows = readSpreadsheet(new Uint8Array(fs.readFileSync(chosen)), path.basename(chosen));
      const result = importItemsFromRows(getDatabase(), user, rows, os.hostname());
      return { ...result, filePath: chosen };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'تعذر قراءة ملف الأصناف',
        report: emptyImportReport,
      };
    }
  });
}

const emptyImportReport = {
  totalRows: 0,
  added: 0,
  duplicates: [],
  invalid: [],
  ignoredBalanceRows: 0,
  addedNames: [],
  headers: [],
};

function registerWindowHandlers(): void {
  ipcMain.handle('db:status', () => getDatabaseStatus(dbPath));
  ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() ?? false);
  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });
  ipcMain.on('window:close', () => mainWindow?.close());
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 640,
    frame: false,
    show: false,
    backgroundColor: '#f1f5f9',
    autoHideMenuBar: true,
    fullscreenable: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.setMenu(null);
  mainWindow = win;

  win.webContents.on('console-message', (event) => {
    if (event.level === 'warning' || event.level === 'error') {
      console.error(`[renderer:${event.level}] ${event.message}`);
    }
  });
  win.webContents.on('did-fail-load', (_event, code, description) => {
    console.error(`[renderer] load failed (${code}): ${description}`);
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('file://');
    if (!allowed) event.preventDefault();
  });

  if (DEV_URL) {
    void win.loadURL(DEV_URL);
  } else {
    void win.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
}

app.whenReady().then(() => {
  const dbStatus = initDatabase({ dbPath, backupDir });
  console.info(
    `[Mizan Pharma] database ready (v${dbStatus.schemaVersion}): ${dbStatus.tableCount} tables, ` +
      `${dbStatus.viewCount} views, ${dbStatus.triggerCount} triggers, integrity=${dbStatus.integrityCheck}`,
  );

  applyContentSecurityPolicy();
  registerAuthHandlers();
  registerItemHandlers();
  registerImportHandlers();
  registerPurchaseHandlers();
  registerInventoryHandlers();
  registerShiftHandlers();
  registerSaleHandlers();
  registerWindowHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  closeDatabase();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
