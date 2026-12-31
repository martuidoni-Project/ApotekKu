import React, { useRef, useState } from 'react';
import {
  Camera,
  Upload,
  Trash2,
  ScanLine,
  CheckCircle2,
  FileText,
  Box,
  ArrowRight,
  RotateCcw,
  Check,
  Loader2,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { formatDateID, formatIDR, formatNumber, makeId, todayISO } from '../lib/pricing';
import type {
  InvoiceItem,
  InvoicePaymentStatus,
  InvoiceRecord,
  Medicine,
  PackagingScanResult,
} from '../types/apotek';

interface PageImage {
  id: string;
  previewUrl: string;
  mimeType: string;
  base64: string;
  name: string;
}

async function compressFileToBase64(file: File): Promise<PageImage> {
  if (file.type === 'application/pdf') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        resolve({
          id: makeId('pg'),
          previewUrl: '',
          mimeType: 'application/pdf',
          base64: res.split(',')[1] || '',
          name: file.name,
        });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  const bitmap = await createImageBitmap(file);
  const maxDim = 1600;
  let { width, height } = bitmap;
  if (width > maxDim || height > maxDim) {
    const scale = maxDim / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
  return {
    id: makeId('pg'),
    previewUrl: dataUrl,
    mimeType: 'image/jpeg',
    base64: dataUrl.split(',')[1] || '',
    name: file.name,
  };
}

export const AIScanView: React.FC<{
  medicines: Medicine[];
  invoices: InvoiceRecord[];
  hasMoreInvoices: boolean;
  onLoadMoreInvoices: () => Promise<void>;
  onCommitInvoice: (
    invoice: Omit<InvoiceRecord, 'id' | 'createdAt' | 'updatedAt'>,
    items: InvoiceItem[]
  ) => Promise<void>;
  onToggleInvoiceStatus: (inv: InvoiceRecord, nextStatus: InvoicePaymentStatus) => Promise<void>;
  onDeleteInvoice: (inv: InvoiceRecord) => Promise<void>;
  onUsePackagingScan: (scan: PackagingScanResult) => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({
  medicines,
  invoices,
  hasMoreInvoices,
  onLoadMoreInvoices,
  onCommitInvoice,
  onToggleInvoiceStatus,
  onDeleteInvoice,
  onUsePackagingScan,
  onNotify,
}) => {
  const [tab, setTab] = useState<'invoice' | 'packaging' | 'archive'>('invoice');

  // Invoice scan state (2-step)
  const [pages, setPages] = useState<PageImage[]>([]);
  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [invHeader, setInvHeader] = useState({
    invoiceNumber: '',
    supplierName: '',
    invoiceDate: todayISO(),
    dueDate: '',
    paymentTerms: '30 Hari',
    paymentStatus: 'UNPAID' as InvoicePaymentStatus,
    hasPpn11: true,
    subtotal: 0,
    totalDiscount: 0,
    ppnAmount: 0,
    grandTotal: 0,
    notes: '',
  });
  const [invItems, setInvItems] = useState<InvoiceItem[]>([]);
  const [committing, setCommitting] = useState(false);

  // Packaging scan state
  const [pkgImage, setPkgImage] = useState<PageImage | null>(null);
  const [pkgResult, setPkgResult] = useState<PackagingScanResult | null>(null);
  const [pkgScanning, setPkgScanning] = useState(false);

  // Archive detail modal
  const [selectedArchive, setSelectedArchive] = useState<InvoiceRecord | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // Webcam modal
  const [webcamMode, setWebcamMode] = useState<'invoice' | 'packaging' | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pkgInputRef = useRef<HTMLInputElement | null>(null);

  const startWebcam = async (mode: 'invoice' | 'packaging') => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setWebcamMode(mode);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      onNotify('error', 'Kamera tidak dapat diakses. Pastikan izin kamera diizinkan oleh browser.');
    }
  };

  const stopWebcam = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setWebcamMode(null);
  };

  const captureFromWebcam = () => {
    if (!videoRef.current || !webcamMode) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    const img: PageImage = {
      id: makeId('cam'),
      previewUrl: dataUrl,
      mimeType: 'image/jpeg',
      base64: dataUrl.split(',')[1] || '',
      name: `kamera_${Date.now()}.jpg`,
    };
    if (webcamMode === 'invoice') {
      setPages((prev) => [...prev, img].slice(0, 6));
    } else {
      setPkgImage(img);
      setPkgResult(null);
    }
    stopWebcam();
  };

  const handleInvoiceFiles = async (files: FileList | null) => {
    if (!files) return;
    const list = Array.from(files).slice(0, Math.max(0, 6 - pages.length));
    if (list.length === 0) {
      onNotify('info', 'Maksimal 6 halaman faktur per proses scan.');
      return;
    }
    try {
      const processed = await Promise.all(list.map(compressFileToBase64));
      setPages((prev) => [...prev, ...processed].slice(0, 6));
    } catch {
      onNotify('error', 'Gagal memproses file gambar. Pastikan format JPG, PNG, WebP, atau PDF.');
    }
  };

  const handlePackagingFile = async (files: FileList | null) => {
    if (!files || !files[0]) return;
    try {
      const processed = await compressFileToBase64(files[0]);
      setPkgImage(processed);
      setPkgResult(null);
    } catch {
      onNotify('error', 'Gagal membaca foto kemasan.');
    }
  };

  const runInvoiceScan = async () => {
    if (pages.length === 0) return;
    setScanning(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sesi Google tidak ditemukan. Silakan login ulang.');

      const catalogHints = medicines.slice(0, 200).map((m) => ({
        id: m.id,
        name: m.name,
        unit: m.unit,
        retailUnitName: m.retailUnitName,
        unitsPerPack: m.unitsPerPack,
        manufacturer: m.manufacturer,
      }));

      const resp = await fetch('/api/gemini/scan-invoice', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          images: pages.map((p) => ({ mimeType: p.mimeType, data: p.base64 })),
          catalogHints,
        }),
      });
      const json = (await resp.json()) as { ok?: boolean; data?: Record<string, unknown>; error?: string };
      if (!resp.ok || !json.data) {
        throw new Error(json.error || 'Gagal mengekstrak faktur dengan AI.');
      }

      const d = json.data;
      const rawItems = Array.isArray(d.items) ? d.items : [];
      const mappedItems: InvoiceItem[] = rawItems.map((it) => {
        const r = it as Record<string, unknown>;
        const buyPrice = Number(r.buyPrice) || 0;
        const qty = Number(r.quantity) || 0;
        const disc = Number(r.discountPercent) || 0;
        const sub = Number(r.subtotal) || qty * buyPrice * (1 - disc / 100);
        const matchedId = String(r.matchedMedicineId || '');
        const validMatch = medicines.some((m) => m.id === matchedId) ? matchedId : '';
        return {
          id: makeId('it'),
          rawName: String(r.rawName || r.name || ''),
          name: String(r.name || r.rawName || ''),
          manufacturer: r.manufacturer ? String(r.manufacturer) : '',
          category: r.category ? String(r.category) : 'Obat Bebas',
          batchNumber: String(r.batchNumber || ''),
          expiryDate: String(r.expiryDate || ''),
          quantity: qty,
          unit: String(r.unit || 'Box'),
          buyPrice,
          discountPercent: disc,
          taxIncluded: Boolean(r.taxIncluded ?? d.ppnIncludedInLinePrice ?? false),
          subtotal: Math.round(sub),
          unitsPerPack: Math.max(1, Number(r.unitsPerPack) || 1),
          retailUnitName: String(r.retailUnitName || 'Strip'),
          matchedMedicineId: validMatch,
          matchConfidence: validMatch ? String(r.matchConfidence || 'medium') : 'none',
          createAsNew: !validMatch,
          selected: true,
        };
      });

      setInvHeader({
        invoiceNumber: String(d.invoiceNumber || `INV-${Date.now().toString().slice(-6)}`),
        supplierName: String(d.supplierName || 'PBF'),
        invoiceDate: String(d.invoiceDate || todayISO()),
        dueDate: String(d.dueDate || ''),
        paymentTerms: String(d.paymentTerms || '30 Hari'),
        paymentStatus: 'UNPAID',
        hasPpn11: Boolean(d.hasPpn11 ?? true),
        subtotal: Number(d.subtotal) || mappedItems.reduce((s, x) => s + x.subtotal, 0),
        totalDiscount: Number(d.totalDiscount) || 0,
        ppnAmount: Number(d.ppnAmount) || 0,
        grandTotal: Number(d.grandTotal) || mappedItems.reduce((s, x) => s + x.subtotal, 0),
        notes: String(d.notes || ''),
      });
      setInvItems(mappedItems);
      setStep(2);
      onNotify('success', `Berhasil mengekstrak ${mappedItems.length} item faktur. Silakan periksa sebelum simpan.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membaca faktur.');
    } finally {
      setScanning(false);
    }
  };

  const runPackagingScan = async () => {
    if (!pkgImage) return;
    setPkgScanning(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sesi Google tidak ditemukan.');
      const resp = await fetch('/api/gemini/scan-packaging', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          image: { mimeType: pkgImage.mimeType, data: pkgImage.base64 },
        }),
      });
      const json = (await resp.json()) as { ok?: boolean; data?: PackagingScanResult; error?: string };
      if (!resp.ok || !json.data) throw new Error(json.error || 'Gagal membaca kemasan.');
      setPkgResult(json.data);
      onNotify('success', 'Kemasan berhasil diidentifikasi AI.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memproses foto kemasan.');
    } finally {
      setPkgScanning(false);
    }
  };

  const updateItem = (id: string, patch: Partial<InvoiceItem>) => {
    setInvItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        const next = { ...it, ...patch };
        next.subtotal = Math.round(next.quantity * next.buyPrice * (1 - next.discountPercent / 100));
        return next;
      })
    );
  };

  const handleCommit = async () => {
    const selected = invItems.filter((i) => i.selected !== false);
    if (selected.length === 0) {
      onNotify('error', 'Pilih minimal 1 item untuk disimpan ke gudang.');
      return;
    }
    setCommitting(true);
    try {
      const computedSubtotal = selected.reduce((s, x) => s + x.subtotal, 0);
      const computedPpn =
        invHeader.hasPpn11 && invHeader.ppnAmount === 0
          ? Math.round(computedSubtotal * 0.11)
          : invHeader.ppnAmount;
      const computedTotal =
        invHeader.grandTotal > 0 ? invHeader.grandTotal : computedSubtotal + computedPpn;

      await onCommitInvoice(
        {
          invoiceNumber: invHeader.invoiceNumber.trim() || `INV-${Date.now().toString().slice(-6)}`,
          supplierName: invHeader.supplierName.trim() || 'PBF',
          invoiceDate: invHeader.invoiceDate || todayISO(),
          dueDate: invHeader.dueDate || undefined,
          paymentTerms: invHeader.paymentTerms,
          paymentStatus: invHeader.paymentStatus,
          paidAt: invHeader.paymentStatus === 'PAID' ? new Date().toISOString() : null,
          hasPpn11: invHeader.hasPpn11,
          subtotal: computedSubtotal,
          totalDiscount: invHeader.totalDiscount,
          ppnAmount: computedPpn,
          grandTotal: computedTotal,
          notes: invHeader.notes,
          pageCount: pages.length,
          items: selected,
          createdBy: auth.currentUser?.displayName || auth.currentUser?.email || 'Admin',
        },
        selected
      );
      setPages([]);
      setInvItems([]);
      setStep(1);
      setTab('archive');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Segmented Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            Ekstraksi Dokumen Berbasis AI
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Scan Faktur &amp; Kemasan
          </h2>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs w-fit">
          {(
            [
              ['invoice', 'Scan Faktur'],
              ['packaging', 'Scan Kemasan'],
              ['archive', `Arsip Faktur (${invoices.length})`],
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

      {/* INVOICE SCAN TAB */}
      {tab === 'invoice' && (
        <>
          {/* 2-Step Progress Indicator */}
          <div className="flex items-center gap-3 text-xs font-medium">
            <span
              className={
                step === 1
                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }
            >
              1. Unggah / Foto Faktur (Multi-Halaman)
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
            <span
              className={
                step === 2
                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }
            >
              2. Konfirmasi &amp; Cocokkan Katalog
            </span>
          </div>

          {step === 1 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void handleInvoiceFiles(e.dataTransfer.files);
                }}
                className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
                  dragging
                    ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/30'
                    : 'border-slate-300 dark:border-slate-700 hover:border-emerald-500'
                }`}
              >
                <FileText className="w-9 h-9 mx-auto text-emerald-700 dark:text-emerald-400" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Tarik &amp; lepas foto faktur PBF di sini
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Mendukung JPG, PNG, WebP, atau PDF hingga 6 halaman sekaligus. AI otomatis mendeteksi PPN 11%, diskon bertingkat, batch, ED, dan isi eceran.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Pilih File / Gambar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void startWebcam('invoice')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Foto lewat Webcam</span>
                  </button>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void handleInvoiceFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>

              {pages.length > 0 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                    {pages.map((p, idx) => (
                      <div
                        key={p.id}
                        className="relative rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-slate-800"
                      >
                        {p.previewUrl ? (
                          <img
                            src={p.previewUrl}
                            alt={`Halaman faktur ${idx + 1}`}
                            className="w-full h-28 object-cover"
                          />
                        ) : (
                          <div className="w-full h-28 flex flex-col items-center justify-center text-slate-500 p-2 text-center">
                            <FileText className="w-7 h-7 mb-1" />
                            <span className="text-[10px] truncate w-full">{p.name}</span>
                          </div>
                        )}
                        <div className="px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 flex items-center justify-between">
                          <span>Hal. {idx + 1}</span>
                          <button
                            type="button"
                            onClick={() => setPages((prev) => prev.filter((x) => x.id !== p.id))}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            aria-label="Hapus halaman"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setPages([])}
                      className="text-xs font-medium text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      Hapus semua halaman
                    </button>
                    <button
                      type="button"
                      disabled={scanning}
                      onClick={() => void runInvoiceScan()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                    >
                      {scanning ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Membaca {pages.length} halaman dengan AI...</span>
                        </>
                      ) : (
                        <>
                          <ScanLine className="w-4 h-4" />
                          <span>Ekstrak Faktur ({pages.length} Hal.)</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              {/* Invoice Header Review */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Konfirmasi Data Faktur
                  </h3>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Kembali ke Upload</span>
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">No. Faktur</label>
                    <input
                      type="text"
                      value={invHeader.invoiceNumber}
                      onChange={(e) => setInvHeader({ ...invHeader, invoiceNumber: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">Supplier PBF</label>
                    <input
                      type="text"
                      value={invHeader.supplierName}
                      onChange={(e) => setInvHeader({ ...invHeader, supplierName: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">Tanggal Faktur</label>
                    <input
                      type="date"
                      value={invHeader.invoiceDate}
                      onChange={(e) => setInvHeader({ ...invHeader, invoiceDate: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">Jatuh Tempo</label>
                    <input
                      type="date"
                      value={invHeader.dueDate}
                      onChange={(e) => setInvHeader({ ...invHeader, dueDate: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">Status Bayar</label>
                    <select
                      value={invHeader.paymentStatus}
                      onChange={(e) =>
                        setInvHeader({
                          ...invHeader,
                          paymentStatus: e.target.value as InvoicePaymentStatus,
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                    >
                      <option value="UNPAID">Belum Lunas (Tempo)</option>
                      <option value="PAID">Lunas</option>
                      <option value="PARTIAL">Sebagian</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">Total Tagihan (Rp)</label>
                    <input
                      type="number"
                      value={invHeader.grandTotal}
                      onChange={(e) =>
                        setInvHeader({ ...invHeader, grandTotal: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums font-semibold"
                    />
                  </div>
                  <div className="flex items-end pb-2">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={invHeader.hasPpn11}
                        onChange={(e) => setInvHeader({ ...invHeader, hasPpn11: e.target.checked })}
                        className="rounded border-slate-300 text-emerald-700"
                      />
                      <span>Faktur mengandung PPN 11%</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Extracted Items Review */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-3 w-8 text-center">✓</th>
                        <th className="text-left px-3 py-3 font-semibold min-w-[210px]">Obat &amp; Pencocokan Katalog</th>
                        <th className="text-left px-2 py-3 font-semibold">Batch &amp; ED</th>
                        <th className="text-right px-2 py-3 font-semibold">Qty &amp; Isi Ecer</th>
                        <th className="text-right px-2 py-3 font-semibold">HNA / Disc%</th>
                        <th className="text-right px-3 py-3 font-semibold">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {invItems.map((it) => (
                        <tr key={it.id} className={it.selected === false ? 'opacity-50' : ''}>
                          <td className="px-3 py-2.5 text-center align-top">
                            <input
                              type="checkbox"
                              checked={it.selected !== false}
                              onChange={(e) => updateItem(it.id, { selected: e.target.checked })}
                              className="rounded border-slate-300 text-emerald-700 mt-1"
                            />
                          </td>
                          <td className="px-3 py-2.5 align-top space-y-1.5">
                            <input
                              type="text"
                              value={it.name}
                              onChange={(e) => updateItem(it.id, { name: e.target.value })}
                              className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-medium text-slate-900 dark:text-slate-100"
                            />
                            <select
                              value={it.matchedMedicineId || '__NEW__'}
                              onChange={(e) =>
                                updateItem(it.id, {
                                  matchedMedicineId: e.target.value === '__NEW__' ? '' : e.target.value,
                                  createAsNew: e.target.value === '__NEW__',
                                })
                              }
                              className="w-full rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[11px]"
                            >
                              <option value="__NEW__">+ Buat sebagai obat baru di gudang</option>
                              {medicines.map((m) => (
                                <option key={m.id} value={m.id}>
                                  Cocokkan: {m.name} (stok {m.stock} {m.unit})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2.5 align-top space-y-1.5">
                            <input
                              type="text"
                              value={it.batchNumber}
                              onChange={(e) => updateItem(it.id, { batchNumber: e.target.value })}
                              placeholder="No. Batch"
                              className="w-28 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono"
                            />
                            <input
                              type="date"
                              value={it.expiryDate}
                              onChange={(e) => updateItem(it.id, { expiryDate: e.target.value })}
                              className="w-28 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1 font-mono"
                            />
                          </td>
                          <td className="px-2 py-2.5 align-top text-right space-y-1.5">
                            <div className="flex justify-end gap-1">
                              <input
                                type="number"
                                min={0}
                                value={it.quantity}
                                onChange={(e) => updateItem(it.id, { quantity: Number(e.target.value) || 0 })}
                                className="w-16 text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1 font-mono tabular-nums"
                              />
                              <input
                                type="text"
                                value={it.unit}
                                onChange={(e) => updateItem(it.id, { unit: e.target.value })}
                                className="w-14 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1"
                              />
                            </div>
                            <div className="flex justify-end items-center gap-1 text-[11px] text-slate-500">
                              <span>isi</span>
                              <input
                                type="number"
                                min={1}
                                value={it.unitsPerPack}
                                onChange={(e) =>
                                  updateItem(it.id, { unitsPerPack: Math.max(1, Number(e.target.value) || 1) })
                                }
                                className="w-12 text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1 py-0.5 font-mono"
                              />
                              <span>{it.retailUnitName}</span>
                            </div>
                          </td>
                          <td className="px-2 py-2.5 align-top text-right space-y-1.5">
                            <input
                              type="number"
                              min={0}
                              value={it.buyPrice}
                              onChange={(e) => updateItem(it.id, { buyPrice: Number(e.target.value) || 0 })}
                              className="w-24 text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1 font-mono tabular-nums"
                            />
                            <div className="flex justify-end items-center gap-1">
                              <span className="text-[11px] text-slate-500">disc</span>
                              <input
                                type="number"
                                min={0}
                                max={99}
                                step="any"
                                value={it.discountPercent}
                                onChange={(e) =>
                                  updateItem(it.id, { discountPercent: Number(e.target.value) || 0 })
                                }
                                className="w-14 text-right rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1 py-0.5 font-mono"
                              />
                              <span className="text-[11px] text-slate-500">%</span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {formatIDR(it.subtotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    {invItems.filter((i) => i.selected !== false).length} dari {invItems.length} item dipilih &middot; Total baris{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatIDR(
                        invItems.filter((i) => i.selected !== false).reduce((s, x) => s + x.subtotal, 0)
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={committing}
                    onClick={() => void handleCommit()}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{committing ? 'Menyimpan ke Gudang...' : 'Konfirmasi & Simpan ke Gudang'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* PACKAGING SCAN TAB */}
      {tab === 'packaging' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="text-center rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-6">
              {pkgImage?.previewUrl ? (
                <img
                  src={pkgImage.previewUrl}
                  alt="Preview kemasan obat"
                  className="mx-auto max-h-64 rounded-lg object-contain"
                />
              ) : (
                <>
                  <Box className="w-10 h-10 mx-auto text-emerald-700 dark:text-emerald-400" />
                  <h3 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Foto Kemasan Obat
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    AI akan membaca nama dagang, zat aktif, pabrik, golongan obat, NIE BPOM, batch, ED, HET, dan isi eceran.
                  </p>
                </>
              )}
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => pkgInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Unggah Foto</span>
                </button>
                <button
                  type="button"
                  onClick={() => void startWebcam('packaging')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Gunakan Webcam</span>
                </button>
              </div>
              <input
                ref={pkgInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void handlePackagingFile(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            {pkgImage && (
              <button
                type="button"
                disabled={pkgScanning}
                onClick={() => void runPackagingScan()}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
              >
                {pkgScanning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Menganalisis kemasan...</span>
                  </>
                ) : (
                  <>
                    <ScanLine className="w-4 h-4" />
                    <span>Identifikasi Kemasan dengan AI</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Hasil Identifikasi
            </h3>
            {!pkgResult ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                Unggah atau ambil foto kemasan di sebelah kiri untuk mengisi formulir obat secara otomatis.
              </p>
            ) : (
              <div className="mt-4 space-y-3 text-sm">
                <dl className="divide-y divide-slate-100 dark:divide-slate-800">
                  {[
                    ['Nama Obat', pkgResult.name],
                    ['Zat Aktif', pkgResult.genericName || '-'],
                    ['Kategori', pkgResult.category],
                    ['Pabrik', pkgResult.manufacturer || '-'],
                    ['Kemasan & Isi', `${pkgResult.unit} · isi ${pkgResult.unitsPerPack} ${pkgResult.retailUnitName}`],
                    ['No. Batch / ED', `${pkgResult.batchNumber || '-'} / ${pkgResult.expiryDate || '-'}`],
                    ['NIE BPOM', pkgResult.registrationNumber || '-'],
                    ['Barcode', pkgResult.barcode || '-'],
                    ['HET', pkgResult.hetPrice > 0 ? formatIDR(pkgResult.hetPrice) : '-'],
                  ].map(([k, v]) => (
                    <div key={k} className="py-2 flex justify-between gap-4 text-xs">
                      <dt className="text-slate-500 dark:text-slate-400">{k}</dt>
                      <dd className="font-medium text-slate-900 dark:text-slate-100 text-right font-mono">
                        {v}
                      </dd>
                    </div>
                  ))}
                </dl>
                <button
                  type="button"
                  onClick={() => onUsePackagingScan(pkgResult)}
                  className="mt-4 w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Buka di Form Tambah Obat</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* INVOICE ARCHIVE TAB */}
      {tab === 'archive' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {invoices.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Belum ada arsip faktur. Scan faktur pertama untuk mulai mengarsipkan pembelian PBF.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="text-left px-4 py-3 font-semibold">No. Faktur &amp; PBF</th>
                      <th className="text-left px-3 py-3 font-semibold">Tanggal</th>
                      <th className="text-left px-3 py-3 font-semibold">Jatuh Tempo</th>
                      <th className="text-right px-3 py-3 font-semibold">Total</th>
                      <th className="text-center px-3 py-3 font-semibold">Status Bayar</th>
                      <th className="text-right px-4 py-3 font-semibold">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {invoices.map((inv) => {
                      const overdue =
                        inv.paymentStatus !== 'PAID' &&
                        inv.dueDate &&
                        inv.dueDate < todayISO();
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {inv.supplierName}
                            </p>
                            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                              {inv.invoiceNumber} &middot; {inv.items.length} item
                            </p>
                          </td>
                          <td className="px-3 py-3 text-xs font-mono tabular-nums whitespace-nowrap">
                            {formatDateID(inv.invoiceDate)}
                          </td>
                          <td
                            className={`px-3 py-3 text-xs font-mono tabular-nums whitespace-nowrap ${
                              overdue ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''
                            }`}
                          >
                            {inv.dueDate ? formatDateID(inv.dueDate) : '-'}
                            {overdue ? ' · Lewat' : ''}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-xs whitespace-nowrap">
                            {formatIDR(inv.grandTotal)}
                          </td>
                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                void onToggleInvoiceStatus(
                                  inv,
                                  inv.paymentStatus === 'PAID' ? 'UNPAID' : 'PAID'
                                )
                              }
                              className={`text-xs font-semibold hover:underline cursor-pointer ${
                                inv.paymentStatus === 'PAID'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {inv.paymentStatus === 'PAID' ? 'Lunas' : 'Tandai Lunas'}
                            </button>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              onClick={() => setSelectedArchive(inv)}
                              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                            >
                              Detail
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteInvoice(inv)}
                              className="text-xs font-medium text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              Hapus
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {hasMoreInvoices && (
                <div className="p-3 border-t border-slate-100 dark:border-slate-800 text-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={async () => {
                      setLoadingMore(true);
                      try {
                        await onLoadMoreInvoices();
                      } finally {
                        setLoadingMore(false);
                      }
                    }}
                    className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    {loadingMore ? 'Memuat...' : 'Muat Arsip Faktur Berikutnya'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Archive detail modal */}
      {selectedArchive && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-h-[85vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-slate-900 dark:text-slate-100">
                  {selectedArchive.supplierName}
                </h3>
                <p className="text-xs font-mono text-slate-500">
                  {selectedArchive.invoiceNumber} &middot; {formatDateID(selectedArchive.invoiceDate)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedArchive(null)}
                className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1">
              <table className="w-full text-xs">
                <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="text-left py-2">Barang</th>
                    <th className="text-left py-2">Batch / ED</th>
                    <th className="text-right py-2">Qty</th>
                    <th className="text-right py-2">HNA</th>
                    <th className="text-right py-2">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedArchive.items.map((it) => (
                    <tr key={it.id}>
                      <td className="py-2 font-medium text-slate-900 dark:text-slate-100">{it.name}</td>
                      <td className="py-2 font-mono text-slate-500">
                        {it.batchNumber || '-'} / {it.expiryDate || '-'}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">
                        {formatNumber(it.quantity)} {it.unit}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">
                        {formatIDR(it.buyPrice)}
                        {it.discountPercent > 0 ? ` (-${it.discountPercent}%)` : ''}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums font-semibold">
                        {formatIDR(it.subtotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-right space-y-1 text-xs font-mono tabular-nums">
                <p>Subtotal: {formatIDR(selectedArchive.subtotal)}</p>
                {selectedArchive.ppnAmount > 0 && <p>PPN 11%: {formatIDR(selectedArchive.ppnAmount)}</p>}
                <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                  Total: {formatIDR(selectedArchive.grandTotal)}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Webcam modal */}
      {webcamMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
          <div className="w-full max-w-2xl bg-slate-900 rounded-xl overflow-hidden border border-slate-700">
            <div className="px-4 py-3 flex items-center justify-between text-white border-b border-slate-800">
              <span className="text-sm font-semibold">
                Ambil Foto {webcamMode === 'invoice' ? 'Faktur PBF' : 'Kemasan Obat'}
              </span>
              <button type="button" onClick={stopWebcam} className="p-1 hover:text-rose-400 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <video ref={videoRef} playsInline muted className="w-full max-h-[65vh] object-contain bg-black" />
            <div className="p-4 flex justify-center gap-3">
              <button
                type="button"
                onClick={stopWebcam}
                className="px-4 py-2 rounded-lg border border-slate-600 text-slate-200 text-sm cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={captureFromWebcam}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Ambil Gambar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
