import React from 'react';
import { Sun, Moon, LogOut, WifiOff, Building2 } from 'lucide-react';
import type { UserProfile, Warehouse } from '../types/apotek';
import { PWAInstallButton } from './PWAInstallButton';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { useTheme } from '../hooks/useTheme';

export const AppShell: React.FC<{
  user: UserProfile;
  warehouse: Warehouse;
  warehouses: Warehouse[];
  onSwitchWarehouse: (wh: Warehouse) => void;
  onSignOut: () => void;
  children: React.ReactNode;
}> = ({ user, warehouse, warehouses, onSwitchWarehouse, onSignOut, children }) => {
  const { theme, toggleTheme } = useTheme();
  const isOnline = useOnlineStatus();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-transparent text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Clean Full-Width Cashier Header (Apple Liquid Glass Bar) */}
      <header className="sticky top-0 z-20 h-14 sm:h-16 apple-glass-bar border-b border-slate-200/75 dark:border-white/[0.08] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
        {/* Brand + Active Warehouse */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-8.5 h-8.5 rounded-xl bg-emerald-700 dark:bg-emerald-500 flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_6px_16px_-6px_rgba(16,185,129,0.55)]">
              <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" aria-hidden="true">
                <rect x="9.5" y="4" width="5" height="16" rx="1.4" className="fill-white dark:fill-slate-950" />
                <rect x="4" y="9.5" width="16" height="5" rx="1.4" className="fill-white dark:fill-slate-950" />
              </svg>
            </div>
            <div className="leading-tight">
              <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 block">
                ApotekKu <span className="text-emerald-700 dark:text-emerald-400">Kasir</span>
              </span>
            </div>
          </div>

          <span className="hidden sm:inline text-slate-300 dark:text-white/15">|</span>

          <div className="hidden sm:flex items-center gap-1.5 min-w-0">
            <Building2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            {warehouses.length > 1 ? (
              <select
                value={warehouse.id}
                onChange={(e) => {
                  const found = warehouses.find((w) => w.id === e.target.value);
                  if (found) onSwitchWarehouse(found);
                }}
                className="rounded-xl border border-slate-200/90 dark:border-white/[0.1] bg-white/70 dark:bg-white/[0.06] px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/35 focus:border-emerald-500 max-w-[220px] transition-colors cursor-pointer"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id} className="bg-white dark:bg-slate-900">
                    {w.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate max-w-[220px]">
                {warehouse.name}
              </span>
            )}
          </div>
        </div>

        {/* Right Utilities */}
        <div className="flex items-center gap-2 shrink-0">
          {!isOnline && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
              <WifiOff className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Offline</span>
            </span>
          )}

          <div className="hidden md:block">
            <PWAInstallButton />
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="apple-press p-2 rounded-xl border border-slate-200/90 dark:border-white/[0.1] bg-white/75 dark:bg-white/[0.05] text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.1] cursor-pointer"
            aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className="flex items-center gap-2 pl-2 ml-1 border-l border-slate-200/80 dark:border-white/[0.1]">
            <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-500/20 border border-emerald-200 dark:border-emerald-400/25 text-emerald-800 dark:text-emerald-300 flex items-center justify-center text-xs font-bold shrink-0">
              {(user.displayName || 'A').slice(0, 1).toUpperCase()}
            </div>
            <div className="hidden lg:block leading-tight max-w-[140px]">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {user.displayName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Kasir Aktif
              </p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="apple-press p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100/80 dark:hover:bg-white/[0.08] cursor-pointer"
              title="Keluar"
              aria-label="Keluar"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Offline Notice Banner */}
      {!isOnline && (
        <div className="bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900/60 px-4 sm:px-6 py-2 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>
            Koneksi terputus. Kasir tetap berjalan dari cache lokal dan akan menyinkronkan transaksi otomatis saat internet aktif kembali.
          </span>
        </div>
      )}

      {/* Full-Width Cashier Viewport */}
      <main className="flex-1 p-2 sm:p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
        {children}
      </main>
    </div>
  );
};
