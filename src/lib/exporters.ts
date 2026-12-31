import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateID, formatIDR, formatNumber } from './pricing';
import type { Medicine, PurchaseOrder, StockMovement } from '../types/apotek';

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportRowsToCSV(headers: string[], rows: Array<Array<string | number>>, filename: string): void {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function exportRowsToExcel(
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  filename: string
): void {
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  downloadBlob(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportTableToPDF(
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  filename: string,
  orientation: 'portrait' | 'landscape' = 'landscape'
): void {
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  doc.setFontSize(14);
  doc.setTextColor(4, 120, 87);
  doc.text(title, 14, 16);
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(subtitle, 14, 22);

  autoTable(doc, {
    head: [headers],
    body: rows.map((r) => r.map((c) => String(c ?? ''))),
    startY: 27,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [4, 120, 87], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export function exportInventoryBundle(
  medicines: Medicine[],
  warehouseName: string,
  format: 'csv' | 'xlsx' | 'pdf'
): void {
  const headers = [
    'Nama Obat',
    'Kategori',
    'Pabrik',
    'Stok',
    'Satuan',
    'Min Stok',
    'HNA Beli',
    'Disc (%)',
    'PPN 11%',
    'Harga Jual',
    'Isi/Pack',
    'Satuan Ecer',
    'Harga Ecer',
    'ED Terdekat',
    'Supplier',
  ];
  const rows = medicines.map((m) => {
    const earliest = [...(m.batches || [])].sort((a, b) =>
      (a.expiryDate || '9999').localeCompare(b.expiryDate || '9999')
    )[0];
    return [
      m.name,
      m.category,
      m.manufacturer || '-',
      Number(m.stock) || 0,
      m.unit,
      Number(m.minStock) || 0,
      Math.round(m.buyPrice || 0),
      m.buyDiscountPercent || 0,
      m.includeTax11 ? 'Ya' : 'Tidak',
      Math.round(m.sellPrice || 0),
      m.unitsPerPack || 1,
      m.retailUnitName || m.unit,
      Math.round(m.retailSellPrice || 0),
      earliest?.expiryDate ? formatDateID(earliest.expiryDate) : '-',
      m.supplier || m.pbfDiscountSupplier || '-',
    ];
  });
  const slug = `inventaris_${warehouseName.replace(/\s+/g, '_').toLowerCase()}`;
  if (format === 'csv') exportRowsToCSV(headers, rows, `${slug}.csv`);
  if (format === 'xlsx') exportRowsToExcel('Inventaris', headers, rows, `${slug}.xlsx`);
  if (format === 'pdf') {
    exportTableToPDF(
      `Laporan Inventaris — ${warehouseName}`,
      `Dicetak: ${formatDateID(Date.now())} · Total item: ${medicines.length}`,
      headers,
      rows,
      `${slug}.pdf`,
      'landscape'
    );
  }
}

export function exportMovementsBundle(
  movements: StockMovement[],
  warehouseName: string,
  format: 'csv' | 'xlsx' | 'pdf'
): void {
  const headers = [
    'Waktu',
    'Tipe',
    'Nama Obat',
    'Perubahan',
    'Satuan',
    'Harga Satuan',
    'Total',
    'Batch',
    'No. Faktur/Struk',
    'Supplier/Pembeli',
    'Petugas',
    'Catatan',
  ];
  const rows = movements.map((mv) => [
    mv.timestamp ? new Date(mv.timestamp).toLocaleString('id-ID') : '-',
    mv.type,
    mv.medicineName,
    mv.quantityDelta,
    mv.unit || '-',
    Math.round(mv.unitPrice || 0),
    Math.round(mv.totalPrice || 0),
    mv.batchNumber || '-',
    mv.invoiceNumber || mv.receiptNumber || '-',
    mv.supplier || mv.customerName || '-',
    mv.performedBy || '-',
    mv.reason || mv.note || '-',
  ]);
  const slug = `mutasi_${warehouseName.replace(/\s+/g, '_').toLowerCase()}`;
  if (format === 'csv') exportRowsToCSV(headers, rows, `${slug}.csv`);
  if (format === 'xlsx') exportRowsToExcel('Mutasi Stok', headers, rows, `${slug}.xlsx`);
  if (format === 'pdf') {
    exportTableToPDF(
      `Laporan Mutasi Stok — ${warehouseName}`,
      `Dicetak: ${formatDateID(Date.now())} · Total baris: ${movements.length}`,
      headers,
      rows,
      `${slug}.pdf`,
      'landscape'
    );
  }
}

export function exportPurchaseOrderPDF(po: PurchaseOrder, warehouseName: string): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFontSize(15);
  doc.setTextColor(4, 120, 87);
  doc.text('SURAT PESANAN OBAT (PO)', 14, 18);

  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(warehouseName, 14, 25);
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`No. SP: ${po.poNumber}`, 14, 32);
  doc.text(`Tanggal: ${formatDateID(po.orderDate)}`, 14, 37);
  doc.text(`Jenis SP: ${po.orderType}`, 14, 42);

  doc.text(`Kepada Yth. PBF: ${po.supplierName}`, 115, 32);
  if (po.supplierAddress) doc.text(`Alamat: ${po.supplierAddress}`, 115, 37);
  if (po.supplierPhone) doc.text(`Telp: ${po.supplierPhone}`, 115, 42);

  const rows = po.items.map((item, idx) => {
    const estTotal = item.quantity * item.estimatedPrice * (1 - (item.discountPercent || 0) / 100);
    return [
      idx + 1,
      item.name,
      item.manufacturer || '-',
      `${formatNumber(item.quantity)} ${item.unit}`,
      formatIDR(item.estimatedPrice),
      item.discountPercent ? `${item.discountPercent}%` : '-',
      formatIDR(estTotal),
    ];
  });

  const grandTotal = po.items.reduce(
    (sum, item) => sum + item.quantity * item.estimatedPrice * (1 - (item.discountPercent || 0) / 100),
    0
  );

  autoTable(doc, {
    head: [['No', 'Nama Obat', 'Pabrik', 'Jumlah', 'Est. HNA', 'Disc', 'Subtotal']],
    body: rows,
    startY: 50,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [4, 120, 87], textColor: [255, 255, 255] },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 90;
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`Estimasi Total (sebelum PPN): ${formatIDR(grandTotal)}`, 14, finalY + 10);
  if (po.notes) {
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Catatan: ${po.notes}`, 14, finalY + 17);
  }

  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('Apoteker Penanggung Jawab,', 130, finalY + 32);
  doc.text(po.pharmacistName || '(_______________________)', 130, finalY + 52);
  if (po.sipaNumber) {
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(`SIPA: ${po.sipaNumber}`, 130, finalY + 57);
  }

  doc.save(`PO_${po.poNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}
