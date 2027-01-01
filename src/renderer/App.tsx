import { useCallback, useEffect, useState } from 'react';
import {
  DENIED_MESSAGE_AR,
  gridPermission,
  hasPermission,
  menuPermission,
  type AuthUser,
  type Permission,
} from '../shared/permissions';
import { ActionModal } from './components/ActionModal';
import { DashboardGrid } from './components/DashboardGrid';
import { Footer } from './components/Footer';
import { HeaderArea } from './components/HeaderArea';
import { InfoBar } from './components/InfoBar';
import { InventoryWorkspace } from './components/InventoryWorkspace';
import { ItemsWorkspace } from './components/ItemsWorkspace';
import { LoginOverlay } from './components/LoginOverlay';
import { MenuBar } from './components/MenuBar';
import { PharmacyBrandModal } from './components/PharmacyBrandModal';
import { PurchasesWorkspace } from './components/PurchasesWorkspace';
import { SalesWorkspace } from './components/SalesWorkspace';
import { ShiftWorkspace } from './components/ShiftWorkspace';
import { StatusBar } from './components/StatusBar';
import { TitleBar } from './components/TitleBar';
import { appConfig } from './lib/config';
import { formatDate } from './lib/format';
import { loadPharmacyBrand, savePharmacyBrand } from './lib/pharmacyBrand';
import type { ActionRequest, MenuItemConfig, PharmacyBrand, ThemeMode } from './types';

