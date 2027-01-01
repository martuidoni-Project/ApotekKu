import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Load public Firebase config strictly to verify Auth ID tokens server-side
let firebaseApiKey = '';
try {
  const cfgRaw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
  const cfg = JSON.parse(cfgRaw);
  firebaseApiKey = typeof cfg.apiKey === 'string' ? cfg.apiKey : '';
} catch {
  firebaseApiKey = '';
}

const getGeminiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Object.assign(
      new Error('GEMINI_API_KEY belum dikonfigurasi di Settings > Secrets.'),
      { status: 500 }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
};

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

async function verifyFirebaseUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sesi login tidak ditemukan. Silakan masuk dengan Google.' });
      return;
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.length < 20) {
      res.status(401).json({ error: 'Token autentikasi tidak valid.' });
      return;
    }
    if (!firebaseApiKey) {
      res.status(500).json({ error: 'Konfigurasi Firebase server tidak tersedia.' });
      return;
    }

    const verifyResp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!verifyResp.ok) {
      res.status(401).json({ error: 'Sesi Google telah berakhir. Silakan login ulang.' });
      return;
    }
    const data = (await verifyResp.json()) as { users?: Array<{ localId?: string }> };
    if (!data.users || !data.users[0]?.localId) {
      res.status(401).json({ error: 'Pengguna tidak terverifikasi.' });
      return;
    }
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(401).json({ error: 'Gagal memverifikasi sesi pengguna.' });
  }
}

interface IncomingImage {
  mimeType: string;
  data: string;
}

interface CatalogHint {
  id: string;
  name: string;
  unit?: string;
  retailUnitName?: string;
  unitsPerPack?: number;
  manufacturer?: string;
}

function sanitizeImage(img: unknown): IncomingImage | null {
  if (!img || typeof img !== 'object') return null;
  const candidate = img as Record<string, unknown>;
  const rawMime = typeof candidate.mimeType === 'string' ? candidate.mimeType.toLowerCase().trim() : '';
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!ALLOWED_MIME_TYPES.has(mimeType)) return null;
  let data = typeof candidate.data === 'string' ? candidate.data.trim() : '';
  const commaIdx = data.indexOf(',');
  if (commaIdx !== -1 && data.slice(0, commaIdx).includes('base64')) {
    data = data.slice(commaIdx + 1);
  }
  if (!data || data.length > 10_000_000) return null;
  return { mimeType, data };
}

function handleGeminiError(res: Response, err: unknown): void {
  console.error('Gemini API Error:', err);
  const message = err instanceof Error ? err.message : 'Gagal memproses gambar dengan AI.';
  const status =
    typeof (err as { status?: number })?.status === 'number'
      ? (err as { status: number }).status
      : message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
      ? 429
      : message.includes('403') || message.includes('API_KEY')
      ? 403
      : 500;

  let friendlyMessage = message;
  if (status === 429) {
    friendlyMessage = 'Kuota permintaan AI sementara penuh. Tunggu sebentar lalu coba lagi.';
  } else if (status === 403 || message.includes('API_KEY_INVALID')) {
    friendlyMessage = 'Kunci API Gemini belum valid. Periksa pengaturan di Settings > Secrets.';
  }
  res.status(status).json({ error: friendlyMessage });
}

