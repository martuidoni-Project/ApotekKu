import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Plus,
  Minus,
  Trash2,
  Printer,
  CheckCircle2,
  History,
  ShoppingCart,
  Wallet,
  X,
  Info,
  Copy,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  calculateMedicinePricing,
  formatDateID,
  formatIDR,
  formatNumber,
  getEarliestBatch,
  makeId,
  roundUpToStep,
  type CashierRoundingStep,
} from '../lib/pricing';
import { PrinterSettingsModal } from '../components/PrinterSettingsModal';
import { ReceiptPaper } from '../components/ReceiptPaper';
import {
  encodeReceiptEscPos,
  getConnectedPrinter,
  loadPrinterSettings,
  printRawEscPos,
  savePrinterSettings,
  type ConnectedPrinterInfo,
  type PrinterSettings,
} from '../lib/thermalPrinter';
import type { CartItem, Medicine, PosReceipt, ShiftSession } from '../types/apotek';

function loadReceipts(warehouseId: string): PosReceipt[] {
  try {
    const raw = localStorage.getItem(`apotekku_receipts_${warehouseId}`);
    return raw ? (JSON.parse(raw) as PosReceipt[]) : [];
  } catch {
    return [];
  }
}

function saveReceipts(warehouseId: string, list: PosReceipt[]): void {
  try {
    localStorage.setItem(`apotekku_receipts_${warehouseId}`, JSON.stringify(list.slice(0, 200)));
  } catch {
    // ignore storage errors
  }
}

function loadShift(warehouseId: string): ShiftSession | null {
  try {
    const raw = localStorage.getItem(`apotekku_shift_${warehouseId}`);
    return raw ? (JSON.parse(raw) as ShiftSession) : null;
  } catch {
    return null;
  }
}

function saveShift(warehouseId: string, shift: ShiftSession | null): void {
  try {
    if (!shift) localStorage.removeItem(`apotekku_shift_${warehouseId}`);
    else localStorage.setItem(`apotekku_shift_${warehouseId}`, JSON.stringify(shift));
  } catch {
    // ignore storage errors
  }
}

function loadRoundingStep(warehouseId: string): CashierRoundingStep {
  try {
    const raw = localStorage.getItem(`apotekku_rounding_${warehouseId}`);
    if (raw === '0' || raw === '100' || raw === '500' || raw === '1000') {
      return Number(raw) as CashierRoundingStep;
    }
    return 500;
  } catch {
    return 500;
  }
}

function saveRoundingStep(warehouseId: string, step: CashierRoundingStep): void {
  try {
    localStorage.setItem(`apotekku_rounding_${warehouseId}`, String(step));
  } catch {
    // ignore storage errors
  }
}

function getCashierPricing(med: Medicine, roundingStep: CashierRoundingStep) {
  const calc = calculateMedicinePricing({ ...med, roundingStep });
  const rawPackPrice = calc.finalSellPrice;
  const rawRetailPrice = calc.finalRetailSellPrice;

  const packPrice =
    roundingStep > 0 ? roundUpToStep(rawPackPrice, roundingStep) : Math.round(rawPackPrice);
  const retailPrice =
    roundingStep > 0 ? roundUpToStep(rawRetailPrice, roundingStep) : Math.round(rawRetailPrice);

  return {
    ...calc,
    rawPackPrice: Math.round(rawPackPrice),
    rawRetailPrice: Math.round(rawRetailPrice),
    packPrice,
    retailPrice,
  };
}

function toLocalDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayHeading(dateKey: string): string {
  const today = toLocalDateKey(Date.now());
  const yesterday = toLocalDateKey(Date.now() - 86_400_000);
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const formatted = dt.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  if (dateKey === today) return `Hari Ini — ${formatted}`;
  if (dateKey === yesterday) return `Kemarin — ${formatted}`;
  return formatted;
}

