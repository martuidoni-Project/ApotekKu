import React, { useState } from 'react';
import {
  LayoutDashboard,
  Package,
  ScanLine,
  Truck,
  ClockAlert,
  FileSpreadsheet,
  ShoppingCart,
  Users,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  WifiOff,
  Building2,
} from 'lucide-react';
import type { AppView, UserProfile, Warehouse } from '../types/apotek';
import { PWAInstallButton } from './PWAInstallButton';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { useTheme } from '../hooks/useTheme';

interface NavItem {
  id: AppView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export const AppShell: React.FC<{
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  user: UserProfile;
  warehouse: Warehouse;
  warehouses: Warehouse[];
  onSwitchWarehouse: (wh: Warehouse) => void;
  onSignOut: () => void;
  edAlertCount: number;
  lowStockCount: number;
  children: React.ReactNode;
}> = ({
  activeView,
  onNavigate,
  user,
  warehouse,
  warehouses,
  onSwitchWarehouse,
  onSignOut,
  edAlertCount,
  lowStockCount,
  children,
}) => {
  const { theme, toggleTheme } = useTheme();
  const isOnline = useOnlineStatus();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Ringkasan', icon: LayoutDashboard },
    { id: 'pos', label: 'Kasir POS', icon: ShoppingCart },
    { id: 'inventory', label: 'Gudang Obat', icon: Package },
    { id: 'scan', label: 'Scan AI & Faktur', icon: ScanLine },
    { id: 'suppliers', label: 'Supplier PBF & PO', icon: Truck },
    {
      id: 'monitor',
      label: 'ED & Restock',
      icon: ClockAlert,
      badge: edAlertCount + lowStockCount > 0 ? edAlertCount + lowStockCount : undefined,
    },
    { id: 'reports', label: 'Mutasi & Laporan', icon: FileSpreadsheet },
    { id: 'sync', label: 'Berbagi & Sync', icon: Users },
  ];

  const activeLabel = navItems.find((i) => i.id === activeView)?.label || 'ApotekKu';

  const handleNav = (id: AppView) => {
    onNavigate(id);
    setDrawerOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-700 dark:bg-emerald-600 flex items-center justify-center shrink-0">
            <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" aria-hidden="true">
              <rect x="9.5" y="4" width="5" height="16" rx="1.4" fill="#fff" />
              <rect x="4" y="9.5" width="16" height="5" rx="1.4" fill="#fff" />
            </svg>
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            ApotekKu
          </span>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          aria-label="Tutup menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Active warehouse switcher */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
          <Building2 className="w-3.5 h-3.5" />
          <span>Gudang Aktif</span>
        </label>
        {warehouses.length > 1 ? (
          <select
            value={warehouse.id}
            onChange={(e) => {
              const found = warehouses.find((w) => w.id === e.target.value);
              if (found) onSwitchWarehouse(found);
            }}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
          >
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {warehouse.name}
          </p>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-emerald-700 text-white dark:bg-emerald-600'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-white' : 'text-slate-500 dark:text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span
                  className={`font-mono text-[11px] font-semibold tabular-nums ${
                    active
                      ? 'text-emerald-100'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom utilities */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
        <PWAInstallButton compact />
        <div className="flex items-center gap-2 px-2 py-1.5">
          <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 flex items-center justify-center text-xs font-bold shrink-0">
            {(user.displayName || 'A').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {user.displayName}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {user.email || 'Anggota Aktif'}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title="Keluar"
            aria-label="Keluar"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full z-10 shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        {/* Clean Top Bar */}
        <header className="sticky top-0 z-20 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Buka menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                {warehouse.name}
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-600">/</span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
                <WifiOff className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Mode Offline</span>
              </span>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {activeView !== 'pos' && (
              <button
                type="button"
                onClick={() => onNavigate('pos')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                <span>Buka Kasir</span>
              </button>
            )}
          </div>
        </header>

        {/* Offline Notice Banner */}
        {!isOnline && (
          <div className="bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900/60 px-4 sm:px-6 py-2 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>
              Koneksi terputus. ApotekKu berjalan dari cache lokal (IndexedDB) dan akan menyinkronkan perubahan otomatis saat internet kembali aktif.
            </span>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
