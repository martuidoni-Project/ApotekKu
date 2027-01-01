import React from 'react';
import { formatIDR, formatNumber } from '../lib/pricing';
import { resolveStoreName, type PrinterSettings } from '../lib/thermalPrinter';
import type { PosReceipt } from '../types/apotek';

export const ReceiptPaper: React.FC<{
  id?: string;
  receipt: PosReceipt;
  fallbackStoreName: string;
  settings: PrinterSettings;
}> = ({ id, receipt, fallbackStoreName, settings }) => {
  const storeName = resolveStoreName(settings, fallbackStoreName);
  const chars = settings.paperWidth === '58mm' ? 32 : 42;
  const divider = (
    settings.dividerStyle === '=' || settings.dividerStyle === '*' ? settings.dividerStyle : '-'
  ).repeat(chars);

  const hasMeta =
    settings.showReceiptNumber ||
    settings.showDateTime ||
    settings.showCashierName ||
    settings.showCustomerName;

  const renderLines = (text: string, className: string) =>
    text
      .split(/\r?\n/)
      .map((line, i) => (
        <p key={i} className={`${className} whitespace-pre-wrap break-words`}>
          {line || '\u00A0'}
        </p>
      ));

  return (
    <div
      id={id}
      data-paper-width={settings.paperWidth}
      className={`mx-auto ${
        settings.paperWidth === '58mm' ? 'w-[48mm]' : 'w-[72mm]'
      } max-w-full bg-white text-black p-3 font-mono text-[11px] leading-snug shadow-sm`}
    >
      {/* Header */}
      <div className="text-center">
        {renderLines(storeName, 'text-sm font-bold leading-tight')}
        {settings.storeSubtitle.trim() && renderLines(settings.storeSubtitle.trim(), 'text-[10px]')}
        {settings.storeAddress.trim() && renderLines(settings.storeAddress.trim(), 'text-[10px]')}
        {settings.storePhone.trim() && (
          <p className="text-[10px]">Telp: {settings.storePhone.trim()}</p>
        )}
        {settings.headerNote.trim() && renderLines(settings.headerNote.trim(), 'text-[10px] mt-0.5')}
      </div>

      <p className="my-1.5 overflow-hidden whitespace-nowrap text-[10px] tracking-tighter text-center select-none">
        {divider}
      </p>

      {/* Meta */}
      {hasMeta && (
        <>
          <div className="space-y-0.5 text-[10px]">
            {settings.showReceiptNumber && <p>No: {receipt.receiptNumber}</p>}
            {settings.showDateTime && (
              <p>Tgl: {new Date(receipt.createdAt).toLocaleString('id-ID')}</p>
            )}
            {settings.showCashierName && <p>Kasir: {receipt.cashierName}</p>}
            {settings.showCustomerName && <p>Pelanggan: {receipt.customerName}</p>}
          </div>
          <p className="my-1.5 overflow-hidden whitespace-nowrap text-[10px] tracking-tighter text-center select-none">
            {divider}
          </p>
        </>
      )}

      {/* Items */}
      <div className="space-y-1.5">
        {receipt.items.map((it, idx) => (
          <div key={idx}>
            <p className="font-semibold break-words">{it.name}</p>
            <div className="flex justify-between gap-2">
              <span>
                {it.quantity} {it.unitLabel} x {formatNumber(it.unitPrice)}
              </span>
              <span className="shrink-0">{formatNumber(it.subtotal)}</span>
            </div>
          </div>
        ))}
      </div>

      <p className="my-1.5 overflow-hidden whitespace-nowrap text-[10px] tracking-tighter text-center select-none">
        {divider}
      </p>

      {/* Totals */}
      <div className="space-y-0.5">
        <div className="flex justify-between gap-2">
          <span>Subtotal</span>
          <span>{formatIDR(receipt.subtotal)}</span>
        </div>
        {receipt.discount > 0 && (
          <div className="flex justify-between gap-2">
            <span>Diskon</span>
            <span>-{formatIDR(receipt.discount)}</span>
          </div>
        )}
        <div className="flex justify-between gap-2 font-bold text-xs pt-1 border-t border-black">
          <span>TOTAL</span>
          <span>{formatIDR(receipt.total)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>
            {settings.showPaymentMethod ? `Bayar (${receipt.paymentMethod})` : 'Bayar'}
          </span>
          <span>{formatIDR(receipt.cashReceived)}</span>
        </div>
        {receipt.paymentMethod === 'TUNAI' && (
          <div className="flex justify-between gap-2">
            <span>Kembali</span>
            <span>{formatIDR(receipt.changeAmount)}</span>
          </div>
        )}
      </div>

      {/* Footer */}
      {settings.footerNote.trim() && (
        <div className="mt-3 text-center">
          {renderLines(settings.footerNote.trim(), 'text-[10px]')}
        </div>
      )}
    </div>
  );
};
