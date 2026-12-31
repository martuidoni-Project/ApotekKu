import React, { useMemo, useState } from 'react';
import { Download, RefreshCw, Search } from 'lucide-react';
import { formatDateTimeID, formatIDR, formatNumber } from '../lib/pricing';
import { exportInventoryBundle, exportMovementsBundle } from '../lib/exporters';
import type { Medicine, StockMovement } from '../types/apotek';

export const ReportsView: React.FC<{
  warehouseName: string;
  medicines: Medicine[];
  movements: StockMovement[];
  hasMoreMovements: boolean;
  loadingMore: boolean;
  onLoadMore: () => Promise<void>;
  onRefresh: () => void;
}> = ({
  warehouseName,
  medicines,
  movements,
  hasMoreMovements,
  loadingMore,
  onLoadMore,
  onRefresh,
}) => {
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements.filter((mv) => {
      if (typeFilter !== 'ALL' && mv.type.toUpperCase() !== typeFilter) return false;
      if (q) {
        const hay = [
          mv.medicineName,
          mv.batchNumber,
          mv.invoiceNumber,
          mv.receiptNumber,
          mv.supplier,
          mv.customerName,
          mv.reason,
          mv.performedBy,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [movements, typeFilter, search]);

  const summary = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let salesRevenue = 0;
    for (const mv of filtered) {
      if (mv.quantityDelta > 0) totalIn += mv.quantityDelta;
      else totalOut += Math.abs(mv.quantityDelta);
      if (mv.type.toUpperCase() === 'SALE') {
        salesRevenue += Number(mv.totalPrice) || 0;
      }
    }
    return { totalIn, totalOut, salesRevenue };
  }, [filtered]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            Audit Real-Time &amp; Ekspor Data
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Mutasi Stok &amp; Laporan
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Segarkan</span>
          </button>

          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs">
            <span className="px-2 text-slate-400">Mutasi:</span>
            <button
              type="button"
              onClick={() => exportMovementsBundle(filtered, warehouseName, 'csv')}
              className="px-2 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => exportMovementsBundle(filtered, warehouseName, 'xlsx')}
              className="px-2 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-medium cursor-pointer"
            >
              Excel
            </button>
            <button
              type="button"
              onClick={() => exportMovementsBundle(filtered, warehouseName, 'pdf')}
              className="px-2 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-medium cursor-pointer"
            >
              PDF
            </button>
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs">
            <span className="px-2 text-slate-400">Stok:</span>
            <button
              type="button"
              onClick={() => exportInventoryBundle(medicines, warehouseName, 'xlsx')}
              className="px-2 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-medium cursor-pointer"
            >
              Excel
            </button>
            <button
              type="button"
              onClick={() => exportInventoryBundle(medicines, warehouseName, 'pdf')}
              className="px-2 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-medium cursor-pointer"
            >
              PDF
            </button>
          </div>
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Masuk (baris dimuat)</p>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            +{formatNumber(summary.totalIn, 2)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Keluar / Terjual</p>
          <p className="mt-1 font-mono text-xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            -{formatNumber(summary.totalOut, 2)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Omzet Penjualan POS (dimuat)</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatIDR(summary.salesRevenue)}
          </p>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari obat, no. faktur, struk, petugas..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs w-fit">
          {(
            [
              ['ALL', 'Semua'],
              ['IN', 'Masuk'],
              ['SALE', 'Kasir POS'],
              ['OPNAME', 'Opname'],
              ['ADJUST', 'Penyesuaian'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTypeFilter(k)}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                typeFilter === k
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Movements log table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada riwayat mutasi stok yang cocok.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Waktu</th>
                    <th className="text-left px-3 py-3 font-semibold">Tipe</th>
                    <th className="text-left px-3 py-3 font-semibold">Nama Obat</th>
                    <th className="text-right px-3 py-3 font-semibold">Perubahan</th>
                    <th className="text-right px-3 py-3 font-semibold">Nilai</th>
                    <th className="text-left px-3 py-3 font-semibold">Referensi &amp; Petugas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((mv) => (
                    <tr key={mv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                        {formatDateTimeID(mv.timestamp || mv.createdAt)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-semibold">
                        <span
                          className={
                            mv.quantityDelta > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : mv.type.toUpperCase() === 'SALE'
                              ? 'text-sky-700 dark:text-sky-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          {mv.type}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                        {mv.medicineName}
                        {mv.batchNumber ? (
                          <span className="block font-normal font-mono text-[11px] text-slate-500">
                            Batch {mv.batchNumber}
                          </span>
                        ) : null}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          mv.quantityDelta >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {mv.quantityDelta > 0 ? `+${mv.quantityDelta}` : mv.quantityDelta}{' '}
                        <span className="font-normal text-slate-500">{mv.unit}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {mv.totalPrice ? formatIDR(mv.totalPrice) : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                        <p className="truncate max-w-[260px]">
                          {mv.invoiceNumber || mv.receiptNumber || mv.reason || mv.note || '-'}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {mv.performedBy || 'Sistem'}
                          {mv.supplier ? ` · ${mv.supplier}` : ''}
                        </p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Menampilkan {filtered.length} baris (tampilan dibatasi bertahap untuk menghemat kuota read Firestore).
              </span>
              {hasMoreMovements && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void onLoadMore()}
                  className="px-3.5 py-1.5 rounded-lg border border-emerald-700 dark:border-emerald-500 text-emerald-700 dark:text-emerald-400 font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {loadingMore ? 'Memuat...' : 'Muat 30 Mutasi Berikutnya'}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
