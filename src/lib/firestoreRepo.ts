import {
  collection,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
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
  PbfDiscountStatus,
  StockMovement,
  UserProfile,
  Warehouse,
} from '../types/apotek';

// --- Helpers matching exact Android ApotekKu firestore.rules ---

const MAX_STRING_ID = 128;
const DEFAULT_EXPIRY_OFFSET_MS = 2 * 365 * 24 * 60 * 60 * 1000; // +2 tahun jika ED belum diisi

function clampInt(val: unknown, min = 0, max = 1_000_000_000): number {
  const n = Math.round(Number(val) || 0);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function clampFloat(val: unknown, min = 0, max = 1_000_000_000): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function cleanStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = String(val ?? '').trim();
  const out = s.length > 0 ? s : fallback;
  return out.slice(0, maxLen);
}

function sanitizeId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, MAX_STRING_ID);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now().toString(36)}`;
}

function sanitizeMemberUids(memberUids: string[] | undefined, actorUid: string): string[] {
  const set = new Set<string>();
  for (const m of memberUids || []) {
    const clean = String(m || '').trim();
    if (clean.length >= 1 && clean.length <= 128) set.add(clean);
  }
  if (actorUid.length >= 1 && actorUid.length <= 128) set.add(actorUid);
  return Array.from(set).slice(0, 20);
}

function isoDateToMillis(iso?: string | null, fallbackMillis = 0): number {
  if (!iso) return fallbackMillis;
  const trimmed = iso.trim();
  if (!trimmed) return fallbackMillis;
  // Parse YYYY-MM-DD as local end-of-day/midday timestamp to avoid TZ shifting date backward
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? Date.parse(`${trimmed}T12:00:00Z`)
    : Date.parse(trimmed);
  if (Number.isNaN(parsed) || parsed <= 0) return fallbackMillis;
  return Math.floor(parsed);
}

function millisToIsoDate(ms: unknown): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '';
  try {
    const d = new Date(n);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

function normalizePbfStatus(raw: unknown): 'UNRECORDED' | 'DISCOUNTED' | 'NO_DISCOUNT' {
  const upper = String(raw ?? '').toUpperCase();
  if (upper === 'DISCOUNTED' || upper === 'ACTIVE') return 'DISCOUNTED';
  if (upper === 'NO_DISCOUNT' || upper === 'EXPIRED') return 'NO_DISCOUNT';
  return 'UNRECORDED';
}

function inferMovementType(reason: string, delta: number): string {
  const upper = reason.toUpperCase();
  if (upper.startsWith('[POS') || upper.includes('POS ') || upper.includes('PENJUALAN') || upper.includes('KASIR')) {
    return 'SALE';
  }
  if (upper.startsWith('[OPNAME') || upper.includes('OPNAME')) return 'OPNAME';
  if (upper.startsWith('[IN') || upper.includes('FAKTUR') || upper.includes('STOK AWAL') || upper.includes('MASUK')) {
    return 'IN';
  }
  if (upper.startsWith('[OUT') || upper.includes('KELUAR') || upper.includes('RUSAK') || upper.includes('ED')) {
    return 'OUT';
  }
  if (upper.startsWith('[ADJUST') || upper.includes('PENYESUAIAN')) return 'ADJUST';
  return delta > 0 ? 'IN' : 'ADJUST';
}

function extractReceiptFromReason(reason: string): string | undefined {
  const match = reason.match(/\b(TRX-[A-Z0-9-]+)\b/i);
  return match ? match[1] : undefined;
}

function extractInvoiceFromReason(reason: string): string | undefined {
  const match = reason.match(/\[IN\s+([^\]]+)\]/i);
  return match ? match[1].trim() : undefined;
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

// --- Mappers compatible with Android ApotekKu Firestore documents ---

function mapBatch(raw: unknown, idx: number): MedicineBatch {
  const b = (raw || {}) as Record<string, unknown>;
  const expiryMs = Number(b.expiryDateMillis ?? 0) || 0;
  const expiryIso =
    (typeof b.expiryDate === 'string' && b.expiryDate.trim()) ||
    (typeof b.expiredDate === 'string' && b.expiredDate.trim()) ||
    (expiryMs > 0 ? millisToIsoDate(expiryMs) : '');

  return {
    id: String(b.id || `batch_${idx}_${String(b.batchNumber || 'b')}`),
    batchNumber: String(b.batchNumber ?? b.batch ?? b.noBatch ?? '-'),
    expiryDate: expiryIso,
    expiryDateMillis: expiryMs > 0 ? expiryMs : isoDateToMillis(expiryIso, 0),
    quantity: Number(b.stock ?? b.quantity ?? b.qty ?? b.stok ?? 0) || 0,
    buyPrice: b.buyPrice !== undefined ? Number(b.buyPrice) : undefined,
    supplier: b.supplierName ? String(b.supplierName) : b.supplier ? String(b.supplier) : undefined,
    invoiceNumber: b.invoiceNumber ? String(b.invoiceNumber) : undefined,
    invoiceDateIso: b.invoiceDateIso ? String(b.invoiceDateIso) : undefined,
    dueDateIso: b.dueDateIso ? String(b.dueDateIso) : undefined,
    receivedAt: b.invoiceDateIso ? String(b.invoiceDateIso) : b.receivedAt ? String(b.receivedAt) : undefined,
  };
}

function buildStrictBatches(batches: MedicineBatch[], fallbackBuyPrice = 0): Array<Record<string, unknown>> {
  const nowFallbackMs = Date.now() + DEFAULT_EXPIRY_OFFSET_MS;
  return sortBatchesFEFO(batches || [])
    .filter((b) => (Number(b.quantity) || 0) >= 0)
    .slice(0, 10)
    .map((b) => {
      const expiryMs =
        b.expiryDateMillis && b.expiryDateMillis > 0
          ? Math.floor(b.expiryDateMillis)
          : isoDateToMillis(b.expiryDate, nowFallbackMs);

      const entry: Record<string, unknown> = {
        batchNumber: cleanStr(b.batchNumber, 60, 'AWAL'),
        expiryDateMillis: clampInt(expiryMs, 1, 9_999_999_999_999),
        stock: clampInt(b.quantity, 0, 10_000_000),
      };
      if (b.supplier && b.supplier.trim()) {
        entry.supplierName = cleanStr(b.supplier, 100);
      }
      if (b.buyPrice !== undefined && Number(b.buyPrice) >= 0) {
        entry.buyPrice = clampInt(b.buyPrice, 0, 1_000_000_000);
      } else if (fallbackBuyPrice >= 0) {
        entry.buyPrice = clampInt(fallbackBuyPrice, 0, 1_000_000_000);
      }
      if (b.invoiceNumber && b.invoiceNumber.trim()) {
        entry.invoiceNumber = cleanStr(b.invoiceNumber, 64);
      }
      if (b.invoiceDateIso && b.invoiceDateIso.trim()) {
        entry.invoiceDateIso = cleanStr(b.invoiceDateIso, 32);
      } else if (b.receivedAt && /^\d{4}-\d{2}-\d{2}/.test(b.receivedAt)) {
        entry.invoiceDateIso = cleanStr(b.receivedAt.slice(0, 10), 32);
      }
      if (b.dueDateIso && b.dueDateIso.trim()) {
        entry.dueDateIso = cleanStr(b.dueDateIso, 32);
      }
      return entry;
    });
}

export function mapMedicineDoc(snap: QueryDocumentSnapshot | DocumentSnapshot): Medicine {
  const d = (snap.data() || {}) as Record<string, unknown>;
  const stockKey: 'stock' | 'stok' = 'stok' in d && !('stock' in d) ? 'stok' : 'stock';
  const rawBatches = Array.isArray(d.batches) ? d.batches : [];
  let batches = sortBatchesFEFO(rawBatches.map(mapBatch));

  const rootExpiryMs = Number(d.expiryDateMillis ?? 0) || 0;
  const rootExpiryIso =
    (typeof d.expiryDate === 'string' && d.expiryDate.trim()) ||
    (typeof d.expiredDate === 'string' && d.expiredDate.trim()) ||
    (rootExpiryMs > 0 ? millisToIsoDate(rootExpiryMs) : '');

  if (batches.length === 0 && (rootExpiryIso || d.batchNumber)) {
    const qty = Number(d.stock ?? d.stok ?? d.quantity ?? 0) || 0;
    if (qty > 0 || rootExpiryIso) {
      batches = [
        {
          id: 'default_batch',
          batchNumber: String(d.batchNumber ?? d.batch ?? 'AWAL'),
          expiryDate: rootExpiryIso,
          expiryDateMillis: rootExpiryMs > 0 ? rootExpiryMs : isoDateToMillis(rootExpiryIso, 0),
          quantity: qty,
          supplier: d.supplierName ? String(d.supplierName) : undefined,
          buyPrice: d.buyPrice !== undefined ? Number(d.buyPrice) : undefined,
        },
      ];
    }
  }

  const rawMargin = d.marginPercent;
  const parsedMargin =
    rawMargin === undefined || rawMargin === null || rawMargin === '' || Number.isNaN(Number(rawMargin))
      ? 10
      : Math.max(0, Number(rawMargin));

  return {
    id: snap.id,
    warehouseId: d.warehouseId ? String(d.warehouseId) : undefined,
    memberUids: Array.isArray(d.memberUids) ? d.memberUids.map(String) : undefined,
    name: String(d.name ?? d.nama ?? '').trim() || 'Tanpa Nama',
    genericName: d.genericName ? String(d.genericName).trim() : undefined,
    category: String(d.category ?? d.kategori ?? '').trim() || 'Lainnya',
    manufacturer: String(d.manufacturer ?? d.pabrik ?? '').trim(),
    supplier: d.supplierName
      ? String(d.supplierName)
      : d.supplier
      ? String(d.supplier)
      : d.pbfDiscountSupplier
      ? String(d.pbfDiscountSupplier)
      : undefined,
    barcode: d.barcode ? String(d.barcode).trim() : undefined,
    unit: String(d.unit ?? d.satuan ?? '').trim() || 'Box',
    stock: Math.max(0, Number(d.stock ?? d.stok ?? d.quantity ?? 0) || 0),
    minStock: Math.max(0, Number(d.minStock ?? d.minimumStock ?? d.stokMinimum ?? 5) || 0),
    buyPrice: Math.max(0, Number(d.buyPrice ?? d.purchasePrice ?? d.hna ?? d.hargaBeli ?? 0) || 0),
    buyDiscountPercent: Math.max(0, Number(d.buyDiscountPercent ?? d.discountPercent ?? 0) || 0),
    includeTax11: Boolean(d.includeTax11 ?? false),
    marginPercent: parsedMargin,
    sellPrice: Math.max(0, Number(d.sellPrice ?? d.hargaJual ?? 0) || 0),
    hasCustomSellPrice: Boolean(d.hasCustomSellPrice ?? false),
    unitsPerPack: Math.max(1, Math.floor(Number(d.unitsPerPack ?? d.isiPerKemasan ?? 1) || 1)),
    retailUnitName: String(d.retailUnitName ?? d.satuanEceran ?? '').trim() || 'Strip',
    retailSellPrice: Math.max(0, Number(d.retailSellPrice ?? d.hargaEceran ?? 0) || 0),
    hasCustomRetailPrice: Boolean(d.hasCustomRetailPrice ?? false),
    pbfDiscountStatus: normalizePbfStatus(d.pbfDiscountStatus) as PbfDiscountStatus,
    pbfDiscountPercent: Math.max(0, Number(d.pbfDiscountPercent ?? 0) || 0),
    pbfHnaPerUnit: Math.max(0, Number(d.pbfHnaPerUnit ?? d.pbfHna ?? d.hnaPerUnit ?? 0) || 0),
    pbfDiscountSupplier: d.pbfDiscountSupplier ? String(d.pbfDiscountSupplier) : undefined,
    pbfDiscountUpdatedAtMillis: Number(d.pbfDiscountUpdatedAtMillis ?? 0) || 0,
    pricingUpdatedAtMillis: Number(d.pricingUpdatedAtMillis ?? 0) || 0,
    updatedByUid: d.updatedByUid ? String(d.updatedByUid) : undefined,
    batches,
    location: d.rackLocation
      ? String(d.rackLocation)
      : d.location
      ? String(d.location)
      : d.rak
      ? String(d.rak)
      : undefined,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    _stockKey: stockKey,
  };
}

export function mapMovementDoc(snap: QueryDocumentSnapshot | DocumentSnapshot): StockMovement {
  const d = (snap.data() || {}) as Record<string, unknown>;
  const qtyDelta = Number(d.delta ?? d.quantityDelta ?? d.quantityChange ?? d.quantity ?? 0) || 0;
  const reasonStr = String(d.reason ?? '');
  const type = d.type
    ? String(d.type)
    : d.movementType
    ? String(d.movementType)
    : inferMovementType(reasonStr, qtyDelta);

  return {
    id: snap.id,
    medicineId: String(d.medicineId ?? ''),
    medicineName: String(d.medicineName ?? d.namaObat ?? 'Obat'),
    type,
    quantityDelta: qtyDelta,
    unit: String(d.unit ?? d.satuan ?? 'Box'),
    batchNumber: d.batchNumber ? String(d.batchNumber) : undefined,
    reason: reasonStr || undefined,
    invoiceNumber: d.invoiceNumber ? String(d.invoiceNumber) : extractInvoiceFromReason(reasonStr),
    receiptNumber: d.receiptNumber ? String(d.receiptNumber) : extractReceiptFromReason(reasonStr),
    performedBy: d.actorName ? String(d.actorName) : d.performedBy ? String(d.performedBy) : undefined,
    performedByUid: d.actorUid ? String(d.actorUid) : d.performedByUid ? String(d.performedByUid) : undefined,
    totalPrice: d.totalPrice !== undefined ? Number(d.totalPrice) : undefined,
    createdAt: d.createdAt,
    timestamp: toMillis(d.createdAt) || Number(d.timestamp) || Date.now(),
  };
}

export function mapInvoiceDoc(snap: QueryDocumentSnapshot | DocumentSnapshot): InvoiceRecord {
  const d = (snap.data() || {}) as Record<string, unknown>;
  const rawItems = Array.isArray(d.items) ? d.items : [];
  const ppnIncluded = Boolean(d.ppnIncludedInLinePrices ?? d.hasPpn11 ?? d.includeTax11 ?? false);

  const items: InvoiceItem[] = rawItems.map((it, idx) => {
    const r = (it || {}) as Record<string, unknown>;
    const qty = Number(r.quantity ?? 0) || 0;
    const buyPrice = Number(r.buyPrice ?? 0) || 0;
    const disc = Number(r.discountPercent ?? 0) || 0;
    const linePrinted = Number(r.lineTotalPrinted ?? r.subtotal ?? 0) || 0;
    const computedSub = linePrinted > 0 ? linePrinted : Math.round(qty * buyPrice * (1 - disc / 100));
    const expiryMs = Number(r.expiryDateMillis ?? 0) || 0;
    const expiryIso =
      (typeof r.expiryDate === 'string' && r.expiryDate.trim()) ||
      (expiryMs > 0 ? millisToIsoDate(expiryMs) : '');

    return {
      id: String(r.id || `item_${idx}`),
      rawName: String(r.medicineName ?? r.rawName ?? r.name ?? ''),
      name: String(r.medicineName ?? r.name ?? r.rawName ?? 'Item'),
      manufacturer: r.manufacturer ? String(r.manufacturer) : undefined,
      category: r.category ? String(r.category) : undefined,
      batchNumber: String(r.batchNumber ?? ''),
      expiryDate: expiryIso,
      quantity: qty,
      unit: String(r.unit ?? 'Box'),
      buyPrice,
      discountPercent: disc,
      taxIncluded: Boolean(r.priceIncludesPpn ?? r.taxIncluded ?? ppnIncluded),
      subtotal: computedSub,
      unitsPerPack: Math.max(1, Number(r.unitsPerPack ?? 1) || 1),
      retailUnitName: String(r.retailUnitName ?? 'Strip'),
      matchedMedicineId: r.medicineId
        ? String(r.medicineId)
        : r.matchedMedicineId
        ? String(r.matchedMedicineId)
        : undefined,
    };
  });

  let paymentStatus: InvoicePaymentStatus = 'UNPAID';
  if (typeof d.isPaid === 'boolean') {
    paymentStatus = d.isPaid ? 'PAID' : 'UNPAID';
  } else {
    const statusRaw = String(d.paymentStatus ?? d.statusBayar ?? 'UNPAID').toUpperCase();
    paymentStatus =
      statusRaw === 'PAID' || statusRaw === 'LUNAS'
        ? 'PAID'
        : statusRaw === 'PARTIAL'
        ? 'PARTIAL'
        : 'UNPAID';
  }

  const totalAmount = Number(d.totalAmount ?? d.subtotal ?? 0) || 0;
  const statedTax = Number(d.statedTaxAmount ?? d.ppnAmount ?? 0) || 0;
  const statedGrand = Number(d.statedGrandTotal ?? d.grandTotal ?? d.total ?? totalAmount) || totalAmount;
  const paidAtMs = Number(d.paidAtMillis ?? 0) || 0;

  return {
    id: snap.id,
    invoiceNumber: String(d.invoiceNumber ?? d.noFaktur ?? snap.id),
    supplierName: String(d.supplierName ?? d.supplier ?? 'PBF Umum'),
    invoiceDate: String(d.invoiceDateIso ?? d.invoiceDate ?? d.tanggal ?? ''),
    dueDate: d.dueDateIso
      ? String(d.dueDateIso)
      : d.dueDate
      ? String(d.dueDate)
      : d.jatuhTempo
      ? String(d.jatuhTempo)
      : undefined,
    paymentStatus,
    paidAt: paidAtMs > 0 ? new Date(paidAtMs).toISOString() : d.paidAt ? String(d.paidAt) : null,
    hasPpn11: ppnIncluded,
    subtotal: totalAmount,
    totalDiscount: Number(d.totalDiscount ?? 0) || 0,
    ppnAmount: statedTax,
    grandTotal: statedGrand,
    pageCount: d.pageCount !== undefined ? Number(d.pageCount) : 1,
    items,
    createdBy: d.actorName ? String(d.actorName) : d.createdBy ? String(d.createdBy) : undefined,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

// --- User & Warehouse Operations (strictly matches rules) ---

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
        email: user.email ?? undefined,
        photoURL: user.photoURL ?? undefined,
        activeWarehouseId: data.activeWarehouseId ? String(data.activeWarehouseId) : null,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    }

    // Rules require activeWarehouseId to be a valid non-empty ID matching ^[a-zA-Z0-9_\-]+$
    const defaultWarehouseId = sanitizeId(`wh_${user.uid}`, 'wh');
    const displayName = cleanStr(user.displayName || user.email, 80, 'Pengguna ApotekKu');
    await setDoc(ref, {
      userId: user.uid,
      displayName,
      activeWarehouseId: defaultWarehouseId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      userId: user.uid,
      displayName,
      email: user.email ?? undefined,
      photoURL: user.photoURL ?? undefined,
      activeWarehouseId: defaultWarehouseId,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listUserWarehouses(uid: string): Promise<Warehouse[]> {
  const path = 'warehouses';
  try {
    // Rules enforce: allow list: if isSignedIn() && (request.auth.uid in resource.data.memberUids)
    const q = query(collection(db, 'warehouses'), where('memberUids', 'array-contains', uid), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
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
    });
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
    if (isPermissionDeniedError(err)) return null;
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function setActiveWarehouse(uid: string, warehouseId: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeWarehouseId: sanitizeId(warehouseId, 'wh'),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createWarehouse(uid: string, name: string): Promise<Warehouse> {
  const cleanName = cleanStr(name, 80);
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

export async function loadWarehouseMembers(
  memberUids: string[],
  currentUser: UserProfile
): Promise<UserProfile[]> {
  if (!memberUids.length) return [];
  // Rules only allow reading own users/{uid} document, so avoid unauthorized reads on other members.
  return memberUids.slice(0, 20).map((uid) => {
    if (uid === currentUser.userId) {
      return currentUser;
    }
    return {
      userId: uid,
      displayName: `Anggota (${uid.slice(0, 6)})`,
    };
  });
}

// --- Medicines (ALL list queries MUST filter where('memberUids', 'array-contains', uid)) ---

export function subscribeMedicines(
  warehouseId: string,
  uid: string,
  onData: (items: Medicine[]) => void,
  onError: (err: Error) => void,
  maxItems?: number
): Unsubscribe {
  const path = `warehouses/${warehouseId}/medicines`;
  const q =
    maxItems && maxItems > 0
      ? query(
          collection(db, path),
          where('memberUids', 'array-contains', uid),
          limit(maxItems)
        )
      : query(collection(db, path), where('memberUids', 'array-contains', uid));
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

export async function fetchMedicinesFromServer(
  warehouseId: string,
  uid: string
): Promise<Medicine[]> {
  const path = `warehouses/${warehouseId}/medicines`;
  const q = query(collection(db, path), where('memberUids', 'array-contains', uid));
  const snap = await getDocsFromServer(q);
  return snap.docs.map(mapMedicineDoc).sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

function buildStrictMedicinePayload(params: {
  warehouseId: string;
  memberUids: string[];
  actorUid: string;
  medicine: Omit<Medicine, 'id' | 'createdAt' | 'updatedAt' | '_stockKey'>;
  docIdHint?: string;
}): Record<string, unknown> {
  const { warehouseId, memberUids, actorUid, medicine, docIdHint } = params;
  const nowMs = Date.now();
  const sortedBatches = sortBatchesFEFO(medicine.batches || []);
  const earliest = sortedBatches.find((b) => b.quantity > 0) || sortedBatches[0];
  const fallbackExpiryMs = nowMs + DEFAULT_EXPIRY_OFFSET_MS;
  const expiryDateMillis = earliest
    ? earliest.expiryDateMillis && earliest.expiryDateMillis > 0
      ? Math.floor(earliest.expiryDateMillis)
      : isoDateToMillis(earliest.expiryDate, fallbackExpiryMs)
    : fallbackExpiryMs;

  const barcode = cleanStr(
    medicine.barcode,
    64,
    docIdHint ? sanitizeId(docIdHint, 'BC').slice(0, 32) : `BC${nowMs.toString(36).toUpperCase()}`
  );
  const stockInt = clampInt(medicine.stock, 0, 10_000_000);
  const buyPriceInt = clampInt(medicine.buyPrice, 0, 1_000_000_000);
  const sellPriceInt = clampInt(medicine.sellPrice, 0, 1_000_000_000);
  const retailSellPriceInt = clampInt(medicine.retailSellPrice, 0, 1_000_000_000);
  const pbfStatus = normalizePbfStatus(medicine.pbfDiscountStatus);

  const payload: Record<string, unknown> = {
    warehouseId,
    memberUids: sanitizeMemberUids(memberUids, actorUid),
    barcode,
    name: cleanStr(medicine.name, 120, 'Obat Tanpa Nama'),
    genericName: cleanStr(medicine.genericName, 120, ''),
    category: cleanStr(medicine.category, 60, 'Lainnya'),
    unit: cleanStr(medicine.unit, 30, 'Box'),
    rackLocation: cleanStr(medicine.location, 60, '-'),
    buyPrice: buyPriceInt,
    stock: stockInt,
    minStock: clampInt(medicine.minStock, 0, 10_000_000),
    batchNumber: cleanStr(earliest?.batchNumber, 60, ''),
    supplierName: cleanStr(medicine.supplier, 100, ''),
    manufacturer: cleanStr(medicine.manufacturer, 100, ''),
    expiryDateMillis: clampInt(expiryDateMillis, 1, 9_999_999_999_999),
    batches: buildStrictBatches(sortedBatches, buyPriceInt),
    sellPrice: sellPriceInt,
    hasCustomSellPrice: Boolean(medicine.hasCustomSellPrice),
    buyDiscountPercent: clampFloat(medicine.buyDiscountPercent, 0, 95),
    includeTax11: Boolean(medicine.includeTax11),
    marginPercent: clampFloat(medicine.marginPercent, 0, 500),
    unitsPerPack: clampInt(medicine.unitsPerPack, 1, 5000),
    retailUnitName: cleanStr(medicine.retailUnitName, 24, 'Strip'),
    retailSellPrice: retailSellPriceInt,
    hasCustomRetailPrice: Boolean(medicine.hasCustomRetailPrice),
    pbfDiscountStatus: pbfStatus,
    pbfDiscountPercent: clampFloat(medicine.pbfDiscountPercent, 0, 95),
    pbfHnaPerUnit: clampFloat(medicine.pbfHnaPerUnit, 0, 1_000_000_000),
    pbfDiscountSupplier: cleanStr(medicine.pbfDiscountSupplier ?? medicine.supplier, 100, ''),
    pbfDiscountUpdatedAtMillis: clampInt(medicine.pbfDiscountUpdatedAtMillis ?? (pbfStatus !== 'UNRECORDED' ? nowMs : 0), 0, 9_999_999_999_999),
    pricingUpdatedAtMillis: clampInt(medicine.pricingUpdatedAtMillis ?? nowMs, 0, 9_999_999_999_999),
    updatedByUid: actorUid,
    updatedAt: serverTimestamp(),
  };

  return payload;
}

export async function saveMedicine(
  warehouseId: string,
  memberUids: string[],
  medicine: Omit<Medicine, 'id' | 'createdAt' | 'updatedAt' | '_stockKey'>,
  user: { uid: string; name: string },
  existingId?: string,
  initialStockReason?: string
): Promise<string> {
  const path = `warehouses/${warehouseId}/medicines`;
  const payload = buildStrictMedicinePayload({
    warehouseId,
    memberUids,
    actorUid: user.uid,
    medicine,
    docIdHint: existingId,
  });

  try {
    if (existingId) {
      await updateDoc(doc(db, path, existingId), payload);
      return existingId;
    }

    const createdRef = doc(collection(db, path));
    // Guarantee barcode is non-empty even if user left it blank
    if (!medicine.barcode?.trim()) {
      payload.barcode = sanitizeId(createdRef.id, 'BC').slice(0, 32);
    }
    await setDoc(createdRef, {
      ...payload,
      createdAt: serverTimestamp(),
    });

    const stockInt = clampInt(medicine.stock, 0, 10_000_000);
    if (stockInt > 0) {
      await recordStockMovement(warehouseId, memberUids, {
        medicineId: createdRef.id,
        medicineName: cleanStr(medicine.name, 120, 'Obat'),
        delta: stockInt,
        reason: initialStockReason || '[IN] Stok awal obat baru',
        batchNumber: cleanStr(payload.batchNumber, 60, ''),
        actorUid: user.uid,
        actorName: user.name,
      });
    }
    return createdRef.id;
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
  memberUids: string[],
  medicine: Medicine,
  deltaInput: number,
  options: {
    type: 'IN' | 'OUT' | 'ADJUST' | 'OPNAME';
    reason: string;
    batchNumber?: string;
    expiryDate?: string;
    user: { uid: string; name: string };
  }
): Promise<void> {
  const path = `warehouses/${warehouseId}/medicines/${medicine.id}`;
  const before = clampInt(medicine.stock, 0, 10_000_000);
  const deltaInt = Math.round(deltaInput);
  const after = Math.max(0, before + deltaInt);
  const actualDelta = after - before;
  if (actualDelta === 0) return;

  const updatedBatches = sortBatchesFEFO([...(medicine.batches || [])]);
  if (actualDelta > 0) {
    const bn = (options.batchNumber || '').trim() || 'ADJUST';
    const ed = options.expiryDate || updatedBatches[0]?.expiryDate || '';
    const idx = updatedBatches.findIndex((b) => b.batchNumber === bn && b.expiryDate === ed);
    if (idx >= 0) {
      updatedBatches[idx] = {
        ...updatedBatches[idx],
        quantity: clampInt(updatedBatches[idx].quantity + actualDelta, 0, 10_000_000),
      };
    } else {
      updatedBatches.push({
        id: makeId('b'),
        batchNumber: bn,
        expiryDate: ed,
        quantity: actualDelta,
        buyPrice: medicine.buyPrice,
      });
    }
  } else if (actualDelta < 0 && updatedBatches.length > 0) {
    let rem = Math.abs(actualDelta);
    for (let i = 0; i < updatedBatches.length && rem > 0; i++) {
      const take = Math.min(updatedBatches[i].quantity, rem);
      updatedBatches[i] = {
        ...updatedBatches[i],
        quantity: clampInt(updatedBatches[i].quantity - take, 0, 10_000_000),
      };
      rem -= take;
    }
  }

  const cleanBatches = sortBatchesFEFO(updatedBatches.filter((b) => b.quantity > 0));
  const payload = buildStrictMedicinePayload({
    warehouseId,
    memberUids: medicine.memberUids?.length ? medicine.memberUids : memberUids,
    actorUid: options.user.uid,
    docIdHint: medicine.id,
    medicine: {
      ...medicine,
      stock: after,
      batches: cleanBatches,
    },
  });

  try {
    await updateDoc(doc(db, path), payload);
    const taggedReason = options.reason.startsWith('[')
      ? options.reason
      : `[${options.type}] ${options.reason}`;
    await recordStockMovement(warehouseId, memberUids, {
      medicineId: medicine.id,
      medicineName: medicine.name,
      delta: actualDelta,
      reason: taggedReason,
      batchNumber: options.batchNumber || cleanBatches[0]?.batchNumber || '',
      actorUid: options.user.uid,
      actorName: options.user.name,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Stock Movements (EXACT 11 keys per firestore.rules!) ---

export async function recordStockMovement(
  warehouseId: string,
  memberUids: string[],
  movement: {
    medicineId: string;
    medicineName: string;
    delta: number;
    reason: string;
    batchNumber?: string;
    actorUid: string;
    actorName: string;
  }
): Promise<string | null> {
  const deltaInt = clampInt(movement.delta, -10_000_000, 10_000_000);
  if (deltaInt === 0) return null; // Rules forbid delta == 0

  const path = `warehouses/${warehouseId}/stock_movements`;
  try {
    const ref = await addDoc(collection(db, path), {
      warehouseId,
      memberUids: sanitizeMemberUids(memberUids, movement.actorUid),
      medicineId: sanitizeId(movement.medicineId, 'med'),
      medicineName: cleanStr(movement.medicineName, 120, 'Obat'),
      delta: deltaInt,
      reason: cleanStr(movement.reason, 160, 'Mutasi stok'),
      batchNumber: cleanStr(movement.batchNumber, 60, ''),
      actorUid: movement.actorUid,
      actorName: cleanStr(movement.actorName, 80, 'Petugas'),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteStockMovementsForReceipts(
  warehouseId: string,
  uid: string,
  receipts: Array<{ receiptNumber: string; movementIds?: string[] }>
): Promise<{ deletedCount: number; permissionDenied: boolean }> {
  const path = `warehouses/${warehouseId}/stock_movements`;
  const idsToDelete = new Set<string>();
  const receiptNumbersNeedingLookup = new Set<string>();

  for (const r of receipts) {
    if (r.movementIds && r.movementIds.length > 0) {
      for (const id of r.movementIds) {
        if (id) idsToDelete.add(id);
      }
    } else if (r.receiptNumber) {
      receiptNumbersNeedingLookup.add(r.receiptNumber);
    }
  }

  let permissionDenied = false;

  // Fallback lookup for older receipts created before movementIds were stored locally
  if (receiptNumbersNeedingLookup.size > 0) {
    try {
      const q = query(
        collection(db, path),
        where('memberUids', 'array-contains', uid),
        limit(500)
      );
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        const reason = String((d.data() as Record<string, unknown>)?.reason || '');
        for (const rNum of receiptNumbersNeedingLookup) {
          if (reason.startsWith(`[POS ${rNum} `)) {
            idsToDelete.add(d.id);
            break;
          }
        }
      }
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        permissionDenied = true;
      }
    }
  }

  let deletedCount = 0;
  for (const docId of idsToDelete) {
    try {
      await deleteDoc(doc(db, `${path}/${docId}`));
      deletedCount++;
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        permissionDenied = true;
        break;
      }
    }
  }

  return { deletedCount, permissionDenied };
}

export async function fetchMovementsPage(
  warehouseId: string,
  uid: string,
  pageSize = 30,
  cursor?: DocumentSnapshot | null
): Promise<{ items: StockMovement[]; lastDoc: DocumentSnapshot | null; hasMore: boolean }> {
  const path = `warehouses/${warehouseId}/stock_movements`;
  try {
    const constraints = cursor
      ? [where('memberUids', 'array-contains', uid), orderBy('createdAt', 'desc'), startAfter(cursor), limit(pageSize)]
      : [where('memberUids', 'array-contains', uid), orderBy('createdAt', 'desc'), limit(pageSize)];
    const q = query(collection(db, path), ...constraints);
    const snap = await getDocs(q);
    return {
      items: snap.docs.map(mapMovementDoc),
      lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === pageSize,
    };
  } catch (err) {
    if (isPermissionDeniedError(err)) throw err;
    if (isMissingIndexError(err)) {
      try {
        // Composite index missing: keep memberUids filter and sort client-side!
        const qFallback = query(
          collection(db, path),
          where('memberUids', 'array-contains', uid),
          limit(Math.max(pageSize, 100))
        );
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
  uid: string,
  pageSize: number,
  onData: (items: StockMovement[], lastDoc: DocumentSnapshot | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `warehouses/${warehouseId}/stock_movements`;
  let fallbackUnsub: Unsubscribe | null = null;

  const q = query(
    collection(db, path),
    where('memberUids', 'array-contains', uid),
    orderBy('createdAt', 'desc'),
    limit(pageSize)
  );

  const mainUnsub = onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map(mapMovementDoc);
      const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      onData(items, lastDoc);
    },
    (err) => {
      if (isMissingIndexError(err)) {
        // Fallback live listener WITHOUT orderBy so it works immediately without a composite index
        const qFallback = query(
          collection(db, path),
          where('memberUids', 'array-contains', uid),
          limit(pageSize)
        );
        fallbackUnsub = onSnapshot(
          qFallback,
          (snap) => {
            const items = snap.docs
              .map(mapMovementDoc)
              .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
            onData(items, null);
          },
          (fbErr) => onError(fbErr)
        );
        return;
      }
      onError(err);
    }
  );

  return () => {
    mainUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

// --- Invoices Archive (strictly matches firestore.rules) ---

export async function fetchInvoicesPage(
  warehouseId: string,
  uid: string,
  pageSize = 30,
  cursor?: DocumentSnapshot | null
): Promise<{ items: InvoiceRecord[]; lastDoc: DocumentSnapshot | null; hasMore: boolean }> {
  const path = `warehouses/${warehouseId}/invoices`;
  try {
    const constraints = cursor
      ? [where('memberUids', 'array-contains', uid), orderBy('createdAt', 'desc'), startAfter(cursor), limit(pageSize)]
      : [where('memberUids', 'array-contains', uid), orderBy('createdAt', 'desc'), limit(pageSize)];
    const snap = await getDocs(query(collection(db, path), ...constraints));
    return {
      items: snap.docs.map(mapInvoiceDoc),
      lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === pageSize,
    };
  } catch (err) {
    if (isPermissionDeniedError(err)) throw err;
    if (isMissingIndexError(err)) {
      try {
        const snap = await getDocs(
          query(collection(db, path), where('memberUids', 'array-contains', uid), limit(pageSize))
        );
        const sorted = snap.docs
          .map(mapInvoiceDoc)
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        return { items: sorted, lastDoc: null, hasMore: false };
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
  memberUids: string[],
  invoice: Omit<InvoiceRecord, 'id' | 'createdAt' | 'updatedAt'>,
  user: { uid: string; name: string },
  linkedItems: Array<{ item: InvoiceItem; medicineId: string }>
): Promise<string> {
  const path = `warehouses/${warehouseId}/invoices`;
  const validLines = linkedItems.slice(0, 40).map(({ item, medicineId }) => {
    const qty = clampInt(item.quantity, 1, 10_000_000);
    const buyPrice = clampInt(item.buyPrice, 0, 1_000_000_000);
    const expiryMs = isoDateToMillis(item.expiryDate, 0);
    return {
      medicineId: sanitizeId(medicineId, 'med'),
      medicineName: cleanStr(item.name || item.rawName, 120, 'Obat'),
      quantity: qty,
      unit: cleanStr(item.unit, 30, 'Box'),
      buyPrice,
      batchNumber: cleanStr(item.batchNumber, 60, ''),
      manufacturer: cleanStr(item.manufacturer, 100, ''),
      expiryDateMillis: clampInt(expiryMs, 0, 9_999_999_999_999),
      hnaPerUnit: clampInt(item.buyPrice, 0, 1_000_000_000),
      discountPercent: clampFloat(item.discountPercent, 0, 95),
      bonusQuantity: 0,
      lineTotalPrinted: clampInt(item.subtotal, 0, 1_000_000_000),
      priceIncludesPpn: Boolean(item.taxIncluded ?? invoice.hasPpn11),
    };
  });

  if (validLines.length === 0) {
    throw new Error('Faktur minimal memiliki 1 item.');
  }

  const totalUnits = clampInt(
    validLines.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0),
    1,
    10_000_000
  );
  const totalAmount = clampInt(invoice.subtotal, 0, 1_000_000_000);
  const isPaid = invoice.paymentStatus === 'PAID';

  try {
    const ref = await addDoc(collection(db, path), {
      warehouseId,
      memberUids: sanitizeMemberUids(memberUids, user.uid),
      invoiceNumber: cleanStr(invoice.invoiceNumber, 64, `INV-${Date.now().toString(36)}`),
      supplierName: cleanStr(invoice.supplierName, 100, 'PBF Umum'),
      invoiceDateIso: cleanStr(invoice.invoiceDate, 32, ''),
      dueDateIso: cleanStr(invoice.dueDate, 32, ''),
      totalItems: validLines.length,
      totalUnits,
      totalAmount,
      statedTaxAmount: clampInt(invoice.ppnAmount, 0, 1_000_000_000),
      statedGrandTotal: clampInt(invoice.grandTotal || totalAmount, 0, 1_000_000_000),
      ppnIncludedInLinePrices: Boolean(invoice.hasPpn11),
      pageCount: clampInt(invoice.pageCount ?? 1, 1, 20),
      isPaid,
      paidAtMillis: isPaid ? Date.now() : 0,
      items: validLines,
      actorUid: user.uid,
      actorName: cleanStr(user.name, 80, 'Petugas'),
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
  const isPaid = paymentStatus === 'PAID';
  try {
    // Rules allow ONLY ['memberUids', 'isPaid', 'paidAtMillis', 'updatedAt'] on update
    await updateDoc(doc(db, path), {
      isPaid,
      paidAtMillis: isPaid ? Date.now() : 0,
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
