import React, { useMemo, useState } from 'react';
import {
  Bluetooth,
  Usb,
  Printer,
  X,
  CheckCircle2,
  Unplug,
  FileCheck2,
  FileText,
  RotateCcw,
} from 'lucide-react';
import {
  connectBluetoothPrinter,
  connectUsbPrinter,
  DEFAULT_PRINTER_SETTINGS,
  disconnectPrinter,
  encodeTestPrintEscPos,
  isBluetoothSupported,
  isUsbSupported,
  printRawEscPos,
  type ConnectedPrinterInfo,
  type DividerStyle,
  type PrinterMode,
  type PrinterSettings,
} from '../lib/thermalPrinter';
import { ReceiptPaper } from './ReceiptPaper';
import type { PosReceipt } from '../types/apotek';

export const PrinterSettingsModal: React.FC<{
  storeName: string;
  cashierName: string;
  settings: PrinterSettings;
  connected: ConnectedPrinterInfo | null;
  onChangeSettings: (next: PrinterSettings) => void;
  onConnectionChange: (info: ConnectedPrinterInfo | null) => void;
  onTestBrowserPrint: () => void;
  onClose: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({
  storeName,
  cashierName,
  settings,
  connected,
  onChangeSettings,
  onConnectionChange,
  onTestBrowserPrint,
  onClose,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'connection' | 'format'>('connection');
  const [busy, setBusy] = useState(false);
  const btOk = isBluetoothSupported();
  const usbOk = isUsbSupported();

  const sampleReceipt = useMemo<PosReceipt>(
    () => ({
      id: 'preview',
      receiptNumber: 'TRX-CONTOH-001',
      createdAt: Date.now(),
      cashierName: cashierName || 'Kasir',
      customerName: 'Umum',
      paymentMethod: 'TUNAI',
      items: [
        {
          medicineId: 'm1',
          name: 'Paracetamol 500mg Strip',
          unitLabel: 'Strip',
          isRetail: false,
          quantity: 2,
          unitPrice: 6500,
          subtotal: 13000,
        },
        {
          medicineId: 'm2',
          name: 'Vitamin C 500mg',
          unitLabel: 'Box',
          isRetail: false,
          quantity: 1,
          unitPrice: 12500,
          subtotal: 12500,
        },
      ],
      subtotal: 25500,
      discount: 0,
      total: 25500,
      cashReceived: 50000,
      changeAmount: 24500,
    }),
    [cashierName]
  );

  const handleConnect = async (mode: 'BLUETOOTH' | 'USB') => {
    setBusy(true);
    try {
      const info =
        mode === 'BLUETOOTH' ? await connectBluetoothPrinter() : await connectUsbPrinter();
      onConnectionChange(info);
      onChangeSettings({ ...settings, mode });
      onNotify('success', `Terhubung ke ${info.name}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghubungkan printer.';
      if (!msg.toLowerCase().includes('cancelled') && !msg.toLowerCase().includes('no device selected')) {
        onNotify('error', msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      await disconnectPrinter();
      onConnectionChange(null);
      onNotify('info', 'Koneksi printer diputuskan.');
    } finally {
      setBusy(false);
    }
  };

  const handleTestPrint = async () => {
    if (settings.mode === 'BROWSER' || !connected) {
      onTestBrowserPrint();
      return;
    }
    setBusy(true);
    try {
      const bytes = encodeTestPrintEscPos(storeName, settings);
      await printRawEscPos(bytes);
      onNotify('success', 'Uji cetak berhasil dikirim ke printer.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengirim uji cetak.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetFormat = () => {
    onChangeSettings({
      ...settings,
      storeName: DEFAULT_PRINTER_SETTINGS.storeName,
      storeSubtitle: DEFAULT_PRINTER_SETTINGS.storeSubtitle,
      storeAddress: DEFAULT_PRINTER_SETTINGS.storeAddress,
      storePhone: DEFAULT_PRINTER_SETTINGS.storePhone,
      headerNote: DEFAULT_PRINTER_SETTINGS.headerNote,
      footerNote: DEFAULT_PRINTER_SETTINGS.footerNote,
      showReceiptNumber: true,
      showDateTime: true,
      showCashierName: true,
      showCustomerName: true,
      showPaymentMethod: true,
      dividerStyle: '-',
    });
    onNotify('info', 'Format struk dikembalikan ke default.');
  };

  const modeOptions: Array<{
    id: PrinterMode;
    label: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'BROWSER',
      label: 'Dialog Print',
      desc: 'USB / Wi-Fi driver Windows & Mac',
      icon: Printer,
    },
    {
      id: 'BLUETOOTH',
      label: 'Bluetooth',
      desc: 'Koneksi langsung ESC/POS BLE',
      icon: Bluetooth,
    },
    {
      id: 'USB',
      label: 'USB Langsung',
      desc: 'WebUSB ESC/POS (tanpa dialog)',
      icon: Usb,
    },
  ];

  const inputCls =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4">
      <div
        className={`w-full ${
          activeTab === 'format' ? 'max-w-3xl' : 'max-w-lg'
        } bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col transition-all`}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Pengaturan Printer & Format Struk
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Atur koneksi printer thermal, nama apotek, isi baris, dan catatan struk
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('connection')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                activeTab === 'connection'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Koneksi Printer</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('format')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                activeTab === 'format'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Format & Isi Struk</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 text-xs">
          {activeTab === 'connection' ? (
            <div className="space-y-5">
              {/* Connection Mode */}
              <div className="space-y-2">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Metode Koneksi
                </label>
                <div className="grid sm:grid-cols-3 gap-2">
                  {modeOptions.map((opt) => {
                    const Icon = opt.icon;
                    const active = settings.mode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeSettings({ ...settings, mode: opt.id })}
                        className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-emerald-700 dark:border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/50'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 mb-1.5 ${
                            active ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'
                          }`}
                        />
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{opt.label}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                          {opt.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Direct pairing card for Bluetooth / USB */}
              {settings.mode !== 'BROWSER' && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-4 space-y-3">
                  {connected && connected.mode === settings.mode ? (
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            Terhubung: {connected.name}
                          </p>
                          <p className="text-[11px] text-slate-500">Siap mencetak struk ESC/POS</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDisconnect()}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 font-semibold whitespace-nowrap cursor-pointer"
                      >
                        <Unplug className="w-3.5 h-3.5" />
                        Putuskan
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        {settings.mode === 'BLUETOOTH'
                          ? btOk
                            ? 'Pastikan printer Bluetooth sudah menyala lalu klik tombol di bawah untuk memilih perangkat.'
                            : 'Browser/iframe ini membatasi Web Bluetooth. Buka aplikasi langsung di Chrome/Edge melalui HTTPS (mis. apotekku-three.vercel.app).'
                          : usbOk
                          ? 'Sambungkan kabel USB printer thermal lalu klik tombol di bawah. Jika port USB dipakai driver Windows, pilih metode Dialog Print.'
                          : 'Browser/iframe ini membatasi WebUSB. Buka aplikasi langsung di Chrome/Edge melalui HTTPS atau gunakan Dialog Print Windows.'}
                      </p>
                      <button
                        type="button"
                        disabled={busy || (settings.mode === 'BLUETOOTH' ? !btOk : !usbOk)}
                        onClick={() =>
                          void handleConnect(settings.mode === 'BLUETOOTH' ? 'BLUETOOTH' : 'USB')
                        }
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold cursor-pointer"
                      >
                        {settings.mode === 'BLUETOOTH' ? (
                          <Bluetooth className="w-3.5 h-3.5" />
                        ) : (
                          <Usb className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {busy
                            ? 'Menghubungkan...'
                            : settings.mode === 'BLUETOOTH'
                            ? 'Cari & Hubungkan Bluetooth'
                            : 'Pilih Printer USB'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Paper Width & Auto Print */}
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Ukuran Kertas Struk
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                    {(['58mm', '80mm'] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onChangeSettings({ ...settings, paperWidth: w })}
                        className={`py-1.5 rounded-md font-mono font-semibold cursor-pointer ${
                          settings.paperWidth === w
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Cetak Otomatis
                  </label>
                  <label className="flex items-center gap-2 py-2 cursor-pointer text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={settings.autoPrint}
                      onChange={(e) =>
                        onChangeSettings({ ...settings, autoPrint: e.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>Otomatis cetak saat bayar</span>
                  </label>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid md:grid-cols-12 gap-5 items-start">
              {/* Left: Editable Fields */}
              <div className="md:col-span-7 space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      Identitas Header Struk
                    </p>
                    <button
                      type="button"
                      onClick={handleResetFormat}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset Default</span>
                    </button>
                  </div>

                  <div>
                    <label className="block text-slate-500 mb-1">Nama Apotek di Struk</label>
                    <input
                      type="text"
                      value={settings.storeName}
                      onChange={(e) =>
                        onChangeSettings({ ...settings, storeName: e.target.value })
                      }
                      placeholder={storeName || 'ApotekKu'}
                      className={inputCls}
                    />
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      Kosongkan jika ingin memakai nama gudang ({storeName}).
                    </p>
                  </div>

                  <div>
                    <label className="block text-slate-500 mb-1">
                      Subjudul / SIA / Nama Apoteker (opsional)
                    </label>
                    <input
                      type="text"
                      value={settings.storeSubtitle}
                      onChange={(e) =>
                        onChangeSettings({ ...settings, storeSubtitle: e.target.value })
                      }
                      placeholder="SIA: 123/456 • Apt. Nama Apoteker"
                      className={inputCls}
                    />
                  </div>

                  <div>
                    <label className="block text-slate-500 mb-1">Alamat Apotek (bisa 2 baris)</label>
                    <textarea
                      rows={2}
                      value={settings.storeAddress}
                      onChange={(e) =>
                        onChangeSettings({ ...settings, storeAddress: e.target.value })
                      }
                      placeholder={'Jl. Merdeka No. 10\nKec. Sukamaju, Kota ...'}
                      className={`${inputCls} resize-none`}
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-500 mb-1">No. Telepon / WA</label>
                      <input
                        type="text"
                        value={settings.storePhone}
                        onChange={(e) =>
                          onChangeSettings({ ...settings, storePhone: e.target.value })
                        }
                        placeholder="0812-xxxx-xxxx"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 mb-1">Garis Pemisah</label>
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                        {(
                          [
                            ['-', '---'],
                            ['=', '==='],
                            ['*', '***'],
                          ] as Array<[DividerStyle, string]>
                        ).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => onChangeSettings({ ...settings, dividerStyle: val })}
                            className={`py-1 rounded font-mono font-semibold cursor-pointer ${
                              settings.dividerStyle === val
                                ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-500 mb-1">
                      Catatan Tambahan Atas / Header (opsional)
                    </label>
                    <input
                      type="text"
                      value={settings.headerNote}
                      onChange={(e) =>
                        onChangeSettings({ ...settings, headerNote: e.target.value })
                      }
                      placeholder="Melayani Resep & Non-Resep"
                      className={inputCls}
                    />
                  </div>
                </div>

                {/* Visibility Toggles */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">
                    Baris yang Ditampilkan
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-slate-700 dark:text-slate-300">
                    {(
                      [
                        ['showReceiptNumber', 'No. Transaksi'],
                        ['showDateTime', 'Tanggal & Jam'],
                        ['showCashierName', 'Nama Kasir'],
                        ['showCustomerName', 'Nama Pelanggan'],
                        ['showPaymentMethod', 'Metode Bayar'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settings[key]}
                          onChange={(e) =>
                            onChangeSettings({ ...settings, [key]: e.target.checked })
                          }
                          className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Footer */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                  <label className="block font-semibold text-slate-800 dark:text-slate-200 mb-1">
                    Catatan Bawah Struk (bisa multi-baris)
                  </label>
                  <textarea
                    rows={3}
                    value={settings.footerNote}
                    onChange={(e) =>
                      onChangeSettings({ ...settings, footerNote: e.target.value })
                    }
                    placeholder={'Terima kasih, semoga lekas sembuh.\nBarang yang sudah dibeli tidak dapat dikembalikan.'}
                    className={`${inputCls} resize-none`}
                  />
                </div>
              </div>

              {/* Right: Live Preview */}
              <div className="md:col-span-5 space-y-2 md:sticky md:top-0">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-slate-700 dark:text-slate-300">
                    Pratinjau Langsung ({settings.paperWidth})
                  </p>
                  <div className="inline-flex gap-1">
                    {(['58mm', '80mm'] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onChangeSettings({ ...settings, paperWidth: w })}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold cursor-pointer ${
                          settings.paperWidth === w
                            ? 'bg-emerald-700 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 overflow-x-auto">
                  <ReceiptPaper
                    receipt={sampleReceipt}
                    fallbackStoreName={storeName}
                    settings={settings}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleTestPrint()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-700 dark:border-emerald-500 text-emerald-700 dark:text-emerald-400 font-semibold cursor-pointer"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Uji Cetak</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
          >
            Simpan & Selesai
          </button>
        </div>
      </div>
    </div>
  );
};
