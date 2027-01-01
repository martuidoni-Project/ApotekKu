import React, { useMemo, useState } from 'react';
import { X, Plus, Trash2, Calculator } from 'lucide-react';
import {
  calculateMedicinePricing,
  formatIDR,
  makeId,
  MEDICINE_CATEGORIES,
  PACKAGING_UNITS,
  RETAIL_UNITS,
  sortBatchesFEFO,
} from '../lib/pricing';
import type { Medicine, MedicineBatch, PackagingScanResult } from '../types/apotek';

export interface MedicineFormModalProps {
  initial?: Medicine | null;
  prefillScan?: PackagingScanResult | null;
  onClose: () => void;
  onSave: (
    data: Omit<Medicine, 'id' | 'createdAt' | 'updatedAt' | '_stockKey'>,
    existingId?: string,
    existingStockKey?: 'stock' | 'stok'
  ) => Promise<void>;
}

export const MedicineFormModal: React.FC<MedicineFormModalProps> = ({
  initial,
  prefillScan,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(initial?.name || prefillScan?.name || '');
  const [genericName, setGenericName] = useState(initial?.genericName || prefillScan?.genericName || '');
  const [category, setCategory] = useState(
    initial?.category || prefillScan?.category || 'Obat Bebas'
  );
  const [manufacturer, setManufacturer] = useState(
    initial?.manufacturer || prefillScan?.manufacturer || ''
  );
  const [supplier, setSupplier] = useState(initial?.supplier || initial?.pbfDiscountSupplier || '');
  const [barcode, setBarcode] = useState(initial?.barcode || prefillScan?.barcode || '');
  const [registrationNumber, setRegistrationNumber] = useState(
    initial?.registrationNumber || prefillScan?.registrationNumber || ''
  );
  const [dosageForm, setDosageForm] = useState(initial?.dosageForm || prefillScan?.dosageForm || '');
  const [location, setLocation] = useState(initial?.location || '');
  const [notes, setNotes] = useState(initial?.notes || prefillScan?.notes || '');

  const [unit, setUnit] = useState(initial?.unit || prefillScan?.unit || 'Box');
  const [stock, setStock] = useState<string>(String(initial?.stock ?? 0));
  const [minStock, setMinStock] = useState<string>(String(initial?.minStock ?? 5));

  // Pricing & Retail
  const [buyPrice, setBuyPrice] = useState<string>(String(initial?.buyPrice ?? 0));
  const [buyDiscountPercent, setBuyDiscountPercent] = useState<string>(
    String(initial?.buyDiscountPercent ?? 0)
  );
  const [includeTax11, setIncludeTax11] = useState<boolean>(initial?.includeTax11 ?? true);
  const [marginPercent, setMarginPercent] = useState<string>(String(initial?.marginPercent ?? 10));
  const [hasCustomSellPrice, setHasCustomSellPrice] = useState<boolean>(
    initial?.hasCustomSellPrice ?? false
  );
  const [customSellPrice, setCustomSellPrice] = useState<string>(
    String(initial?.sellPrice || prefillScan?.hetPrice || 0)
  );

  const [unitsPerPack, setUnitsPerPack] = useState<string>(
    String(initial?.unitsPerPack ?? prefillScan?.unitsPerPack ?? 1)
  );
  const [retailUnitName, setRetailUnitName] = useState<string>(
    initial?.retailUnitName || prefillScan?.retailUnitName || 'Strip'
  );
  const [hasCustomRetailPrice, setHasCustomRetailPrice] = useState<boolean>(
    initial?.hasCustomRetailPrice ?? false
  );
  const [customRetailPrice, setCustomRetailPrice] = useState<string>(
    String(initial?.retailSellPrice ?? 0)
  );

  // PBF discount info
  const [pbfDiscountStatus, setPbfDiscountStatus] = useState<string>(
    initial?.pbfDiscountStatus || 'UNRECORDED'
  );
  const [pbfDiscountPercent, setPbfDiscountPercent] = useState<string>(
    String(initial?.pbfDiscountPercent ?? 0)
  );
  const [pbfHnaPerUnit, setPbfHnaPerUnit] = useState<string>(String(initial?.pbfHnaPerUnit ?? 0));
  const [pbfDiscountSupplier, setPbfDiscountSupplier] = useState<string>(
    initial?.pbfDiscountSupplier || ''
  );

  // Batches FEFO
  const [batches, setBatches] = useState<MedicineBatch[]>(() => {
    if (initial?.batches && initial.batches.length > 0) return sortBatchesFEFO(initial.batches);
    if (prefillScan?.batchNumber || prefillScan?.expiryDate) {
      return [
        {
          id: makeId('b'),
          batchNumber: prefillScan.batchNumber || 'AWAL',
          expiryDate: prefillScan.expiryDate || '',
          quantity: 0,
        },
      ];
    }
    return [];
  });

  const [newBatchNo, setNewBatchNo] = useState('');
  const [newBatchEd, setNewBatchEd] = useState('');
  const [newBatchQty, setNewBatchQty] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pricing = useMemo(
    () =>
      calculateMedicinePricing({
        buyPrice: Number(buyPrice) || 0,
        buyDiscountPercent: Number(buyDiscountPercent) || 0,
        includeTax11,
        marginPercent: Number(marginPercent) || 0,
        unitsPerPack: Math.max(1, Number(unitsPerPack) || 1),
        hasCustomSellPrice,
        sellPrice: Number(customSellPrice) || 0,
        hasCustomRetailPrice,
        retailSellPrice: Number(customRetailPrice) || 0,
      }),
    [
      buyPrice,
      buyDiscountPercent,
      includeTax11,
      marginPercent,
      unitsPerPack,
      hasCustomSellPrice,
      customSellPrice,
      hasCustomRetailPrice,
      customRetailPrice,
    ]
  );

  const addBatch = () => {
    const qty = Number(newBatchQty) || 0;
    if (!newBatchNo.trim() && !newBatchEd) return;
    const next = sortBatchesFEFO([
      ...batches,
      {
        id: makeId('b'),
        batchNumber: newBatchNo.trim() || 'TANPA-BATCH',
        expiryDate: newBatchEd,
        quantity: qty,
        buyPrice: Number(buyPrice) || 0,
        supplier: supplier || undefined,
      },
    ]);
    setBatches(next);
    const totalQty = next.reduce((acc, b) => acc + (Number(b.quantity) || 0), 0);
    setStock(String(totalQty));
    setNewBatchNo('');
    setNewBatchEd('');
    setNewBatchQty('');
  };

  const updateBatchQty = (id: string, qtyStr: string) => {
    const next = batches.map((b) =>
      b.id === id ? { ...b, quantity: Math.max(0, Number(qtyStr) || 0) } : b
    );
    setBatches(next);
    const total = next.reduce((acc, b) => acc + (Number(b.quantity) || 0), 0);
    setStock(String(total));
  };

  const removeBatch = (id: string) => {
    const next = batches.filter((b) => b.id !== id);
    setBatches(next);
    if (next.length > 0) {
      setStock(String(next.reduce((acc, b) => acc + (Number(b.quantity) || 0), 0)));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Nama obat wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      await onSave(
        {
          name: name.trim(),
          genericName: genericName.trim() || undefined,
          category,
          manufacturer: manufacturer.trim(),
          supplier: supplier.trim() || undefined,
          barcode: barcode.trim() || undefined,
          registrationNumber: registrationNumber.trim() || undefined,
          dosageForm: dosageForm.trim() || undefined,
          location: location.trim() || undefined,
          notes: notes.trim() || undefined,
          unit,
          stock: Math.max(0, Math.round(Number(stock) || 0)),
          minStock: Math.max(0, Math.round(Number(minStock) || 0)),
          buyPrice: Math.max(0, Math.round(Number(buyPrice) || 0)),
          buyDiscountPercent: Math.min(95, Math.max(0, Number(buyDiscountPercent) || 0)),
          includeTax11,
          marginPercent: Math.min(500, Math.max(0, Number(marginPercent) || 0)),
          sellPrice: Math.round(pricing.finalSellPrice),
          hasCustomSellPrice,
          unitsPerPack: Math.min(5000, Math.max(1, Math.floor(Number(unitsPerPack) || 1))),
          retailUnitName: retailUnitName.trim() || 'Strip',
          retailSellPrice: Math.round(pricing.finalRetailSellPrice),
          hasCustomRetailPrice,
          pbfDiscountStatus,
          pbfDiscountPercent: Math.min(95, Math.max(0, Number(pbfDiscountPercent) || 0)),
          pbfHnaPerUnit: Number(pbfHnaPerUnit) || pricing.effectiveCostPerPack,
          pbfDiscountSupplier: pbfDiscountSupplier.trim() || supplier.trim() || undefined,
          batches: sortBatchesFEFO(
            batches.map((b) => ({ ...b, quantity: Math.max(0, Math.round(Number(b.quantity) || 0)) }))
          ).slice(0, 10),
        },
        initial?.id,
        initial?._stockKey
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data obat.');
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600';
  const labelCls = 'block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl my-auto max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              {initial ? 'Edit Data Obat' : 'Tambah Obat Baru'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pengaturan harga jual, PPN 11%, isi eceran, dan batch FEFO
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="overflow-y-auto flex-1 px-6 py-5 space-y-6">
          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Identitas Obat */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-1.5">
              Identitas Produk
            </h3>
            <div className="grid sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className={labelCls}>Nama Obat *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Paracetamol 500 mg Tablet"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Zat Aktif / Generik</label>
                <input
                  type="text"
                  value={genericName}
                  onChange={(e) => setGenericName(e.target.value)}
                  placeholder="Contoh: Acetaminophen"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Kategori</label>
                <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                  {MEDICINE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Pabrik / Principal</label>
                <input
                  type="text"
                  value={manufacturer}
                  onChange={(e) => setManufacturer(e.target.value)}
                  placeholder="Contoh: Kalbe Farma"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Supplier PBF Utama</label>
                <input
                  type="text"
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  placeholder="Contoh: Enseval Putera Megatrading"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Barcode (EAN/UPC)</label>
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="Scan barcode USB di sini"
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Nomor Izin Edar (BPOM / NIE)</label>
                <input
                  type="text"
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value)}
                  placeholder="DBL..."
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Bentuk Sediaan</label>
                <input
                  type="text"
                  value={dosageForm}
                  onChange={(e) => setDosageForm(e.target.value)}
                  placeholder="Tablet, Sirup, Salep, dll."
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Lokasi Rak</label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Contoh: Rak A-2"
                  className={inputCls}
                />
              </div>
            </div>
          </section>

          {/* Harga & Kalkulator Margin */}
          <section className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Calculator className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>Harga Beli, PPN 11%, Margin &amp; Eceran</span>
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTax11}
                  onChange={(e) => setIncludeTax11(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>Tambahkan PPN 11% ke HNA</span>
              </label>
            </div>

            <div className="grid sm:grid-cols-4 gap-3">
              <div>
                <label className={labelCls}>HNA Beli / {unit}</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={buyPrice}
                  onChange={(e) => setBuyPrice(e.target.value)}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>Diskon Beli (%)</label>
                <input
                  type="number"
                  min={0}
                  max={99}
                  step="any"
                  value={buyDiscountPercent}
                  onChange={(e) => setBuyDiscountPercent(e.target.value)}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>Margin (%)</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={marginPercent}
                  onChange={(e) => setMarginPercent(e.target.value)}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>Satuan Kemasan</label>
                <select value={unit} onChange={(e) => setUnit(e.target.value)} className={inputCls}>
                  {PACKAGING_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg p-3.5 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Modal Bersih / {unit}</span>
                <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatIDR(pricing.effectiveCostPerPack)}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Modal / {retailUnitName}</span>
                <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatIDR(pricing.effectiveCostPerRetail)}
                </p>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Margin Aktual</span>
                <p className="mt-0.5 font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {pricing.grossMarginPackPercent.toFixed(1)}%
                </p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Harga Jual / {unit}
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasCustomSellPrice}
                      onChange={(e) => {
                        setHasCustomSellPrice(e.target.checked);
                        if (e.target.checked && Number(customSellPrice) <= 0) {
                          setCustomSellPrice(String(pricing.autoSellPrice));
                        }
                      }}
                      className="rounded border-slate-300 text-emerald-700"
                    />
                    Harga khusus
                  </label>
                </div>
                {hasCustomSellPrice ? (
                  <input
                    type="number"
                    min={0}
                    value={customSellPrice}
                    onChange={(e) => setCustomSellPrice(e.target.value)}
                    className={`${inputCls} font-mono tabular-nums font-semibold`}
                  />
                ) : (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 px-3 py-2 text-sm font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatIDR(pricing.autoSellPrice)} (Otomatis)
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Isi / {unit}</label>
                    <input
                      type="number"
                      min={1}
                      value={unitsPerPack}
                      onChange={(e) => setUnitsPerPack(e.target.value)}
                      className={`${inputCls} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Satuan Eceran</label>
                    <select
                      value={retailUnitName}
                      onChange={(e) => setRetailUnitName(e.target.value)}
                      className={inputCls}
                    >
                      {RETAIL_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Harga Ecer / {retailUnitName}
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasCustomRetailPrice}
                      onChange={(e) => {
                        setHasCustomRetailPrice(e.target.checked);
                        if (e.target.checked && Number(customRetailPrice) <= 0) {
                          setCustomRetailPrice(String(pricing.autoRetailSellPrice));
                        }
                      }}
                      className="rounded border-slate-300 text-emerald-700"
                    />
                    Harga khusus
                  </label>
                </div>
                {hasCustomRetailPrice ? (
                  <input
                    type="number"
                    min={0}
                    value={customRetailPrice}
                    onChange={(e) => setCustomRetailPrice(e.target.value)}
                    className={`${inputCls} font-mono tabular-nums font-semibold`}
                  />
                ) : (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 px-3 py-2 text-sm font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatIDR(pricing.autoRetailSellPrice)} (Otomatis)
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Diskon PBF */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-1.5">
              Info Diskon PBF (opsional)
            </h3>
            <div className="grid sm:grid-cols-4 gap-3">
              <div>
                <label className={labelCls}>Status Diskon</label>
                <select
                  value={pbfDiscountStatus}
                  onChange={(e) => setPbfDiscountStatus(e.target.value)}
                  className={inputCls}
                >
                  <option value="UNRECORDED">Belum Tercatat</option>
                  <option value="DISCOUNTED">Ada Diskon</option>
                  <option value="NO_DISCOUNT">Tanpa Diskon</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Diskon PBF (%)</label>
                <input
                  type="number"
                  min={0}
                  max={99}
                  step="any"
                  value={pbfDiscountPercent}
                  onChange={(e) => setPbfDiscountPercent(e.target.value)}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>HNA/Unit PBF</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={pbfHnaPerUnit}
                  onChange={(e) => setPbfHnaPerUnit(e.target.value)}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>PBF Pemberi Diskon</label>
                <input
                  type="text"
                  value={pbfDiscountSupplier}
                  onChange={(e) => setPbfDiscountSupplier(e.target.value)}
                  placeholder="Nama PBF"
                  className={inputCls}
                />
              </div>
            </div>
          </section>

          {/* Stok & Batch FEFO */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-1.5">
              Stok &amp; Batch FEFO (First Expired, First Out)
            </h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Total Stok ({unit})</label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  className={`${inputCls} font-mono tabular-nums font-semibold`}
                />
              </div>
              <div>
                <label className={labelCls}>Batas Stok Minimum ({unit})</label>
                <input
                  type="number"
                  min={0}
                  value={minStock}
                  onChange={(e) => setMinStock(e.target.value)}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
            </div>

            {batches.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">No. Batch</th>
                      <th className="text-left px-3 py-2 font-medium">Expired Date (ED)</th>
                      <th className="text-right px-3 py-2 font-medium">Qty ({unit})</th>
                      <th className="w-10 px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {batches.map((b) => (
                      <tr key={b.id}>
                        <td className="px-3 py-2 font-mono text-slate-900 dark:text-slate-100">
                          {b.batchNumber}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {b.expiryDate || '-'}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={b.quantity}
                            onChange={(e) => updateBatchQty(b.id, e.target.value)}
                            className="w-20 text-right font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                          />
                        </td>
                        <td className="px-2 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => removeBatch(b.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                            aria-label="Hapus batch"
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

            <div className="grid sm:grid-cols-4 gap-2 items-end bg-slate-50 dark:bg-slate-800/40 p-3 rounded-lg">
              <div>
                <label className={labelCls}>No. Batch Baru</label>
                <input
                  type="text"
                  value={newBatchNo}
                  onChange={(e) => setNewBatchNo(e.target.value)}
                  placeholder="B2501..."
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Tanggal ED</label>
                <input
                  type="date"
                  value={newBatchEd}
                  onChange={(e) => setNewBatchEd(e.target.value)}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>Jumlah ({unit})</label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={newBatchQty}
                  onChange={(e) => setNewBatchQty(e.target.value)}
                  placeholder="0"
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
              <button
                type="button"
                onClick={addBatch}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-700 dark:border-emerald-500 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 py-2 px-3 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Batch</span>
              </button>
            </div>
          </section>

          <div>
            <label className={labelCls}>Catatan</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan penyimpanan, aturan khusus, dll."
              className={inputCls}
            />
          </div>
        </form>

        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={(e) => void handleSubmit(e)}
            className="px-5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            {saving ? 'Menyimpan...' : initial ? 'Simpan Perubahan' : 'Simpan Obat'}
          </button>
        </div>
      </div>
    </div>
  );
};
