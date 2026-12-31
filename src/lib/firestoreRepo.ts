import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  serverTimestamp,
  writeBatch,
  arrayUnion,
  onSnapshot,
  type DocumentSnapshot,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { generateInviteCode, makeId, sortBatchesFEFO, toMillis } from './pricing';
import type {
  InvoiceItem,
  InvoicePaymentStatus,
  InvoiceRecord,
  Medicine,
  MedicineBatch,
  StockMovement,
  UserProfile,
  Warehouse,
} from '../types/apotek';

// --- Defensive mappers compatible with Android ApotekKu docs ---

function mapBatch(raw: unknown, idx: number): MedicineBatch {
  const b = (raw || {}) as Record<string, unknown>;
  return {
    id: String(b.id || `batch_${idx}`),
    batchNumber: String(b.batchNumber ?? b.batch ?? b.noBatch ?? '-'),
    expiryDate: String(b.expiryDate ?? b.expiredDate ?? b.ed ?? ''),
    quantity: Number(b.quantity ?? b.qty ?? b.stok ?? b.stock ?? 0) || 0,
    buyPrice: b.buyPrice !== undefined ? Number(b.buyPrice) : undefined,
    supplier: b.supplier ? String(b.supplier) : undefined,
    invoiceNumber: b.invoiceNumber ? String(b.invoiceNumber) : undefined,
    receivedAt: b.receivedAt ? String(b.receivedAt) : undefined,
  };
}

export function mapMedicineDoc(snap: QueryDocumentSnapshot | DocumentSnapshot): Medicine {
  const d = (snap.data() || {}) as Record<string, unknown>;
  const stockKey: 'stock' | 'stok' = 'stok' in d && !('stock' in d) ? 'stok' : 'stock';
  const rawBatches = Array.isArray(d.batches) ? d.batches : [];
  let batches = sortBatchesFEFO(rawBatches.map(mapBatch));
  if (batches.length === 0 && (d.expiryDate || d.expiredDate || d.batchNumber)) {
    const qty = Number(d.stock ?? d.stok ?? d.quantity ?? 0) || 0;
    if (qty > 0 || d.expiryDate || d.expiredDate) {
      batches = [
        {
          id: 'default_batch',
          batchNumber: String(d.batchNumber ?? d.batch ?? 'AWAL'),
          expiryDate: String(d.expiryDate ?? d.expiredDate ?? ''),
          quantity: qty,
        },
      ];
    }
  }

  return {
    id: snap.id,
    name: String(d.name ?? d.nama ?? 'Tanpa Nama'),
    genericName: d.genericName ? String(d.genericName) : undefined,
    category: String(d.category ?? d.kategori ?? 'Lainnya'),
    manufacturer: String(d.manufacturer ?? d.pabrik ?? ''),
    supplier: d.supplier ? String(d.supplier) : d.pbfDiscountSupplier ? String(d.pbfDiscountSupplier) : undefined,
    barcode: d.barcode ? String(d.barcode) : undefined,
    registrationNumber: d.registrationNumber ? String(d.registrationNumber) : undefined,
    dosageForm: d.dosageForm ? String(d.dosageForm) : undefined,
    unit: String(d.unit ?? d.satuan ?? 'Box'),
    stock: Number(d.stock ?? d.stok ?? d.quantity ?? 0) || 0,
    minStock: Number(d.minStock ?? d.minimumStock ?? d.stokMinimum ?? 5) || 0,
    buyPrice: Number(d.buyPrice ?? d.purchasePrice ?? d.hna ?? d.hargaBeli ?? 0) || 0,
    buyDiscountPercent: Number(d.buyDiscountPercent ?? d.discountPercent ?? 0) || 0,
    includeTax11: Boolean(d.includeTax11 ?? false),
    marginPercent: Number(d.marginPercent ?? 25) || 0,
    sellPrice: Number(d.sellPrice ?? d.hargaJual ?? 0) || 0,
    hasCustomSellPrice: Boolean(d.hasCustomSellPrice ?? false),
    unitsPerPack: Math.max(1, Number(d.unitsPerPack ?? d.isiPerKemasan ?? 1) || 1),
    retailUnitName: String(d.retailUnitName ?? d.satuanEceran ?? 'Strip'),
    retailSellPrice: Number(d.retailSellPrice ?? d.hargaEceran ?? 0) || 0,
    hasCustomRetailPrice: Boolean(d.hasCustomRetailPrice ?? false),
    pbfDiscountStatus: d.pbfDiscountStatus ? String(d.pbfDiscountStatus) : 'NONE',
    pbfDiscountPercent: Number(d.pbfDiscountPercent ?? 0) || 0,
    pbfHnaPerUnit: Number(d.pbfHnaPerUnit ?? 0) || 0,
    pbfDiscountSupplier: d.pbfDiscountSupplier ? String(d.pbfDiscountSupplier) : undefined,
    batches,
    notes: d.notes ? String(d.notes) : d.catatan ? String(d.catatan) : undefined,
    location: d.location ? String(d.location) : d.rak ? String(d.rak) : undefined,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    _stockKey: stockKey,
  };
}

