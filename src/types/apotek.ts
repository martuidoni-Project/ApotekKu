export interface UserProfile {
  userId: string;
  displayName: string;
  email?: string;
  photoURL?: string;
  activeWarehouseId?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Warehouse {
  id: string;
  name: string;
  ownerId: string;
  inviteCode: string;
  memberUids: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WarehouseInvite {
  inviteCode: string;
  warehouseId: string;
  warehouseName: string;
  ownerId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MedicineBatch {
  id: string;
  batchNumber: string;
  expiryDate: string; // YYYY-MM-DD (mapped from expiryDateMillis)
  expiryDateMillis?: number;
  quantity: number; // mapped from stock (int)
  buyPrice?: number;
  supplier?: string; // mapped from supplierName
  invoiceNumber?: string;
  invoiceDateIso?: string;
  dueDateIso?: string;
  receivedAt?: string;
}

export type PbfDiscountStatus = 'UNRECORDED' | 'DISCOUNTED' | 'NO_DISCOUNT' | string;

export interface Medicine {
  id: string;
  warehouseId?: string;
  memberUids?: string[];
  name: string;
  genericName?: string;
  category: string;
  manufacturer: string;
  supplier?: string;
  barcode?: string;
  registrationNumber?: string;
  dosageForm?: string;
  unit: string;
  stock: number;
  minStock: number;
  buyPrice: number; // HNA per pack/unit before discount
  buyDiscountPercent: number;
  includeTax11: boolean;
  marginPercent: number;
  sellPrice: number;
  hasCustomSellPrice: boolean;
  unitsPerPack: number;
  retailUnitName: string;
  retailSellPrice: number;
  hasCustomRetailPrice: boolean;
  pbfDiscountStatus?: PbfDiscountStatus;
  pbfDiscountPercent?: number;
  pbfHnaPerUnit?: number;
  pbfDiscountSupplier?: string;
  pbfDiscountUpdatedAtMillis?: number;
  pricingUpdatedAtMillis?: number;
  updatedByUid?: string;
  batches: MedicineBatch[];
  notes?: string;
  location?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  /** Keep track of which Firestore key stores quantity for backward compatibility */
  _stockKey?: 'stock' | 'stok';
}

export type MovementType =
  | 'IN'
  | 'OUT'
  | 'SALE'
  | 'ADJUST'
  | 'OPNAME'
  | 'RESTOCK'
  | 'RETURN'
  | string;

export interface StockMovement {
  id: string;
  medicineId: string;
  medicineName: string;
  type: MovementType;
  quantityDelta: number;
  quantityBefore?: number;
  quantityAfter?: number;
  unit: string;
  batchNumber?: string;
  expiryDate?: string;
  unitPrice?: number;
  totalPrice?: number;
  reason?: string;
  note?: string;
  supplier?: string;
  invoiceNumber?: string;
  performedBy?: string;
  performedByUid?: string;
  // POS specific metadata stored in the same document
  saleGroupId?: string;
  receiptNumber?: string;
  paymentMethod?: 'TUNAI' | 'QRIS' | 'TRANSFER' | 'DEBIT' | string;
  customerName?: string;
  cashReceived?: number;
  changeAmount?: number;
  isRetail?: boolean;
  unitsSold?: number;
  createdAt?: unknown;
  timestamp?: number;
}

export interface InvoiceItem {
  id: string;
  rawName: string;
  name: string;
  manufacturer?: string;
  category?: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  unit: string;
  buyPrice: number;
  discountPercent: number;
  taxIncluded: boolean;
  subtotal: number;
  unitsPerPack: number;
  retailUnitName: string;
  matchedMedicineId?: string;
  matchConfidence?: 'high' | 'medium' | 'none' | string;
  createAsNew?: boolean;
  selected?: boolean;
}

export type InvoicePaymentStatus = 'UNPAID' | 'PAID' | 'PARTIAL';

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  supplierName: string;
  invoiceDate: string; // YYYY-MM-DD
  dueDate?: string; // YYYY-MM-DD
  paymentTerms?: string;
  paymentStatus: InvoicePaymentStatus;
  paidAt?: string | null;
  hasPpn11: boolean;
  subtotal: number;
  totalDiscount: number;
  ppnAmount: number;
  grandTotal: number;
  notes?: string;
  pageCount?: number;
  items: InvoiceItem[];
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CartItem {
  key: string; // medicineId + (retail | pack)
  medicineId: string;
  name: string;
  unitLabel: string;
  isRetail: boolean;
  unitsPerPack: number;
  unitPrice: number;
  costEstimate: number;
  quantity: number;
  maxStockPacks: number;
  batchNumber?: string;
  expiryDate?: string;
}

export interface PosReceipt {
  id: string;
  receiptNumber: string;
  createdAt: number;
  cashierName: string;
  customerName: string;
  paymentMethod: 'TUNAI' | 'QRIS' | 'TRANSFER' | 'DEBIT';
  items: Array<{
    medicineId: string;
    name: string;
    unitLabel: string;
    isRetail: boolean;
    unitsPerPack?: number;
    batchNumber?: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
  }>;
  subtotal: number;
  discount: number;
  total: number;
  cashReceived: number;
  changeAmount: number;
  note?: string;
  movementIds?: string[];
}

export interface PurchaseOrderItem {
  id: string;
  medicineId?: string;
  name: string;
  manufacturer?: string;
  unit: string;
  quantity: number;
  estimatedPrice: number;
  discountPercent: number;
  notes?: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierName: string;
  supplierAddress?: string;
  supplierPhone?: string;
  orderDate: string;
  status: 'DRAFT' | 'SENT' | 'RECEIVED';
  orderType: 'REGULER' | 'OOT' | 'PREKURSOR' | 'PSI_NARKO';
  pharmacistName?: string;
  sipaNumber?: string;
  notes?: string;
  items: PurchaseOrderItem[];
  createdAt: number;
}

export interface ShiftSession {
  id: string;
  openedAt: number;
  closedAt?: number;
  cashierName: string;
  openingCash: number;
  closingCash?: number;
  notes?: string;
}

export type AppView =
  | 'dashboard'
  | 'inventory'
  | 'scan'
  | 'suppliers'
  | 'monitor'
  | 'reports'
  | 'pos'
  | 'sync';

export interface PackagingScanResult {
  name: string;
  genericName: string;
  manufacturer: string;
  category: string;
  dosageForm?: string;
  unit: string;
  unitsPerPack: number;
  retailUnitName: string;
  batchNumber: string;
  expiryDate: string;
  hetPrice: number;
  barcode: string;
  registrationNumber: string;
  notes?: string;
}
