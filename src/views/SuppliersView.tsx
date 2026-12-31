import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Printer, FileDown, Building2, Scale, ClipboardList } from 'lucide-react';
import { formatDateID, formatIDR, formatNumber, makeId, todayISO } from '../lib/pricing';
import { exportPurchaseOrderPDF } from '../lib/exporters';
import type { InvoiceRecord, Medicine, PurchaseOrder, PurchaseOrderItem } from '../types/apotek';

function loadPOs(warehouseId: string): PurchaseOrder[] {
  try {
    const raw = localStorage.getItem(`apotekku_pos_${warehouseId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistPOs(warehouseId: string, list: PurchaseOrder[]): void {
  try {
    localStorage.setItem(`apotekku_pos_${warehouseId}`, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export const SuppliersView: React.FC<{
  warehouseId: string;
  warehouseName: string;
  medicines: Medicine[];
  invoices: InvoiceRecord[];
  pharmacistName: string;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ warehouseId, warehouseName, medicines, invoices, pharmacistName, onNotify }) => {
  const [tab, setTab] = useState<'pbf' | 'compare' | 'po'>('pbf');
  const [poList, setPoList] = useState<PurchaseOrder[]>(() => loadPOs(warehouseId));
  const [creatingPo, setCreatingPo] = useState(false);

  // PO Draft state
  const [poNumber, setPoNumber] = useState(`SP-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`);
  const [supplierName, setSupplierName] = useState('');
  const [supplierAddress, setSupplierAddress] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [orderType, setOrderType] = useState<PurchaseOrder['orderType']>('REGULER');
  const [apjName, setApjName] = useState(pharmacistName);
  const [sipaNumber, setSipaNumber] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poItems, setPoItems] = useState<PurchaseOrderItem[]>([]);
  const [pickMedId, setPickMedId] = useState('');
  const [compareQuery, setCompareQuery] = useState('');

  // Rekap per PBF from invoices
  const pbfSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        invoiceCount: number;
        totalSpend: number;
        unpaidTotal: number;
        unpaidCount: number;
        lastDate: string;
        nextDue: string;
      }
    >();
    for (const inv of invoices) {
      const name = (inv.supplierName || 'PBF Umum').trim();
      const prev = map.get(name) || {
        name,
        invoiceCount: 0,
        totalSpend: 0,
        unpaidTotal: 0,
        unpaidCount: 0,
        lastDate: '',
        nextDue: '',
      };
      prev.invoiceCount += 1;
      prev.totalSpend += Number(inv.grandTotal) || 0;
      if (inv.paymentStatus !== 'PAID') {
        prev.unpaidTotal += Number(inv.grandTotal) || 0;
        prev.unpaidCount += 1;
        if (inv.dueDate && (!prev.nextDue || inv.dueDate < prev.nextDue)) {
          prev.nextDue = inv.dueDate;
        }
      }
      if (inv.invoiceDate && (!prev.lastDate || inv.invoiceDate > prev.lastDate)) {
        prev.lastDate = inv.invoiceDate;
      }
      map.set(name, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.totalSpend - a.totalSpend);
  }, [invoices]);

  // Price & discount comparison across invoices & medicine catalog
  const priceComparison = useMemo(() => {
    interface OfferRow {
      medicineName: string;
      supplier: string;
      hna: number;
      discountPercent: number;
      netPrice: number;
      unit: string;
      date: string;
      source: 'Faktur' | 'Katalog';
    }
    const grouped = new Map<string, OfferRow[]>();

    for (const inv of invoices) {
      for (const item of inv.items || []) {
        const key = (item.name || '').trim().toLowerCase();
        if (!key) continue;
        const arr = grouped.get(key) || [];
        const hna = Number(item.buyPrice) || 0;
        const disc = Number(item.discountPercent) || 0;
        arr.push({
          medicineName: item.name,
          supplier: inv.supplierName || 'PBF',
          hna,
          discountPercent: disc,
          netPrice: hna * (1 - disc / 100),
          unit: item.unit || 'Box',
          date: inv.invoiceDate || '',
          source: 'Faktur',
        });
        grouped.set(key, arr);
      }
    }

    for (const m of medicines) {
      const supp = m.pbfDiscountSupplier || m.supplier;
      if (!supp && !m.buyPrice) continue;
      const key = m.name.trim().toLowerCase();
      const arr = grouped.get(key) || [];
      const hna = Number(m.pbfHnaPerUnit || m.buyPrice) || 0;
      const disc = Number(m.pbfDiscountPercent || m.buyDiscountPercent) || 0;
      arr.push({
        medicineName: m.name,
        supplier: supp || 'Katalog',
        hna,
        discountPercent: disc,
        netPrice: hna * (1 - disc / 100),
        unit: m.unit,
        date: '',
        source: 'Katalog',
      });
      grouped.set(key, arr);
    }

    const q = compareQuery.trim().toLowerCase();
    return Array.from(grouped.entries())
      .map(([, offers]) => {
        const sorted = [...offers].sort((a, b) => a.netPrice - b.netPrice);
        return {
          name: sorted[0].medicineName,
          offers: sorted,
          best: sorted[0],
          highest: sorted[sorted.length - 1],
        };
      })
      .filter((row) => {
        if (!q) return true;
        return (
          row.name.toLowerCase().includes(q) ||
          row.offers.some((o) => o.supplier.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => b.offers.length - a.offers.length || a.name.localeCompare(b.name, 'id'))
      .slice(0, 80);
  }, [invoices, medicines, compareQuery]);

  const prefillLowStockToPO = () => {
    const lows = medicines.filter((m) => m.stock <= m.minStock);
    if (lows.length === 0) {
      onNotify('info', 'Tidak ada obat dengan stok menipis saat ini.');
      return;
    }
    setPoItems(
      lows.map((m) => ({
        id: makeId('poi'),
        medicineId: m.id,
        name: m.name,
        manufacturer: m.manufacturer,
        unit: m.unit,
        quantity: Math.max(1, (m.minStock || 5) * 2 - m.stock),
        estimatedPrice: m.buyPrice || 0,
        discountPercent: m.pbfDiscountPercent || m.buyDiscountPercent || 0,
      }))
    );
    setCreatingPo(true);
    setTab('po');
    onNotify('success', `${lows.length} obat stok menipis dimuat ke draf Surat Pesanan.`);
  };

  const addSelectedMedToPO = () => {
    const med = medicines.find((m) => m.id === pickMedId);
    if (!med) return;
    setPoItems((prev) => [
      ...prev,
      {
        id: makeId('poi'),
        medicineId: med.id,
        name: med.name,
        manufacturer: med.manufacturer,
        unit: med.unit,
        quantity: Math.max(1, med.minStock || 1),
        estimatedPrice: med.buyPrice || 0,
        discountPercent: med.pbfDiscountPercent || med.buyDiscountPercent || 0,
      },
    ]);
    setPickMedId('');
  };

  const savePO = () => {
    if (!supplierName.trim()) {
      onNotify('error', 'Nama PBF tujuan wajib diisi.');
      return;
    }
    if (poItems.length === 0) {
      onNotify('error', 'Tambahkan minimal 1 item obat ke Surat Pesanan.');
      return;
    }
    const newPo: PurchaseOrder = {
      id: makeId('po'),
      poNumber: poNumber.trim() || `SP-${Date.now().toString().slice(-5)}`,
      supplierName: supplierName.trim(),
      supplierAddress: supplierAddress.trim() || undefined,
      supplierPhone: supplierPhone.trim() || undefined,
      orderDate: todayISO(),
      status: 'DRAFT',
      orderType,
      pharmacistName: apjName.trim() || undefined,
      sipaNumber: sipaNumber.trim() || undefined,
      notes: poNotes.trim() || undefined,
      items: poItems,
      createdAt: Date.now(),
    };
    const next = [newPo, ...poList];
    setPoList(next);
    persistPOs(warehouseId, next);
    setCreatingPo(false);
    setPoItems([]);
    setPoNumber(`SP-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`);
    onNotify('success', `Surat Pesanan ${newPo.poNumber} tersimpan.`);
  };

  const updatePOStatus = (id: string, status: PurchaseOrder['status']) => {
    const next = poList.map((p) => (p.id === id ? { ...p, status } : p));
    setPoList(next);
    persistPOs(warehouseId, next);
  };

  const removePO = (id: string) => {
    const next = poList.filter((p) => p.id !== id);
    setPoList(next);
    persistPOs(warehouseId, next);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            Pengadaan &amp; Pedagang Besar Farmasi
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Supplier PBF &amp; Surat Pesanan
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
            {(
              [
                ['pbf', 'Rekap PBF', Building2],
                ['compare', 'Bandingkan Harga', Scale],
                ['po', `Surat Pesanan (${poList.length})`, ClipboardList],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  tab === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={prefillLowStockToPO}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Buat PO dari Stok Menipis</span>
          </button>
        </div>
      </div>

      {/* PBF SUMMARY TAB */}
      {tab === 'pbf' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {pbfSummary.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Belum ada rekap faktur PBF. Simpan faktur lewat menu Scan AI untuk melihat total belanja dan jatuh tempo tiap distributor.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Nama Supplier PBF</th>
                    <th className="text-center px-3 py-3 font-semibold">Faktur</th>
                    <th className="text-right px-3 py-3 font-semibold">Total Pembelian</th>
                    <th className="text-right px-3 py-3 font-semibold">Belum Lunas</th>
                    <th className="text-left px-3 py-3 font-semibold">Jatuh Tempo Terdekat</th>
                    <th className="text-right px-4 py-3 font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pbfSummary.map((p) => (
                    <tr key={p.name} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                        {p.name}
                      </td>
                      <td className="px-3 py-3 text-center font-mono tabular-nums text-xs">
                        {p.invoiceCount}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-xs">
                        {formatIDR(p.totalSpend)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-xs">
                        {p.unpaidTotal > 0 ? (
                          <span className="text-amber-700 dark:text-amber-400 font-semibold">
                            {formatIDR(p.unpaidTotal)} ({p.unpaidCount})
                          </span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400">Lunas</span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                        {p.nextDue ? formatDateID(p.nextDue) : '-'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSupplierName(p.name);
                            setCreatingPo(true);
                            setTab('po');
                          }}
                          className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          Buat PO
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PRICE & DISCOUNT COMPARISON TAB */}
      {tab === 'compare' && (
        <div className="space-y-4">
          <input
            type="text"
            value={compareQuery}
            onChange={(e) => setCompareQuery(e.target.value)}
            placeholder="Cari nama obat atau nama PBF untuk membandingkan harga beli..."
            className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm"
          />
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {priceComparison.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Data harga beli belum tersedia.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="text-left px-4 py-3 font-semibold">Nama Obat</th>
                      <th className="text-left px-3 py-3 font-semibold">PBF Termurah</th>
                      <th className="text-right px-3 py-3 font-semibold">HNA</th>
                      <th className="text-right px-3 py-3 font-semibold">Diskon</th>
                      <th className="text-right px-3 py-3 font-semibold">Net Beli</th>
                      <th className="text-left px-4 py-3 font-semibold">Perbandingan Lain</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {priceComparison.map((row) => (
                      <tr key={row.name}>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                          {row.name}
                        </td>
                        <td className="px-3 py-3 text-emerald-700 dark:text-emerald-400 font-medium">
                          {row.best.supplier}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">
                          {formatIDR(row.best.hna)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">
                          {row.best.discountPercent.toFixed(1)}%
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                          {formatIDR(row.best.netPrice)}
                        </td>
                        <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                          {row.offers.length > 1
                            ? row.offers
                                .slice(1, 3)
                                .map(
                                  (o) =>
                                    `${o.supplier}: ${formatIDR(o.netPrice)} (${o.discountPercent}%)`
                                )
                                .join(' · ')
                            : '1 sumber harga'}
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

      {/* PURCHASE ORDER TAB */}
      {tab === 'po' && (
        <div className="space-y-4">
          {!creatingPo ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Draf Surat Pesanan (PO) tersimpan lokal pada perangkat ini dan siap diekspor ke PDF resmi.
                </p>
                <button
                  type="button"
                  onClick={() => setCreatingPo(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-700 dark:border-emerald-500 text-emerald-700 dark:text-emerald-400 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>PO Kosong Baru</span>
                </button>
              </div>

              {poList.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Belum ada Surat Pesanan. Klik <strong>Buat PO dari Stok Menipis</strong> atau <strong>PO Kosong Baru</strong>.
                </div>
              ) : (
                <div className="grid gap-3">
                  {poList.map((po) => {
                    const est = po.items.reduce(
                      (s, i) => s + i.quantity * i.estimatedPrice * (1 - (i.discountPercent || 0) / 100),
                      0
                    );
                    return (
                      <div
                        key={po.id}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {po.poNumber}
                            </span>
                            <span>&middot;</span>
                            <span>{po.orderType}</span>
                            <span>&middot;</span>
                            <span>{formatDateID(po.orderDate)}</span>
                          </div>
                          <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                            {po.supplierName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            {po.items.length} item &middot; Estimasi {formatIDR(est)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={po.status}
                            onChange={(e) =>
                              updatePOStatus(po.id, e.target.value as PurchaseOrder['status'])
                            }
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium"
                          >
                            <option value="DRAFT">Draf</option>
                            <option value="SENT">Terkirim ke PBF</option>
                            <option value="RECEIVED">Sudah Diterima</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => exportPurchaseOrderPDF(po, warehouseName)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            <span>Cetak PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => removePO(po.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Hapus PO"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Formulir Surat Pesanan (PO)
                </h3>
                <button
                  type="button"
                  onClick={() => setCreatingPo(false)}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                >
                  Batal
                </button>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Nomor SP</label>
                  <input
                    type="text"
                    value={poNumber}
                    onChange={(e) => setPoNumber(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Jenis Surat Pesanan</label>
                  <select
                    value={orderType}
                    onChange={(e) => setOrderType(e.target.value as PurchaseOrder['orderType'])}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  >
                    <option value="REGULER">SP Reguler</option>
                    <option value="OOT">SP Obat-Obat Tertentu (OOT)</option>
                    <option value="PREKURSOR">SP Prekursor</option>
                    <option value="PSI_NARKO">SP Psikotropika / Narkotika</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">PBF Tujuan *</label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="Contoh: PT Enseval Putera Megatrading"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Alamat PBF</label>
                  <input
                    type="text"
                    value={supplierAddress}
                    onChange={(e) => setSupplierAddress(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Apoteker Penanggung Jawab</label>
                  <input
                    type="text"
                    value={apjName}
                    onChange={(e) => setApjName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Nomor SIPA</label>
                  <input
                    type="text"
                    value={sipaNumber}
                    onChange={(e) => setSipaNumber(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              {/* Add item row */}
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={pickMedId}
                  onChange={(e) => setPickMedId(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="">-- Pilih obat dari katalog untuk ditambahkan --</option>
                  {medicines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (stok {m.stock} {m.unit})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={addSelectedMedToPO}
                  className="px-4 py-2 rounded-lg border border-emerald-700 text-emerald-700 dark:text-emerald-400 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  + Tambah Item
                </button>
              </div>

              {poItems.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                      <tr>
                        <th className="text-left px-3 py-2">Nama Obat</th>
                        <th className="text-right px-2 py-2">Qty</th>
                        <th className="text-left px-2 py-2">Satuan</th>
                        <th className="text-right px-2 py-2">Est. HNA</th>
                        <th className="text-right px-3 py-2">Subtotal</th>
                        <th className="w-8" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {poItems.map((it) => (
                        <tr key={it.id}>
                          <td className="px-3 py-2 font-medium">{it.name}</td>
                          <td className="px-2 py-2 text-right">
                            <input
                              type="number"
                              min={1}
                              value={it.quantity}
                              onChange={(e) =>
                                setPoItems((prev) =>
                                  prev.map((x) =>
                                    x.id === it.id
                                      ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) }
                                      : x
                                  )
                                )
                              }
                              className="w-16 text-right font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1"
                            />
                          </td>
                          <td className="px-2 py-2">{it.unit}</td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums">
                            {formatIDR(it.estimatedPrice)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                            {formatIDR(
                              it.quantity * it.estimatedPrice * (1 - (it.discountPercent || 0) / 100)
                            )}
                          </td>
                          <td className="pr-2 text-right">
                            <button
                              type="button"
                              onClick={() => setPoItems((prev) => prev.filter((x) => x.id !== it.id))}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Catatan Tambahan</label>
                <input
                  type="text"
                  value={poNotes}
                  onChange={(e) => setPoNotes(e.target.value)}
                  placeholder="Contoh: Mohon kirim ED minimal 2 tahun"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  Total {formatNumber(poItems.length)} item &middot; Est.{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatIDR(
                      poItems.reduce(
                        (s, i) =>
                          s + i.quantity * i.estimatedPrice * (1 - (i.discountPercent || 0) / 100),
                        0
                      )
                    )}
                  </strong>
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!supplierName.trim() || poItems.length === 0) return;
                      exportPurchaseOrderPDF(
                        {
                          id: 'preview',
                          poNumber,
                          supplierName,
                          supplierAddress,
                          supplierPhone,
                          orderDate: todayISO(),
                          status: 'DRAFT',
                          orderType,
                          pharmacistName: apjName,
                          sipaNumber,
                          notes: poNotes,
                          items: poItems,
                          createdAt: Date.now(),
                        },
                        warehouseName
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Unduh PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={savePO}
                    className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    Simpan Surat Pesanan
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