export default function App() {
  const [now, setNow] = useState(() => new Date());
  const [theme, setTheme] = useState<ThemeMode>(appConfig.theme.mode);
  const [request, setRequest] = useState<ActionRequest | null>(null);
  const [brand, setBrand] = useState<PharmacyBrand>(() => loadPharmacyBrand());
  const [brandModalOpen, setBrandModalOpen] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [purchasesOpen, setPurchasesOpen] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [shiftTab, setShiftTab] = useState<'open' | 'handover' | 'day-close' | null>(null);
  const [salesOpen, setSalesOpen] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    if (!window.mizanAuth) {
      setAuthReady(true);
      return;
    }
    void window.mizanAuth.me().then((current) => {
      if (!active) return;
      setUser(current);
      setAuthReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const openAction = useCallback((label: string, action: string, denied?: string) => {
    if (!denied) console.info('[Mizan Pharma] action:', action);
    if (!denied && user && (action === 'open-items' || action === 'items.catalog')) {
      setRequest(null);
      setItemsOpen(true);
      return;
    }
    if (!denied && user && (action === 'open-purchases' || action === 'purchases.invoice' || action === 'menu.purchases')) {
      setRequest(null);
      setPurchasesOpen(true);
      return;
    }
    if (!denied && user && (action === 'open-inventory' || action === 'inventory.shortages' || action === 'menu.shortages')) {
      setRequest(null);
      setInventoryOpen(true);
      return;
    }
    if (!denied && user && (action === 'pos.sales' || action === 'menu.sales')) {
      setRequest(null);
      setSalesOpen(true);
      return;
    }
    if (!denied && user && (action === 'shift.attendance' || action === 'shift.handover' || action === 'shift.dayClose')) {
      setRequest(null);
      setShiftTab(
        action === 'shift.handover' ? 'handover' : action === 'shift.dayClose' ? 'day-close' : 'open',
      );
      return;
    }
    setRequest({ label, action, denied });
  }, [user]);

  const authorize = useCallback(
    (permission: Permission | undefined, label: string, action: string) => {
      if (!user && (
        action === 'open-purchases' || action === 'purchases.invoice' || action === 'menu.purchases'
        || action === 'open-inventory' || action === 'inventory.shortages' || action === 'menu.shortages'
        || action === 'shift.attendance' || action === 'shift.handover' || action === 'shift.dayClose'
        || action === 'pos.sales' || action === 'menu.sales'
      )) {
        setRequest(null);
        setAuthReady(true);
        return;
      }
      if (permission && user && !hasPermission(user.role, permission)) {
        const message =
          permission === 'viewProfitOrCost'
            ? 'الأرباح والتكلفة متاحة للمدير فقط'
            : DENIED_MESSAGE_AR;
        openAction(label, action, message);
        return;
      }
      openAction(label, action);
    },
    [user, openAction],
  );

  const openCatalog = useCallback(() => {
    if (!user || !hasPermission(user.role, 'viewItems')) {
      openAction('الأصناف', 'items.catalog', DENIED_MESSAGE_AR);
      return;
    }
    setRequest(null);
    setItemsOpen(true);
  }, [user, openAction]);

  const handleMenu = (item: MenuItemConfig) => {
    if (item.id === 'appearance') {
      setTheme((current) => (current === 'light' ? 'dark' : 'light'));
      return;
    }
    if (item.id === 'drugs') {
      openCatalog();
      return;
    }
    if (item.id === 'purchases') {
      authorize(menuPermission(item.id), item.label, 'open-purchases');
      return;
    }
    if (item.id === 'shortages') {
      authorize(menuPermission(item.id), item.label, 'menu.shortages');
      return;
    }
    authorize(menuPermission(item.id), item.label, `menu.${item.id}`);
  };

  const handleLogin = useCallback(async (username: string, password: string): Promise<string | null> => {
    if (!window.mizanAuth) return 'خدمة تسجيل الدخول غير متاحة';
    const result = await window.mizanAuth.login(username, password);
    if (!result.ok) return result.error;
    setUser(result.user);
    return null;
  }, []);

  const handleLogout = () => {
    void window.mizanAuth?.logout();
    setUser(null);
    setRequest(null);
    setItemsOpen(false);
    setPurchasesOpen(false);
    setInventoryOpen(false);
    setShiftTab(null);
    setSalesOpen(false);
  };

  const dateText = appConfig.pharmacy.date.trim() || formatDate(now);

  return (
    <div
      dir="rtl"
      className={`${theme === 'dark' ? 'dark' : ''} flex h-screen w-screen flex-col overflow-hidden bg-slate-100 font-sans text-slate-900 dark:bg-slate-950 dark:text-slate-100`}
    >
      <TitleBar app={appConfig.app} />
      <MenuBar items={appConfig.topMenus} onSelect={handleMenu} />
      <InfoBar
        pharmacy={appConfig.pharmacy}
        loginLabel={appConfig.infoBar.loginLabel}
        dateText={dateText}
        user={user}
        onLogin={() => setAuthReady(true)}
        onLogout={handleLogout}
      />

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 px-4 pb-2.5 pt-3 sm:gap-3 sm:px-5">
        <HeaderArea
          header={appConfig.header}
          app={appConfig.app}
          brand={brand}
          onEditBrand={() => setBrandModalOpen(true)}
        />
        <DashboardGrid
          items={appConfig.grid}
          onSelect={(item) => {
            if (item.action === 'items.catalog') {
              openCatalog();
              return;
            }
            authorize(gridPermission(item.id), item.label, item.action);
          }}
        />
      </main>

      <Footer
        app={appConfig.app}
        customerService={appConfig.customerService}
        footer={appConfig.footer}
      />
      <StatusBar pharmacy={appConfig.pharmacy} statusBar={appConfig.statusBar} now={now} />
      <ActionModal request={request} onClose={() => setRequest(null)} />
      <PharmacyBrandModal
        open={brandModalOpen}
        brand={brand}
        onSave={(next) => {
          if (!savePharmacyBrand(next)) return false;
          setBrand(next);
          setBrandModalOpen(false);
          return true;
        }}
        onClose={() => setBrandModalOpen(false)}
      />
      {itemsOpen && user && (
        <ItemsWorkspace
          canEdit={hasPermission(user.role, 'editPriceOrStock')}
          onClose={() => setItemsOpen(false)}
        />
      )}
      {purchasesOpen && user && (
        <PurchasesWorkspace onClose={() => setPurchasesOpen(false)} />
      )}
      {inventoryOpen && user && (
        <InventoryWorkspace
          canEditOpening={hasPermission(user.role, 'editPriceOrStock')}
          onClose={() => setInventoryOpen(false)}
        />
      )}
      {shiftTab && user && (
        <ShiftWorkspace
          initialTab={shiftTab}
          onClose={() => setShiftTab(null)}
        />
      )}
      {salesOpen && user && (
        <SalesWorkspace onClose={() => setSalesOpen(false)} />
      )}
      {authReady && !user && window.mizanAuth && (
        <LoginOverlay app={appConfig.app} onLogin={handleLogin} />
      )}
    </div>
  );
}
