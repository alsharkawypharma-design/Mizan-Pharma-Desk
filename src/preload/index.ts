import { contextBridge, ipcRenderer } from 'electron';
import type { Permission, LoginResult, AuthUser } from '../shared/permissions';
import type { InventoryWorkspaceData, OpeningStockInput, SaveOpeningResult } from '../shared/inventory';
import type { ImportResult } from '../shared/import';
import type { ItemDetails, ItemInput, ItemSaveResult, ItemSearchResponse, ItemSummary, SearchMode } from '../shared/items';
import type { InventoryApi, ItemsApi, PurchasesApi, SalesApi, ShiftsApi, WindowControls } from '../renderer/types';
import type { CashSaleResult, SaleQuoteResult, SaveCashSaleInput } from '../shared/sales';
import type {
  AddTreasuryInput,
  CloseDayResult,
  CloseShiftInput,
  OpenShiftInput,
  ShiftActionResult,
  ShiftWorkspaceData,
} from '../shared/shifts';
import type { PurchaseInvoiceInput, PurchaseListResult, SavePurchaseResult, SaveSupplierResult, SupplierInput } from '../shared/purchases';

const windowControls: WindowControls = {
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
};

const auth = {
  login: (username: string, password: string): Promise<LoginResult> =>
    ipcRenderer.invoke('auth:login', username, password),
  logout: (): Promise<void> => ipcRenderer.invoke('auth:logout'),
  me: (): Promise<AuthUser | null> => ipcRenderer.invoke('auth:me'),
  hasPermission: (permission: Permission): Promise<boolean> =>
    ipcRenderer.invoke('auth:has-permission', permission),
};

const items: ItemsApi = {
  list: (includeDisabled = false): Promise<ItemSummary[]> =>
    ipcRenderer.invoke('items:list', includeDisabled),
  search: (query: string, mode: SearchMode = 'all', includeDisabled = false): Promise<ItemSearchResponse> =>
    ipcRenderer.invoke('items:search', query, mode, includeDisabled),
  getDetails: (itemId: number): Promise<ItemDetails | null> =>
    ipcRenderer.invoke('items:details', itemId),
  save: (input: ItemInput, itemId?: number): Promise<ItemSaveResult> =>
    ipcRenderer.invoke('items:save', input, itemId),
  setDisabled: (itemId: number, disabled: boolean): Promise<ItemSaveResult> =>
    ipcRenderer.invoke('items:set-disabled', itemId, disabled),
  importTemplate: (): Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }> =>
    ipcRenderer.invoke('items:import-template'),
  importFile: (filePath?: string): Promise<ImportResult> =>
    ipcRenderer.invoke('items:import-file', filePath),
};

const purchases: PurchasesApi = {
  list: (): Promise<PurchaseListResult> => ipcRenderer.invoke('purchases:list'),
  saveSupplier: (input: SupplierInput, supplierId?: number): Promise<SaveSupplierResult> =>
    ipcRenderer.invoke('purchases:save-supplier', input, supplierId),
  saveInvoice: (input: PurchaseInvoiceInput, mode: 'draft' | 'post'): Promise<SavePurchaseResult> =>
    ipcRenderer.invoke('purchases:save-invoice', input, mode),
};

const inventory: InventoryApi = {
  list: (): Promise<InventoryWorkspaceData> => ipcRenderer.invoke('inventory:list'),
  saveOpening: (input: OpeningStockInput): Promise<SaveOpeningResult> =>
    ipcRenderer.invoke('inventory:save-opening', input),
};

const shifts: ShiftsApi = {
  workspace: (): Promise<ShiftWorkspaceData> => ipcRenderer.invoke('shifts:workspace'),
  open: (input: OpenShiftInput): Promise<ShiftActionResult> => ipcRenderer.invoke('shifts:open', input),
  addTreasury: (input: AddTreasuryInput): Promise<ShiftActionResult> =>
    ipcRenderer.invoke('shifts:add-treasury', input),
  close: (input: CloseShiftInput): Promise<ShiftActionResult> => ipcRenderer.invoke('shifts:close', input),
  closeDay: (): Promise<CloseDayResult> => ipcRenderer.invoke('shifts:close-day'),
};

const sales: SalesApi = {
  quote: (input: SaveCashSaleInput): Promise<SaleQuoteResult> => ipcRenderer.invoke('sales:quote', input),
  saveCash: (input: SaveCashSaleInput): Promise<CashSaleResult> => ipcRenderer.invoke('sales:save-cash', input),
};

contextBridge.exposeInMainWorld('mizanWindow', windowControls);
contextBridge.exposeInMainWorld('mizanAuth', auth);
contextBridge.exposeInMainWorld('mizanItems', items);
contextBridge.exposeInMainWorld('mizanPurchases', purchases);
contextBridge.exposeInMainWorld('mizanInventory', inventory);
contextBridge.exposeInMainWorld('mizanShifts', shifts);
contextBridge.exposeInMainWorld('mizanSales', sales);