export const POSView: React.FC<{
  warehouseId: string;
  warehouseName: string;
  cashierName: string;
  medicines: Medicine[];
  retailSoldMap: Record<string, number>;
  onCheckout: (payload: {
    cart: CartItem[];
    paymentMethod: PosReceipt['paymentMethod'];
    customerName: string;
    discount: number;
    cashReceived: number;
    changeAmount: number;
    receiptNumber: string;
  }) => Promise<string[]>;
  onDeleteReceipts: (
    targets: PosReceipt[]
  ) => Promise<{ deletedCount: number; permissionDenied: boolean }>;
  onCancelOrder: (
    receipt: PosReceipt
  ) => Promise<{ restoredItems: number; restoredPacks: number }>;
  onSyncFromServer: () => Promise<number>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({
  warehouseId,
  warehouseName,
  cashierName,
  medicines,
  retailSoldMap,
  onCheckout,
  onDeleteReceipts,
  onCancelOrder,
  onSyncFromServer,
  onNotify,
}) => {
  const [tab, setTab] = useState<'cashier' | 'history' | 'shift'>('cashier');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'AVAILABLE' | 'EMPTY'>('ALL');
  const [historyDateFilter, setHistoryDateFilter] = useState<string>('ALL');
  const [deleteConfirm, setDeleteConfirm] = useState<{
    label: string;
    targets: PosReceipt[];
  } | null>(null);
  const [deletingHistory, setDeletingHistory] = useState(false);
  const [cancelConfirm, setCancelConfirm] = useState<PosReceipt | null>(null);
  const [cancelingOrder, setCancelingOrder] = useState(false);
  const [visibleCount, setVisibleCount] = useState(60);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerName, setCustomerName] = useState('Umum');
  const [paymentMethod, setPaymentMethod] = useState<PosReceipt['paymentMethod']>('TUNAI');
  const [discountInput, setDiscountInput] = useState('0');
  const [cashInput, setCashInput] = useState('');
  const [processing, setProcessing] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [receipts, setReceipts] = useState<PosReceipt[]>(() => loadReceipts(warehouseId));
  const [printReceipt, setPrintReceipt] = useState<PosReceipt | null>(null);
  const [shift, setShift] = useState<ShiftSession | null>(() => loadShift(warehouseId));
  const [openingCash, setOpeningCash] = useState('200000');

  const [printerSettings, setPrinterSettings] = useState<PrinterSettings>(() =>
    loadPrinterSettings(warehouseId)
  );
  const [connectedPrinter, setConnectedPrinter] = useState<ConnectedPrinterInfo | null>(() =>
    getConnectedPrinter()
  );
  const [printerModalOpen, setPrinterModalOpen] = useState(false);
  const [printingDirect, setPrintingDirect] = useState(false);
  const [roundingStep, setRoundingStep] = useState<CashierRoundingStep>(() =>
    loadRoundingStep(warehouseId)
  );
  const [inspectedMed, setInspectedMed] = useState<Medicine | null>(null);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const payHandlerRef = useRef<() => void>(() => {});

  useEffect(() => {
    setReceipts(loadReceipts(warehouseId));
    setShift(loadShift(warehouseId));
    setPrinterSettings(loadPrinterSettings(warehouseId));
    setRoundingStep(loadRoundingStep(warehouseId));
  }, [warehouseId]);

  // Keep scanner focus ready when switching back to cashier
  useEffect(() => {
    if (tab === 'cashier') {
      searchRef.current?.focus();
    }
  }, [tab]);

  // Global POS shortcuts: F2 focus search/barcode, F9 process payment
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        if (tab !== 'cashier') {
          setTab('cashier');
          setTimeout(() => {
            searchRef.current?.focus();
            searchRef.current?.select();
          }, 50);
        } else {
          searchRef.current?.focus();
          searchRef.current?.select();
        }
      } else if (e.key === 'F9' && tab === 'cashier') {
        e.preventDefault();
        payHandlerRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    medicines.forEach((m) => {
      if (m.category?.trim()) set.add(m.category.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [medicines]);

  const filteredMedicines = useMemo(() => {
    const q = search.trim().toLowerCase();
    return medicines.filter((m) => {
      if (categoryFilter !== 'ALL' && m.category !== categoryFilter) return false;
      if (stockFilter !== 'ALL') {
        const packSize = Math.max(1, Math.floor(Number(m.unitsPerPack) || 1));
        const canRetail = packSize > 1;
        const stockPacks = Math.max(0, Number(m.stock) || 0);
        const soldLoose = canRetail ? Math.max(0, Math.round(retailSoldMap[m.id] || 0)) : 0;
        const totalAvail = canRetail ? Math.max(0, stockPacks * packSize - soldLoose) : stockPacks;
        if (stockFilter === 'AVAILABLE' && totalAvail <= 0) return false;
        if (stockFilter === 'EMPTY' && totalAvail > 0) return false;
      }
      if (!q) return true;
      return [m.name, m.genericName, m.barcode, m.manufacturer, m.category, m.location]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [medicines, search, categoryFilter, stockFilter, retailSoldMap]);

  const cartUsedRetailMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of cart) {
      const units = Math.max(1, c.unitsPerPack || 1);
      const qtyInBase = c.isRetail ? c.quantity : c.quantity * units;
      map[c.medicineId] = (map[c.medicineId] || 0) + qtyInBase;
    }
    return map;
  }, [cart]);

  const getStockState = (med: Medicine) => {
    const packSize = Math.max(1, Math.floor(Number(med.unitsPerPack) || 1));
    const canRetail = packSize > 1;
    const retailLabel = med.retailUnitName || 'Tablet';
    const stockPacks = Math.max(0, Number(med.stock) || 0);
    const soldLoose = canRetail ? Math.max(0, Math.round(retailSoldMap[med.id] || 0)) : 0;
    const totalRetailStock = canRetail
      ? Math.max(0, stockPacks * packSize - soldLoose)
      : stockPacks;
    const fullPacksLeft = canRetail ? Math.floor(totalRetailStock / packSize) : stockPacks;
    const looseLeft = canRetail ? totalRetailStock % packSize : 0;
    const isOutOfStock = canRetail ? totalRetailStock <= 0 : stockPacks <= 0;
    return {
      packSize,
      canRetail,
      retailLabel,
      stockPacks,
      soldLoose,
      totalRetailStock,
      fullPacksLeft,
      looseLeft,
      isOutOfStock,
    };
  };

  const addToCart = (med: Medicine, isRetail: boolean): boolean => {
    const stock = getStockState(med);
    if (stock.isOutOfStock) {
      onNotify('error', `Stok "${med.name}" kosong, tidak bisa ditambahkan ke keranjang.`);
      return false;
    }

    const requiredBase = isRetail ? 1 : stock.canRetail ? stock.packSize : 1;
    const usedInCart = cartUsedRetailMap[med.id] || 0;
    const remainingBase = Math.max(0, stock.totalRetailStock - usedInCart);
    const unitLabel = isRetail ? stock.retailLabel : med.unit || 'Box';

    if (remainingBase < requiredBase) {
      onNotify(
        'error',
        `Sisa stok "${med.name}" tidak mencukupi untuk 1 ${unitLabel}.`
      );
      return false;
    }

    const calc = getCashierPricing(med, roundingStep);
    const key = `${med.id}__${isRetail ? 'retail' : 'pack'}`;
    const unitPrice = isRetail ? calc.retailPrice : calc.packPrice;
    const costEstimate = isRetail ? calc.effectiveCostPerRetail : calc.effectiveCostPerPack;
    const earliest = getEarliestBatch(med);

    setCart((prev) => {
      const existing = prev.find((c) => c.key === key);
      if (existing) {
        return prev.map((c) => (c.key === key ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [
        ...prev,
        {
          key,
          medicineId: med.id,
          name: med.name,
          unitLabel,
          isRetail,
          unitsPerPack: stock.packSize,
          unitPrice: Math.round(unitPrice),
          costEstimate: Math.round(costEstimate),
          quantity: 1,
          maxStockPacks: stock.stockPacks,
          batchNumber: earliest?.batchNumber,
          expiryDate: earliest?.expiryDate,
        },
      ];
    });
    return true;
  };

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const code = search.trim().toLowerCase();
    if (!code) return;
    const exactBarcode = medicines.find((m) => (m.barcode || '').toLowerCase() === code);
    if (exactBarcode) {
      e.preventDefault();
      if (addToCart(exactBarcode, false)) {
        setSearch('');
        onNotify('success', `Scan: ${exactBarcode.name} ditambahkan.`);
      }
      return;
    }
    if (filteredMedicines.length === 1) {
      e.preventDefault();
      if (addToCart(filteredMedicines[0], false)) {
        setSearch('');
      }
    }
  };

  const updateCartQty = (key: string, qty: number) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((c) => c.key !== key));
      return;
    }

    const target = cart.find((c) => c.key === key);
    if (!target) return;

    const med = medicines.find((m) => m.id === target.medicineId);
    if (med) {
      const stock = getStockState(med);
      const otherUsedBase = cart
        .filter((c) => c.medicineId === target.medicineId && c.key !== key)
        .reduce((s, c) => s + (c.isRetail ? c.quantity : c.quantity * Math.max(1, c.unitsPerPack || 1)), 0);
      const unitWeight = target.isRetail ? 1 : stock.canRetail ? stock.packSize : 1;
      const maxAllowed = Math.floor(Math.max(0, stock.totalRetailStock - otherUsedBase) / unitWeight);

      if (qty > maxAllowed) {
        onNotify(
          'error',
          `Stok "${target.name}" tersisa maksimal ${formatNumber(maxAllowed)} ${target.unitLabel}.`
        );
        if (maxAllowed <= 0) {
          setCart((prev) => prev.filter((c) => c.key !== key));
        } else {
          setCart((prev) =>
            prev.map((c) => (c.key === key ? { ...c, quantity: maxAllowed } : c))
          );
        }
        return;
      }
    }

    setCart((prev) => prev.map((c) => (c.key === key ? { ...c, quantity: qty } : c)));
  };

  const subtotal = useMemo(
    () => cart.reduce((s, c) => s + c.unitPrice * c.quantity, 0),
    [cart]
  );
  const discount = Math.max(0, Math.min(subtotal, Number(discountInput) || 0));
  const total = Math.max(0, subtotal - discount);
  const cashReceived = paymentMethod === 'TUNAI' ? Number(cashInput) || 0 : total;
  const changeAmount = paymentMethod === 'TUNAI' ? Math.max(0, cashReceived - total) : 0;

  const canCheckout =
    cart.length > 0 &&
    !processing &&
    (paymentMethod !== 'TUNAI' || cashReceived >= total);

  const handlePay = async () => {
    if (!canCheckout) return;
    setProcessing(true);
    try {
      const receiptNumber = `TRX-${new Date()
        .toISOString()
        .slice(2, 10)
        .replace(/-/g, '')}-${String(Date.now()).slice(-4)}`;

      const movementIds = await onCheckout({
        cart,
        paymentMethod,
        customerName: customerName.trim() || 'Umum',
        discount,
        cashReceived,
        changeAmount,
        receiptNumber,
      });

      const receipt: PosReceipt = {
        id: makeId('rcp'),
        receiptNumber,
        createdAt: Date.now(),
        cashierName,
        customerName: customerName.trim() || 'Umum',
        paymentMethod,
        items: cart.map((c) => ({
          medicineId: c.medicineId,
          name: c.name,
          unitLabel: c.unitLabel,
          isRetail: c.isRetail,
          unitsPerPack: c.unitsPerPack,
          batchNumber: c.batchNumber,
          quantity: c.quantity,
          unitPrice: c.unitPrice,
          subtotal: c.unitPrice * c.quantity,
        })),
        subtotal,
        discount,
        total,
        cashReceived,
        changeAmount,
        movementIds,
      };

      const nextReceipts = [receipt, ...receipts];
      setReceipts(nextReceipts);
      saveReceipts(warehouseId, nextReceipts);
      setPrintReceipt(receipt);
      setCart([]);
      setCashInput('');
      setDiscountInput('0');
      setCustomerName('Umum');
      onNotify('success', `Transaksi ${receiptNumber} berhasil disimpan.`);

      const activeDirect = getConnectedPrinter();
      if (printerSettings.autoPrint && activeDirect && printerSettings.mode === activeDirect.mode) {
        try {
          await printRawEscPos(encodeReceiptEscPos(receipt, warehouseName, printerSettings));
          onNotify('success', `Struk otomatis dikirim ke ${activeDirect.name}.`);
        } catch (err) {
          onNotify(
            'error',
            err instanceof Error ? err.message : 'Gagal cetak otomatis. Gunakan tombol cetak di pratinjau.'
          );
        }
      }
    } finally {
      setProcessing(false);
    }
  };

  payHandlerRef.current = () => {
    if (canCheckout) {
      void handlePay();
    }
  };

  // Shift recap calculations
  const shiftStats = useMemo(() => {
    const startMs = shift?.openedAt || new Date().setHours(0, 0, 0, 0);
    const relevant = receipts.filter((r) => r.createdAt >= startMs);
    let cashTotal = 0;
    let nonCashTotal = 0;
    for (const r of relevant) {
      if (r.paymentMethod === 'TUNAI') cashTotal += r.total;
      else nonCashTotal += r.total;
    }
    return {
      count: relevant.length,
      cashTotal,
      nonCashTotal,
      grandTotal: cashTotal + nonCashTotal,
      expectedDrawer: (shift?.openingCash || 0) + cashTotal,
    };
  }, [receipts, shift]);

  // Group receipts per calendar day (newest first)
  const dailyGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        dateKey: string;
        label: string;
        items: PosReceipt[];
        total: number;
        cashTotal: number;
        nonCashTotal: number;
      }
    >();
    const sorted = [...receipts].sort((a, b) => b.createdAt - a.createdAt);
    for (const r of sorted) {
      const key = toLocalDateKey(r.createdAt);
      let grp = map.get(key);
      if (!grp) {
        grp = {
          dateKey: key,
          label: formatDayHeading(key),
          items: [],
          total: 0,
          cashTotal: 0,
          nonCashTotal: 0,
        };
        map.set(key, grp);
      }
      grp.items.push(r);
      grp.total += r.total;
      if (r.paymentMethod === 'TUNAI') grp.cashTotal += r.total;
      else grp.nonCashTotal += r.total;
    }
    return Array.from(map.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [receipts]);

  const visibleDailyGroups = useMemo(
    () =>
      historyDateFilter === 'ALL'
        ? dailyGroups
        : dailyGroups.filter((g) => g.dateKey === historyDateFilter),
    [dailyGroups, historyDateFilter]
  );

  const handleConfirmHardDelete = async () => {
    if (!deleteConfirm || deletingHistory) return;
    setDeletingHistory(true);
    try {
      const targets = deleteConfirm.targets;
      const targetIds = new Set(targets.map((t) => t.id));
      const { deletedCount, permissionDenied } = await onDeleteReceipts(targets);

      const next = receipts.filter((r) => !targetIds.has(r.id));
      setReceipts(next);
      saveReceipts(warehouseId, next);

      if (printReceipt && targetIds.has(printReceipt.id)) {
        setPrintReceipt(null);
      }

      if (historyDateFilter !== 'ALL' && !next.some((r) => toLocalDateKey(r.createdAt) === historyDateFilter)) {
        setHistoryDateFilter('ALL');
      }

      if (permissionDenied) {
        onNotify(
          'info',
          `${targets.length} riwayat dihapus di perangkat ini, namun aturan keamanan Firebase membatasi penghapusan log server.`
        );
      } else if (deletedCount > 0) {
        onNotify(
          'success',
          `${targets.length} riwayat & ${deletedCount} log mutasi Firebase dihapus permanen.`
        );
      } else {
        onNotify('success', `${targets.length} riwayat transaksi dihapus permanen.`);
      }
      setDeleteConfirm(null);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal menghapus riwayat transaksi.'
      );
    } finally {
      setDeletingHistory(false);
    }
  };

  const handleConfirmCancelOrder = async () => {
    if (!cancelConfirm || cancelingOrder) return;
    setCancelingOrder(true);
    try {
      const target = cancelConfirm;
      const { restoredItems, restoredPacks } = await onCancelOrder(target);

      const next = receipts.filter((r) => r.id !== target.id);
      setReceipts(next);
      saveReceipts(warehouseId, next);

      if (printReceipt && printReceipt.id === target.id) {
        setPrintReceipt(null);
      }

      if (
        historyDateFilter !== 'ALL' &&
        !next.some((r) => toLocalDateKey(r.createdAt) === historyDateFilter)
      ) {
        setHistoryDateFilter('ALL');
      }

      onNotify(
        'success',
        restoredPacks > 0
          ? `Pesanan ${target.receiptNumber} dibatalkan. Stok (${restoredItems} item / +${formatNumber(restoredPacks)} kemasan) telah dikembalikan.`
          : `Pesanan ${target.receiptNumber} dibatalkan. Stok eceran (${restoredItems} item) telah dikembalikan.`
      );
      setCancelConfirm(null);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Gagal membatalkan pesanan.'
      );
    } finally {
      setCancelingOrder(false);
    }
  };

  const handleUpdatePrinterSettings = (next: PrinterSettings) => {
    setPrinterSettings(next);
    savePrinterSettings(warehouseId, next);
  };

  const handlePrint = () => {
    window.print();
  };

  const handleDirectPrint = async (receipt: PosReceipt) => {
    setPrintingDirect(true);
    try {
      const bytes = encodeReceiptEscPos(receipt, warehouseName, printerSettings);
      await printRawEscPos(bytes);
      onNotify('success', `Struk ${receipt.receiptNumber} dikirim ke ${connectedPrinter?.name || 'printer'}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mencetak ke perangkat printer.');
    } finally {
      setPrintingDirect(false);
    }
  };

  const handleTestBrowserPrint = () => {
    const sample: PosReceipt = {
      id: 'test',
      receiptNumber: 'TEST-PRINT',
      createdAt: Date.now(),
      cashierName,
      customerName: 'Uji Cetak',
      paymentMethod: 'TUNAI',
      items: [
        {
          medicineId: 'test',
          name: 'Contoh Obat ApotekKu',
          unitLabel: 'Strip',
          isRetail: false,
          quantity: 1,
          unitPrice: 10000,
          subtotal: 10000,
        },
      ],
      subtotal: 10000,
      discount: 0,
      total: 10000,
      cashReceived: 10000,
      changeAmount: 0,
    };
    setPrinterModalOpen(false);
    setPrintReceipt(sample);
    setTimeout(() => window.print(), 150);
  };

  return (
    <div className="space-y-4">
      {/* Header + Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Kasir Apotek
          </h2>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 tabular-nums">
            {formatNumber(medicines.length)} Item
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roundingStep}
            onChange={(e) => {
              const next = Number(e.target.value) as CashierRoundingStep;
              setRoundingStep(next);
              saveRoundingStep(warehouseId, next);
            }}
            aria-label="Pembulatan harga kasir"
            title="Pembulatan harga jual ke atas (sesuai kasir APK)"
            className="apple-press px-2.5 py-2 rounded-xl border border-slate-200/90 dark:border-white/[0.1] bg-white/85 dark:bg-[#172235] text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/35 focus:border-emerald-500 cursor-pointer"
          >
            <option value={500}>Bulat Rp 500</option>
            <option value={1000}>Bulat Rp 1.000</option>
            <option value={100}>Bulat Rp 100</option>
            <option value={0}>Tanpa Bulat</option>
          </select>

          <button
            type="button"
            disabled={syncing}
            onClick={async () => {
              setSyncing(true);
              try {
                const count = await onSyncFromServer();
                onNotify(
                  'success',
                  `Sinkronisasi selesai: ${formatNumber(count)} barang & harga dimuat dari server Firebase.`
                );
              } catch (err) {
                onNotify(
                  'error',
                  err instanceof Error
                    ? `Gagal sinkronisasi: ${err.message}`
                    : 'Gagal memuat ulang harga dari server Firebase.'
                );
              } finally {
                setSyncing(false);
              }
            }}
            title="Tarik ulang semua daftar barang, stok, dan harga terbaru langsung dari server Firebase (lewati cache)"
            className="apple-press inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300/90 dark:border-emerald-400/30 bg-emerald-50 dark:bg-emerald-500/[0.12] hover:bg-emerald-100 dark:hover:bg-emerald-500/[0.2] text-xs font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Menyinkronkan...' : 'Sinkronkan'}</span>
          </button>

          <button
            type="button"
            onClick={() => setPrinterModalOpen(true)}
            className={`apple-press inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold whitespace-nowrap cursor-pointer ${
              connectedPrinter
                ? 'border-emerald-300/90 dark:border-emerald-400/35 bg-emerald-50 dark:bg-emerald-500/[0.12] text-emerald-800 dark:text-emerald-300'
                : 'border-slate-200/90 dark:border-white/[0.1] bg-white/85 dark:bg-[#172235] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E2B42]'
            }`}
            title="Pengaturan printer thermal struk"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>
              {connectedPrinter
                ? `${connectedPrinter.name} (${printerSettings.paperWidth})`
                : `Printer (${printerSettings.paperWidth})`}
            </span>
          </button>

          <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-200/75 dark:bg-[#0F172A]/80 border border-slate-300/40 dark:border-white/[0.08] text-xs w-fit">
            {(
              [
                ['cashier', 'Kasir', ShoppingCart],
                ['history', `Riwayat (${receipts.length})`, History],
                ['shift', 'Rekap Shift', Wallet],
              ] as const
            ).map(([k, label, Icon]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`apple-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold whitespace-nowrap cursor-pointer ${
                  tab === k
                    ? 'bg-white dark:bg-white/[0.13] text-slate-900 dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.2),inset_0_1px_0_rgba(255,255,255,0.18)]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* CASHIER TAB — Apple macOS Dark Slate Shift Malam */}
      {tab === 'cashier' && (
        <div key="tab-cashier" className="apple-panel-in grid grid-cols-12 gap-2.5 sm:gap-4 lg:gap-5 items-start">
          {/* Left: Sleek search bar + touch chips + spacious 2-column touch cards */}
          <div className="col-span-6 sm:col-span-7 lg:col-span-7 xl:col-span-8 space-y-3 min-w-0">
            {/* Search & Stock Filter Row */}
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 min-w-0">
                <Barcode className="w-4.5 h-4.5 text-emerald-700 dark:text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchRef}
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setVisibleCount(60);
                  }}
                  onKeyDown={handleBarcodeEnter}
                  placeholder="Scan barcode atau cari obat..."
                  className="w-full rounded-2xl border border-slate-200/90 dark:border-white/[0.1] bg-white dark:bg-[#172235] pl-10 sm:pl-11 pr-14 py-2.5 sm:py-3 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-400/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] focus:outline-none focus:ring-2 focus:ring-emerald-500/35 focus:border-emerald-500/80 transition-[border-color,box-shadow] duration-150"
                />
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {search && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('');
                        setVisibleCount(60);
                        searchRef.current?.focus();
                      }}
                      aria-label="Hapus pencarian obat"
                      title="Hapus pencarian"
                      className="apple-press p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.1] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-white/[0.06] border border-slate-300/80 dark:border-white/[0.12] text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                    F2
                  </kbd>
                </div>
              </div>
              <select
                value={stockFilter}
                onChange={(e) => {
                  setStockFilter(e.target.value as 'ALL' | 'AVAILABLE' | 'EMPTY');
                  setVisibleCount(60);
                }}
                aria-label="Filter status stok"
                className="rounded-2xl border border-slate-200/90 dark:border-white/[0.1] bg-white dark:bg-[#172235] px-3 py-2.5 sm:py-3 text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-200 sm:max-w-[140px] focus:outline-none focus:ring-2 focus:ring-emerald-500/35 focus:border-emerald-500/80 transition-colors cursor-pointer"
              >
                <option value="ALL">Semua Stok</option>
                <option value="AVAILABLE">Ada Stok</option>
                <option value="EMPTY">Stok Kosong</option>
              </select>
            </div>

            {/* Rounded Touch-Friendly Category Filter Chips */}
            <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-1 scrollbar-thin">
              {['ALL', ...categories].map((cat) => {
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategoryFilter(cat);
                      setVisibleCount(60);
                    }}
                    className={`apple-press px-3.5 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold whitespace-nowrap border cursor-pointer ${
                      active
                        ? 'bg-emerald-600 dark:bg-emerald-500/20 border-emerald-600 dark:border-emerald-400/70 text-white dark:text-emerald-200 shadow-[0_4px_14px_-6px_rgba(16,185,129,0.5)]'
                        : 'bg-white dark:bg-[#172235] border-slate-200/90 dark:border-white/[0.09] text-slate-600 dark:text-slate-300 hover:border-emerald-400 dark:hover:border-emerald-400/50 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {cat === 'ALL' ? 'Semua' : cat}
                  </button>
                );
              })}
            </div>

            {/* Spacious 2-Column Touch-Friendly Medicine Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3.5 max-h-[calc(100vh-250px)] sm:max-h-[calc(100vh-275px)] overflow-y-auto pr-0.5 sm:pr-1 pb-2">
              {filteredMedicines.slice(0, visibleCount).map((med) => {
                const calc = getCashierPricing(med, roundingStep);
                const {
                  packSize,
                  canRetail,
                  retailLabel,
                  totalRetailStock,
                  fullPacksLeft,
                  looseLeft,
                  isOutOfStock,
                } = getStockState(med);

                const inCartBase = cartUsedRetailMap[med.id] || 0;
                const projectedAfterCart = Math.max(0, totalRetailStock - inCartBase);
                const projectedPacks = canRetail
                  ? Math.floor(projectedAfterCart / packSize)
                  : projectedAfterCart;
                const projectedLoose = canRetail ? projectedAfterCart % packSize : 0;

                const canAddPack =
                  !isOutOfStock && projectedAfterCart >= (canRetail ? packSize : 1);
                const canAddRetail = canRetail && !isOutOfStock && projectedAfterCart >= 1;

                const formatQtyShort = (packs: number, loose: number, totalUnits: number) => {
                  if (!canRetail) return `${formatNumber(packs)} ${med.unit}`;
                  if (totalUnits <= 0) return `0 ${med.unit}`;
                  if (packs === 0) return `${formatNumber(loose)} ${retailLabel}`;
                  if (loose === 0)
                    return `${formatNumber(packs)} ${med.unit} (${formatNumber(totalUnits)} ${retailLabel})`;
                  return `${formatNumber(packs)} ${med.unit} + ${formatNumber(loose)} ${retailLabel}`;
                };

                return (
                  <div
                    key={med.id}
                    className={`apple-card-elevate rounded-2xl border p-3.5 sm:p-4 flex flex-col justify-between gap-3 min-w-0 ${
                      isOutOfStock
                        ? 'bg-white/70 dark:bg-[#172235]/55 border-rose-200 dark:border-rose-500/30 opacity-80'
                        : 'bg-white dark:bg-[#172235] border-slate-200/90 dark:border-white/[0.08] hover:border-emerald-400/80 dark:hover:border-emerald-400/45'
                    }`}
                  >
                    <div className="min-w-0 space-y-2">
                      {/* Title + Info Button */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm sm:text-[15px] font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-snug line-clamp-2 break-words">
                            {med.name}
                          </p>
                          {(med.category || med.location) && (
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {[med.category, med.location ? `Rak ${med.location}` : '']
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setInspectedMed(med)}
                          title="Lihat detail rumus & data harga dari Firebase"
                          aria-label={`Detail harga ${med.name}`}
                          className="apple-press p-1.5 rounded-full text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-300 hover:bg-slate-100 dark:hover:bg-white/[0.08] shrink-0 cursor-pointer"
                        >
                          <Info className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Stock Pill Indicators */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isOutOfStock ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                            Stok kosong
                          </span>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-mono font-semibold tabular-nums ${
                              fullPacksLeft === 0 && canRetail
                                ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/35 text-amber-800 dark:text-amber-300'
                                : 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                fullPacksLeft === 0 && canRetail ? 'bg-amber-400' : 'bg-emerald-400'
                              }`}
                            />
                            {formatQtyShort(fullPacksLeft, looseLeft, totalRetailStock)}
                          </span>
                        )}
                        {canRetail && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            1 {med.unit} = {formatNumber(packSize)} {retailLabel}
                          </span>
                        )}
                      </div>

                      {inCartBase > 0 && (
                        <p className="text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-300">
                          Sisa setelah keranjang:{' '}
                          <span className="font-semibold">
                            {formatQtyShort(projectedPacks, projectedLoose, projectedAfterCart)}
                          </span>
                        </p>
                      )}
                    </div>

                    {/* Prominent Outlined Mint-Emerald Touch Price Buttons (stacked on tablet portrait to prevent overflow) */}
                    <div className="flex flex-col xl:flex-row gap-2">
                      <button
                        type="button"
                        disabled={!canAddPack}
                        onClick={() => addToCart(med, false)}
                        title={
                          isOutOfStock
                            ? 'Stok kosong'
                            : !canAddPack
                            ? `Sisa stok tidak cukup untuk 1 ${med.unit}`
                            : `Tambah 1 ${med.unit}`
                        }
                        className={`apple-press flex-1 min-w-0 px-3 py-2.5 rounded-xl border text-center ${
                          canAddPack
                            ? 'bg-emerald-50/85 dark:bg-emerald-500/[0.11] hover:bg-emerald-100 dark:hover:bg-emerald-500/[0.2] border-emerald-600/45 dark:border-emerald-400/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] cursor-pointer'
                            : 'bg-slate-100 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.07] opacity-50 cursor-not-allowed'
                        }`}
                      >
                        <span
                          className={`block text-[10px] sm:text-[11px] font-semibold truncate ${
                            canAddPack
                              ? 'text-emerald-800 dark:text-emerald-300'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {med.unit}
                        </span>
                        <span
                          className={`block font-mono text-[12px] xl:text-[13px] font-bold tracking-tight tabular-nums truncate ${
                            canAddPack
                              ? 'text-emerald-950 dark:text-emerald-100'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatIDR(calc.packPrice)}
                        </span>
                      </button>

                      {canRetail && (
                        <button
                          type="button"
                          disabled={!canAddRetail}
                          onClick={() => addToCart(med, true)}
                          title={
                            isOutOfStock
                              ? 'Stok kosong'
                              : !canAddRetail
                              ? `Stok ${retailLabel} sudah habis`
                              : `Tambah 1 ${retailLabel}`
                          }
                          className={`apple-press flex-1 min-w-0 px-3 py-2.5 rounded-xl border text-center ${
                            canAddRetail
                              ? 'bg-slate-50 dark:bg-white/[0.035] hover:bg-emerald-50 dark:hover:bg-emerald-500/[0.14] border-slate-300/90 dark:border-emerald-400/35 cursor-pointer'
                              : 'bg-slate-100 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.07] opacity-50 cursor-not-allowed'
                          }`}
                        >
                          <span
                            className={`block text-[10px] sm:text-[11px] font-semibold truncate ${
                              canAddRetail
                                ? 'text-slate-600 dark:text-emerald-300/90'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {retailLabel}
                          </span>
                          <span
                            className={`block font-mono text-[12px] xl:text-[13px] font-bold tracking-tight tabular-nums truncate ${
                              canAddRetail
                                ? 'text-slate-900 dark:text-slate-100'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {formatIDR(calc.retailPrice)}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {filteredMedicines.length > visibleCount && (
                <div className="md:col-span-2 flex items-center justify-center py-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + 60)}
                    className="px-4 py-2 rounded-xl border border-emerald-600 dark:border-emerald-400/70 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 text-xs font-semibold cursor-pointer"
                  >
                    Tampilkan +60 ({formatNumber(filteredMedicines.length - visibleCount)} lagi)
                  </button>
                </div>
              )}

              {filteredMedicines.length === 0 && (
                <div className="md:col-span-2 bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 rounded-2xl p-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  Barang tidak ditemukan di daftar jual.
                </div>
              )}
            </div>
          </div>

          {/* Right: Premium Elevated Checkout Panel (pinned right on phone, tablet, & desktop) */}
          <div className="col-span-6 sm:col-span-5 lg:col-span-5 xl:col-span-4 bg-white dark:bg-[#172235]/95 border border-slate-200/90 dark:border-white/[0.1] rounded-3xl p-3 sm:p-4 lg:p-5 space-y-3 sticky top-[4rem] sm:top-20 max-h-[calc(100vh-4.75rem)] sm:max-h-[calc(100vh-6rem)] overflow-y-auto min-w-0 shadow-[0_12px_36px_-18px_rgba(15,23,42,0.16)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_20px_48px_-18px_rgba(0,0,0,0.68)]">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-white/[0.08]">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-xl bg-emerald-500/15 border border-emerald-500/20 flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" />
                </div>
                <h3 className="font-display text-xs sm:text-sm font-bold tracking-tight text-slate-900 dark:text-slate-50 truncate">
                  Keranjang ({cart.reduce((s, c) => s + c.quantity, 0)})
                </h3>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCart([]);
                    onNotify('info', 'Pesanan dibatalkan. Stok barang tidak berkurang.');
                  }}
                  title="Batalkan pesanan & kosongkan keranjang (stok tidak berkurang)"
                  className="apple-press inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] sm:text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-500/15 hover:text-rose-600 dark:hover:text-rose-300 shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Batal</span>
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="py-7 sm:py-10 text-center text-[11px] sm:text-xs text-slate-400 leading-snug">
                Ketuk harga kemasan atau eceran di kiri untuk menambah barang.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/[0.06] max-h-48 sm:max-h-60 overflow-y-auto pr-0.5">
                {cart.map((item) => (
                  <div
                    key={item.key}
                    className="apple-item-in py-2.5 flex flex-col xl:flex-row xl:items-center justify-between gap-2 text-[11px] sm:text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 xl:truncate">
                        {item.name}
                      </p>
                      <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatIDR(item.unitPrice)} / {item.unitLabel}
                      </p>
                    </div>
                    <div className="flex items-center justify-between xl:justify-end gap-2 shrink-0">
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.key, item.quantity - 1)}
                          className="apple-press w-7 h-7 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] hover:bg-slate-100 dark:hover:bg-white/[0.11] flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) => updateCartQty(item.key, Number(e.target.value) || 1)}
                          className="w-9 text-center font-mono font-bold tabular-nums rounded-lg border border-slate-200 dark:border-white/[0.1] bg-transparent py-1 text-xs focus:outline-none focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.key, item.quantity + 1)}
                          className="apple-press w-7 h-7 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] hover:bg-slate-100 dark:hover:bg-white/[0.11] flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.key, 0)}
                          className="apple-press ml-0.5 p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="xl:w-20 text-right font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums shrink-0 whitespace-nowrap">
                        {formatIDR(item.unitPrice * item.quantity)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Pelanggan & Diskon */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2.5 border-t border-slate-200/80 dark:border-white/[0.08] text-[11px] sm:text-xs">
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 text-[10px] font-medium">
                  Pelanggan
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200/90 dark:border-white/[0.1] bg-white dark:bg-[#0D1525] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 text-[10px] font-medium">
                  Diskon (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200/90 dark:border-white/[0.1] bg-white dark:bg-[#0D1525] px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors"
                />
              </div>
            </div>

            {/* Summary + Prominent Mint-Green Total Bar */}
            <div className="space-y-1.5 text-xs font-mono tabular-nums">
              <div className="flex justify-between text-slate-500 dark:text-slate-400">
                <span className="font-sans">Subtotal</span>
                <span className="transition-opacity duration-150">{formatIDR(subtotal)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-amber-700 dark:text-amber-300">
                  <span className="font-sans">Diskon</span>
                  <span>-{formatIDR(discount)}</span>
                </div>
              )}
              <div className="rounded-2xl bg-emerald-100/85 dark:bg-emerald-400/[0.16] border border-emerald-300 dark:border-emerald-400/35 px-3.5 py-3 flex items-center justify-between gap-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                <span className="font-sans text-sm font-bold text-emerald-950 dark:text-emerald-100">
                  Total
                </span>
                <span className="text-lg sm:text-xl font-extrabold tracking-tight text-emerald-900 dark:text-emerald-200 whitespace-nowrap transition-opacity duration-150">
                  {formatIDR(total)}
                </span>
              </div>
            </div>

            {/* Payment Method Selector */}
            <div className="space-y-2.5 text-[11px] sm:text-xs">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-[#0D1525] border border-slate-200/80 dark:border-white/[0.08]">
                {(['TUNAI', 'QRIS', 'DEBIT', 'TRANSFER'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`apple-press py-1.5 px-1.5 rounded-xl text-[10px] sm:text-[11px] font-bold cursor-pointer truncate ${
                      paymentMethod === m
                        ? 'bg-white dark:bg-emerald-500/[0.22] text-emerald-800 dark:text-emerald-200 shadow-[0_1px_4px_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.14)] border border-emerald-500/30 dark:border-emerald-400/45'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              {paymentMethod === 'TUNAI' && (() => {
                const candidates = [
                  total,
                  total > 0 ? Math.ceil(total / 5000) * 5000 : 5000,
                  total > 0 ? Math.ceil(total / 10000) * 10000 : 10000,
                  total > 0 ? Math.ceil(total / 50000) * 50000 : 50000,
                  50000,
                  100000,
                ].filter((v, i, arr) => v >= total && arr.indexOf(v) === i).slice(0, 4);

                return (
                  <div className="space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <label className="text-slate-600 dark:text-slate-300 font-medium text-[10px] sm:text-xs">
                        Uang Diterima
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={cashInput}
                        onChange={(e) => setCashInput(e.target.value)}
                        placeholder={String(total)}
                        className="w-full sm:w-32 text-right font-mono font-bold tabular-nums rounded-xl border border-slate-200/90 dark:border-white/[0.1] bg-white dark:bg-[#0D1525] px-2.5 py-1.5 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 transition-colors"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {candidates.map((amt, i) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setCashInput(String(amt))}
                          className={`apple-press px-2.5 py-1 rounded-full border font-mono text-[10px] sm:text-[11px] font-semibold tabular-nums cursor-pointer ${
                            i === 0
                              ? 'border-emerald-300 dark:border-emerald-400/45 bg-emerald-50 dark:bg-emerald-500/[0.14] text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-500/[0.24]'
                              : 'border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0D1525] text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-white/25'
                          }`}
                        >
                          {i === 0 ? 'Uang Pas' : formatIDR(amt)}
                        </button>
                      ))}
                    </div>
                    <div className="flex justify-between gap-1 text-xs sm:text-sm font-mono font-bold pt-0.5">
                      <span className="font-sans text-slate-600 dark:text-slate-400">Kembalian</span>
                      <span className="text-emerald-700 dark:text-emerald-300 tabular-nums whitespace-nowrap">
                        {formatIDR(changeAmount)}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <button
                type="button"
                disabled={!canCheckout}
                onClick={() => void handlePay()}
                className="apple-press w-full flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-40 text-white dark:text-slate-950 text-xs sm:text-sm font-extrabold leading-tight shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_10px_24px_-10px_rgba(16,185,129,0.65)] cursor-pointer"
              >
                <CheckCircle2 className="w-4.5 h-4.5 shrink-0" />
                <span className="truncate">
                  {processing ? 'Memproses...' : 'Bayar & Cetak Struk (F9)'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HISTORY TAB (Grouped per Day + Hard Delete) */}
      {tab === 'history' && (
        <div key="tab-history" className="apple-panel-in space-y-4">
          {receipts.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
              Belum ada transaksi kasir pada perangkat ini.
            </div>
          ) : (
            <>
              {/* History Toolbar */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={historyDateFilter}
                    onChange={(e) => setHistoryDateFilter(e.target.value)}
                    aria-label="Filter tanggal riwayat"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    <option value="ALL">Semua Hari ({dailyGroups.length} hari)</option>
                    {dailyGroups.map((g) => (
                      <option key={g.dateKey} value={g.dateKey}>
                        {g.label} ({g.items.length})
                      </option>
                    ))}
                  </select>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Total:{' '}
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      {visibleDailyGroups.reduce((s, g) => s + g.items.length, 0)} transaksi
                    </span>{' '}
                    &middot;{' '}
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      {formatIDR(visibleDailyGroups.reduce((s, g) => s + g.total, 0))}
                    </span>
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setDeleteConfirm({
                      label:
                        historyDateFilter === 'ALL'
                          ? `semua ${receipts.length} riwayat transaksi`
                          : `${visibleDailyGroups[0]?.items.length || 0} transaksi pada ${visibleDailyGroups[0]?.label || historyDateFilter}`,
                      targets: visibleDailyGroups.flatMap((g) => g.items),
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    {historyDateFilter === 'ALL' ? 'Hapus Semua Riwayat' : 'Hapus Tanggal Ini'}
                  </span>
                </button>
              </div>

              {/* Daily Grouped Cards */}
              {visibleDailyGroups.map((group) => (
                <div
                  key={group.dateKey}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                >
                  {/* Day Header */}
                  <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                        {group.label}
                      </h4>
                      <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400 mt-0.5">
                        {group.items.length} transaksi &middot; Tunai {formatIDR(group.cashTotal)}{' '}
                        &middot; Non-Tunai {formatIDR(group.nonCashTotal)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {formatIDR(group.total)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteConfirm({
                            label: `${group.items.length} transaksi pada ${group.label}`,
                            targets: group.items,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] font-semibold cursor-pointer"
                        title={`Hapus permanen semua riwayat ${group.label}`}
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Hapus Hari</span>
                      </button>
                    </div>
                  </div>

                  {/* Day Transactions Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="text-left px-4 py-2 font-medium">No. Struk</th>
                          <th className="text-left px-3 py-2 font-medium">Jam</th>
                          <th className="text-left px-3 py-2 font-medium">Pelanggan / Kasir</th>
                          <th className="text-left px-3 py-2 font-medium">Bayar</th>
                          <th className="text-right px-3 py-2 font-medium">Total</th>
                          <th className="text-right px-4 py-2 font-medium">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {group.items.map((r) => (
                          <tr key={r.id}>
                            <td className="px-4 py-2.5">
                              <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                {r.receiptNumber}
                              </p>
                              <p className="text-[10px] text-slate-500 truncate max-w-[200px]">
                                {r.items.map((it) => `${it.name} (${it.quantity})`).join(', ')}
                              </p>
                            </td>
                            <td className="px-3 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                              {new Date(r.createdAt).toLocaleTimeString('id-ID', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {r.customerName} &middot;{' '}
                              <span className="text-slate-500">{r.cashierName}</span>
                            </td>
                            <td className="px-3 py-2.5 font-medium whitespace-nowrap">
                              {r.paymentMethod}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                              {formatIDR(r.total)}
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => setPrintReceipt(r)}
                                  className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold hover:underline cursor-pointer"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                  <span>Cetak</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCancelConfirm(r)}
                                  className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-semibold hover:underline cursor-pointer"
                                  title="Batalkan pesanan & kembalikan stok obat ke Firebase"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>Batal Pesanan</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteConfirm({
                                      label: `transaksi ${r.receiptNumber}`,
                                      targets: [r],
                                    })
                                  }
                                  className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
                                  title="Hapus permanen dari perangkat & Firebase (tanpa mengembalikan stok)"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Hapus</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {/* SHIFT RECAP TAB */}
      {tab === 'shift' && (
        <div key="tab-shift" className="apple-panel-in max-w-2xl space-y-4">
          <div className="bg-white dark:bg-[#172235] border border-slate-200/90 dark:border-white/[0.09] rounded-3xl p-6 space-y-5 shadow-[0_12px_36px_-18px_rgba(15,23,42,0.14)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_16px_40px_-18px_rgba(0,0,0,0.55)]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  {shift ? 'Shift Sedang Berjalan' : 'Belum Ada Shift Terbuka'}
                </h3>
                <p className="text-xs text-slate-500">
                  {shift
                    ? `Dibuka ${new Date(shift.openedAt).toLocaleString('id-ID')} oleh ${shift.cashierName}`
                    : 'Mulai shift untuk mencatat modal kas awal dan memantau selisih laci kas.'}
                </p>
              </div>
              {shift ? (
                <button
                  type="button"
                  onClick={() => {
                    saveShift(warehouseId, null);
                    setShift(null);
                    onNotify('info', `Shift ditutup. Total penjualan: ${formatIDR(shiftStats.grandTotal)}`);
                  }}
                  className="px-4 py-2 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-semibold cursor-pointer"
                >
                  Tutup Shift
                </button>
              ) : null}
            </div>

            {!shift ? (
              <div className="flex flex-col sm:flex-row gap-3 items-end">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Modal Kas Awal Laci (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={openingCash}
                    onChange={(e) => setOpeningCash(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const s: ShiftSession = {
                      id: makeId('shift'),
                      openedAt: Date.now(),
                      cashierName,
                      openingCash: Math.max(0, Number(openingCash) || 0),
                    };
                    setShift(s);
                    saveShift(warehouseId, s);
                    onNotify('success', 'Shift kasir dibuka.');
                  }}
                  className="px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                >
                  Buka Shift
                </button>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                  <p className="text-slate-500">Modal Kas Awal</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums">
                    {formatIDR(shift.openingCash)}
                  </p>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                  <p className="text-slate-500">Total Transaksi ({shiftStats.count})</p>
                  <p className="mt-1 font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatIDR(shiftStats.grandTotal)}
                  </p>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                  <p className="text-slate-500">Penjualan Tunai</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums">
                    {formatIDR(shiftStats.cashTotal)}
                  </p>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                  <p className="text-slate-500">Penjualan Non-Tunai (QRIS/Transfer/Debit)</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums">
                    {formatIDR(shiftStats.nonCashTotal)}
                  </p>
                </div>
                <div className="sm:col-span-2 p-4 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/30">
                  <p className="text-emerald-800 dark:text-emerald-300 font-medium">
                    Estimasi Kas Fisik Seharusnya di Laci (Modal + Tunai)
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                    {formatIDR(shiftStats.expectedDrawer)}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* THERMAL RECEIPT MODAL (80mm print-ready via browser dialog) */}
      {printReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-md p-4 apple-backdrop-in">
          <div className="w-full max-w-sm apple-glass-modal apple-modal-in rounded-3xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200/70 dark:border-white/[0.08] flex items-center justify-between">
              <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                Pratinjau Struk Thermal
              </span>
              <button
                type="button"
                onClick={() => setPrintReceipt(null)}
                className="apple-press p-1.5 rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-white/[0.1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 max-h-[65vh] overflow-y-auto bg-slate-100/80 dark:bg-slate-950/60">
              <ReceiptPaper
                id="thermal-receipt-print-area"
                receipt={printReceipt}
                fallbackStoreName={warehouseName}
                settings={printerSettings}
              />
            </div>

            <div className="p-4 border-t border-slate-200/70 dark:border-white/[0.08] flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPrintReceipt(null)}
                className="apple-press px-3.5 py-2 rounded-xl border border-slate-300/80 dark:border-white/[0.12] bg-white/60 dark:bg-white/[0.05] text-xs font-semibold cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="apple-press flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-slate-300/80 dark:border-white/[0.12] bg-white/60 dark:bg-white/[0.05] text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Dialog Print</span>
              </button>
              {connectedPrinter && (
                <button
                  type="button"
                  disabled={printingDirect}
                  onClick={() => void handleDirectPrint(printReceipt)}
                  className="apple-press flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-60 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{printingDirect ? 'Mencetak...' : 'Cetak Langsung'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {printerModalOpen && (
        <PrinterSettingsModal
          storeName={warehouseName}
          cashierName={cashierName}
          settings={printerSettings}
          connected={connectedPrinter}
          onChangeSettings={handleUpdatePrinterSettings}
          onConnectionChange={setConnectedPrinter}
          onTestBrowserPrint={handleTestBrowserPrint}
          onClose={() => setPrinterModalOpen(false)}
          onNotify={onNotify}
        />
      )}

      {/* CANCEL ORDER (VOID & RESTORE STOCK) CONFIRMATION MODAL */}
      {cancelConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-md p-4 apple-backdrop-in">
          <div className="w-full max-w-md apple-glass-modal apple-modal-in rounded-3xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                  Batalkan Pesanan &amp; Kembalikan Stok?
                </h3>
              </div>
              <button
                type="button"
                disabled={cancelingOrder}
                onClick={() => setCancelConfirm(null)}
                className="apple-press p-1.5 rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-white/[0.1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <p>
                Pesanan{' '}
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {cancelConfirm.receiptNumber}
                </span>{' '}
                ({cancelConfirm.customerName} &middot;{' '}
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                  {formatIDR(cancelConfirm.total)}
                </span>
                ) akan dibatalkan.
              </p>
              <div className="rounded-2xl bg-slate-50/80 dark:bg-slate-950/55 border border-slate-200/80 dark:border-white/[0.09] p-3 space-y-1 max-h-40 overflow-y-auto">
                {cancelConfirm.items.map((it, i) => (
                  <div key={`${it.medicineId}-${i}`} className="flex justify-between gap-2 font-mono text-[11px]">
                    <span className="font-sans text-slate-800 dark:text-slate-200 truncate">
                      {it.name}
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0">
                      +{it.quantity} {it.unitLabel}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                Seluruh stok obat di atas (kemasan maupun eceran) akan{' '}
                <strong>dikembalikan otomatis ke daftar barang Firebase</strong>, dan transaksi
                ini dihapus dari riwayat serta rekap shift.
              </p>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200/70 dark:border-white/[0.08] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={cancelingOrder}
                onClick={() => setCancelConfirm(null)}
                className="apple-press px-4 py-2 rounded-xl border border-slate-300/80 dark:border-white/[0.12] bg-white/60 dark:bg-white/[0.05] text-xs font-semibold cursor-pointer"
              >
                Kembali
              </button>
              <button
                type="button"
                disabled={cancelingOrder}
                onClick={() => void handleConfirmCancelOrder()}
                className="apple-press inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{cancelingOrder ? 'Mengembalikan stok...' : 'Ya, Batalkan & Kembalikan Stok'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HARD DELETE CONFIRMATION MODAL */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-md p-4 apple-backdrop-in">
          <div className="w-full max-w-md apple-glass-modal apple-modal-in rounded-3xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/[0.08] flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
                Hapus Permanen Riwayat?
              </h3>
              <button
                type="button"
                disabled={deletingHistory}
                onClick={() => setDeleteConfirm(null)}
                className="apple-press p-1.5 rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-white/[0.1] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <p>
                Anda akan menghapus permanen{' '}
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {deleteConfirm.label}
                </span>{' '}
                beserta log mutasi terkait di Firebase.
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                Tindakan ini tidak dapat dibatalkan, namun <strong>tidak mengubah stok obat</strong> di
                gudang APK Anda.
              </p>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200/70 dark:border-white/[0.08] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingHistory}
                onClick={() => setDeleteConfirm(null)}
                className="apple-press px-4 py-2 rounded-xl border border-slate-300/80 dark:border-white/[0.12] bg-white/60 dark:bg-white/[0.05] text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingHistory}
                onClick={() => void handleConfirmHardDelete()}
                className="apple-press inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingHistory ? 'Menghapus...' : 'Hapus Permanen'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRICE DETAIL / FIREBASE INSPECTOR MODAL */}
      {inspectedMed && (() => {
        const calc = getCashierPricing(inspectedMed, roundingStep);
        const stock = getStockState(inspectedMed);
        const earliest = getEarliestBatch(inspectedMed);
        const rows: Array<[string, string]> = [
          ['Nama Barang', inspectedMed.name],
          ['Barcode', inspectedMed.barcode || '-'],
          ['Kategori / Rak', [inspectedMed.category, inspectedMed.location ? `Rak ${inspectedMed.location}` : ''].filter(Boolean).join(' · ') || '-'],
          ['Expired Terdekat', earliest?.expiryDate ? formatDateID(earliest.expiryDate) : '-'],
          ['Stok Gudang APK', `${formatNumber(stock.stockPacks)} ${inspectedMed.unit}${stock.canRetail ? ` (sisa ${formatNumber(stock.totalRetailStock)} ${stock.retailLabel})` : ''}`],
          ...(stock.soldLoose > 0
            ? [['Eceran Terjual Lokal', `${formatNumber(stock.soldLoose)} ${stock.retailLabel}`] as [string, string]]
            : []),
          ['Harga Jual Firebase (sellPrice)', formatIDR(inspectedMed.sellPrice)],
          ['Flag Custom Jual (hasCustomSellPrice)', String(Boolean(inspectedMed.hasCustomSellPrice))],
          ['Harga Ecer Firebase (retailSellPrice)', formatIDR(inspectedMed.retailSellPrice)],
          ['Flag Custom Ecer (hasCustomRetailPrice)', String(Boolean(inspectedMed.hasCustomRetailPrice))],
          ['Harga Beli / HNA (buyPrice)', formatIDR(inspectedMed.buyPrice)],
          ['Diskon Beli (buyDiscountPercent)', `${inspectedMed.buyDiscountPercent || 0}%`],
          ['PPN 11% (includeTax11)', String(Boolean(inspectedMed.includeTax11))],
          ['Margin / Laba (marginPercent)', `${inspectedMed.marginPercent ?? 10}%`],
          ['Isi per Kemasan (unitsPerPack)', `${inspectedMed.unitsPerPack || 1} ${inspectedMed.retailUnitName || ''}`],
          ['PBF HNA per Unit (pbfHnaPerUnit)', formatIDR(inspectedMed.pbfHnaPerUnit || 0)],
          ['PBF Diskon (pbfDiscountPercent)', `${inspectedMed.pbfDiscountPercent || 0}%`],
          [
            'Basis Rumus Otomatis',
            Number(inspectedMed.pbfHnaPerUnit) > Number(inspectedMed.buyPrice)
              ? `HNA PBF (${formatIDR(inspectedMed.pbfHnaPerUnit)})`
              : `Harga Beli (${formatIDR(inspectedMed.buyPrice)})`,
          ],
          ['Rumus Otomatis Kemasan', formatIDR(calc.autoSellPrice)],
          ['Harga Kasir Web Kemasan (aktif)', formatIDR(calc.packPrice)],
          ['Harga Kasir Web Eceran (aktif)', formatIDR(calc.retailPrice)],
          ['Pembulatan Aktif', roundingStep > 0 ? `Bulat Rp ${formatNumber(roundingStep)}` : 'Tanpa Bulat'],
        ];
        const copyText = rows.map(([k, v]) => `${k}: ${v}`).join('\n');
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-md p-4 apple-backdrop-in">
            <div className="w-full max-w-md apple-glass-modal apple-modal-in rounded-3xl overflow-hidden max-h-[90vh] flex flex-col">
              <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                <div>
                  <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-50">
                    Detail Harga dari Firebase
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Bandingkan angka asli dari APK dengan perhitungan kasir web
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedMed(null)}
                  className="apple-press p-1.5 rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-white/[0.1] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 overflow-y-auto flex-1 divide-y divide-slate-100 dark:divide-white/[0.07] text-xs">
                {rows.map(([label, val]) => (
                  <div key={label} className="py-2 flex items-start justify-between gap-3">
                    <span className="text-slate-500 dark:text-slate-400">{label}</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 text-right break-words">
                      {val}
                    </span>
                  </div>
                ))}
              </div>
              <div className="px-5 py-3.5 border-t border-slate-200/70 dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(copyText);
                      onNotify('success', 'Detail harga berhasil disalin.');
                    } catch {
                      onNotify('error', 'Gagal menyalin teks.');
                    }
                  }}
                  className="apple-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300/80 dark:border-white/[0.12] bg-white/60 dark:bg-white/[0.05] text-xs font-semibold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin Info</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectedMed(null)}
                  className="apple-press px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
