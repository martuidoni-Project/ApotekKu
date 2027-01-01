import { formatNumber } from './pricing';
import type { PosReceipt } from '../types/apotek';

export type PrinterMode = 'BROWSER' | 'BLUETOOTH' | 'USB';
export type PaperWidth = '58mm' | '80mm';

export type DividerStyle = '-' | '=' | '*';

export interface PrinterSettings {
  mode: PrinterMode;
  paperWidth: PaperWidth;
  autoPrint: boolean;
  storeName: string;
  storeSubtitle: string;
  storeAddress: string;
  storePhone: string;
  headerNote: string;
  footerNote: string;
  showReceiptNumber: boolean;
  showDateTime: boolean;
  showCashierName: boolean;
  showCustomerName: boolean;
  showPaymentMethod: boolean;
  dividerStyle: DividerStyle;
}

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  mode: 'BROWSER',
  paperWidth: '80mm',
  autoPrint: false,
  storeName: '',
  storeSubtitle: '',
  storeAddress: '',
  storePhone: '',
  headerNote: '',
  footerNote: 'Terima kasih, semoga lekas sembuh.',
  showReceiptNumber: true,
  showDateTime: true,
  showCashierName: true,
  showCustomerName: true,
  showPaymentMethod: true,
  dividerStyle: '-',
};

export function resolveStoreName(settings: PrinterSettings, fallbackName: string): string {
  return settings.storeName.trim() || fallbackName || 'ApotekKu';
}

export function loadPrinterSettings(warehouseId: string): PrinterSettings {
  try {
    const raw = localStorage.getItem(`apotekku_printer_${warehouseId}`);
    if (!raw) return DEFAULT_PRINTER_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PrinterSettings>;
    return {
      mode:
        parsed.mode === 'BLUETOOTH' || parsed.mode === 'USB' || parsed.mode === 'BROWSER'
          ? parsed.mode
          : 'BROWSER',
      paperWidth: parsed.paperWidth === '58mm' ? '58mm' : '80mm',
      autoPrint: Boolean(parsed.autoPrint),
      storeName: String(parsed.storeName || ''),
      storeSubtitle: String(parsed.storeSubtitle || ''),
      storeAddress: String(parsed.storeAddress || ''),
      storePhone: String(parsed.storePhone || ''),
      headerNote: String(parsed.headerNote || ''),
      footerNote:
        parsed.footerNote !== undefined
          ? String(parsed.footerNote)
          : DEFAULT_PRINTER_SETTINGS.footerNote,
      showReceiptNumber: parsed.showReceiptNumber !== false,
      showDateTime: parsed.showDateTime !== false,
      showCashierName: parsed.showCashierName !== false,
      showCustomerName: parsed.showCustomerName !== false,
      showPaymentMethod: parsed.showPaymentMethod !== false,
      dividerStyle:
        parsed.dividerStyle === '=' || parsed.dividerStyle === '*' ? parsed.dividerStyle : '-',
    };
  } catch {
    return DEFAULT_PRINTER_SETTINGS;
  }
}

export function savePrinterSettings(warehouseId: string, settings: PrinterSettings): void {
  try {
    localStorage.setItem(`apotekku_printer_${warehouseId}`, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

// --- Minimal Web Bluetooth & WebUSB structural types ---
interface BtCharacteristic {
  properties: { write?: boolean; writeWithoutResponse?: boolean };
  writeValue: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
}
interface BtService {
  getCharacteristics: () => Promise<BtCharacteristic[]>;
}
interface BtGattServer {
  connected: boolean;
  connect: () => Promise<BtGattServer>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<BtService>;
  getPrimaryServices: () => Promise<BtService[]>;
}
interface BtDevice {
  name?: string;
  gatt?: BtGattServer;
  addEventListener?: (type: string, listener: () => void) => void;
}
interface UsbEndpoint {
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous';
  endpointNumber: number;
}
interface UsbAlternate {
  endpoints: UsbEndpoint[];
}
interface UsbInterface {
  interfaceNumber: number;
  alternates: UsbAlternate[];
}
interface UsbConfiguration {
  configurationValue: number;
  interfaces: UsbInterface[];
}
interface UsbDeviceLike {
  productName?: string;
  manufacturerName?: string;
  opened: boolean;
  configuration: UsbConfiguration | null;
  configurations: UsbConfiguration[];
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (configurationValue: number) => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: BufferSource) => Promise<{ status: string }>;
}

const PRINTER_BT_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];

function getNavigatorBluetooth(): {
  requestDevice: (opts: { acceptAllDevices: boolean; optionalServices: string[] }) => Promise<BtDevice>;
} | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as {
    bluetooth?: {
      requestDevice: (opts: { acceptAllDevices: boolean; optionalServices: string[] }) => Promise<BtDevice>;
    };
  };
  return nav.bluetooth || null;
}

