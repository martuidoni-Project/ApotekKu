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
import { deductBatchesFEFO, makeId } from './lib/pricing';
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
            onCheckout={handlePOSCheckout}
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
