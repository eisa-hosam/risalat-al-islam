import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import JSZip from 'jszip';

const OWNER_EMAIL = 'eh1329706@gmail.com';
const ROOT_DIR = path.resolve(process.cwd());
const EXPORTABLE_ROOT_FILES = [
  '.env.example',
  '.gitignore',
  'eslint.config.js',
  'firebase-applet-config.json',
  'firebase-blueprint.json',
  'firestore.rules',
  'index.html',
  'metadata.json',
  'package.json',
  'security_spec.md',
  'server.ts',
  'tsconfig.json',
  'vite.config.ts',
];

function addDirectoryToZip(zip: JSZip, absDir: string, zipPrefix: string) {
  const entries = fs.readdirSync(absDir, { withFileTypes: true });
  for (const entry of entries) {
    const absEntry = path.resolve(absDir, entry.name);
    if (!absEntry.startsWith(ROOT_DIR + path.sep)) continue;
    const relZipPath = `${zipPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      addDirectoryToZip(zip, absEntry, relZipPath);
    } else if (entry.isFile()) {
      zip.file(relZipPath, fs.readFileSync(absEntry));
    }
  }
}
const PORT = 3000;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200 MB
const MAX_POSTER_BYTES = 5 * 1024 * 1024; // 5 MB
const CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB chunks (well below proxy limits)

const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'videos');
const UPLOAD_POSTER_DIR = path.resolve(process.cwd(), 'uploads', 'posters');
const TMP_DIR = path.resolve(process.cwd(), 'uploads', 'tmp');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_POSTER_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

// Read projectId from firebase-applet-config.json for verifyIdToken (no IAM needed)
const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as {
  projectId: string;
};

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email?: string;
    emailVerified: boolean;
  };
}

interface UploadSession {
  uid: string;
  ext: string;
  fileSize: number;
  totalChunks: number;
  nextIndex: number;
  receivedBytes: number;
  tempPath: string;
  createdAt: number;
}

const uploadSessions = new Map<string, UploadSession>();

// Clean up abandoned upload sessions older than 30 minutes
setInterval(() => {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, session] of uploadSessions.entries()) {
    if (session.createdAt < cutoff) {
      if (fs.existsSync(session.tempPath)) {
        fs.unlinkSync(session.tempPath);
      }
      uploadSessions.delete(id);
    }
  }
}, 5 * 60 * 1000).unref();

async function requireVerifiedUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'رمز التحقق غير صالح.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'يجب تأكيد البريد الإلكتروني أولاً.' });
      return;
    }
    req.authUser = {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
    };
    next();
  } catch {
    res.status(401).json({ error: 'انتهت جلسة الدخول أو الرمز غير صالح.' });
  }
}

const ALLOWED_EXTENSIONS: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
};

const SAFE_FILENAME_REGEX = /^[a-zA-Z0-9_-]+\.(mp4|webm|mov|m4v)$/;
const SAFE_POSTER_FILENAME_REGEX = /^poster_[a-zA-Z0-9_-]+\.(jpg|png|webp)$/;
const SAFE_UPLOAD_ID_REGEX = /^[a-f0-9-]{36}$/;

function detectPosterImageExt(buf: Buffer): '.jpg' | '.png' | '.webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return '.jpg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return '.png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp';
  }
  return null;
}

function resolveExtension(mimeType: string, fileName: string): string | null {
  if (ALLOWED_EXTENSIONS[mimeType]) {
    return ALLOWED_EXTENSIONS[mimeType];
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.mp4')) return '.mp4';
  if (lower.endsWith('.webm')) return '.webm';
  if (lower.endsWith('.mov')) return '.mov';
  if (lower.endsWith('.m4v')) return '.m4v';
  return null;
}

function resolveSafeVideoPath(filename: string): string | null {
  if (!SAFE_FILENAME_REGEX.test(filename)) {
    return null;
  }
  const resolved = path.resolve(UPLOAD_DIR, filename);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function resolveSafePosterPath(filename: string): string | null {
  if (!SAFE_POSTER_FILENAME_REGEX.test(filename)) {
    return null;
  }
  const resolved = path.resolve(UPLOAD_POSTER_DIR, filename);
  if (!resolved.startsWith(UPLOAD_POSTER_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  // Step 1: Initialize chunked upload session
  app.post(
    '/api/videos/upload/init',
    express.json({ limit: '16kb' }),
    requireVerifiedUser,
    (req: AuthenticatedRequest, res: Response) => {
      const mimeType = String(req.body?.mimeType || '');
      const fileName = String(req.body?.fileName || '');
      const fileSize = Number(req.body?.fileSize || 0);
      const totalChunks = Number(req.body?.totalChunks || 0);

      const ext = resolveExtension(mimeType, fileName);
      if (!ext) {
        res.status(400).json({
          error: 'صيغة الفيديو غير مدعومة. الصيغ المدعومة: MP4, WebM, MOV.',
        });
        return;
      }

      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_VIDEO_BYTES) {
        res.status(413).json({
          error: 'حجم الفيديو يجب أن يكون أقل من ٢٠٠ ميجابايت.',
        });
        return;
      }

      const expectedMaxChunks = Math.ceil(MAX_VIDEO_BYTES / CHUNK_SIZE) + 1;
      if (
        !Number.isInteger(totalChunks) ||
        totalChunks < 1 ||
        totalChunks > expectedMaxChunks
      ) {
        res.status(400).json({ error: 'بيانات تقسيم الملف غير صالحة.' });
        return;
      }

      const uploadId = crypto.randomUUID();
      const tempPath = path.resolve(TMP_DIR, `${uploadId}.part`);
      if (!tempPath.startsWith(TMP_DIR + path.sep)) {
        res.status(400).json({ error: 'مسار مؤقت غير صالح.' });
        return;
      }

      fs.writeFileSync(tempPath, Buffer.alloc(0));
      uploadSessions.set(uploadId, {
        uid: req.authUser!.uid,
        ext,
        fileSize,
        totalChunks,
        nextIndex: 0,
        receivedBytes: 0,
        tempPath,
        createdAt: Date.now(),
      });

      res.status(201).json({ uploadId, chunkSize: CHUNK_SIZE });
    }
  );

  // Step 2: Receive a 2MB binary chunk
  app.post(
    '/api/videos/upload/chunk/:uploadId/:chunkIndex',
    requireVerifiedUser,
    express.raw({ type: 'application/octet-stream', limit: '4mb' }),
    (req: AuthenticatedRequest, res: Response) => {
      const uploadId = String(req.params.uploadId || '');
      const chunkIndex = Number(req.params.chunkIndex);

      if (!SAFE_UPLOAD_ID_REGEX.test(uploadId)) {
        res.status(400).json({ error: 'معرف الرفع غير صالح.' });
        return;
      }

      const session = uploadSessions.get(uploadId);
      if (!session) {
        res.status(404).json({ error: 'جلسة الرفع غير موجودة أو انتهت.' });
        return;
      }

      if (session.uid !== req.authUser!.uid) {
        res.status(403).json({ error: 'غير مصرح لك بإكمال هذا الرفع.' });
        return;
      }

      if (!Number.isInteger(chunkIndex) || chunkIndex !== session.nextIndex) {
        res.status(409).json({
          error: 'ترتيب أجزاء الفيديو غير متطابق، يرجى إعادة المحاولة.',
        });
        return;
      }

      const chunkBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (chunkBuf.length === 0 || chunkBuf.length > CHUNK_SIZE + 1024) {
        res.status(400).json({ error: 'حجم الجزء المرسل غير صالح.' });
        return;
      }

      if (session.receivedBytes + chunkBuf.length > MAX_VIDEO_BYTES) {
        res.status(413).json({ error: 'تجاوز الملف الحد الأقصى للحجم المسموح.' });
        return;
      }

      fs.appendFileSync(session.tempPath, chunkBuf);
      session.receivedBytes += chunkBuf.length;
      session.nextIndex += 1;

      res.json({
        received: chunkIndex,
        bytes: session.receivedBytes,
      });
    }
  );

  // Step 3: Finalize uploaded video file
  app.post(
    '/api/videos/upload/complete/:uploadId',
    requireVerifiedUser,
    (req: AuthenticatedRequest, res: Response) => {
      const uploadId = String(req.params.uploadId || '');
      if (!SAFE_UPLOAD_ID_REGEX.test(uploadId)) {
        res.status(400).json({ error: 'معرف الرفع غير صالح.' });
        return;
      }

      const session = uploadSessions.get(uploadId);
      if (!session) {
        res.status(404).json({ error: 'جلسة الرفع غير موجودة.' });
        return;
      }

      if (session.uid !== req.authUser!.uid) {
        res.status(403).json({ error: 'غير مصرح لك بإتمام هذا الرفع.' });
        return;
      }

      if (session.nextIndex !== session.totalChunks || session.receivedBytes <= 0) {
        res.status(400).json({ error: 'لم تكتمل جميع أجزاء الفيديو بعد.' });
        return;
      }

      const finalFilename = `vid_${Date.now()}_${crypto
        .randomBytes(6)
        .toString('hex')}${session.ext}`;
      const finalPath = resolveSafeVideoPath(finalFilename);
      if (!finalPath) {
        res.status(500).json({ error: 'تعذر حفظ الملف النهائي.' });
        return;
      }

      fs.renameSync(session.tempPath, finalPath);
      uploadSessions.delete(uploadId);

      res.status(201).json({
        filename: finalFilename,
        url: `/api/videos/file/${finalFilename}`,
        size: session.receivedBytes,
      });
    }
  );

  // Stream / download uploaded video with HTTP Range support
  app.get('/api/videos/file/:filename', (req: Request, res: Response) => {
    const rawName = String(req.params.filename || '');
    const safePath = resolveSafeVideoPath(rawName);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'ملف الفيديو غير موجود.' });
      return;
    }
    res.sendFile(safePath);
  });

  // Owner-only file deletion cleanup
  app.delete(
    '/api/videos/file/:filename',
    requireVerifiedUser,
    (req: AuthenticatedRequest, res: Response) => {
      if (req.authUser?.email?.toLowerCase() !== OWNER_EMAIL) {
        res.status(403).json({ error: 'هذه الصلاحية مخصصة لمالك المنصة فقط.' });
        return;
      }

      const rawName = String(req.params.filename || '');
      const safePath = resolveSafeVideoPath(rawName);
      if (!safePath) {
        res.status(400).json({ error: 'اسم الملف غير صالح.' });
        return;
      }

      if (fs.existsSync(safePath)) {
        fs.unlinkSync(safePath);
      }
      res.json({ deleted: true });
    }
  );

  // Poster image upload (verified user, magic-byte checked, max 5MB)
  app.post(
    '/api/posters/upload',
    requireVerifiedUser,
    express.raw({
      type: ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream'],
      limit: '6mb',
    }),
    (req: AuthenticatedRequest, res: Response) => {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.length === 0) {
        res.status(400).json({ error: 'لم يتم استلام ملف الصورة.' });
        return;
      }
      if (buf.length > MAX_POSTER_BYTES) {
        res.status(413).json({
          error: 'حجم صورة البوستر يجب أن يكون أقل من ٥ ميجابايت.',
        });
        return;
      }

      const ext = detectPosterImageExt(buf);
      if (!ext) {
        res.status(400).json({
          error: 'صيغة الصورة غير مدعومة. الصيغ المدعومة: JPG, PNG, WebP.',
        });
        return;
      }

      const filename = `poster_${Date.now()}_${crypto
        .randomBytes(6)
        .toString('hex')}${ext}`;
      const safePath = resolveSafePosterPath(filename);
      if (!safePath) {
        res.status(500).json({ error: 'تعذر حفظ صورة البوستر.' });
        return;
      }

      fs.writeFileSync(safePath, buf);
      res.status(201).json({
        filename,
        url: `/api/posters/file/${filename}`,
      });
    }
  );

  // Serve uploaded poster images safely
  app.get('/api/posters/file/:filename', (req: Request, res: Response) => {
    const rawName = String(req.params.filename || '');
    const safePath = resolveSafePosterPath(rawName);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'صورة البوستر غير موجودة.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(safePath);
  });

  // Owner-only poster deletion cleanup
  app.delete(
    '/api/posters/file/:filename',
    requireVerifiedUser,
    (req: AuthenticatedRequest, res: Response) => {
      if (req.authUser?.email?.toLowerCase() !== OWNER_EMAIL) {
        res.status(403).json({ error: 'هذه الصلاحية مخصصة لمالك المنصة فقط.' });
        return;
      }

      const rawName = String(req.params.filename || '');
      const safePath = resolveSafePosterPath(rawName);
      if (!safePath) {
        res.status(400).json({ error: 'اسم ملف البوستر غير صالح.' });
        return;
      }

      if (fs.existsSync(safePath)) {
        fs.unlinkSync(safePath);
      }
      res.json({ deleted: true });
    }
  );

  // Owner-only source code export as ZIP for GitHub
  app.get(
    '/api/admin/export-source',
    requireVerifiedUser,
    async (req: AuthenticatedRequest, res: Response) => {
      if (req.authUser?.email?.toLowerCase() !== OWNER_EMAIL) {
        res.status(403).json({ error: 'هذه الصلاحية مخصصة لمالك المنصة فقط.' });
        return;
      }

      try {
        const zip = new JSZip();

        for (const filename of EXPORTABLE_ROOT_FILES) {
          const absFile = path.resolve(ROOT_DIR, filename);
          if (
            absFile.startsWith(ROOT_DIR + path.sep) &&
            fs.existsSync(absFile) &&
            fs.statSync(absFile).isFile()
          ) {
            zip.file(filename, fs.readFileSync(absFile));
          }
        }

        const srcDir = path.resolve(ROOT_DIR, 'src');
        if (srcDir.startsWith(ROOT_DIR + path.sep) && fs.existsSync(srcDir)) {
          addDirectoryToZip(zip, srcDir, 'src');
        }

        const buffer = await zip.generateAsync({
          type: 'nodebuffer',
          compression: 'DEFLATE',
          compressionOptions: { level: 6 },
        });

        res.setHeader('Content-Type', 'application/zip');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="risalat-al-islam-source.zip"'
        );
        res.send(buffer);
      } catch {
        res.status(500).json({ error: 'تعذر تجهيز حزمة الأكواد حالياً.' });
      }
    }
  );

  // Arab World village, ezba & city geocoding search proxy (Nominatim OSM)
  const ARAB_COUNTRY_CODES: Record<string, string> = {
    مصر: 'eg',
    السعودية: 'sa',
    الإمارات: 'ae',
    قطر: 'qa',
    الكويت: 'kw',
    البحرين: 'bh',
    'سلطنة عُمان': 'om',
    اليمن: 'ye',
    الأردن: 'jo',
    فلسطين: 'ps',
    سوريا: 'sy',
    لبنان: 'lb',
    العراق: 'iq',
    السودان: 'sd',
    ليبيا: 'ly',
    تونس: 'tn',
    الجزائر: 'dz',
    المغرب: 'ma',
    موريتانيا: 'mr',
    جيبوتي: 'dj',
    الصومال: 'so',
    'جزر القمر': 'km',
  };
  const ALL_ARAB_CODES = Object.values(ARAB_COUNTRY_CODES).join(',');
  const PLACE_TYPE_AR: Record<string, string> = {
    hamlet: 'عزبة / نجع',
    isolated_dwelling: 'عزبة / تجمع سكني',
    village: 'قرية',
    suburb: 'حي / منطقة',
    quarter: 'حي',
    neighbourhood: 'منطقة سكنية',
    town: 'مدينة / مركز',
    city: 'مدينة',
    county: 'مركز',
    state: 'محافظة',
    municipality: 'بلدية',
  };

  interface GeocodeResultItem {
    id: string;
    name: string;
    displayName: string;
    placeTypeAr: string;
    lat: number;
    lng: number;
  }

  const geocodeCache = new Map<
    string,
    { expiresAt: number; results: GeocodeResultItem[] }
  >();

  app.get('/api/qibla/search', async (req: Request, res: Response) => {
    const rawQ = String(req.query.q || '').trim();
    const rawCountry = String(req.query.country || 'الكل').trim();

    if (rawQ.length < 2 || rawQ.length > 120) {
      res
        .status(400)
        .json({ error: 'يرجى كتابة حرفين على الأقل للبحث عن القرية أو العزبة.' });
      return;
    }

    const countryCode = ARAB_COUNTRY_CODES[rawCountry] || ALL_ARAB_CODES;
    const cacheKey = `${countryCode}::${rawQ.toLowerCase()}`;
    const cached = geocodeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ results: cached.results });
      return;
    }

    try {
      const params = new URLSearchParams({
        q: rawQ,
        format: 'jsonv2',
        'accept-language': 'ar',
        addressdetails: '1',
        countrycodes: countryCode,
        limit: '15',
      });

      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?${params.toString()}`,
        {
          headers: {
            'User-Agent': 'RisalatAlIslamQiblaFinder/1.0',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(8000),
        }
      );

      if (!response.ok) {
        res.status(502).json({
          error: 'تعذر الوصول إلى خدمة الخرائط حالياً، حاول مرة أخرى.',
        });
        return;
      }

      const rawData = (await response.json()) as Array<{
        place_id?: number;
        lat?: string;
        lon?: string;
        name?: string;
        display_name?: string;
        type?: string;
        addresstype?: string;
      }>;

      const results: GeocodeResultItem[] = [];
      for (const item of Array.isArray(rawData) ? rawData : []) {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const typeKey = String(item.addresstype || item.type || '').toLowerCase();
        const displayName = String(item.display_name || item.name || rawQ);
        const shortName =
          String(item.name || '').trim() || displayName.split(',')[0].trim();

        results.push({
          id: `osm-${item.place_id ?? `${lat.toFixed(4)}-${lng.toFixed(4)}`}`,
          name: shortName,
          displayName,
          placeTypeAr: PLACE_TYPE_AR[typeKey] || 'موقع جغرافي',
          lat,
          lng,
        });
      }

      if (geocodeCache.size > 400) {
        const oldestKey = geocodeCache.keys().next().value;
        if (oldestKey) geocodeCache.delete(oldestKey);
      }
      geocodeCache.set(cacheKey, {
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
        results,
      });

      res.json({ results });
    } catch {
      res.status(504).json({
        error: 'استغرق البحث وقتاً طويلاً، يرجى المحاولة مرة أخرى.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