function getNavigatorUsb(): {
  requestDevice: (opts: { filters: Array<Record<string, unknown>> }) => Promise<UsbDeviceLike>;
} | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as {
    usb?: {
      requestDevice: (opts: { filters: Array<Record<string, unknown>> }) => Promise<UsbDeviceLike>;
    };
  };
  return nav.usb || null;
}

export function isBluetoothSupported(): boolean {
  return Boolean(getNavigatorBluetooth());
}

export function isUsbSupported(): boolean {
  return Boolean(getNavigatorUsb());
}

// --- Active direct printer session state ---
let btDevice: BtDevice | null = null;
let btChar: BtCharacteristic | null = null;
let usbDevice: UsbDeviceLike | null = null;
let usbEndpointNum: number | null = null;

export interface ConnectedPrinterInfo {
  mode: 'BLUETOOTH' | 'USB';
  name: string;
}

export function getConnectedPrinter(): ConnectedPrinterInfo | null {
  if (btDevice?.gatt?.connected && btChar) {
    return { mode: 'BLUETOOTH', name: btDevice.name || 'Printer Bluetooth' };
  }
  if (usbDevice?.opened && usbEndpointNum !== null) {
    return {
      mode: 'USB',
      name: usbDevice.productName || usbDevice.manufacturerName || 'Printer USB',
    };
  }
  return null;
}

export async function disconnectPrinter(): Promise<void> {
  try {
    if (btDevice?.gatt?.connected) {
      btDevice.gatt.disconnect();
    }
  } catch {
    // ignore
  }
  btDevice = null;
  btChar = null;

  try {
    if (usbDevice?.opened) {
      await usbDevice.close();
    }
  } catch {
    // ignore
  }
  usbDevice = null;
  usbEndpointNum = null;
}

export async function connectBluetoothPrinter(): Promise<ConnectedPrinterInfo> {
  const bt = getNavigatorBluetooth();
  if (!bt) {
    throw new Error(
      'Browser ini belum mendukung Web Bluetooth. Gunakan Google Chrome atau Microsoft Edge pada HTTPS/localhost.'
    );
  }

  await disconnectPrinter();

  const device = await bt.requestDevice({
    acceptAllDevices: true,
    optionalServices: PRINTER_BT_SERVICES,
  });

  if (!device.gatt) {
    throw new Error('Perangkat Bluetooth ini tidak memiliki koneksi GATT.');
  }

  const server = await device.gatt.connect();
  let writableChar: BtCharacteristic | null = null;

  // Try known thermal printer services first
  for (const uuid of PRINTER_BT_SERVICES) {
    try {
      const svc = await server.getPrimaryService(uuid);
      const chars = await svc.getCharacteristics();
      const found = chars.find((c) => c.properties.writeWithoutResponse || c.properties.write);
      if (found) {
        writableChar = found;
        break;
      }
    } catch {
      // try next UUID
    }
  }

  // Fallback: inspect all accessible primary services
  if (!writableChar) {
    const services = await server.getPrimaryServices();
    for (const svc of services) {
      const chars = await svc.getCharacteristics();
      const found = chars.find((c) => c.properties.writeWithoutResponse || c.properties.write);
      if (found) {
        writableChar = found;
        break;
      }
    }
  }

  if (!writableChar) {
    server.disconnect();
    throw new Error('Karakteristik cetak ESC/POS tidak ditemukan pada printer Bluetooth ini.');
  }

  device.addEventListener?.('gattserverdisconnected', () => {
    if (btDevice === device) {
      btDevice = null;
      btChar = null;
    }
  });

  btDevice = device;
  btChar = writableChar;
  return { mode: 'BLUETOOTH', name: device.name || 'Printer Bluetooth' };
}