const INVOICE_SCHEMA = {
  type: 'object',
  properties: {
    supplierName: { type: 'string', description: 'Nama PBF / Distributor / Supplier pada faktur.' },
    invoiceNumber: { type: 'string', description: 'Nomor faktur atau nomor surat jalan.' },
    invoiceDate: { type: 'string', description: 'Tanggal faktur format YYYY-MM-DD jika terbaca.' },
    dueDate: { type: 'string', description: 'Tanggal jatuh tempo format YYYY-MM-DD jika terbaca.' },
    paymentTerms: { type: 'string', description: 'Termin pembayaran seperti COD, 14 hari, 30 hari, atau Kredit.' },
    hasPpn11: { type: 'boolean', description: 'True jika faktur mencantumkan PPN 11% terpisah atau sudah termasuk PPN.' },
    ppnIncludedInLinePrice: { type: 'boolean', description: 'True jika harga satuan di tabel sudah termasuk PPN.' },
    subtotal: { type: 'number', description: 'Total harga sebelum PPN (angka tanpa titik ribuan).' },
    totalDiscount: { type: 'number', description: 'Total diskon faktur dalam Rupiah.' },
    ppnAmount: { type: 'number', description: 'Nominal PPN dalam Rupiah jika tercantum.' },
    grandTotal: { type: 'number', description: 'Total tagihan akhir faktur dalam Rupiah.' },
    notes: { type: 'string', description: 'Catatan tambahan penting seperti promo, retur, atau halaman kurang jelas.' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          rawName: { type: 'string', description: 'Nama barang persis seperti tertulis di faktur.' },
          name: { type: 'string', description: 'Nama obat yang dirapikan dan mudah dikenali.' },
          manufacturer: { type: 'string', description: 'Nama pabrik/principal jika tertulis.' },
          category: { type: 'string', description: 'Perkiraan kategori: Obat Bebas, Obat Bebas Terbatas, Obat Keras, Herbal, Vitamin & Suplemen, Alkes, atau Lainnya.' },
          batchNumber: { type: 'string', description: 'Nomor batch / lot.' },
          expiryDate: { type: 'string', description: 'Tanggal kadaluarsa format YYYY-MM-DD (jika hanya bulan/tahun gunakan tanggal terakhir bulan tsb).' },
          quantity: { type: 'number', description: 'Jumlah unit beli sesuai faktur.' },
          unit: { type: 'string', description: 'Satuan kemasan beli (Box, Botol, Fls, Tube, Strip, Dus, Pcs).' },
          buyPrice: { type: 'number', description: 'Harga satuan HNA beli SEBELUM diskon (dalam Rupiah, angka murni).' },
          discountPercent: { type: 'number', description: 'Persentase diskon item (0-100). Jika diskon bertingkat misal 5%+2%, hitung efektifnya.' },
          taxIncluded: { type: 'boolean', description: 'True jika harga beli satuan pada baris ini sudah termasuk PPN 11%.' },
          subtotal: { type: 'number', description: 'Total bersih baris setelah diskon.' },
          unitsPerPack: { type: 'number', description: 'Perkiraan isi eceran per kemasan beli (misal Box isi 10 strip -> 10, Botol -> 1).' },
          retailUnitName: { type: 'string', description: 'Nama satuan eceran (Strip, Blister, Tablet, Kapsul, Sachet, Botol, Tube, Pcs).' },
          matchedMedicineId: { type: 'string', description: 'ID obat dari daftar katalog jika cocok dengan yakin, atau string kosong jika obat baru.' },
          matchConfidence: { type: 'string', description: 'Tingkat kecocokan: high, medium, atau none.' },
        },
        required: [
          'rawName',
          'name',
          'batchNumber',
          'expiryDate',
          'quantity',
          'unit',
          'buyPrice',
          'discountPercent',
          'taxIncluded',
          'unitsPerPack',
          'retailUnitName',
          'matchedMedicineId',
          'matchConfidence',
        ],
      },
    },
  },
  required: [
    'supplierName',
    'invoiceNumber',
    'invoiceDate',
    'dueDate',
    'hasPpn11',
    'ppnIncludedInLinePrice',
    'subtotal',
    'totalDiscount',
    'ppnAmount',
    'grandTotal',
    'items',
  ],
};

