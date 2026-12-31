import React, { useEffect, useState } from 'react';
import { Copy, Check, RefreshCw, Plus, KeyRound, Users, Database } from 'lucide-react';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../lib/firebase';
import { loadWarehouseMembers, regenerateInviteCode } from '../lib/firestoreRepo';
import type { UserProfile, Warehouse } from '../types/apotek';

export const SyncView: React.FC<{
  user: UserProfile;
  warehouse: Warehouse;
  warehouses: Warehouse[];
  onSwitchWarehouse: (wh: Warehouse) => Promise<void>;
  onCreateWarehouse: (name: string) => Promise<void>;
  onJoinWarehouse: (code: string) => Promise<void>;
  onInviteRegenerated: (newCode: string) => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({
  user,
  warehouse,
  warehouses,
  onSwitchWarehouse,
  onCreateWarehouse,
  onJoinWarehouse,
  onInviteRegenerated,
  onNotify,
}) => {
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [copied, setCopied] = useState(false);
  const [newName, setNewName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void loadWarehouseMembers(warehouse.memberUids).then((list) => {
      if (active) setMembers(list);
    });
    return () => {
      active = false;
    };
  }, [warehouse.id, warehouse.memberUids]);

  const isOwner = warehouse.ownerId === user.userId;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(warehouse.inviteCode);
      setCopied(true);
      onNotify('success', 'Kode undangan disalin ke clipboard.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify('info', `Kode undangan: ${warehouse.inviteCode}`);
    }
  };

  const handleRegen = async () => {
    if (!isOwner) return;
    setBusy(true);
    try {
      const code = await regenerateInviteCode(warehouse);
      onInviteRegenerated(code);
      onNotify('success', `Kode undangan baru dibuat: ${code}`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui kode.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
          Kolaborasi &amp; Sinkronisasi Android
        </p>
        <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Berbagi Gudang &amp; Anggota
        </h2>
      </div>

      {/* Invite code card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Gudang Aktif</p>
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              {warehouse.name}
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Masukkan kode ini di aplikasi Android ApotekKu atau perangkat PC lain agar data langsung tersinkron.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-2xl font-bold tracking-[0.2em] text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg px-4 py-2 select-all">
              {warehouse.inviteCode || '------'}
            </span>
            <button
              type="button"
              onClick={() => void copyCode()}
              className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              title="Salin kode"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            </button>
            {isOwner && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRegen()}
                className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                title="Buat ulang kode undangan"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Active members */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          <span>Anggota Aktif ({warehouse.memberUids.length})</span>
        </h3>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {members.map((m) => (
            <div key={m.userId} className="py-3 flex items-center justify-between gap-3 text-sm">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 flex items-center justify-center text-xs font-bold">
                  {(m.displayName || 'A').slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {m.displayName}
                    {m.userId === user.userId ? ' (Anda)' : ''}
                  </p>
                  <p className="text-xs font-mono text-slate-500">{m.userId.slice(0, 14)}…</p>
                </div>
              </div>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {m.userId === warehouse.ownerId ? 'Pemilik' : 'Anggota'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Create / Join warehouse forms */}
      <div className="grid sm:grid-cols-2 gap-4">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            setBusy(true);
            try {
              await onCreateWarehouse(newName.trim());
              setNewName('');
            } finally {
              setBusy(false);
            }
          }}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
        >
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            Buat Gudang Baru
          </h3>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nama cabang / apotek baru"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy || !newName.trim()}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Buat Gudang</span>
          </button>
        </form>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!joinCode.trim()) return;
            setBusy(true);
            try {
              await onJoinWarehouse(joinCode.trim());
              setJoinCode('');
            } finally {
              setBusy(false);
            }
          }}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
        >
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            Gabung Gudang Lain
          </h3>
          <div className="relative">
            <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="Kode undangan (6 karakter)"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm font-mono uppercase tracking-wider"
            />
          </div>
          <button
            type="submit"
            disabled={busy || !joinCode.trim()}
            className="w-full py-2 rounded-lg border border-emerald-700 dark:border-emerald-500 text-emerald-700 dark:text-emerald-400 text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            Gabung dengan Kode
          </button>
        </form>
      </div>

      {/* Other warehouses quick switch */}
      {warehouses.length > 1 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            Semua Gudang yang Diikuti
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {warehouses.map((w) => (
              <div key={w.id} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{w.name}</p>
                  <p className="text-xs font-mono text-slate-500">
                    Kode: {w.inviteCode} &middot; {w.memberUids.length} anggota
                  </p>
                </div>
                {w.id === warehouse.id ? (
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Aktif
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void onSwitchWarehouse(w)}
                    className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-700 cursor-pointer"
                  >
                    Pilih
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Database info */}
      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 pt-2">
        <Database className="w-3.5 h-3.5 shrink-0" />
        <span className="font-mono break-all">
          {FIREBASE_PROJECT_ID} &middot; {FIRESTORE_DATABASE_ID} &middot; Cache Offline IndexedDB Aktif
        </span>
      </div>
    </div>
  );
};
