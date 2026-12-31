import React, { useState } from 'react';
import { LogIn, Building2, KeyRound, Plus, ArrowRight, Moon, Sun } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import type { Warehouse } from '../types/apotek';
import { useTheme } from '../hooks/useTheme';

const HERO_IMAGE = '/src/assets/images/pharmacy_login_hero_1798753377529.jpg';

const BrandMark: React.FC = () => (
  <div className="w-9 h-9 rounded-lg bg-emerald-700 dark:bg-emerald-600 flex items-center justify-center shrink-0">
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" aria-hidden="true">
      <rect x="9.5" y="4" width="5" height="16" rx="1.4" fill="#fff" />
      <rect x="4" y="9.5" width="16" height="5" rx="1.4" fill="#fff" />
    </svg>
  </div>
);

export const LoginView: React.FC<{
  onSignIn: () => Promise<void>;
  loading: boolean;
  error: string | null;
}> = ({ onSignIn, loading, error }) => {
  const { theme, toggleTheme } = useTheme();
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 grid lg:grid-cols-2">
      {/* Left editorial photography panel */}
      <div className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-emerald-950">
        {!imgFailed ? (
          <img
            src={HERO_IMAGE}
            alt="Interior apotek modern bernuansa hijau emerald dan putih klinis"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-emerald-900 via-emerald-950 to-slate-950" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-slate-950/20" />

        <div className="relative z-10 p-10 flex items-center gap-3 text-white">
          <BrandMark />
          <span className="font-display text-xl font-bold tracking-tight">ApotekKu</span>
        </div>

        <div className="relative z-10 p-10 max-w-lg text-white">
          <h2 className="font-display text-3xl font-bold leading-tight text-balance">
            Kelola gudang FEFO, faktur PBF, dan kasir POS dalam satu layar desktop.
          </h2>
          <p className="mt-3 text-sm text-emerald-100/90 leading-relaxed">
            Terhubung langsung dengan database Firebase ApotekKu Android Anda, lengkap dengan pemindaian faktur multi-halaman berbasis AI dan mode kerja offline.
          </p>
          <div className="mt-6 flex items-center gap-3 text-xs text-emerald-100/80">
            <span>Sinkronisasi Real-Time</span>
            <span aria-hidden="true">·</span>
            <span>Barcode USB POS</span>
            <span aria-hidden="true">·</span>
            <span>Printer Thermal</span>
          </div>
        </div>
      </div>

      {/* Right clean Sign-In panel */}
      <div className="flex flex-col justify-between p-6 sm:p-10 lg:p-14">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 lg:hidden">
            <BrandMark />
            <span className="font-display text-lg font-bold tracking-tight">ApotekKu</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="my-auto w-full max-w-md mx-auto py-12">
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            Portal Web Desktop &amp; PWA
          </p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            Masuk ke ApotekKu
          </h1>
          <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Gunakan akun Google yang sama dengan aplikasi Android ApotekKu agar inventaris obat, arsip faktur, dan mutasi stok langsung tersinkron.
          </p>

          {error && (
            <div className="mt-5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void onSignIn()}
            className="mt-7 w-full flex items-center justify-center gap-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 text-white py-3 px-4 text-sm font-semibold transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>{loading ? 'Menghubungkan ke Google...' : 'Masuk dengan Google'}</span>
          </button>

          <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-4 text-xs text-slate-600 dark:text-slate-400">
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-200">Batch FEFO</p>
              <p className="mt-0.5">Monitor ED otomatis</p>
            </div>
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-200">AI Faktur</p>
              <p className="mt-0.5">Scan PPN &amp; diskon</p>
            </div>
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-200">Kasir PC</p>
              <p className="mt-0.5">Ecer &amp; thermal print</p>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-500">
          ApotekKu Web &middot; Terhubung dengan Firebase Firestore (Offline-Ready)
        </p>
      </div>
    </div>
  );
};

export const WarehouseOnboarding: React.FC<{
  displayName: string;
  warehouses: Warehouse[];
  onSelect: (wh: Warehouse) => Promise<void>;
  onCreate: (name: string) => Promise<void>;
  onJoin: (code: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}> = ({ displayName, warehouses, onSelect, onCreate, onJoin, onSignOut }) => {
  const [mode, setMode] = useState<'choose' | 'create' | 'join'>(
    warehouses.length > 0 ? 'choose' : 'create'
  );
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Nama apotek / gudang wajib diisi.');
      return;
    }
    setSubmitting(true);
    try {
      await onCreate(name.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat gudang.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!code.trim()) {
      setError('Masukkan kode undangan gudang.');
      return;
    }
    setSubmitting(true);
    try {
      await onJoin(code.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal bergabung ke gudang.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandMark />
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                Pilih Gudang Apotek
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Masuk sebagai {displayName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="text-xs font-medium text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Keluar
          </button>
        </div>

        <div className="mt-6 flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
          {warehouses.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMode('choose');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'choose'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Gudang Saya ({warehouses.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMode('create');
              setError(null);
            }}
            className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'create'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Buat Gudang Baru
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('join');
              setError(null);
            }}
            className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'join'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Gabung Kode Undangan
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {mode === 'choose' && (
          <div className="mt-5 space-y-2">
            {warehouses.map((wh) => (
              <button
                key={wh.id}
                type="button"
                onClick={() => void onSelect(wh)}
                className="w-full flex items-center justify-between gap-3 p-4 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-emerald-600 dark:hover:border-emerald-500 bg-slate-50/50 dark:bg-slate-800/40 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Building2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {wh.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Kode: {wh.inviteCode || '-'} &middot; {wh.memberUids.length} anggota
                    </p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        )}

        {mode === 'create' && (
          <form onSubmit={(e) => void handleCreate(e)} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Nama Apotek / Gudang
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Apotek Sehat Sentosa"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40 focus:border-emerald-600"
                autoFocus
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 text-white py-2.5 px-4 text-sm font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{submitting ? 'Membuat Gudang...' : 'Buat & Mulai Kelola'}</span>
            </button>
          </form>
        )}

        {mode === 'join' && (
          <form onSubmit={(e) => void handleJoin(e)} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Kode Undangan (dari Android / Pemilik Gudang)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="Contoh: AB12CD"
                  className="w-full font-mono uppercase tracking-widest rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/40 focus:border-emerald-600"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 text-white py-2.5 px-4 text-sm font-semibold transition-colors cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
              <span>{submitting ? 'Bergabung...' : 'Gabung Gudang'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