const PACKAGING_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Nama dagang obat lengkap beserta kekuatan sediaan.' },
    genericName: { type: 'string', description: 'Zat aktif / nama generik.' },
    manufacturer: { type: 'string', description: 'Nama pabrik / produsen.' },
    category: { type: 'string', description: 'Kategori: Obat Bebas, Obat Bebas Terbatas, Obat Keras, Herbal, Vitamin & Suplemen, Alkes, atau Lainnya.' },
    dosageForm: { type: 'string', description: 'Bentuk sediaan seperti Tablet, Kapsul, Sirup, Salep, Tetes Mata, Inhaler.' },
    unit: { type: 'string', description: 'Satuan kemasan utama (Box, Botol, Tube, Pcs).' },
    unitsPerPack: { type: 'number', description: 'Jumlah isi eceran per kemasan utama (contoh 10 strip atau 30 tablet).' },
    retailUnitName: { type: 'string', description: 'Satuan eceran (Strip, Blister, Tablet, Kapsul, Sachet, Botol, Tube, Pcs).' },
    batchNumber: { type: 'string', description: 'Nomor batch jika terlihat pada kemasan.' },
    expiryDate: { type: 'string', description: 'Tanggal kadaluarsa format YYYY-MM-DD jika terlihat.' },
    hetPrice: { type: 'number', description: 'Harga Eceran Tertinggi (HET) dalam Rupiah jika tertera, jika tidak 0.' },
    barcode: { type: 'string', description: 'Angka barcode EAN/UPC jika terbaca.' },
    registrationNumber: { type: 'string', description: 'Nomor izin edar BPOM (NIE) seperti DKL/DBL/GKL/TR jika terlihat.' },
    notes: { type: 'string', description: 'Catatan tambahan penting seperti aturan penyimpanan atau keterangan kemasan.' },
  },
  required: [
    'name',
    'genericName',
    'manufacturer',
    'category',
    'unit',
    'unitsPerPack',
    'retailUnitName',
    'batchNumber',
    'expiryDate',
    'hetPrice',
    'barcode',
    'registrationNumber',
  ],
};

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'ApotekKu API' });
  });

  app.post('/api/gemini/scan-invoice', verifyFirebaseUser, async (req: Request, res: Response) => {
    try {
      const body = req.body as { images?: unknown[]; catalogHints?: unknown[] };
      if (!Array.isArray(body.images) || body.images.length === 0) {
        res.status(400).json({ error: 'Unggah minimal 1 halaman foto faktur.' });
        return;
      }
      if (body.images.length > 6) {
        res.status(400).json({ error: 'Maksimal 6 halaman faktur per proses scan.' });
        return;
      }
      const images = body.images.map(sanitizeImage).filter((x): x is IncomingImage => x !== null);
      if (images.length === 0) {
        res.status(400).json({ error: 'Format gambar tidak didukung. Gunakan JPG, PNG, WebP, atau PDF.' });
        return;
      }

      const catalog: CatalogHint[] = Array.isArray(body.catalogHints)
        ? body.catalogHints.slice(0, 250).map((c) => {
            const item = c as Record<string, unknown>;
            return {
              id: String(item.id || '').slice(0, 120),
              name: String(item.name || '').slice(0, 140),
              unit: item.unit ? String(item.unit).slice(0, 40) : undefined,
              retailUnitName: item.retailUnitName ? String(item.retailUnitName).slice(0, 40) : undefined,
              unitsPerPack: typeof item.unitsPerPack === 'number' ? item.unitsPerPack : undefined,
              manufacturer: item.manufacturer ? String(item.manufacturer).slice(0, 80) : undefined,
            };
          })
        : [];

      const ai = getGeminiClient();
      const inputBlocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = images.map((img) =>
        img.mimeType === 'application/pdf'
          ? { type: 'document', mime_type: img.mimeType, data: img.data }
          : { type: 'image', mime_type: img.mimeType, data: img.data }
      );

      inputBlocks.push({
        type: 'text',
        text: `Ekstrak seluruh data faktur pembelian obat PBF dari ${images.length} halaman ini (gabungkan semua halaman menjadi satu daftar item tanpa duplikat).
Aturan penting:
- Semua harga & nominal dalam Rupiah sebagai angka murni (tanpa "Rp", tanpa titik ribuan; perhatikan format angka Indonesia 1.250.000 = 1250000 dan 12,50 = 12.5).
- Periksa apakah faktur memiliki PPN 11% (tercantum di footer/header atau sudah include di harga satuan).
- Untuk setiap item, deteksi diskon persen (%). Jika tertulis diskon bertingkat (misal 10+2), hitung diskon efektif: 1 - (1-0.10)*(1-0.02) = 11.8%.
- Deteksi isi kemasan eceran (unitsPerPack & retailUnitName) dari nama barang seperti "BOX/10 STRIP", "10X10 TAB", "FLS 60ML", dll.
- Tanggal gunakan format YYYY-MM-DD. Jika ED hanya tertulis "05/2028" atau "MAY 28", ubah ke akhir bulan tersebut ("2028-05-31").
- Cocokkan setiap item ke daftar katalog berikut jika sama secara nama & kekuatan sediaan. Jika cocok isi matchedMedicineId dengan ID katalog dan matchConfidence ("high"/"medium"); jika tidak cocok biarkan matchedMedicineId "" dan matchConfidence "none".

Daftar katalog gudang saat ini (JSON):
${JSON.stringify(catalog)}`,
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'Anda adalah asisten apoteker ahli OCR dan akuntansi faktur PBF Indonesia. Ekstrak seluruh kolom faktur dengan akurat, jangan mengarang data yang tidak terlihat (gunakan 0 atau string kosong jika tidak ada).',
        input: inputBlocks,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: INVOICE_SCHEMA,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'AI tidak mengembalikan hasil ekstraksi. Coba foto ulang lebih jelas.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({ ok: true, data: parsed });
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  app.post('/api/gemini/scan-packaging', verifyFirebaseUser, async (req: Request, res: Response) => {
    try {
      const body = req.body as { image?: unknown };
      const image = sanitizeImage(body.image);
      if (!image || image.mimeType === 'application/pdf') {
        res.status(400).json({ error: 'Unggah foto kemasan obat berformat JPG, PNG, atau WebP.' });
        return;
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'Anda adalah asisten apoteker Indonesia ahli membaca kemasan obat, golongan obat BPOM, NIE, barcode, HET, batch, dan tanggal kadaluarsa.',
        input: [
          { type: 'image', mime_type: image.mimeType, data: image.data },
          {
            type: 'text',
            text: `Identifikasi obat dari foto kemasan ini dan isi seluruh atribut produk seakurat mungkin. Perkirakan golongan obat (Obat Bebas / Obat Bebas Terbatas / Obat Keras / Herbal / Vitamin & Suplemen / Alkes) berdasarkan logo lingkaran hijau/biru/merah K atau NIE jika terlihat. Format tanggal ED: YYYY-MM-DD.`,
          },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: PACKAGING_SCHEMA,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'AI tidak berhasil membaca kemasan obat.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({ ok: true, data: parsed });
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-preview-hmr-ws',
          transform(code, id) {
            if (id.includes('@vite/client') || id.includes('vite/dist/client/client.mjs')) {
              return code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled in middleware mode */'
                )
                .replace(
                  'setupForwardConsoleHandler(transport, forwardConsole);',
                  '/* console forward disabled without WS */'
                )
                .replace(
                  'else throw new SendBeforeConnectError("send was called before connect");',
                  'else return;'
                )
                .replace(
                  'else throw new SendBeforeConnectError("invoke was called before connect");',
                  'else return undefined;'
                );
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ApotekKu server running at http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start ApotekKu server:', err);
  process.exit(1);
});
