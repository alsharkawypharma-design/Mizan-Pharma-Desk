import type { ImportResult } from '../shared/import';
import type { InventoryWorkspaceData, OpeningStockInput, SaveOpeningResult } from '../shared/inventory';
import type { ItemDetails, ItemInput, ItemSaveResult, ItemSearchResponse, ItemSummary, SearchMode } from '../shared/items';
import type { AuthUser, LoginResult, Permission } from '../shared/permissions';
import type {
  AddTreasuryInput,
  CloseDayResult,
  CloseShiftInput,
  OpenShiftInput,
  ShiftActionResult,
  ShiftWorkspaceData,
} from '../shared/shifts';
import type { CashSaleResult, SaleQuoteResult, SaveCashSaleInput } from '../shared/sales';
import type {
  PurchaseInvoiceInput,
  PurchaseListResult,
  SavePurchaseResult,
  SaveSupplierResult,
  SupplierInput,
} from '../shared/purchases';

export type ThemeMode = 'light' | 'dark';

export interface MenuItemConfig {
  id: string;
  label: string;
  visible: boolean;
}

export interface GridButtonConfig {
  id: string;
  label: string;
  icon: string;
  gradient: string;
  action: string;
  visible: boolean;
}

export interface AppConfig {
  app: {
    name: string;
    subtitle: string;
    version: string;
    path: string;
    logo: string;
  };
  theme: {
    mode: ThemeMode;
  };
  pharmacy: {
    code: string;
    country: string;
    name: string;
    phone: string;
    date: string;
  };
  customerService: {
    label: string;
    telegram: string;
    phones: string[];
  };
  header: {
    rightTitle: string;
    rightIcon: string;
    leftTitle: string;
    leftSubtitle: string;
  };
  infoBar: {
    loginLabel: string;
    loginAction: string;
  };
  topMenus: MenuItemConfig[];
  grid: GridButtonConfig[];
  footer: {
    serviceTitle: string;
    pathTitle: string;
  };
  statusBar: {
    connectedLabel: string;
    connectedLabelEn: string;
  };
}

export interface ActionRequest {
  label: string;
  action: string;
  denied?: string;
}

export interface PharmacyBrand {
  name: string;
  logoDataUrl: string | null;
}

export interface AuthApi {
  login: (username: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  me: () => Promise<AuthUser | null>;
  hasPermission: (permission: Permission) => Promise<boolean>;
}

export interface ItemsApi {
  list: (includeDisabled?: boolean) => Promise<ItemSummary[]>;
  search: (query: string, mode?: SearchMode, includeDisabled?: boolean) => Promise<ItemSearchResponse>;
  getDetails: (itemId: number) => Promise<ItemDetails | null>;
  save: (input: ItemInput, itemId?: number) => Promise<ItemSaveResult>;
  setDisabled: (itemId: number, disabled: boolean) => Promise<ItemSaveResult>;
  importTemplate: () => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }>;
  importFile: (filePath?: string) => Promise<ImportResult>;
}

export interface PurchasesApi {
  list: () => Promise<PurchaseListResult>;
  saveSupplier: (input: SupplierInput, supplierId?: number) => Promise<SaveSupplierResult>;
  saveInvoice: (input: PurchaseInvoiceInput, mode: 'draft' | 'post') => Promise<SavePurchaseResult>;
}

export interface InventoryApi {
  list: () => Promise<InventoryWorkspaceData>;
  saveOpening: (input: OpeningStockInput) => Promise<SaveOpeningResult>;
}

export interface ShiftsApi {
  workspace: () => Promise<ShiftWorkspaceData>;
  open: (input: OpenShiftInput) => Promise<ShiftActionResult>;
  addTreasury: (input: AddTreasuryInput) => Promise<ShiftActionResult>;
  close: (input: CloseShiftInput) => Promise<ShiftActionResult>;
  closeDay: () => Promise<CloseDayResult>;
}

export interface SalesApi {
  quote: (input: SaveCashSaleInput) => Promise<SaleQuoteResult>;
  saveCash: (input: SaveCashSaleInput) => Promise<CashSaleResult>;
}

export interface WindowControls {
  minimize: () => void;
  maximize: () => void;
  close: () => void;
  isMaximized: () => Promise<boolean>;
}
