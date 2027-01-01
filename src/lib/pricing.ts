import type { Medicine, MedicineBatch } from '../types/apotek';

export const MEDICINE_CATEGORIES = [
  'Obat Bebas',
  'Obat Bebas Terbatas',
  'Obat Keras',
  'Vitamin & Suplemen',
  'Herbal',
  'Alkes',
  'Produk Ibu & Bayi',
  'Kosmetik & Perawatan',
  'Lainnya',
] as const;

export const PACKAGING_UNITS = [
  'Box',
  'Botol',
  'Fls',
  'Tube',
  'Strip',
  'Dus',
  'Kaleng',
  'Pcs',
  'Sachet',
  'Ampul',
  'Vial',
] as const;

export const RETAIL_UNITS = [
  'Strip',
  'Blister',
  'Tablet',
  'Kapsul',
  'Kaplet',
  'Sachet',
  'Botol',
  'Tube',
  'Ampul',
  'Pcs',
] as const;

export function roundToNearestHundred(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.ceil(value / 100) * 100;
}

export function roundUpToStep(value: number, step: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (!Number.isFinite(step) || step <= 0) return Math.round(value);
  return Math.ceil(value / step) * step;
}

export function roundToNearestFiveHundred(value: number): number {
  return roundUpToStep(value, 500);
}

export type CashierRoundingStep = 0 | 100 | 500 | 1000;

export interface CalculatedPricing {
  netBuyBeforeTax: number;
  effectiveCostPerPack: number;
  effectiveCostPerRetail: number;
  autoSellPrice: number;
  finalSellPrice: number;
  autoRetailSellPrice: number;
  finalRetailSellPrice: number;
  grossMarginPackPercent: number;
}

export function calculateMedicinePricing(input: {
  buyPrice: number;
  buyDiscountPercent: number;
  includeTax11: boolean;
  marginPercent: number;
  unitsPerPack: number;
  hasCustomSellPrice: boolean;
  sellPrice: number;
  hasCustomRetailPrice: boolean;
  retailSellPrice: number;
  pbfHnaPerUnit?: number;
  roundingStep?: number;
}): CalculatedPricing {
  const buy = Math.max(0, Number(input.buyPrice) || 0);
  const disc = Math.min(99, Math.max(0, Number(input.buyDiscountPercent) || 0));
  const margin = Math.max(0, Number(input.marginPercent) || 0);
  const units = Math.max(1, Math.floor(Number(input.unitsPerPack) || 1));
  const pbfHna = Math.max(0, Number(input.pbfHnaPerUnit) || 0);
  const step = input.roundingStep === undefined ? 500 : Math.max(0, Number(input.roundingStep) || 0);

  const netBuyBeforeTax = buy * (1 - disc / 100);
  const effectiveCostPerPack = input.includeTax11 ? netBuyBeforeTax * 1.11 : netBuyBeforeTax;
  const effectiveCostPerRetail = effectiveCostPerPack / units;

  // Match Android ApotekKu APK: when buyPrice is already net after a PBF discount
  // (pbfHnaPerUnit > buyPrice), auto selling price is computed from the gross HNA (pbfHnaPerUnit).
  const autoSellBaseBeforeTax = pbfHna > buy ? pbfHna : netBuyBeforeTax;
  const autoSellBase = input.includeTax11 ? autoSellBaseBeforeTax * 1.11 : autoSellBaseBeforeTax;
  const rawAutoSellPrice = autoSellBase * (1 + margin / 100);
  const autoSellPrice = roundUpToStep(rawAutoSellPrice, step);
  const finalSellPrice = input.hasCustomSellPrice && input.sellPrice > 0 ? input.sellPrice : autoSellPrice;

  const rawAutoRetailSellPrice = finalSellPrice / units;
  const autoRetailSellPrice = roundUpToStep(rawAutoRetailSellPrice, step);
  const finalRetailSellPrice =
    input.hasCustomRetailPrice && input.retailSellPrice > 0
      ? input.retailSellPrice
      : autoRetailSellPrice;

  const grossMarginPackPercent =
    effectiveCostPerPack > 0
      ? ((finalSellPrice - effectiveCostPerPack) / effectiveCostPerPack) * 100
      : 0;

  return {
    netBuyBeforeTax,
    effectiveCostPerPack,
    effectiveCostPerRetail,
    autoSellPrice,
    finalSellPrice,
    autoRetailSellPrice,
    finalRetailSellPrice,
    grossMarginPackPercent,
  };
}

