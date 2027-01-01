import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import {
  auth,
  googleProvider,
  parseFirestoreErrorMessage,
  testFirestoreConnection,
} from './lib/firebase';
import {
  createWarehouse,
  deleteStockMovementsForReceipts,
  fetchMedicinesFromServer,
  getOrCreateUserProfile,
  getWarehouseById,
  isPermissionDeniedError,
  joinWarehouseByCode,
  listUserWarehouses,
  recordStockMovement,
  saveMedicine,
  setActiveWarehouse,
  subscribeMedicines,
} from './lib/firestoreRepo';
import { deductBatchesFEFO, makeId, sortBatchesFEFO } from './lib/pricing';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastStack, type ToastKind, type ToastMessage } from './components/Toast';
import { LoginView, WarehouseOnboarding } from './components/AuthGate';
import { AppShell } from './components/AppShell';
import { POSView } from './views/POSView';
import type { CartItem, Medicine, PosReceipt, UserProfile, Warehouse } from './types/apotek';

function ApotekKuCashierApp() {
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [activeWarehouse, setActiveWarehouseState] = useState<Warehouse | null>(null);
  const [loadingWarehouse, setLoadingWarehouse] = useState(false);

  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [loadingMedicines, setLoadingMedicines] = useState(false);
  const [catalogBlocked, setCatalogBlocked] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [retailSoldMap, setRetailSoldMap] = useState<Record<string, number>>({});

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((kind: ToastKind, text: string) => {
    const id = makeId('t');
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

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

  // Live subscribe to ALL sellable items from the Android APK warehouse (no limit, filtered by memberUids)
  const warehouseId = activeWarehouse?.id || null;
  const userId = userProfile?.userId || null;

  useEffect(() => {
    if (!warehouseId) {
      setRetailSoldMap({});
      return;
    }
    try {
      const raw = localStorage.getItem(`apotekku_retail_acc_${warehouseId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const clean: Record<string, number> = {};
        for (const [k, v] of Object.entries(parsed)) {
          const n = Math.max(0, Math.round(Number(v) || 0));
          if (n > 0) clean[k] = n;
        }
        setRetailSoldMap(clean);
      } else {
        setRetailSoldMap({});
      }
    } catch {
      setRetailSoldMap({});
    }
  }, [warehouseId]);

  useEffect(() => {
    if (!authReady || !userId || !warehouseId) return;
    setLoadingMedicines(true);
    setCatalogBlocked(false);
    const unsub = subscribeMedicines(
      warehouseId,
      userId,
      (items) => {
        setCatalogBlocked(false);
        setMedicines(items);
        setLoadingMedicines(false);
      },
      (err) => {
        setLoadingMedicines(false);
        if (isPermissionDeniedError(err)) {
          setCatalogBlocked(true);
          return;
        }
        notify('error', parseFirestoreErrorMessage(err));
      }
    );
    return unsub;
  }, [authReady, userId, warehouseId, reloadNonce, notify]);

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

  const handleSelectWarehouse = async (wh: Warehouse) => {
    if (!userProfile) return;
    try {
      await setActiveWarehouse(userProfile.userId, wh.id);
      setActiveWarehouseState(wh);
      setUserProfile({ ...userProfile, activeWarehouseId: wh.id });
      notify('success', `Apotek aktif: ${wh.name}`);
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
    notify('success', `Apotek "${wh.name}" berhasil dibuat.`);
  };

  const handleJoinWarehouse = async (code: string) => {
    if (!userProfile) return;
    const wh = await joinWarehouseByCode(userProfile.userId, code);
    setWarehouses((prev) => (prev.some((w) => w.id === wh.id) ? prev : [wh, ...prev]));
    setActiveWarehouseState(wh);
    setUserProfile({ ...userProfile, activeWarehouseId: wh.id });
    notify('success', `Terhubung ke "${wh.name}".`);
  };

  // POS checkout: record receipt locally and sync pack deduction to Firestore when stock > 0
  const handlePOSCheckout = async (payload: {
    cart: CartItem[];
    paymentMethod: PosReceipt['paymentMethod'];
    customerName: string;
    discount: number;
    cashReceived: number;
    changeAmount: number;
    receiptNumber: string;
  }): Promise<string[]> => {
    if (!warehouseId || !activeWarehouse || !userProfile) return [];
    const actor = { uid: userProfile.userId, name: userProfile.displayName };
    const accKey = `apotekku_retail_acc_${warehouseId}`;
    const retailAcc: Record<string, number> = { ...retailSoldMap };
    const workingMedState: Record<string, Medicine> = {};
    const movementIds: string[] = [];

    for (const item of payload.cart) {
      const baseMed = workingMedState[item.medicineId] || medicines.find((m) => m.id === item.medicineId);
      if (!baseMed) continue;

      const before = Math.max(0, Math.round(baseMed.stock));
      let deductPacks = 0;

      if (item.isRetail) {
        if (before <= 0) {
          // Do not accumulate retail debt when warehouse stock is already 0
          continue;
        }
        const packSize = Math.max(1, item.unitsPerPack);
        const totalRetail = (Number(retailAcc[baseMed.id]) || 0) + Math.max(0, Math.round(item.quantity));
        deductPacks = Math.floor(totalRetail / packSize);
        const remainder = totalRetail % packSize;
        if (remainder > 0) retailAcc[baseMed.id] = remainder;
        else delete retailAcc[baseMed.id];
      } else {
        deductPacks = Math.max(0, Math.round(item.quantity));
      }

      if (deductPacks <= 0) continue;

      const after = Math.max(0, before - deductPacks);
      const actualDelta = after - before;
      if (actualDelta === 0) continue;

      if (after <= 0) {
        delete retailAcc[baseMed.id];
      }

      const { batches: updatedBatches, usedBatch } = deductBatchesFEFO(
        baseMed.batches || [],
        deductPacks
      );

      const updatedMed: Medicine = {
        ...baseMed,
        stock: after,
        batches: updatedBatches,
      };
      workingMedState[baseMed.id] = updatedMed;

      await saveMedicine(
        warehouseId,
        baseMed.memberUids?.length ? baseMed.memberUids : activeWarehouse.memberUids,
        updatedMed,
        actor,
        baseMed.id
      );

      const moveId = await recordStockMovement(warehouseId, activeWarehouse.memberUids, {
        medicineId: baseMed.id,
        medicineName: baseMed.name,
        delta: actualDelta,
        reason: `[POS ${payload.receiptNumber} ${payload.paymentMethod}] ${payload.customerName}${item.isRetail ? ' (ecer)' : ''}`.slice(0, 160),
        batchNumber: usedBatch || item.batchNumber || '',
        actorUid: actor.uid,
        actorName: actor.name,
      });
      if (moveId) movementIds.push(moveId);
    }

    setRetailSoldMap(retailAcc);
    try {
      localStorage.setItem(accKey, JSON.stringify(retailAcc));
    } catch {
      // ignore storage errors
    }
    return movementIds;
  };

  const handleDeleteReceipts = async (
    targets: PosReceipt[]
  ): Promise<{ deletedCount: number; permissionDenied: boolean }> => {
    if (!warehouseId || !userProfile || targets.length === 0) {
      return { deletedCount: 0, permissionDenied: false };
    }
    return deleteStockMovementsForReceipts(warehouseId, userProfile.userId, targets);
  };

  // Cancel a completed POS order and restore both pack and loose retail stock to Firestore
  const handleCancelOrder = async (
    receipt: PosReceipt
  ): Promise<{ restoredItems: number; restoredPacks: number }> => {
    if (!warehouseId || !activeWarehouse || !userProfile) {
      throw new Error('Akun atau gudang belum siap.');
    }
    const actor = { uid: userProfile.userId, name: userProfile.displayName };
    const accKey = `apotekku_retail_acc_${warehouseId}`;
    const retailAcc: Record<string, number> = { ...retailSoldMap };
    const workingMedState: Record<string, Medicine> = {};
    let restoredItems = 0;
    let restoredPacks = 0;

    for (const item of receipt.items) {
      const baseMed =
        workingMedState[item.medicineId] || medicines.find((m) => m.id === item.medicineId);
      if (!baseMed) continue;

      const qty = Math.max(0, Math.round(item.quantity));
      if (qty <= 0) continue;

      const packSize = Math.max(1, Math.floor(Number(item.unitsPerPack ?? baseMed.unitsPerPack) || 1));
      const beforePacks = Math.max(0, Math.round(baseMed.stock));
      let afterPacks = beforePacks;

      if (item.isRetail && packSize > 1) {
        const soldLoose = Math.max(0, Math.round(retailAcc[baseMed.id] || 0));
        const currentTotalRetail = beforePacks * packSize - soldLoose;
        const newTotalRetail = currentTotalRetail + qty;
        afterPacks = Math.ceil(newTotalRetail / packSize);
        const newSoldLoose = afterPacks * packSize - newTotalRetail;
        if (newSoldLoose > 0) retailAcc[baseMed.id] = newSoldLoose;
        else delete retailAcc[baseMed.id];
      } else {
        afterPacks = beforePacks + qty;
      }

      const packDelta = afterPacks - beforePacks;
      restoredItems += 1;
      if (packDelta <= 0) continue;

      restoredPacks += packDelta;
      const updatedBatches = sortBatchesFEFO([...(baseMed.batches || [])]);
      const targetBatchNumber = (item.batchNumber || updatedBatches[0]?.batchNumber || 'BATAL-POS').trim();
      const idx = updatedBatches.findIndex((b) => b.batchNumber === targetBatchNumber);
      if (idx >= 0) {
        updatedBatches[idx] = {
          ...updatedBatches[idx],
          quantity: Math.max(0, Math.round(updatedBatches[idx].quantity) + packDelta),
        };
      } else {
        updatedBatches.push({
          id: makeId('b'),
          batchNumber: targetBatchNumber,
          expiryDate: updatedBatches[0]?.expiryDate || '',
          quantity: packDelta,
          buyPrice: baseMed.buyPrice,
        });
      }

      const updatedMed: Medicine = {
        ...baseMed,
        stock: afterPacks,
        batches: sortBatchesFEFO(updatedBatches),
      };
      workingMedState[baseMed.id] = updatedMed;

      await saveMedicine(
        warehouseId,
        baseMed.memberUids?.length ? baseMed.memberUids : activeWarehouse.memberUids,
        updatedMed,
        actor,
        baseMed.id
      );

      await recordStockMovement(warehouseId, activeWarehouse.memberUids, {
        medicineId: baseMed.id,
        medicineName: baseMed.name,
        delta: packDelta,
        reason: `[BATAL POS ${receipt.receiptNumber}] ${receipt.customerName}${item.isRetail ? ' (ecer)' : ''}`.slice(0, 160),
        batchNumber: targetBatchNumber,
        actorUid: actor.uid,
        actorName: actor.name,
      });
    }

    setRetailSoldMap(retailAcc);
    try {
      localStorage.setItem(accKey, JSON.stringify(retailAcc));
    } catch {
      // ignore storage errors
    }

    return { restoredItems, restoredPacks };
  };

  const handleSyncFromServer = async (): Promise<number> => {
    if (!warehouseId || !userProfile) {
      throw new Error('Akun atau gudang belum siap.');
    }
    await auth.currentUser?.getIdToken(true);
    const fresh = await fetchMedicinesFromServer(warehouseId, userProfile.userId);
    setMedicines(fresh);
    setCatalogBlocked(false);
    return fresh.length;
  };

  if (!authReady || loadingWarehouse) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 gap-3">
        <Loader2 className="w-7 h-7 animate-spin text-emerald-700 dark:text-emerald-400" />
        <p className="text-sm font-medium">Menyiapkan ApotekKu Kasir...</p>
      </div>
    );
  }

  if (!userProfile) {
    return (
      <>
        <LoginView onSignIn={handleSignIn} loading={loginLoading} error={loginError} />
        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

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
        user={userProfile}
        warehouse={activeWarehouse}
        warehouses={warehouses}
        onSwitchWarehouse={(wh) => void handleSelectWarehouse(wh)}
        onSignOut={() => void handleSignOut()}
      >
        {catalogBlocked && (
          <div className="mb-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
            <span>
              Gagal memuat daftar barang dari Firestore karena aturan keamanan membatasi akses akun ini.
            </span>
            <button
              type="button"
              onClick={async () => {
                await auth.currentUser?.getIdToken(true);
                setCatalogBlocked(false);
                setReloadNonce((n) => n + 1);
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold whitespace-nowrap cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {loadingMedicines && medicines.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-700 dark:text-emerald-400" />
            <p className="text-sm">Memuat daftar barang dari aplikasi Android...</p>
          </div>
        ) : (
          <POSView
            warehouseId={activeWarehouse.id}
            warehouseName={activeWarehouse.name}
            cashierName={userProfile.displayName}
            medicines={medicines}
            retailSoldMap={retailSoldMap}
            onCheckout={handlePOSCheckout}
            onDeleteReceipts={handleDeleteReceipts}
            onCancelOrder={handleCancelOrder}
            onSyncFromServer={handleSyncFromServer}
            onNotify={notify}
          />
        )}
      </AppShell>

      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ApotekKuCashierApp />
    </ErrorBoundary>
  );
}