export function mapMovementDoc(snap: QueryDocumentSnapshot | DocumentSnapshot): StockMovement {
  const d = (snap.data() || {}) as Record<string, unknown>;
  const qtyDelta = Number(d.quantityDelta ?? d.delta ?? d.quantityChange ?? d.quantity ?? 0) || 0;
  return {
    id: snap.id,
    medicineId: String(d.medicineId ?? ''),
    medicineName: String(d.medicineName ?? d.namaObat ?? 'Obat'),
    type: String(d.type ?? d.movementType ?? 'ADJUST'),
    quantityDelta: qtyDelta,
    quantityBefore: d.quantityBefore !== undefined ? Number(d.quantityBefore) : undefined,
    quantityAfter: d.quantityAfter !== undefined ? Number(d.quantityAfter) : undefined,
    unit: String(d.unit ?? d.satuan ?? 'Box'),
    batchNumber: d.batchNumber ? String(d.batchNumber) : undefined,
    expiryDate: d.expiryDate ? String(d.expiryDate) : undefined,
    unitPrice: d.unitPrice !== undefined ? Number(d.unitPrice) : d.price !== undefined ? Number(d.price) : undefined,
    totalPrice: d.totalPrice !== undefined ? Number(d.totalPrice) : undefined,
    reason: d.reason ? String(d.reason) : undefined,
    note: d.note ? String(d.note) : d.notes ? String(d.notes) : undefined,
    supplier: d.supplier ? String(d.supplier) : undefined,
    invoiceNumber: d.invoiceNumber ? String(d.invoiceNumber) : undefined,
    performedBy: d.performedBy ? String(d.performedBy) : undefined,
    performedByUid: d.performedByUid ? String(d.performedByUid) : undefined,
    saleGroupId: d.saleGroupId ? String(d.saleGroupId) : undefined,
    receiptNumber: d.receiptNumber ? String(d.receiptNumber) : undefined,
    paymentMethod: d.paymentMethod ? String(d.paymentMethod) : undefined,
    customerName: d.customerName ? String(d.customerName) : undefined,
    cashReceived: d.cashReceived !== undefined ? Number(d.cashReceived) : undefined,
    changeAmount: d.changeAmount !== undefined ? Number(d.changeAmount) : undefined,
    isRetail: d.isRetail !== undefined ? Boolean(d.isRetail) : undefined,
    unitsSold: d.unitsSold !== undefined ? Number(d.unitsSold) : undefined,
    createdAt: d.createdAt,
    timestamp: Number(d.timestamp) || toMillis(d.createdAt) || Date.now(),
  };
}