export function sortBatchesFEFO(batches: MedicineBatch[]): MedicineBatch[] {
  return [...batches].sort((a, b) => {
    const da = a.expiryDate || '9999-12-31';
    const db = b.expiryDate || '9999-12-31';
    return da.localeCompare(db);
  });
}

export function daysUntilExpiry(expiryDate?: string): number | null {
  if (!expiryDate) return null;
  const parsed = new Date(expiryDate + 'T23:59:59');
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  const diff = parsed.getTime() - now.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export type ExpiryStatus = 'EXPIRED' | 'CRITICAL_30' | 'WARNING_90' | 'NEAR_180' | 'SAFE' | 'UNKNOWN';

export function getExpiryStatus(expiryDate?: string): ExpiryStatus {
  const days = daysUntilExpiry(expiryDate);
  if (days === null) return 'UNKNOWN';
  if (days <= 0) return 'EXPIRED';
  if (days <= 30) return 'CRITICAL_30';
  if (days <= 90) return 'WARNING_90';
  if (days <= 180) return 'NEAR_180';
  return 'SAFE';
}

export function getExpiryLabel(status: ExpiryStatus): string {
  switch (status) {
    case 'EXPIRED':
      return 'Kadaluarsa';
    case 'CRITICAL_30':
      return '≤ 30 Hari';
    case 'WARNING_90':
      return '≤ 90 Hari';
    case 'NEAR_180':
      return '≤ 6 Bulan';
    case 'SAFE':
      return 'Aman';
    default:
      return 'Tanpa ED';
  }
}

export function getEarliestBatch(med: Medicine): MedicineBatch | null {
  const active = sortBatchesFEFO((med.batches || []).filter((b) => (Number(b.quantity) || 0) > 0));
  return active[0] || (med.batches && med.batches[0]) || null;
}

export function deductBatchesFEFO(
  batches: MedicineBatch[],
  deductQty: number
): { batches: MedicineBatch[]; usedBatch?: string; usedExpiry?: string } {
  const sorted = sortBatchesFEFO(batches);
  let remaining = Math.max(0, deductQty);
  let usedBatch: string | undefined;
  let usedExpiry: string | undefined;

  const updated: MedicineBatch[] = [];
  for (const batch of sorted) {
    const qty = Math.max(0, Number(batch.quantity) || 0);
    if (remaining > 0 && qty > 0) {
      if (!usedBatch) {
        usedBatch = batch.batchNumber;
        usedExpiry = batch.expiryDate;
      }
      const take = Math.min(qty, remaining);
      remaining -= take;
      const left = qty - take;
      if (left > 0) {
        updated.push({ ...batch, quantity: Number(left.toFixed(4)) });
      }
    } else if (qty > 0) {
      updated.push({ ...batch, quantity: qty });
    }
  }
  return { batches: updated, usedBatch, usedExpiry };
}

export function formatIDR(value: number | undefined | null): string {
  const num = Number(value) || 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(num));
}

export function formatNumber(value: number | undefined | null, decimals = 0): string {
  const num = Number(value) || 0;
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(num);
}

export function formatDateID(value?: string | number | null): string {
  if (!value) return '-';
  const d = typeof value === 'number' ? new Date(value) : new Date(value.length === 10 ? value + 'T00:00:00' : value);
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDateTimeID(value?: unknown): string {
  const ms = toMillis(value);
  if (!ms) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const t = Date.parse(value);
    return Number.isNaN(t) ? 0 : t;
  }
  if (typeof value === 'object') {
    const v = value as { toMillis?: () => number; seconds?: number };
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (typeof v.seconds === 'number') return v.seconds * 1000;
  }
  return 0;
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function makeId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}
