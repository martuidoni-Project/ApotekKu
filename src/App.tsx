import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { DocumentSnapshot } from 'firebase/firestore';
import { Loader2 } from 'lucide-react';
import {
  auth,
  googleProvider,
  parseFirestoreErrorMessage,
  testFirestoreConnection,
} from './lib/firebase';
import {
  createWarehouse,
  deleteInvoice,
  fetchInvoicesPage,
  fetchMovementsPage,
  getOrCreateUserProfile,
  getWarehouseById,
  isPermissionDeniedError,
  joinWarehouseByCode,
  listUserWarehouses,
  quickAdjustStock,
  recordStockMovement,
  removeMedicine,
  saveInvoice,
  saveMedicine,
  setActiveWarehouse,
  subscribeMedicines,
  subscribeRecentMovements,
} from './lib/firestoreRepo';
import {
  calculateMedicinePricing,
  deductBatchesFEFO,
  getEarliestBatch,
  getExpiryStatus,
  makeId,
  sortBatchesFEFO,
} from './lib/pricing';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastStack, type ToastKind, type ToastMessage } from './components/Toast';
import { LoginView, WarehouseOnboarding } from './components/AuthGate';
import { AppShell } from './components/AppShell';
import { MedicineFormModal } from './components/MedicineFormModal';
import { DashboardView } from './views/DashboardView';
import { InventoryView } from './views/InventoryView';
import { AIScanView } from './views/AIScanView';
import { SuppliersView } from './views/SuppliersView';
import { MonitorView } from './views/MonitorView';
import { ReportsView } from './views/ReportsView';
import { POSView } from './views/POSView';
import { SyncView } from './views/SyncView';
import type {
  AppView,
  CartItem,
  InvoiceItem,
  InvoicePaymentStatus,
  InvoiceRecord,
  Medicine,
  PackagingScanResult,
  PosReceipt,
  StockMovement,
  UserProfile,
  Warehouse,
} from './types/apotek';

const MOVEMENT_PAGE_SIZE = 30;
const INVOICE_PAGE_SIZE = 30;