export async function connectUsbPrinter(): Promise<ConnectedPrinterInfo> {
  const usb = getNavigatorUsb();
  if (!usb) {
    throw new Error(
      'Browser ini belum mendukung WebUSB. Gunakan Google Chrome atau Microsoft Edge, atau pilih mode Dialog Print Windows.'
    );
  }

  await disconnectPrinter();

  const device = await usb.requestDevice({ filters: [] });
  await device.open();

  const targetConfig = device.configuration || device.configurations[0];
  if (!targetConfig) {
    await device.close();
    throw new Error('Konfigurasi USB printer tidak terbaca.');
  }

  if (!device.configuration) {
    await device.selectConfiguration(targetConfig.configurationValue);
  }

  let foundIface: number | null = null;
  let foundEp: number | null = null;
  for (const iface of targetConfig.interfaces) {
    for (const alt of iface.alternates) {
      const outEp = alt.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');
      if (outEp) {
        foundIface = iface.interfaceNumber;
        foundEp = outEp.endpointNumber;
        break;
      }
    }
    if (foundIface !== null) break;
  }

  if (foundIface === null || foundEp === null) {
    await device.close();
    throw new Error('Endpoint cetak USB tidak ditemukan pada perangkat ini.');
  }

  try {
    await device.claimInterface(foundIface);
  } catch {
    await device.close();
    throw new Error(
      'Port USB sedang dipakai driver Windows. Gunakan mode "Dialog Print Windows" untuk printer yang sudah terinstal drivernya.'
    );
  }

  usbDevice = device;
  usbEndpointNum = foundEp;
  return {
    mode: 'USB',
    name: device.productName || device.manufacturerName || 'Printer USB',
  };
}

// --- ESC/POS Byte Encoder ---

function toAsciiBytes(text: string): number[] {
  const clean = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\n]/g, ' ');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    out.push(clean.charCodeAt(i));
  }
  return out;
}

function wrapLine(text: string, width: number): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w.length > width ? w.slice(0, width) : w;
    } else if (current.length + 1 + w.length <= width) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w.length > width ? w.slice(0, width) : w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function padPair(left: string, right: string, width: number): string {
  const r = right.slice(0, width);
  const maxLeft = Math.max(0, width - r.length - 1);
  const l = left.length > maxLeft ? left.slice(0, maxLeft) : left;
  const spaces = Math.max(1, width - l.length - r.length);
  return `${l}${' '.repeat(spaces)}${r}`;
}

function formatRpPlain(amount: number): string {
  return `Rp ${formatNumber(Math.round(amount))}`;
}

function pushLine(buf: number[], text = ''): void {
  buf.push(...toAsciiBytes(text), 0x0a);
}

function pushMultiline(buf: number[], text: string, width: number): void {
  const paragraphs = text.split(/\r?\n/);
  for (const p of paragraphs) {
    if (!p.trim()) {
      pushLine(buf, '');
      continue;
    }
    for (const line of wrapLine(p, width)) {
      pushLine(buf, line);
    }
  }
}

export function encodeReceiptEscPos(
  receipt: PosReceipt,
  fallbackStoreName: string,
  settings: PrinterSettings
): Uint8Array {
  const width = settings.paperWidth === '58mm' ? 32 : 48;
  const dividerChar = settings.dividerStyle === '=' || settings.dividerStyle === '*' ? settings.dividerStyle : '-';
  const divider = dividerChar.repeat(width);
  const storeName = resolveStoreName(settings, fallbackStoreName);
  const buf: number[] = [];

  // Initialize printer
  buf.push(0x1b, 0x40);

  // Header (centered)
  buf.push(0x1b, 0x61, 0x01); // align center
  buf.push(0x1b, 0x45, 0x01); // bold on
  buf.push(0x1d, 0x21, 0x01); // double height
  pushMultiline(buf, storeName, width);
  buf.push(0x1d, 0x21, 0x00); // normal size
  buf.push(0x1b, 0x45, 0x00); // bold off
  if (settings.storeSubtitle.trim()) {
    pushMultiline(buf, settings.storeSubtitle, width);
  }
  if (settings.storeAddress.trim()) {
    pushMultiline(buf, settings.storeAddress, width);
  }
  if (settings.storePhone.trim()) {
    pushLine(buf, `Telp: ${settings.storePhone.trim()}`);
  }
  if (settings.headerNote.trim()) {
    pushMultiline(buf, settings.headerNote, width);
  }
  pushLine(buf, divider);

  // Meta (left aligned)
  const hasMeta =
    settings.showReceiptNumber ||
    settings.showDateTime ||
    settings.showCashierName ||
    settings.showCustomerName;

  if (hasMeta) {
    buf.push(0x1b, 0x61, 0x00); // align left
    if (settings.showReceiptNumber) pushLine(buf, `No  : ${receipt.receiptNumber}`);
    if (settings.showDateTime) {
      pushLine(buf, `Tgl : ${new Date(receipt.createdAt).toLocaleString('id-ID')}`);
    }
    if (settings.showCashierName) pushLine(buf, `Ksr : ${receipt.cashierName}`);
    if (settings.showCustomerName) pushLine(buf, `Plg : ${receipt.customerName}`);
    pushLine(buf, divider);
  }

  // Items
  buf.push(0x1b, 0x61, 0x00); // align left
  for (const it of receipt.items) {
    buf.push(0x1b, 0x45, 0x01);
    for (const line of wrapLine(it.name, width)) pushLine(buf, line);
    buf.push(0x1b, 0x45, 0x00);
    pushLine(
      buf,
      padPair(
        `${it.quantity} ${it.unitLabel} x ${formatNumber(it.unitPrice)}`,
        formatNumber(it.subtotal),
        width
      )
    );
  }
  pushLine(buf, divider);

  // Totals
  pushLine(buf, padPair('Subtotal', formatRpPlain(receipt.subtotal), width));
  if (receipt.discount > 0) {
    pushLine(buf, padPair('Diskon', `-${formatRpPlain(receipt.discount)}`, width));
  }
  buf.push(0x1b, 0x45, 0x01);
  pushLine(buf, padPair('TOTAL', formatRpPlain(receipt.total), width));
  buf.push(0x1b, 0x45, 0x00);
  const payLabel = settings.showPaymentMethod ? `Bayar (${receipt.paymentMethod})` : 'Bayar';
  pushLine(buf, padPair(payLabel, formatRpPlain(receipt.cashReceived), width));
  if (receipt.paymentMethod === 'TUNAI') {
    pushLine(buf, padPair('Kembali', formatRpPlain(receipt.changeAmount), width));
  }

  // Footer
  if (settings.footerNote.trim()) {
    buf.push(0x1b, 0x61, 0x01);
    pushLine(buf, '');
    pushMultiline(buf, settings.footerNote, width);
  }
  pushLine(buf, '');
  pushLine(buf, '');
  pushLine(buf, '');

  // Partial cut (ignored gracefully by printers without cutter)
  buf.push(0x1d, 0x56, 0x42, 0x00);

  return new Uint8Array(buf);
}

