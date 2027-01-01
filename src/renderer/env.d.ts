/// <reference types="vite/client" />
import type { AuthApi, InventoryApi, ItemsApi, PurchasesApi, SalesApi, ShiftsApi, WindowControls } from './types';

declare global {
  interface Window {
    mizanWindow?: WindowControls;
    mizanAuth?: AuthApi;
    mizanItems?: ItemsApi;
    mizanPurchases?: PurchasesApi;
    mizanInventory?: InventoryApi;
    mizanShifts?: ShiftsApi;
    mizanSales?: SalesApi;
  }
}

export {};
