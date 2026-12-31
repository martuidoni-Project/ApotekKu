import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Minus,
  Pencil,
  Trash2,
  Download,
  ScanLine,
} from 'lucide-react';
import {
  calculateMedicinePricing,
  formatDateID,
  formatIDR,
  formatNumber,
  getEarliestBatch,
  getExpiryLabel,
  getExpiryStatus,
  MEDICINE_CATEGORIES,
} from '../lib/pricing';
import { exportInventoryBundle } from '../lib/exporters';
import type { Medicine } from '../types/apotek';

export const InventoryView: React.FC<{
  medicines: Medicine[];
  warehouseName: string;
  loading: boolean;
  onAdd: () => void;
  onEdit: (med: Medicine) => void;
  onDelete: (med: Medicine) => Promise<void>;
  onQuickAdjust: (med: Medicine, delta: number, reason: string) => Promise<void>;
  onOpenScan: () => void;
}> = ({ medicines, warehouseName, loading, onAdd, onEdit, onDelete, onQuickAdjust, onOpenScan }) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SAFE' | 'LOW' | 'EMPTY' | 'ED90'>('ALL');
  const [manufacturerFilter, setManufacturerFilter] = useState('ALL');
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Medicine | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [visibleCount, setVisibleCount] = useState(100);

  const manufacturers = useMemo(() => {
    const set = new Set<string>();
    medicines.forEach((m) => {
      if (m.manufacturer?.trim()) set.add(m.manufacturer.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [medicines]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return medicines.filter((m) => {
      if (categoryFilter !== 'ALL' && m.category !== categoryFilter) return false;
      if (manufacturerFilter !== 'ALL' && m.manufacturer !== manufacturerFilter) return false;

      if (statusFilter === 'EMPTY' && m.stock > 0) return false;
      if (statusFilter === 'LOW' && !(m.stock > 0 && m.stock <= m.minStock)) return false;
      if (statusFilter === 'SAFE' && m.stock <= m.minStock) return false;
      if (statusFilter === 'ED90') {
        const st = getExpiryStatus(getEarliestBatch(m)?.expiryDate);
        if (st !== 'EXPIRED' && st !== 'CRITICAL_30' && st !== 'WARNING_90') return false;
      }

      if (q) {
        const hay = [
          m.name,
          m.genericName,
          m.barcode,
          m.manufacturer,
          m.supplier,
          m.category,
          ...(m.batches || []).map((b) => b.batchNumber),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [medicines, search, categoryFilter, statusFilter, manufacturerFilter]);

  const handleAdjust = async (med: Medicine, delta: number) => {
    setAdjustingId(med.id);
    try {
      await onQuickAdjust(med, delta, delta > 0 ? 'Penyesuaian cepat (+)' : 'Penyesuaian cepat (-)');
    } finally {
      setAdjustingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await onDelete(confirmDelete);
      setConfirmDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            Gudang &amp; Inventaris FEFO
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Daftar Obat ({formatNumber(filtered.length)})
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => exportInventoryBundle(filtered, warehouseName, 'csv')}
              className="px-2.5 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium inline-flex items-center gap-1 cursor-pointer"
              title="Ekspor CSV"
            >
              <Download className="w-3 h-3" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => exportInventoryBundle(filtered, warehouseName, 'xlsx')}
              className="px-2.5 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium cursor-pointer"
              title="Ekspor Excel"
            >
              Excel
            </button>
            <button
              type="button"
              onClick={() => exportInventoryBundle(filtered, warehouseName, 'pdf')}
              className="px-2.5 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium cursor-pointer"
              title="Ekspor PDF"
            >
              PDF
            </button>
          </div>
          <button
            type="button"
            onClick={onOpenScan}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap cursor-pointer"
          >
            <ScanLine className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>Scan AI</span>
          </button>
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah Obat</span>
          </button>
        </div>
      </div>

      {/* Filters bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama obat, zat aktif, barcode, batch, atau supplier..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            <option value="ALL">Semua Kategori</option>
            {MEDICINE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={manufacturerFilter}
            onChange={(e) => setManufacturerFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 max-w-[180px]"
          >
            <option value="ALL">Semua Pabrik</option>
            {manufacturers.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
            {(
              [
                ['ALL', 'Semua'],
                ['SAFE', 'Aman'],
                ['LOW', 'Menipis'],
                ['EMPTY', 'Habis'],
                ['ED90', 'ED ≤90h'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3 animate-pulse">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 rounded bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Tidak ada obat yang cocok dengan filter saat ini.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setCategoryFilter('ALL');
                setStatusFilter('ALL');
                setManufacturerFilter('ALL');
              }}
              className="mt-3 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Reset Filter
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">Nama Obat &amp; Info</th>
                  <th className="text-left px-3 py-3 font-semibold">Batch FEFO</th>
                  <th className="text-right px-3 py-3 font-semibold">HNA / Net</th>
                  <th className="text-right px-3 py-3 font-semibold">Harga Jual</th>
                  <th className="text-right px-3 py-3 font-semibold">Harga Ecer</th>
                  <th className="text-center px-3 py-3 font-semibold">Stok</th>
                  <th className="text-right px-4 py-3 font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.slice(0, visibleCount).map((med) => {
                  const earliest = getEarliestBatch(med);
                  const edStatus = getExpiryStatus(earliest?.expiryDate);
                  const calc = calculateMedicinePricing(med);
                  const stockLow = med.stock > 0 && med.stock <= med.minStock;
                  const stockEmpty = med.stock <= 0;

                  return (
                    <tr
                      key={med.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3 max-w-[300px]">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {med.name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                          {med.category}
                          {med.manufacturer ? ` · ${med.manufacturer}` : ''}
                          {med.location ? ` · Rak ${med.location}` : ''}
                        </p>
                        {med.barcode && (
                          <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                            {med.barcode}
                          </p>
                        )}
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap text-xs">
                        {earliest ? (
                          <div>
                            <p className="font-mono text-slate-800 dark:text-slate-200 tabular-nums">
                              {formatDateID(earliest.expiryDate)}
                            </p>
                            <p
                              className={
                                edStatus === 'EXPIRED'
                                  ? 'text-rose-600 dark:text-rose-400 font-medium'
                                  : edStatus === 'CRITICAL_30' || edStatus === 'WARNING_90'
                                  ? 'text-amber-700 dark:text-amber-400 font-medium'
                                  : 'text-slate-500 dark:text-slate-400'
                              }
                            >
                              {getExpiryLabel(edStatus)} &middot; {earliest.batchNumber}
                              {(med.batches?.length || 0) > 1 ? ` (+${med.batches.length - 1})` : ''}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">Tanpa batch</span>
                        )}
                      </td>

                      <td className="px-3 py-3 text-right whitespace-nowrap font-mono tabular-nums text-xs">
                        <p className="text-slate-900 dark:text-slate-100 font-medium">
                          {formatIDR(med.buyPrice)}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">
                          {med.buyDiscountPercent > 0 ? `Disc ${med.buyDiscountPercent}%` : 'Disc 0%'}
                          {med.includeTax11 ? ' · +PPN' : ''}
                        </p>
                      </td>

                      <td className="px-3 py-3 text-right whitespace-nowrap font-mono tabular-nums text-xs">
                        <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatIDR(calc.finalSellPrice)}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">
                          / {med.unit} &middot; {calc.grossMarginPackPercent.toFixed(0)}%
                        </p>
                      </td>

                      <td className="px-3 py-3 text-right whitespace-nowrap font-mono tabular-nums text-xs">
                        {med.unitsPerPack > 1 ? (
                          <>
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {formatIDR(calc.finalRetailSellPrice)}
                            </p>
                            <p className="text-slate-500 dark:text-slate-400">
                              / {med.retailUnitName} (isi {med.unitsPerPack})
                            </p>
                          </>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            disabled={adjustingId === med.id || med.stock <= 0}
                            onClick={() => void handleAdjust(med, -1)}
                            className="w-6 h-6 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                            title="Kurangi 1"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <div className="min-w-[54px] text-center">
                            <p
                              className={`font-mono text-xs font-bold tabular-nums ${
                                stockEmpty
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : stockLow
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {formatNumber(med.stock)}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              {med.unit}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={adjustingId === med.id}
                            onClick={() => void handleAdjust(med, 1)}
                            className="w-6 h-6 rounded border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                            title="Tambah 1"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEdit(med)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Edit obat & batch FEFO"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(med)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Hapus obat"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length > visibleCount && (
              <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Menampilkan {formatNumber(visibleCount)} dari {formatNumber(filtered.length)} obat
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + 100)}
                    className="px-3 py-1.5 rounded-lg border border-emerald-700 dark:border-emerald-500 text-emerald-700 dark:text-emerald-400 font-semibold cursor-pointer"
                  >
                    Tampilkan +100
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleCount(filtered.length)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium cursor-pointer"
                  >
                    Tampilkan Semua ({formatNumber(filtered.length)})
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Delete confirmation modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-xl">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Hapus Obat?
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              <strong>{confirmDelete.name}</strong> akan dihapus permanen dari katalog gudang ini.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
              >
                {deleting ? 'Menghapus...' : 'Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
