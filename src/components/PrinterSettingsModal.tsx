import React, { useState } from 'react';
import { Bluetooth, Usb, Printer, X, CheckCircle2, Unplug, FileCheck2 } from 'lucide-react';
import {
  connectBluetoothPrinter,
  connectUsbPrinter,
  disconnectPrinter,
  encodeTestPrintEscPos,
  isBluetoothSupported,
  isUsbSupported,
  printRawEscPos,
  type ConnectedPrinterInfo,
  type PrinterMode,
  type PrinterSettings,
} from '../lib/thermalPrinter';

export const PrinterSettingsModal: React.FC<{
  storeName: string;
  settings: PrinterSettings;
  connected: ConnectedPrinterInfo | null;
  onChangeSettings: (next: PrinterSettings) => void;
  onConnectionChange: (info: ConnectedPrinterInfo | null) => void;
  onTestBrowserPrint: () => void;
  onClose: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({
  storeName,
  settings,
  connected,
  onChangeSettings,
  onConnectionChange,
  onTestBrowserPrint,
  onClose,
  onNotify,
}) => {
  const [busy, setBusy] = useState(false);
  const btOk = isBluetoothSupported();
  const usbOk = isUsbSupported();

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Pengaturan Printer Struk
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Hubungkan printer thermal Bluetooth, USB langsung, atau driver Windows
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

        <div className="p-5 overflow-y-auto flex-1 space-y-5 text-xs">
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
                    onClick={() => void handleConnect(settings.mode === 'BLUETOOTH' ? 'BLUETOOTH' : 'USB')}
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

          {/* Receipt Header & Footer */}
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <p className="font-semibold text-slate-700 dark:text-slate-300">Teks Tambahan Struk</p>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Alamat Apotek (opsional)</label>
                <input
                  type="text"
                  value={settings.storeAddress}
                  onChange={(e) =>
                    onChangeSettings({ ...settings, storeAddress: e.target.value })
                  }
                  placeholder="Jl. Merdeka No. 10"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">No. Telepon (opsional)</label>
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
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Catatan Bawah Struk</label>
              <input
                type="text"
                value={settings.footerNote}
                onChange={(e) =>
                  onChangeSettings({ ...settings, footerNote: e.target.value })
                }
                placeholder="Terima kasih, semoga lekas sembuh."
                className={inputCls}
              />
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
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
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
};
