import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { ShoppingCart, ScanLine, Plus, ArrowRight, FileSpreadsheet } from 'lucide-react';
import {
  formatDateID,
  formatIDR,
  formatNumber,
  getEarliestBatch,
  getExpiryLabel,
  getExpiryStatus,
} from '../lib/pricing';
import type { AppView, InvoiceRecord, Medicine } from '../types/apotek';

export const DashboardView: React.FC<{
  medicines: Medicine[];
  invoices: InvoiceRecord[];
  warehouseName: string;
  loading: boolean;
  onNavigate: (view: AppView) => void;
  onAddMedicine: () => void;
}> = ({ medicines, invoices, warehouseName, loading, onNavigate, onAddMedicine }) => {
  const stats = useMemo(() => {
    let totalValuation = 0;
    let totalRetailValue = 0;
    let lowStockCount = 0;
    let expiringCount = 0;
    let expiredCount = 0;
    const categoryTotals = new Map<string, number>();

    for (const m of medicines) {
      const stock = Math.max(0, Number(m.stock) || 0);
      const val = stock * (Number(m.buyPrice) || 0);
      totalValuation += val;
      totalRetailValue += stock * (Number(m.sellPrice) || 0);
      categoryTotals.set(m.category, (categoryTotals.get(m.category) || 0) + val);

      if (stock <= (Number(m.minStock) || 0)) lowStockCount += 1;

      const earliest = getEarliestBatch(m);
      const st = getExpiryStatus(earliest?.expiryDate);
      if (st === 'EXPIRED') expiredCount += 1;
      else if (st === 'CRITICAL_30' || st === 'WARNING_90') expiringCount += 1;
    }

    const unpaidInvoices = invoices.filter((i) => i.paymentStatus !== 'PAID');
    const unpaidTotal = unpaidInvoices.reduce((s, i) => s + (Number(i.grandTotal) || 0), 0);

    const chartData = Array.from(categoryTotals.entries())
      .map(([name, value]) => ({ name: name.length > 16 ? name.slice(0, 15) + '…' : name, value: Math.round(value) }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);

    const urgentEd = medicines
      .map((m) => {
        const b = getEarliestBatch(m);
        const st = getExpiryStatus(b?.expiryDate);
        return { med: m, batch: b, status: st };
      })
      .filter((x) => x.status === 'EXPIRED' || x.status === 'CRITICAL_30' || x.status === 'WARNING_90')
      .sort((a, b) => (a.batch?.expiryDate || '').localeCompare(b.batch?.expiryDate || ''))
      .slice(0, 6);

    const lowStockList = medicines
      .filter((m) => (Number(m.stock) || 0) <= (Number(m.minStock) || 0))
      .sort((a, b) => a.stock - b.stock)
      .slice(0, 6);

    return {
      skuCount: medicines.length,
      totalValuation,
      totalRetailValue,
      lowStockCount,
      expiringCount,
      expiredCount,
      unpaidCount: unpaidInvoices.length,
      unpaidTotal,
      chartData,
      urgentEd,
      lowStockList,
    };
  }, [medicines, invoices]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800/70" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-slate-200 dark:bg-slate-800/70" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-slate-200 dark:bg-slate-800/70" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header row with focused primary actions */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            Ringkasan Operasional
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {warehouseName}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onAddMedicine}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah Obat</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('scan')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap cursor-pointer"
          >
            <ScanLine className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span>Scan Faktur AI</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>Kasir POS</span>
          </button>
        </div>
      </div>

      {/* KPI Grid (Single-level elevation, tabular numerals) */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Katalog Obat</p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {formatNumber(stats.skuCount)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Nilai HNA {formatIDR(stats.totalValuation)}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Potensi Nilai Jual</p>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {formatIDR(stats.totalRetailValue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Estimasi margin {stats.totalValuation > 0 ? (((stats.totalRetailValue - stats.totalValuation) / stats.totalValuation) * 100).toFixed(1) : '0'}%
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('monitor')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500 dark:hover:border-amber-500 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Stok Menipis &amp; Habis</p>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {formatNumber(stats.lowStockCount)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Perlu restock &middot; Lihat daftar
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('monitor')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-rose-500 dark:hover:border-rose-500 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Peringatan ED (&le; 90 Hari)</p>
          <p className="mt-2 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatNumber(stats.expiringCount + stats.expiredCount)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stats.expiredCount} kadaluarsa &middot; {stats.expiringCount} mendekati
          </p>
        </button>
      </div>

      {/* Empty state guidance if brand new warehouse */}
      {medicines.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
            Gudang ini belum memiliki data obat
          </h3>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Tambahkan obat pertama secara manual, atau unggah foto faktur PBF agar AI mengekstrak seluruh item, batch, ED, dan harga secara otomatis.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onAddMedicine}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Obat Pertama</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('scan')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ScanLine className="w-4 h-4" />
              <span>Scan Foto Faktur AI</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid lg:grid-cols-3 gap-6">
          {/* Category valuation chart */}
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Nilai Persediaan per Kategori
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Berdasarkan harga beli (HNA) stok aktif
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Ekspor Laporan</span>
              </button>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.chartData} layout="vertical" margin={{ left: 10, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" horizontal={false} />
                  <XAxis
                    type="number"
                    tickFormatter={(v) => `${Math.round(Number(v) / 1000)}rb`}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={118}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                  />
                  <Tooltip
                    formatter={(val) => [formatIDR(Number(val)), 'Nilai HNA']}
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #334155',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="value" fill="#047857" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Invoices summary */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Tagihan Faktur PBF
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Dari {invoices.length} arsip faktur terbaru yang dimuat
              </p>
              <div className="mt-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">Belum Lunas ({stats.unpaidCount} faktur)</p>
                <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatIDR(stats.unpaidTotal)}
                </p>
              </div>
              <div className="mt-5 divide-y divide-slate-100 dark:divide-slate-800">
                {invoices.slice(0, 4).map((inv) => (
                  <div key={inv.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {inv.supplierName}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 font-mono truncate">
                        {inv.invoiceNumber}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatIDR(inv.grandTotal)}
                      </p>
                      <p
                        className={
                          inv.paymentStatus === 'PAID'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {inv.paymentStatus === 'PAID' ? 'Lunas' : 'Belum lunas'}
                      </p>
                    </div>
                  </div>
                ))}
                {invoices.length === 0 && (
                  <p className="py-4 text-xs text-slate-500 dark:text-slate-400">
                    Belum ada faktur tersimpan di arsip.
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('suppliers')}
              className="mt-4 inline-flex items-center justify-between w-full pt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              <span>Kelola Supplier PBF &amp; PO</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Priority lists */}
      {medicines.length > 0 && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Prioritas Kadaluarsa (FEFO)
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('monitor')}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Lihat semua
              </button>
            </div>
            {stats.urgentEd.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                Tidak ada batch yang mendekati kadaluarsa dalam 90 hari ke depan.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {stats.urgentEd.map(({ med, batch, status }) => (
                  <div key={med.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {med.name}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        Batch {batch?.batchNumber || '-'} &middot; Stok {formatNumber(batch?.quantity ?? med.stock)} {med.unit}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {formatDateID(batch?.expiryDate)}
                      </p>
                      <p
                        className={
                          status === 'EXPIRED'
                            ? 'text-rose-600 dark:text-rose-400 font-medium'
                            : 'text-amber-700 dark:text-amber-400 font-medium'
                        }
                      >
                        {getExpiryLabel(status)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Daftar Restock Mendesak
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('suppliers')}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Buat PO
              </button>
            </div>
            {stats.lowStockList.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                Semua stok obat saat ini berada di atas batas minimum.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {stats.lowStockList.map((med) => (
                  <div key={med.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {med.name}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate">
                        {med.supplier || med.manufacturer || med.category}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`font-mono font-semibold tabular-nums ${
                          med.stock <= 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {formatNumber(med.stock)} / min {formatNumber(med.minStock)} {med.unit}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {med.stock <= 0 ? 'Stok habis' : 'Stok menipis'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