function ApotekKuApp() {
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [activeWarehouse, setActiveWarehouseState] = useState<Warehouse | null>(null);
  const [loadingWarehouse, setLoadingWarehouse] = useState(false);

  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [loadingMedicines, setLoadingMedicines] = useState(false);

  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [movementCursor, setMovementCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMoreMovements, setHasMoreMovements] = useState(false);
  const [loadingMoreMovements, setLoadingMoreMovements] = useState(false);
  const [movementsReloadTick, setMovementsReloadTick] = useState(0);

  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [invoiceCursor, setInvoiceCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMoreInvoices, setHasMoreInvoices] = useState(false);

  const [medModalOpen, setMedModalOpen] = useState(false);
  const [editingMed, setEditingMed] = useState<Medicine | null>(null);
  const [prefillScan, setPrefillScan] = useState<PackagingScanResult | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [blockedCollections, setBlockedCollections] = useState<string[]>([]);
  const [reloadNonce, setReloadNonce] = useState(0);

  const notify = useCallback((kind: ToastKind, text: string) => {
    const id = makeId('t');
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Test Firestore connection once on boot
  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  // Subscribe to Google Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUserProfile(null);
        setWarehouses([]);
        setActiveWarehouseState(null);
        setMedicines([]);
        setMovements([]);
        setInvoices([]);
        setAuthReady(true);
        return;
      }

      setLoadingWarehouse(true);
      try {
        const profile = await getOrCreateUserProfile({
          uid: fbUser.uid,
          displayName: fbUser.displayName,
          email: fbUser.email,
          photoURL: fbUser.photoURL,
        });
        setUserProfile(profile);

        const list = await listUserWarehouses(fbUser.uid);
        setWarehouses(list);

        let chosen: Warehouse | null = null;
        if (profile.activeWarehouseId) {
          chosen = list.find((w) => w.id === profile.activeWarehouseId) || null;
          if (!chosen) {
            chosen = await getWarehouseById(profile.activeWarehouseId);
            if (chosen && !list.some((w) => w.id === chosen!.id)) {
              setWarehouses([chosen, ...list]);
            }
          }
        }
        if (!chosen && list.length === 1) {
          chosen = list[0];
          await setActiveWarehouse(fbUser.uid, chosen.id);
        }
        setActiveWarehouseState(chosen);
      } catch (err) {
        notify('error', parseFirestoreErrorMessage(err));
      } finally {
        setLoadingWarehouse(false);
        setAuthReady(true);
      }
    });
    return unsub;
  }, [notify]);

  const markCollectionBlocked = useCallback((name: string) => {
    setBlockedCollections((prev) => (prev.includes(name) ? prev : [...prev, name]));
  }, []);

  const clearCollectionBlocked = useCallback((name: string) => {
    setBlockedCollections((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : prev));
  }, []);

  // Subscribe to active warehouse medicines (live sync, filtered by memberUids per firestore.rules)
  const warehouseId = activeWarehouse?.id || null;
  const userId = userProfile?.userId || null;
  useEffect(() => {
    if (!authReady || !userId || !warehouseId) return;
    setLoadingMedicines(true);
    setBlockedCollections([]);
    const unsub = subscribeMedicines(
      warehouseId,
      userId,
      (items) => {
        clearCollectionBlocked('medicines');
        setMedicines(items);
        setLoadingMedicines(false);
      },
      (err) => {
        setLoadingMedicines(false);
        if (isPermissionDeniedError(err)) {
          markCollectionBlocked('medicines');
          return;
        }
        notify('error', parseFirestoreErrorMessage(err));
      }
    );
    return unsub;
  }, [authReady, userId, warehouseId, reloadNonce, markCollectionBlocked, clearCollectionBlocked, notify]);

  // Subscribe to recent stock movements (filtered by memberUids & limited to 30 to conserve Firestore reads)
  useEffect(() => {
    if (!authReady || !userId || !warehouseId) return;
    const unsub = subscribeRecentMovements(
      warehouseId,
      userId,
      MOVEMENT_PAGE_SIZE,
      (items, lastDoc) => {
        clearCollectionBlocked('stock_movements');
        setMovements(items);
        setMovementCursor(lastDoc);
        setHasMoreMovements(items.length === MOVEMENT_PAGE_SIZE);
      },
      (err) => {
        if (isPermissionDeniedError(err)) {
          markCollectionBlocked('stock_movements');
          return;
        }
        void fetchMovementsPage(warehouseId, userId, MOVEMENT_PAGE_SIZE)
          .then((res) => {
            clearCollectionBlocked('stock_movements');
            setMovements(res.items);
            setMovementCursor(res.lastDoc);
            setHasMoreMovements(res.hasMore);
          })
          .catch((e) => {
            if (isPermissionDeniedError(e)) {
              markCollectionBlocked('stock_movements');
            } else {
              notify('error', parseFirestoreErrorMessage(e));
            }
          });
      }
    );
    return unsub;
  }, [authReady, userId, warehouseId, movementsReloadTick, reloadNonce, markCollectionBlocked, clearCollectionBlocked, notify]);

  // Initial paginated invoices load (one-time getDocs to save read quota)
  const refreshInvoices = useCallback(async () => {
    if (!warehouseId || !userId) return;
    try {
      const res = await fetchInvoicesPage(warehouseId, userId, INVOICE_PAGE_SIZE);
      clearCollectionBlocked('invoices');
      setInvoices(res.items);
      setInvoiceCursor(res.lastDoc);
      setHasMoreInvoices(res.hasMore);
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        markCollectionBlocked('invoices');
        return;
      }
      notify('error', parseFirestoreErrorMessage(err));
    }
  }, [warehouseId, userId, markCollectionBlocked, clearCollectionBlocked, notify]);

  useEffect(() => {
    if (!authReady || !userId || !warehouseId) return;
    void refreshInvoices();
  }, [authReady, userId, warehouseId, reloadNonce, refreshInvoices]);

  const loadMoreMovements = async () => {
    if (!warehouseId || !userId || !movementCursor) return;
    setLoadingMoreMovements(true);
    try {
      const res = await fetchMovementsPage(warehouseId, userId, MOVEMENT_PAGE_SIZE, movementCursor);
      setMovements((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...res.items.filter((i) => !seen.has(i.id))];
      });
      setMovementCursor(res.lastDoc);
      setHasMoreMovements(res.hasMore);
    } catch (err) {
      notify('error', parseFirestoreErrorMessage(err));
    } finally {
      setLoadingMoreMovements(false);
    }
  };

  const loadMoreInvoices = async () => {
    if (!warehouseId || !userId || !invoiceCursor) return;
    try {
      const res = await fetchInvoicesPage(warehouseId, userId, INVOICE_PAGE_SIZE, invoiceCursor);
      setInvoices((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...res.items.filter((i) => !seen.has(i.id))];
      });
      setInvoiceCursor(res.lastDoc);
      setHasMoreInvoices(res.hasMore);
    } catch (err) {
      notify('error', parseFirestoreErrorMessage(err));
    }
  };

  // Auth actions
  const handleSignIn = async () => {
    setLoginLoading(true);
    setLoginError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setLoginError(msg);
      }
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  // Warehouse actions
  const handleSelectWarehouse = async (wh: Warehouse) => {
    if (!userProfile) return;
    try {
      await setActiveWarehouse(userProfile.userId, wh.id);
      setActiveWarehouseState(wh);
      setUserProfile({ ...userProfile, activeWarehouseId: wh.id });
      notify('success', `Gudang aktif: ${wh.name}`);
    } catch (err) {
      notify('error', parseFirestoreErrorMessage(err));
    }
  };

  const handleCreateWarehouse = async (name: string) => {
    if (!userProfile) return;
    const wh = await createWarehouse(userProfile.userId, name);
    setWarehouses((prev) => [wh, ...prev]);
    setActiveWarehouseState(wh);
    setUserProfile({ ...userProfile, activeWarehouseId: wh.id });
    notify('success', `Gudang "${wh.name}" berhasil dibuat.`);
  };

  const handleJoinWarehouse = async (code: string) => {
    if (!userProfile) return;
    const wh = await joinWarehouseByCode(userProfile.userId, code);
    setWarehouses((prev) => (prev.some((w) => w.id === wh.id) ? prev : [wh, ...prev]));
    setActiveWarehouseState(wh);
    setUserProfile({ ...userProfile, activeWarehouseId: wh.id });
    notify('success', `Berhasil bergabung ke gudang "${wh.name}".`);
  };

  // Medicine CRUD
  const handleSaveMedicine = async (
    data: Omit<Medicine, 'id' | 'createdAt' | 'updatedAt' | '_stockKey'>,
    existingId?: string
  ) => {
    if (!warehouseId || !activeWarehouse || !userProfile) return;
    await saveMedicine(
      warehouseId,
      activeWarehouse.memberUids,
      data,
      { uid: userProfile.userId, name: userProfile.displayName },
      existingId
    );
    notify('success', existingId ? `Perubahan "${data.name}" disimpan.` : `"${data.name}" ditambahkan ke gudang.`);
  };

  const handleDeleteMedicine = async (med: Medicine) => {
    if (!warehouseId) return;
    try {
      await removeMedicine(warehouseId, med.id);
      notify('success', `"${med.name}" dihapus dari gudang.`);
    } catch (err) {
      notify('error', parseFirestoreErrorMessage(err));
    }
  };

  const handleQuickAdjust = async (med: Medicine, delta: number, reason: string) => {
    if (!warehouseId || !activeWarehouse || !userProfile) return;
    try {
      await quickAdjustStock(warehouseId, activeWarehouse.memberUids, med, delta, {
        type: 'ADJUST',
        reason,
        user: { uid: userProfile.userId, name: userProfile.displayName },
      });
      notify('success', `Stok ${med.name} diperbarui (${delta > 0 ? `+${delta}` : delta}).`);
    } catch (err) {
      notify('error', parseFirestoreErrorMessage(err));
    }
  };

  const handleOpname = async (med: Medicine, physicalStock: number, reason: string) => {
    if (!warehouseId || !activeWarehouse || !userProfile) return;
    const roundedPhysical = Math.max(0, Math.round(physicalStock));
    const delta = roundedPhysical - Math.round(med.stock);
    if (delta === 0) {
      notify('info', `Stok ${med.name} sudah sesuai.`);
      return;
    }
    try {
      await quickAdjustStock(warehouseId, activeWarehouse.memberUids, med, delta, {
        type: 'OPNAME',
        reason,
        user: { uid: userProfile.userId, name: userProfile.displayName },
      });
      notify('success', `Opname ${med.name}: ${med.stock} → ${roundedPhysical} ${med.unit}.`);
    } catch (err) {
      notify('error', parseFirestoreErrorMessage(err));
    }
  };

  // 2-step AI Invoice Commit (save medicines first so every invoice line has a valid medicineId)
  const handleCommitInvoice = async (
    invoice: Omit<InvoiceRecord, 'id' | 'createdAt' | 'updatedAt'>,
    items: InvoiceItem[]
  ) => {
    if (!warehouseId || !activeWarehouse || !userProfile) return;
    try {
      const actor = { uid: userProfile.userId, name: userProfile.displayName };
      const linkedItems: Array<{ item: InvoiceItem; medicineId: string }> = [];

      for (const item of items.slice(0, 40)) {
        const qty = Math.max(0, Math.round(Number(item.quantity) || 0));
        if (qty <= 0) continue;

        const existing = item.matchedMedicineId
          ? medicines.find((m) => m.id === item.matchedMedicineId)
          : undefined;

        const newBatch = {
          id: makeId('b'),
          batchNumber: item.batchNumber || invoice.invoiceNumber,
          expiryDate: item.expiryDate || '',
          quantity: qty,
          buyPrice: Math.round(item.buyPrice),
          supplier: invoice.supplierName,
          invoiceNumber: invoice.invoiceNumber,
          invoiceDateIso: invoice.invoiceDate,
          dueDateIso: invoice.dueDate,
        };

        if (existing) {
          const mergedBatches = sortBatchesFEFO([...(existing.batches || []), newBatch]);
          const nextStock = Math.round(existing.stock || 0) + qty;
          const pricing = calculateMedicinePricing({
            buyPrice: item.buyPrice || existing.buyPrice,
            buyDiscountPercent: item.discountPercent ?? existing.buyDiscountPercent,
            includeTax11: invoice.hasPpn11,
            marginPercent: existing.marginPercent || 25,
            unitsPerPack: item.unitsPerPack || existing.unitsPerPack || 1,
            hasCustomSellPrice: existing.hasCustomSellPrice,
            sellPrice: existing.sellPrice,
            hasCustomRetailPrice: existing.hasCustomRetailPrice,
            retailSellPrice: existing.retailSellPrice,
          });

          await saveMedicine(
            warehouseId,
            existing.memberUids?.length ? existing.memberUids : activeWarehouse.memberUids,
            {
              ...existing,
              stock: nextStock,
              buyPrice: Math.round(item.buyPrice || existing.buyPrice),
              buyDiscountPercent: item.discountPercent ?? existing.buyDiscountPercent,
              includeTax11: invoice.hasPpn11,
              sellPrice: Math.round(pricing.finalSellPrice),
              retailSellPrice: Math.round(pricing.finalRetailSellPrice),
              unitsPerPack: item.unitsPerPack || existing.unitsPerPack || 1,
              retailUnitName: item.retailUnitName || existing.retailUnitName || 'Strip',
              supplier: invoice.supplierName || existing.supplier,
              pbfDiscountStatus: item.discountPercent > 0 ? 'DISCOUNTED' : existing.pbfDiscountStatus || 'UNRECORDED',
              pbfDiscountPercent: item.discountPercent || existing.pbfDiscountPercent,
              pbfHnaPerUnit: pricing.effectiveCostPerPack,
              pbfDiscountSupplier: invoice.supplierName,
              pbfDiscountUpdatedAtMillis: Date.now(),
              batches: mergedBatches,
            },
            actor,
            existing.id
          );

          await recordStockMovement(warehouseId, activeWarehouse.memberUids, {
            medicineId: existing.id,
            medicineName: existing.name,
            delta: qty,
            reason: `[IN ${invoice.invoiceNumber}] Faktur ${invoice.supplierName}`.slice(0, 160),
            batchNumber: newBatch.batchNumber,
            actorUid: actor.uid,
            actorName: actor.name,
          });

          linkedItems.push({ item: { ...item, quantity: qty }, medicineId: existing.id });
        } else {
          const pricing = calculateMedicinePricing({
            buyPrice: item.buyPrice,
            buyDiscountPercent: item.discountPercent || 0,
            includeTax11: invoice.hasPpn11,
            marginPercent: 25,
            unitsPerPack: Math.max(1, item.unitsPerPack || 1),
            hasCustomSellPrice: false,
            sellPrice: 0,
            hasCustomRetailPrice: false,
            retailSellPrice: 0,
          });

          const newMedId = await saveMedicine(
            warehouseId,
            activeWarehouse.memberUids,
            {
              name: item.name,
              category: item.category || 'Obat Bebas',
              manufacturer: item.manufacturer || '',
              supplier: invoice.supplierName,
              unit: item.unit || 'Box',
              stock: qty,
              minStock: 5,
              buyPrice: Math.round(item.buyPrice),
              buyDiscountPercent: item.discountPercent || 0,
              includeTax11: invoice.hasPpn11,
              marginPercent: 25,
              sellPrice: Math.round(pricing.finalSellPrice),
              hasCustomSellPrice: false,
              unitsPerPack: Math.max(1, item.unitsPerPack || 1),
              retailUnitName: item.retailUnitName || 'Strip',
              retailSellPrice: Math.round(pricing.finalRetailSellPrice),
              hasCustomRetailPrice: false,
              pbfDiscountStatus: item.discountPercent > 0 ? 'DISCOUNTED' : 'UNRECORDED',
              pbfDiscountPercent: item.discountPercent || 0,
              pbfHnaPerUnit: pricing.effectiveCostPerPack,
              pbfDiscountSupplier: invoice.supplierName,
              pbfDiscountUpdatedAtMillis: item.discountPercent > 0 ? Date.now() : 0,
              batches: [newBatch],
            },
            actor,
            undefined,
            `[IN ${invoice.invoiceNumber}] Faktur ${invoice.supplierName}`.slice(0, 160)
          );

          linkedItems.push({ item: { ...item, quantity: qty }, medicineId: newMedId });
        }
      }

      const invId = await saveInvoice(
        warehouseId,
        activeWarehouse.memberUids,
        invoice,
        actor,
        linkedItems
      );

      setInvoices((prev) => [
        { ...invoice, id: invId, createdAt: Date.now(), updatedAt: Date.now() },
        ...prev,
      ]);
      notify('success', `Faktur ${invoice.invoiceNumber} & ${linkedItems.length} item berhasil masuk ke gudang.`);
    } catch (err) {
      notify('error', parseFirestoreErrorMessage(err));
      throw err;
    }
  };

  const handleToggleInvoiceStatus = async (inv: InvoiceRecord, nextStatus: InvoicePaymentStatus) => {
    if (!warehouseId) return;
    try {
      const { updateInvoicePaymentStatus } = await import('./lib/firestoreRepo');
      await updateInvoicePaymentStatus(warehouseId, inv.id, nextStatus);
      setInvoices((prev) =>
        prev.map((i) =>
          i.id === inv.id
            ? { ...i, paymentStatus: nextStatus, paidAt: nextStatus === 'PAID' ? new Date().toISOString() : null }
            : i
        )
      );
      notify('success', `Status faktur ${inv.invoiceNumber}: ${nextStatus === 'PAID' ? 'Lunas' : 'Belum lunas'}.`);
    } catch (err) {
      notify('error', parseFirestoreErrorMessage(err));
    }
  };

  const handleDeleteInvoice = async (inv: InvoiceRecord) => {
    if (!warehouseId) return;
    try {
      await deleteInvoice(warehouseId, inv.id);
      setInvoices((prev) => prev.filter((i) => i.id !== inv.id));
      notify('success', `Arsip faktur ${inv.invoiceNumber} dihapus.`);
    } catch (err) {
      notify('error', parseFirestoreErrorMessage(err));
    }
  };

  // POS Checkout (Firestore enforces integer stock & non-zero integer delta; buffer partial retail units locally)
  const handlePOSCheckout = async (payload: {
    cart: CartItem[];
    paymentMethod: PosReceipt['paymentMethod'];
    customerName: string;
    discount: number;
    cashReceived: number;
    changeAmount: number;
    receiptNumber: string;
  }) => {
    if (!warehouseId || !activeWarehouse || !userProfile) return;
    const actor = { uid: userProfile.userId, name: userProfile.displayName };
    const accKey = `apotekku_retail_acc_${warehouseId}`;
    let retailAcc: Record<string, number> = {};
    try {
      const raw = localStorage.getItem(accKey);
      if (raw) retailAcc = JSON.parse(raw) as Record<string, number>;
    } catch {
      retailAcc = {};
    }

    for (const item of payload.cart) {
      const med = medicines.find((m) => m.id === item.medicineId);
      if (!med) continue;

      let deductPacks = 0;
      if (item.isRetail) {
        const packSize = Math.max(1, item.unitsPerPack);
        const totalRetail = (Number(retailAcc[med.id]) || 0) + Math.max(0, Math.round(item.quantity));
        deductPacks = Math.floor(totalRetail / packSize);
        retailAcc[med.id] = totalRetail % packSize;
      } else {
        deductPacks = Math.max(0, Math.round(item.quantity));
      }

      if (deductPacks <= 0) continue;

      const before = Math.max(0, Math.round(med.stock));
      const after = Math.max(0, before - deductPacks);
      const actualDelta = after - before;
      if (actualDelta === 0) continue;

      const { batches: updatedBatches, usedBatch } = deductBatchesFEFO(
        med.batches || [],
        deductPacks
      );

      await saveMedicine(
        warehouseId,
        med.memberUids?.length ? med.memberUids : activeWarehouse.memberUids,
        {
          ...med,
          stock: after,
          batches: updatedBatches,
        },
        actor,
        med.id
      );

      await recordStockMovement(warehouseId, activeWarehouse.memberUids, {
        medicineId: med.id,
        medicineName: med.name,
        delta: actualDelta,
        reason: `[POS ${payload.receiptNumber} ${payload.paymentMethod}] ${payload.customerName}${item.isRetail ? ' (ecer)' : ''}`.slice(0, 160),
        batchNumber: usedBatch || item.batchNumber || '',
        actorUid: actor.uid,
        actorName: actor.name,
      });
    }

    try {
      localStorage.setItem(accKey, JSON.stringify(retailAcc));
    } catch {
      // ignore storage errors
    }
  };

  // Alert badges for sidebar
  const { edAlertCount, lowStockCount } = useMemo(() => {
    let ed = 0;
    let low = 0;
    for (const m of medicines) {
      if ((Number(m.stock) || 0) <= (Number(m.minStock) || 0)) low += 1;
      const st = getExpiryStatus(getEarliestBatch(m)?.expiryDate);
      if (st === 'EXPIRED' || st === 'CRITICAL_30' || st === 'WARNING_90') ed += 1;
    }
    return { edAlertCount: ed, lowStockCount: low };
  }, [medicines]);

  // Loading gate
  if (!authReady || loadingWarehouse) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 gap-3">
        <Loader2 className="w-7 h-7 animate-spin text-emerald-700 dark:text-emerald-400" />
        <p className="text-sm font-medium">Menyiapkan ApotekKu...</p>
      </div>
    );
  }

  // Unauthenticated gate
  if (!userProfile) {
    return (
      <>
        <LoginView onSignIn={handleSignIn} loading={loginLoading} error={loginError} />
        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  // Warehouse selection / onboarding gate
  if (!activeWarehouse) {
    return (
      <>
        <WarehouseOnboarding
          displayName={userProfile.displayName}
          warehouses={warehouses}
          onSelect={handleSelectWarehouse}
          onCreate={handleCreateWarehouse}
          onJoin={handleJoinWarehouse}
          onSignOut={handleSignOut}
        />
        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  return (
    <>
      <AppShell
        activeView={activeView}
        onNavigate={setActiveView}
        user={userProfile}
        warehouse={activeWarehouse}
        warehouses={warehouses}
        onSwitchWarehouse={(wh) => void handleSelectWarehouse(wh)}
        onSignOut={() => void handleSignOut()}
        edAlertCount={edAlertCount}
        lowStockCount={lowStockCount}
      >
        {blockedCollections.length > 0 && (
          <div className="mb-5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3.5 text-sm text-amber-900 dark:text-amber-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="font-semibold">
                Akses data gudang dibatasi oleh aturan keamanan Firestore
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300/90 leading-relaxed">
                Koleksi yang ditolak: <span className="font-mono">{blockedCollections.join(', ')}</span> pada gudang{' '}
                <span className="font-mono">{activeWarehouse.id}</span> (UID Anda:{' '}
                <span className="font-mono">{userProfile.userId}</span>{' '}
                &middot;{' '}
                {activeWarehouse.memberUids.includes(userProfile.userId)
                  ? 'terdaftar di memberUids'
                  : 'belum terdaftar di memberUids'}
                ). Sesuai permintaan, aturan keamanan Firestore tidak diubah otomatis. Pastikan aturan subkoleksi di proyek Firebase mengizinkan anggota/pemilik gudang ini, atau pilih/buat gudang lain.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await auth.currentUser?.getIdToken(true);
                    setBlockedCollections([]);
                    setReloadNonce((n) => n + 1);
                  } catch (err) {
                    notify('error', parseFirestoreErrorMessage(err));
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Coba Lagi
              </button>
              <button
                type="button"
                onClick={() => setActiveView('sync')}
                className="px-3 py-1.5 rounded-lg border border-amber-400 dark:border-amber-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Kelola Gudang
              </button>
            </div>
          </div>
        )}

        {activeView === 'dashboard' && (
          <DashboardView
            medicines={medicines}
            invoices={invoices}
            warehouseName={activeWarehouse.name}
            loading={loadingMedicines}
            onNavigate={setActiveView}
            onAddMedicine={() => {
              setEditingMed(null);
              setPrefillScan(null);
              setMedModalOpen(true);
            }}
          />
        )}

        {activeView === 'inventory' && (
          <InventoryView
            medicines={medicines}
            warehouseName={activeWarehouse.name}
            loading={loadingMedicines}
            onAdd={() => {
              setEditingMed(null);
              setPrefillScan(null);
              setMedModalOpen(true);
            }}
            onEdit={(med) => {
              setEditingMed(med);
              setPrefillScan(null);
              setMedModalOpen(true);
            }}
            onDelete={handleDeleteMedicine}
            onQuickAdjust={handleQuickAdjust}
            onOpenScan={() => setActiveView('scan')}
          />
        )}

        {activeView === 'scan' && (
          <AIScanView
            medicines={medicines}
            invoices={invoices}
            hasMoreInvoices={hasMoreInvoices}
            onLoadMoreInvoices={loadMoreInvoices}
            onCommitInvoice={handleCommitInvoice}
            onToggleInvoiceStatus={handleToggleInvoiceStatus}
            onDeleteInvoice={handleDeleteInvoice}
            onUsePackagingScan={(scan) => {
              setEditingMed(null);
              setPrefillScan(scan);
              setMedModalOpen(true);
            }}
            onNotify={notify}
          />
        )}

        {activeView === 'suppliers' && (
          <SuppliersView
            warehouseId={activeWarehouse.id}
            warehouseName={activeWarehouse.name}
            medicines={medicines}
            invoices={invoices}
            pharmacistName={userProfile.displayName}
            onNotify={notify}
          />
        )}

        {activeView === 'monitor' && (
          <MonitorView
            medicines={medicines}
            onSaveOpname={handleOpname}
            onNavigateSuppliers={() => setActiveView('suppliers')}
          />
        )}

        {activeView === 'reports' && (
          <ReportsView
            warehouseName={activeWarehouse.name}
            medicines={medicines}
            movements={movements}
            hasMoreMovements={hasMoreMovements}
            loadingMore={loadingMoreMovements}
            onLoadMore={loadMoreMovements}
            onRefresh={() => {
              setMovementsReloadTick((t) => t + 1);
              void refreshInvoices();
            }}
          />
        )}

        {activeView === 'pos' && (
          <POSView
            warehouseId={activeWarehouse.id}
            warehouseName={activeWarehouse.name}
            cashierName={userProfile.displayName}
            medicines={medicines}
            onCheckout={handlePOSCheckout}
            onNotify={notify}
          />
        )}

        {activeView === 'sync' && (
          <SyncView
            user={userProfile}
            warehouse={activeWarehouse}
            warehouses={warehouses}
            onSwitchWarehouse={handleSelectWarehouse}
            onCreateWarehouse={handleCreateWarehouse}
            onJoinWarehouse={handleJoinWarehouse}
            onNotify={notify}
          />
        )}
      </AppShell>

      {medModalOpen && (
        <MedicineFormModal
          initial={editingMed}
          prefillScan={prefillScan}
          onClose={() => {
            setMedModalOpen(false);
            setEditingMed(null);
            setPrefillScan(null);
          }}
          onSave={handleSaveMedicine}
        />
      )}

      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ApotekKuApp />
    </ErrorBoundary>
  );
}