export function mapInvoiceDoc(snap: QueryDocumentSnapshot | DocumentSnapshot): InvoiceRecord {
  const d = (snap.data() || {}) as Record<string, unknown>;
  const rawItems = Array.isArray(d.items) ? d.items : [];
  const items: InvoiceItem[] = rawItems.map((it, idx) => {
    const r = (it || {}) as Record<string, unknown>;
    return {
      id: String(r.id || `item_${idx}`),
      rawName: String(r.rawName ?? r.name ?? ''),
      name: String(r.name ?? r.rawName ?? 'Item'),
      manufacturer: r.manufacturer ? String(r.manufacturer) : undefined,
      category: r.category ? String(r.category) : undefined,
      batchNumber: String(r.batchNumber ?? ''),
      expiryDate: String(r.expiryDate ?? ''),
      quantity: Number(r.quantity ?? 0) || 0,
      unit: String(r.unit ?? 'Box'),
      buyPrice: Number(r.buyPrice ?? 0) || 0,
      discountPercent: Number(r.discountPercent ?? 0) || 0,
      taxIncluded: Boolean(r.taxIncluded ?? d.hasPpn11 ?? false),
      subtotal: Number(r.subtotal ?? 0) || 0,
      unitsPerPack: Math.max(1, Number(r.unitsPerPack ?? 1) || 1),
      retailUnitName: String(r.retailUnitName ?? 'Strip'),
      matchedMedicineId: r.matchedMedicineId ? String(r.matchedMedicineId) : undefined,
    };
  });

  const statusRaw = String(d.paymentStatus ?? d.statusBayar ?? 'UNPAID').toUpperCase();
  const paymentStatus: InvoicePaymentStatus =
    statusRaw === 'PAID' || statusRaw === 'LUNAS'
      ? 'PAID'
      : statusRaw === 'PARTIAL'
      ? 'PARTIAL'
      : 'UNPAID';

  return {
    id: snap.id,
    invoiceNumber: String(d.invoiceNumber ?? d.noFaktur ?? snap.id),
    supplierName: String(d.supplierName ?? d.supplier ?? 'PBF Umum'),
    invoiceDate: String(d.invoiceDate ?? d.tanggal ?? ''),
    dueDate: d.dueDate ? String(d.dueDate) : d.jatuhTempo ? String(d.jatuhTempo) : undefined,
    paymentTerms: d.paymentTerms ? String(d.paymentTerms) : undefined,
    paymentStatus,
    paidAt: d.paidAt ? String(d.paidAt) : null,
    hasPpn11: Boolean(d.hasPpn11 ?? d.includeTax11 ?? false),
    subtotal: Number(d.subtotal ?? 0) || 0,
    totalDiscount: Number(d.totalDiscount ?? 0) || 0,
    ppnAmount: Number(d.ppnAmount ?? 0) || 0,
    grandTotal: Number(d.grandTotal ?? d.total ?? 0) || 0,
    notes: d.notes ? String(d.notes) : undefined,
    pageCount: d.pageCount !== undefined ? Number(d.pageCount) : 1,
    items,
    createdBy: d.createdBy ? String(d.createdBy) : undefined,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

// --- User & Warehouse Operations ---

export async function getOrCreateUserProfile(user: {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      return {
        userId: String(data.userId ?? user.uid),
        displayName: String(data.displayName ?? user.displayName ?? user.email ?? 'Pengguna'),
        email: data.email ? String(data.email) : user.email ?? undefined,
        photoURL: data.photoURL ? String(data.photoURL) : user.photoURL ?? undefined,
        activeWarehouseId: data.activeWarehouseId ? String(data.activeWarehouseId) : null,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    }
    const profile: UserProfile = {
      userId: user.uid,
      displayName: user.displayName || user.email || 'Pengguna ApotekKu',
      activeWarehouseId: null,
    };
    await setDoc(ref, {
      userId: user.uid,
      displayName: profile.displayName,
      activeWarehouseId: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function isPermissionDeniedError(err: unknown): boolean {
  if (!err) return false;
  const code = (err as { code?: string })?.code;
  if (code === 'permission-denied') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions');
}

function isMissingIndexError(err: unknown): boolean {
  if (!err) return false;
  const code = (err as { code?: string })?.code;
  if (code === 'failed-precondition') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('index') || msg.includes('failed-precondition');
}

export async function ensureWarehouseMembership(warehouse: Warehouse, uid: string): Promise<Warehouse> {
  if (warehouse.memberUids.includes(uid)) return warehouse;
  try {
    await updateDoc(doc(db, 'warehouses', warehouse.id), {
      memberUids: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
    return {
      ...warehouse,
      memberUids: [...warehouse.memberUids, uid],
    };
  } catch {
    // Rules may disallow updating memberUids directly; leave as-is and let caller surface diagnostics
    return warehouse;
  }
}

export async function listUserWarehouses(uid: string): Promise<Warehouse[]> {
  const path = 'warehouses';
  const mapDoc = (d: QueryDocumentSnapshot): Warehouse => {
    const data = d.data() as Record<string, unknown>;
    return {
      id: d.id,
      name: String(data.name ?? 'Gudang Apotek'),
      ownerId: String(data.ownerId ?? ''),
      inviteCode: String(data.inviteCode ?? ''),
      memberUids: Array.isArray(data.memberUids) ? data.memberUids.map(String) : [],
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  };

  try {
    const q = query(collection(db, 'warehouses'), where('memberUids', 'array-contains', uid), limit(20));
    const snap = await getDocs(q);
    if (!snap.empty) return snap.docs.map(mapDoc);
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  }

  // Secondary lookup by ownerId in case Android warehouse docs omit memberUids
  try {
    const qOwner = query(collection(db, 'warehouses'), where('ownerId', '==', uid), limit(20));
    const snapOwner = await getDocs(qOwner);
    return snapOwner.docs.map(mapDoc);
  } catch (err) {
    if (isPermissionDeniedError(err)) return [];
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getWarehouseById(warehouseId: string): Promise<Warehouse | null> {
  const path = `warehouses/${warehouseId}`;
  try {
    const snap = await getDoc(doc(db, 'warehouses', warehouseId));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      id: snap.id,
      name: String(data.name ?? 'Gudang Apotek'),
      ownerId: String(data.ownerId ?? ''),
      inviteCode: String(data.inviteCode ?? ''),
      memberUids: Array.isArray(data.memberUids) ? data.memberUids.map(String) : [],
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function setActiveWarehouse(uid: string, warehouseId: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeWarehouseId: warehouseId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createWarehouse(uid: string, name: string): Promise<Warehouse> {
  const cleanName = name.trim().slice(0, 80);
  if (!cleanName) throw new Error('Nama gudang wajib diisi.');
  const inviteCode = generateInviteCode();
  const whRef = doc(collection(db, 'warehouses'));
  const path = `warehouses/${whRef.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(whRef, {
      name: cleanName,
      ownerId: uid,
      inviteCode,
      memberUids: [uid],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'warehouse_invites', inviteCode), {
      warehouseId: whRef.id,
      warehouseName: cleanName,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', uid), {
      activeWarehouseId: whRef.id,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return {
      id: whRef.id,
      name: cleanName,
      ownerId: uid,
      inviteCode,
      memberUids: [uid],
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function joinWarehouseByCode(uid: string, rawCode: string): Promise<Warehouse> {
  const code = rawCode.trim().toUpperCase();
  if (!code || code.length < 4) {
    throw new Error('Masukkan kode undangan yang valid.');
  }
  const invitePath = `warehouse_invites/${code}`;
  try {
    const inviteSnap = await getDoc(doc(db, 'warehouse_invites', code));
    if (!inviteSnap.exists()) {
      throw new Error('Kode undangan tidak ditemukan. Periksa kembali kode dari pemilik gudang.');
    }
    const invite = inviteSnap.data() as Record<string, unknown>;
    const warehouseId = String(invite.warehouseId ?? '');
    if (!warehouseId) {
      throw new Error('Data undangan tidak lengkap.');
    }
    const whRef = doc(db, 'warehouses', warehouseId);
    await updateDoc(whRef, {
      memberUids: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid), {
      activeWarehouseId: warehouseId,
      updatedAt: serverTimestamp(),
    });
    const wh = await getWarehouseById(warehouseId);
    if (!wh) {
      return {
        id: warehouseId,
        name: String(invite.warehouseName ?? 'Gudang Bersama'),
        ownerId: String(invite.ownerId ?? ''),
        inviteCode: code,
        memberUids: [uid],
      };
    }
    return wh;
  } catch (err) {
    if (err instanceof Error && err.message.includes('Kode undangan')) throw err;
    handleFirestoreError(err, OperationType.WRITE, invitePath);
  }
}

export async function loadWarehouseMembers(memberUids: string[]): Promise<UserProfile[]> {
  if (!memberUids.length) return [];
  const results: UserProfile[] = [];
  for (const uid of memberUids.slice(0, 20)) {
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (snap.exists()) {
        const d = snap.data() as Record<string, unknown>;
        results.push({
          userId: uid,
          displayName: String(d.displayName ?? `Anggota ${uid.slice(0, 6)}`),
          email: d.email ? String(d.email) : undefined,
          activeWarehouseId: d.activeWarehouseId ? String(d.activeWarehouseId) : null,
        });
      } else {
        results.push({
          userId: uid,
          displayName: `Anggota (${uid.slice(0, 6)})`,
        });
      }
    } catch {
      results.push({
        userId: uid,
        displayName: `Anggota (${uid.slice(0, 6)})`,
      });
    }
  }
  return results;
}

export async function regenerateInviteCode(warehouse: Warehouse): Promise<string> {
  const newCode = generateInviteCode();
  try {
    const batch = writeBatch(db);
    if (warehouse.inviteCode) {
      batch.delete(doc(db, 'warehouse_invites', warehouse.inviteCode));
    }
    batch.set(doc(db, 'warehouse_invites', newCode), {
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      ownerId: warehouse.ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'warehouses', warehouse.id), {
      inviteCode: newCode,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return newCode;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `warehouses/${warehouse.id}`);
  }
}

// --- Medicines (real-time listener bounded for quota efficiency) ---

export function subscribeMedicines(
  warehouseId: string,
  onData: (items: Medicine[]) => void,
  onError: (err: Error) => void,
  maxItems = 100
): Unsubscribe {
  const path = `warehouses/${warehouseId}/medicines`;
  const q = query(collection(db, path), limit(maxItems));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map(mapMedicineDoc).sort((a, b) => a.name.localeCompare(b.name, 'id'));
      onData(list);
    },
    (err) => {
      onError(err);
    }
  );
}

export async function saveMedicine(
  warehouseId: string,
  medicine: Omit<Medicine, 'id' | 'createdAt' | 'updatedAt' | '_stockKey'>,
  existingId?: string,
  existingStockKey: 'stock' | 'stok' = 'stock',
  user?: { uid: string; name: string },
  initialStockReason?: string
): Promise<string> {
  const path = `warehouses/${warehouseId}/medicines`;
  const sortedBatches = sortBatchesFEFO(medicine.batches || []);
  const payload: Record<string, unknown> = {
    name: medicine.name.trim(),
    category: medicine.category,
    manufacturer: medicine.manufacturer || '',
    unit: medicine.unit || 'Box',
    minStock: Number(medicine.minStock) || 0,
    buyPrice: Number(medicine.buyPrice) || 0,
    buyDiscountPercent: Number(medicine.buyDiscountPercent) || 0,
    includeTax11: Boolean(medicine.includeTax11),
    marginPercent: Number(medicine.marginPercent) || 0,
    sellPrice: Number(medicine.sellPrice) || 0,
    hasCustomSellPrice: Boolean(medicine.hasCustomSellPrice),
    unitsPerPack: Math.max(1, Number(medicine.unitsPerPack) || 1),
    retailUnitName: medicine.retailUnitName || 'Strip',
    retailSellPrice: Number(medicine.retailSellPrice) || 0,
    hasCustomRetailPrice: Boolean(medicine.hasCustomRetailPrice),
    pbfDiscountStatus: medicine.pbfDiscountStatus || 'NONE',
    pbfDiscountPercent: Number(medicine.pbfDiscountPercent) || 0,
    pbfHnaPerUnit: Number(medicine.pbfHnaPerUnit) || 0,
    pbfDiscountSupplier: medicine.pbfDiscountSupplier || '',
    batches: sortedBatches,
    updatedAt: serverTimestamp(),
  };

  if (medicine.genericName !== undefined) payload.genericName = medicine.genericName;
  if (medicine.supplier !== undefined) payload.supplier = medicine.supplier;
  if (medicine.barcode !== undefined) payload.barcode = medicine.barcode;
  if (medicine.registrationNumber !== undefined) payload.registrationNumber = medicine.registrationNumber;
  if (medicine.dosageForm !== undefined) payload.dosageForm = medicine.dosageForm;
  if (medicine.notes !== undefined) payload.notes = medicine.notes;
  if (medicine.location !== undefined) payload.location = medicine.location;

  // Keep Android ApotekKu stock key synchronized
  const stockNum = Number(medicine.stock) || 0;
  payload.stock = stockNum;
  if (existingStockKey === 'stok') {
    payload.stok = stockNum;
  }
  const earliest = sortedBatches.find((b) => b.quantity > 0) || sortedBatches[0];
  if (earliest) {
    payload.expiryDate = earliest.expiryDate || '';
    payload.batchNumber = earliest.batchNumber || '';
  }

  try {
    if (existingId) {
      await updateDoc(doc(db, path, existingId), payload);
      return existingId;
    }
    const created = await addDoc(collection(db, path), {
      ...payload,
      stok: stockNum,
      createdAt: serverTimestamp(),
    });
    if (stockNum > 0 && user) {
      await recordStockMovement(warehouseId, {
        medicineId: created.id,
        medicineName: medicine.name.trim(),
        type: 'IN',
        quantityDelta: stockNum,
        quantityBefore: 0,
        quantityAfter: stockNum,
        unit: medicine.unit || 'Box',
        batchNumber: earliest?.batchNumber || '',
        expiryDate: earliest?.expiryDate || '',
        unitPrice: Number(medicine.buyPrice) || 0,
        totalPrice: stockNum * (Number(medicine.buyPrice) || 0),
        reason: initialStockReason || 'Stok awal obat baru',
        performedBy: user.name,
        performedByUid: user.uid,
      });
    }
    return created.id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function removeMedicine(warehouseId: string, medicineId: string): Promise<void> {
  const path = `warehouses/${warehouseId}/medicines/${medicineId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function quickAdjustStock(
  warehouseId: string,
  medicine: Medicine,
  delta: number,
  options: {
    type: 'IN' | 'OUT' | 'ADJUST' | 'OPNAME';
    reason: string;
    batchNumber?: string;
    expiryDate?: string;
    user: { uid: string; name: string };
  }
): Promise<void> {
  const path = `warehouses/${warehouseId}/medicines/${medicine.id}`;
  const before = Number(medicine.stock) || 0;
  const after = Math.max(0, Number((before + delta).toFixed(4)));
  const updatedBatches = sortBatchesFEFO([...(medicine.batches || [])]);

  if (delta > 0) {
    const bn = (options.batchNumber || '').trim() || 'ADJUST';
    const ed = options.expiryDate || '';
    const idx = updatedBatches.findIndex((b) => b.batchNumber === bn && b.expiryDate === ed);
    if (idx >= 0) {
      updatedBatches[idx] = { ...updatedBatches[idx], quantity: updatedBatches[idx].quantity + delta };
    } else {
      updatedBatches.push({
        id: makeId('b'),
        batchNumber: bn,
        expiryDate: ed,
        quantity: delta,
        buyPrice: medicine.buyPrice,
      });
    }
  } else if (delta < 0 && updatedBatches.length > 0) {
    let rem = Math.abs(delta);
    for (let i = 0; i < updatedBatches.length && rem > 0; i++) {
      const take = Math.min(updatedBatches[i].quantity, rem);
      updatedBatches[i] = { ...updatedBatches[i], quantity: Number((updatedBatches[i].quantity - take).toFixed(4)) };
      rem -= take;
    }
  }

  const cleanBatches = sortBatchesFEFO(updatedBatches.filter((b) => b.quantity > 0));
  const payload: Record<string, unknown> = {
    stock: after,
    batches: cleanBatches,
    updatedAt: serverTimestamp(),
  };
  if (medicine._stockKey === 'stok') payload.stok = after;

  try {
    await updateDoc(doc(db, path), payload);
    await recordStockMovement(warehouseId, {
      medicineId: medicine.id,
      medicineName: medicine.name,
      type: options.type,
      quantityDelta: after - before,
      quantityBefore: before,
      quantityAfter: after,
      unit: medicine.unit,
      batchNumber: options.batchNumber || cleanBatches[0]?.batchNumber || '',
      expiryDate: options.expiryDate || cleanBatches[0]?.expiryDate || '',
      reason: options.reason,
      performedBy: options.user.name,
      performedByUid: options.user.uid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Stock Movements (paginated to save Firestore daily reads!) ---

export async function recordStockMovement(
  warehouseId: string,
  movement: Omit<StockMovement, 'id' | 'createdAt' | 'timestamp'>
): Promise<string> {
  const path = `warehouses/${warehouseId}/stock_movements`;
  try {
    const ref = await addDoc(collection(db, path), {
      ...movement,
      timestamp: Date.now(),
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchMovementsPage(
  warehouseId: string,
  pageSize = 30,
  cursor?: DocumentSnapshot | null
): Promise<{ items: StockMovement[]; lastDoc: DocumentSnapshot | null; hasMore: boolean }> {
  const path = `warehouses/${warehouseId}/stock_movements`;
  try {
    const constraints = cursor
      ? [orderBy('createdAt', 'desc'), startAfter(cursor), limit(pageSize)]
      : [orderBy('createdAt', 'desc'), limit(pageSize)];
    const q = query(collection(db, path), ...constraints);
    const snap = await getDocs(q);
    return {
      items: snap.docs.map(mapMovementDoc),
      lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === pageSize,
    };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      throw err;
    }
    if (isMissingIndexError(err)) {
      try {
        const qFallback = query(collection(db, path), limit(pageSize));
        const snap = await getDocs(qFallback);
        const sorted = snap.docs
          .map(mapMovementDoc)
          .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        return { items: sorted, lastDoc: null, hasMore: false };
      } catch (fbErr) {
        if (isPermissionDeniedError(fbErr)) throw fbErr;
        handleFirestoreError(fbErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function subscribeRecentMovements(
  warehouseId: string,
  pageSize: number,
  onData: (items: StockMovement[], lastDoc: DocumentSnapshot | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `warehouses/${warehouseId}/stock_movements`;
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(pageSize));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map(mapMovementDoc);
      const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      onData(items, lastDoc);
    },
    (err) => {
      onError(err);
    }
  );
}

// --- Invoices Archive ---

export async function fetchInvoicesPage(
  warehouseId: string,
  pageSize = 30,
  cursor?: DocumentSnapshot | null
): Promise<{ items: InvoiceRecord[]; lastDoc: DocumentSnapshot | null; hasMore: boolean }> {
  const path = `warehouses/${warehouseId}/invoices`;
  try {
    const constraints = cursor
      ? [orderBy('createdAt', 'desc'), startAfter(cursor), limit(pageSize)]
      : [orderBy('createdAt', 'desc'), limit(pageSize)];
    const snap = await getDocs(query(collection(db, path), ...constraints));
    return {
      items: snap.docs.map(mapInvoiceDoc),
      lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === pageSize,
    };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      throw err;
    }
    if (isMissingIndexError(err)) {
      try {
        const snap = await getDocs(query(collection(db, path), limit(pageSize)));
        return {
          items: snap.docs.map(mapInvoiceDoc),
          lastDoc: null,
          hasMore: false,
        };
      } catch (fbErr) {
        if (isPermissionDeniedError(fbErr)) throw fbErr;
        handleFirestoreError(fbErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveInvoice(
  warehouseId: string,
  invoice: Omit<InvoiceRecord, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const path = `warehouses/${warehouseId}/invoices`;
  try {
    const ref = await addDoc(collection(db, path), {
      ...invoice,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateInvoicePaymentStatus(
  warehouseId: string,
  invoiceId: string,
  paymentStatus: InvoicePaymentStatus
): Promise<void> {
  const path = `warehouses/${warehouseId}/invoices/${invoiceId}`;
  try {
    await updateDoc(doc(db, path), {
      paymentStatus,
      paidAt: paymentStatus === 'PAID' ? new Date().toISOString() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteInvoice(warehouseId: string, invoiceId: string): Promise<void> {
  const path = `warehouses/${warehouseId}/invoices/${invoiceId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