export function encodeTestPrintEscPos(fallbackStoreName: string, settings: PrinterSettings): Uint8Array {
  const width = settings.paperWidth === '58mm' ? 32 : 48;
  const dividerChar = settings.dividerStyle === '=' || settings.dividerStyle === '*' ? settings.dividerStyle : '-';
  const divider = dividerChar.repeat(width);
  const storeName = resolveStoreName(settings, fallbackStoreName);
  const buf: number[] = [];

  buf.push(0x1b, 0x40);
  buf.push(0x1b, 0x61, 0x01);
  buf.push(0x1b, 0x45, 0x01);
  pushMultiline(buf, storeName, width);
  buf.push(0x1b, 0x45, 0x00);
  if (settings.storeSubtitle.trim()) pushMultiline(buf, settings.storeSubtitle, width);
  if (settings.storeAddress.trim()) pushMultiline(buf, settings.storeAddress, width);
  if (settings.storePhone.trim()) pushLine(buf, `Telp: ${settings.storePhone.trim()}`);
  pushLine(buf, 'UJI CETAK PRINTER THERMAL');
  pushLine(buf, divider);
  buf.push(0x1b, 0x61, 0x00);
  pushLine(buf, padPair('Kertas', settings.paperWidth, width));
  pushLine(buf, padPair('Koneksi', settings.mode, width));
  pushLine(buf, padPair('Waktu', new Date().toLocaleTimeString('id-ID'), width));
  pushLine(buf, divider);
  buf.push(0x1b, 0x61, 0x01);
  if (settings.footerNote.trim()) pushMultiline(buf, settings.footerNote, width);
  else pushLine(buf, 'Printer siap digunakan!');
  pushLine(buf, '');
  pushLine(buf, '');
  pushLine(buf, '');
  buf.push(0x1d, 0x56, 0x42, 0x00);
  return new Uint8Array(buf);
}

export async function printRawEscPos(data: Uint8Array): Promise<void> {
  if (btDevice?.gatt?.connected && btChar) {
    const chunkSize = 100;
    for (let offset = 0; offset < data.length; offset += chunkSize) {
      const slice = data.slice(offset, offset + chunkSize);
      if (btChar.properties.writeWithoutResponse && btChar.writeValueWithoutResponse) {
        await btChar.writeValueWithoutResponse(slice);
      } else {
        await btChar.writeValue(slice);
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    return;
  }

  if (usbDevice?.opened && usbEndpointNum !== null) {
    const chunkSize = 512;
    for (let offset = 0; offset < data.length; offset += chunkSize) {
      const slice = data.slice(offset, offset + chunkSize);
      const res = await usbDevice.transferOut(usbEndpointNum, slice);
      if (res.status !== 'ok') {
        throw new Error('Gagal mengirim data ke printer USB.');
      }
    }
    return;
  }

  throw new Error('Belum ada printer Bluetooth/USB yang terhubung.');
}
