import React, { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import {
  daysUntilExpiry,
  formatDateID,
  formatIDR,
  formatNumber,
  getExpiryLabel,
  getExpiryStatus,
} from '../lib/pricing';
import type { Medicine } from '../types/apotek';

export const MonitorView: React.FC<{
  medicines: Medicine[];
  onSaveOpname: (med: Medicine, physicalStock: number, reason: string) => Promise<void>;
  onNavigateSuppliers: () => void;
}> = ({ medicines, onSaveOpname, onNavigateSuppliers }) => {
  const [tab, setTab] = useState<'ed' | 'restock' | 'opname'>('ed');
  const [edHorizon, setEdHorizon] = useState<'EXPIRED' | '30' | '90' | '180' | 'ALL'>('90');
  const [opnameDraft, setOpnameDraft] = useState<Record<string, string>>({});
  const [opnameQuery, setOpnameQuery] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const batchRows = useMemo(() => {
    const rows: Array<{
      key: string;
      med: Medicine;
      batchNumber: string;
      expiryDate: string;
      quantity: number;
      days: number | null;
      status: ReturnType<typeof getExpiryStatus>;
    }> = [];

    for (const m of medicines) {
      for (const b of m.batches || []) {
        if ((Number(b.quantity) || 0) <= 0) continue;
        const st = getExpiryStatus(b.expiryDate);
        const days = daysUntilExpiry(b.expiryDate);
        rows.push({
          key: `${m.id}_${b.id}`,
          med: m,
          batchNumber: b.batchNumber,
          expiryDate: b.expiryDate,
          quantity: Number(b.quantity) || 0,
          days,
          status: st,
        });
      }
    }

    return rows
      .filter((r) => {
        if (edHorizon === 'ALL') return true;
        if (edHorizon === 'EXPIRED') return r.status === 'EXPIRED';
        const maxDays = Number(edHorizon);
        return r.days !== null && r.days <= maxDays;
      })
      .sort((a, b) => (a.expiryDate || '9999').localeCompare(b.expiryDate || '9999'));
  }, [medicines, edHorizon]);

  const lowStockRows = useMemo(
    () =>
      medicines
        .filter((m) => (Number(m.stock) || 0) <= (Number(m.minStock) || 0))
        .sort((a, b) => a.stock - b.stock),
    [medicines]
  );

  const opnameList = useMemo(() => {
    const q = opnameQuery.trim().toLowerCase();
    return medicines.filter((m) =>
      !q
        ? true
        : m.name.toLowerCase().includes(q) ||
          (m.location || '').toLowerCase().includes(q) ||
          (m.barcode || '').toLowerCase().includes(q)
    );
  }, [medicines, opnameQuery]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            Pengawasan Mutu &amp; Persediaan
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Monitor ED, Restock &amp; Opname
          </h2>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs w-fit">
          {(
            [
              ['ed', 'Monitor ED per Batch'],
              ['restock', `Restock (${lowStockRows.length})`],
              ['opname', 'Stok Opname'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === key
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* ED PER BATCH TAB */}
      {tab === 'ed' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs w-fit">
            {(
              [
                ['EXPIRED', 'Kadaluarsa'],
                ['30', '≤ 30 Hari'],
                ['90', '≤ 90 Hari'],
                ['180', '≤ 6 Bulan'],
                ['ALL', 'Semua Batch'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setEdHorizon(k)}
                className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                  edHorizon === k
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {batchRows.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Tidak ada batch obat pada rentang kadaluarsa ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="text-left px-4 py-3 font-semibold">Nama Obat</th>
                      <th className="text-left px-3 py-3 font-semibold">No. Batch</th>
                      <th className="text-left px-3 py-3 font-semibold">Tanggal ED</th>
                      <th className="text-right px-3 py-3 font-semibold">Sisa Hari</th>
                      <th className="text-right px-3 py-3 font-semibold">Qty Batch</th>
                      <th className="text-right px-4 py-3 font-semibold">Nilai Risiko</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {batchRows.map((r) => (
                      <tr key={r.key}>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                          {r.med.name}
                          <span className="block text-xs font-normal text-slate-500">
                            {r.med.supplier || r.med.manufacturer || r.med.category}
                          </span>
                        </td>
                        <td className="px-3 py-3 font-mono text-xs">{r.batchNumber}</td>
                        <td className="px-3 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatDateID(r.expiryDate)}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                            r.status === 'EXPIRED'
                              ? 'text-rose-600 dark:text-rose-400'
                              : r.status === 'CRITICAL_30' || r.status === 'WARNING_90'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {r.days !== null ? (r.days <= 0 ? `Lewat ${Math.abs(r.days)}h` : `${r.days} hari`) : '-'}
                          <span className="block text-[11px] font-normal">
                            {getExpiryLabel(r.status)}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                          {formatNumber(r.quantity)} {r.med.unit}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums font-semibold">
                          {formatIDR(r.quantity * (r.med.buyPrice || 0))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* RESTOCK TAB */}
      {tab === 'restock' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Obat dengan stok di bawah atau sama dengan batas minimum
            </p>
            <button
              type="button"
              onClick={onNavigateSuppliers}
              className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
            >
              Buat Surat Pesanan (PO)
            </button>
          </div>
          {lowStockRows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Seluruh stok obat berada dalam kondisi aman.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Nama Obat</th>
                    <th className="text-left px-3 py-3 font-semibold">PBF Utama</th>
                    <th className="text-right px-3 py-3 font-semibold">Stok Saat Ini</th>
                    <th className="text-right px-3 py-3 font-semibold">Batas Min</th>
                    <th className="text-right px-4 py-3 font-semibold">Rekomendasi Order</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lowStockRows.map((m) => {
                    const rec = Math.max(1, (m.minStock || 5) * 2 - m.stock);
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                          {m.name}
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600 dark:text-slate-400">
                          {m.supplier || m.pbfDiscountSupplier || '-'}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono text-xs font-bold tabular-nums ${
                            m.stock <= 0 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {formatNumber(m.stock)} {m.unit}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                          {formatNumber(m.minStock)} {m.unit}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatNumber(rec)} {m.unit} &middot; {formatIDR(rec * (m.buyPrice || 0))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* STOK OPNAME TAB */}
      {tab === 'opname' && (
        <div className="space-y-3">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={opnameQuery}
              onChange={(e) => setOpnameQuery(e.target.value)}
              placeholder="Cari nama obat, rak, atau barcode..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm"
            />
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Nama Obat &amp; Rak</th>
                    <th className="text-right px-3 py-3 font-semibold">Stok Sistem</th>
                    <th className="text-right px-3 py-3 font-semibold">Stok Fisik</th>
                    <th className="text-right px-3 py-3 font-semibold">Selisih</th>
                    <th className="text-right px-4 py-3 font-semibold">Simpan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {opnameList.map((m) => {
                    const draft = opnameDraft[m.id];
                    const hasDraft = draft !== undefined && draft !== '';
                    const phys = hasDraft ? Math.max(0, Number(draft) || 0) : m.stock;
                    const diff = Number((phys - m.stock).toFixed(4));
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 text-xs">
                            {m.name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {m.location ? `Rak ${m.location} · ` : ''}
                            {m.unit}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                          {formatNumber(m.stock)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={draft ?? ''}
                            placeholder={String(m.stock)}
                            onChange={(e) =>
                              setOpnameDraft((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                            className="w-20 text-right font-mono text-xs tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                          />
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums ${
                            diff === 0
                              ? 'text-slate-400'
                              : diff > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {hasDraft ? (diff > 0 ? `+${diff}` : String(diff)) : '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={!hasDraft || savingId === m.id}
                            onClick={async () => {
                              setSavingId(m.id);
                              try {
                                await onSaveOpname(m, phys, 'Penyesuaian stok opname');
                                setOpnameDraft((prev) => {
                                  const copy = { ...prev };
                                  delete copy[m.id];
                                  return copy;
                                });
                              } finally {
                                setSavingId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            <span>Sesuaikan</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
