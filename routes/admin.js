const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const store = require('../lib/store');
const auth = require('../lib/auth');

const router = express.Router();
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_MB || 500);

const VIDEO_TYPES = { 'video/mp4': 'mp4', 'video/webm': 'webm' };
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) =>
      cb(null, path.join(PUBLIC_DIR, 'uploads', file.fieldname === 'videoFile' ? 'videos' : 'thumbs')),
    filename: (req, file, cb) => {
      const ext = VIDEO_TYPES[file.mimetype] || IMAGE_TYPES[file.mimetype];
      cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`);
    },
  }),
  limits: { fileSize: MAX_VIDEO_MB * 1024 * 1024, files: 2 },
  fileFilter: (req, file, cb) => {
    const ok = file.fieldname === 'videoFile' ? VIDEO_TYPES[file.mimetype] : IMAGE_TYPES[file.mimetype];
    if (ok) return cb(null, true);
    const err = new Error(
      file.fieldname === 'videoFile' ? 'Format video harus MP4 atau WebM.' : 'Thumbnail harus JPG, PNG, atau WebP.'
    );
    err.code = 'BAD_TYPE';
    cb(err);
  },
}).fields([{ name: 'videoFile', maxCount: 1 }, { name: 'thumbFile', maxCount: 1 }]);

// Jalankan multer, simpan pesan galat ke req.uploadError alih-alih melempar.
function handleUpload(req, res, next) {
  upload(req, res, (err) => {
    if (err) {
      req.uploadError = err.code === 'LIMIT_FILE_SIZE'
        ? `Ukuran file melebihi batas ${MAX_VIDEO_MB} MB.`
        : err.message || 'Upload gagal.';
    }
    next();
  });
}

function removeUpload(rel) {
  if (!rel || !rel.startsWith('/uploads/')) return;
  const abs = path.join(PUBLIC_DIR, rel);
  if (!abs.startsWith(path.join(PUBLIC_DIR, 'uploads'))) return;
  fs.unlink(abs, () => {});
}

function uploadedRel(req, field) {
  const f = req.files && req.files[field] && req.files[field][0];
  if (!f) return null;
  return `/uploads/${field === 'videoFile' ? 'videos' : 'thumbs'}/${f.filename}`;
}

function slugify(text) {
  return String(text || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function uniqueSlug(base, taken) {
  let slug = base || 'video';
  let n = 2;
  while (taken.has(slug)) slug = `${base}-${n++}`;
  return slug;
}

function parseYoutubeId(input) {
  const s = String(input || '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{11})/);
  return m ? m[1] : null;
}

const MESSAGES = {
  dibuat: 'Video berhasil disimpan.',
  diperbarui: 'Perubahan disimpan.',
  dihapus: 'Video dihapus.',
  'kat-dibuat': 'Kategori ditambahkan.',
  'kat-diperbarui': 'Kategori diperbarui.',
  'kat-dihapus': 'Kategori dihapus.',
  'kat-terpakai': 'Kategori masih berisi video, pindahkan dulu videonya.',
  'kom-disembunyikan': 'Komentar disembunyikan dari situs.',
  'kom-ditampilkan': 'Komentar ditampilkan lagi.',
  'kom-dihapus': 'Komentar dihapus.',
};

router.use(express.urlencoded({ extended: false }));
router.use(auth.sameOrigin);
router.use((req, res, next) => {
  res.locals.adminPath = req.path;
  res.locals.flash = MESSAGES[req.query.ok] || null;
  res.locals.site = store.getDb().site;
  res.locals.formatViews = (n) => new Intl.NumberFormat('id-ID').format(n);
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex');
  next();
});

// ---------- Login ----------
router.get('/login', (req, res) => {
  if (auth.isLoggedIn(req)) return res.redirect('/admin');
  res.render('admin/login', { error: null, next: req.query.next || '/admin', configured: auth.passwordConfigured() });
});

router.post('/login', (req, res) => {
  const ip = req.ip;
  const next = typeof req.body.next === 'string' && req.body.next.startsWith('/admin') ? req.body.next : '/admin';
  const render = (error, status = 401) =>
    res.status(status).render('admin/login', { error, next, configured: auth.passwordConfigured() });
  if (auth.tooManyAttempts(ip)) return render('Terlalu banyak percobaan. Coba lagi 15 menit lagi.', 429);
  if (!auth.checkPassword(req.body.password)) {
    auth.recordFailure(ip);
    return render('Kata sandi salah.');
  }
  auth.clearFailures(ip);
  auth.login(req, res);
  res.redirect(next);
});

router.post('/logout', (req, res) => {
  auth.logout(req, res);
  res.redirect('/admin/login');
});

router.use(auth.requireAdmin);

// ---------- Dashboard ----------
router.get('/', (req, res) => {
  const range = [7, 14, 30].includes(Number(req.query.hari)) ? Number(req.query.hari) : 14;
  const { videos, categories } = store.load({ includeDrafts: true });
  const series = store.dailySeries(range * 2);
  const current = series.slice(range);
  const previous = series.slice(0, range);
  const sum = (arr, k) => arr.reduce((a, x) => a + x[k], 0);

  const periodViews = sum(current, 'views');
  const prevViews = sum(previous, 'views');
  const periodPlays = sum(current, 'plays');
  const prevPlays = sum(previous, 'plays');
  const change = (now, before) => (before === 0 ? null : Math.round(((now - before) / before) * 100));

  // Tayangan per video dalam periode terpilih.
  const periodBySlug = {};
  current.forEach((d) => Object.entries(d.bySlug).forEach(([slug, x]) => {
    const p = (periodBySlug[slug] ||= { views: 0, plays: 0 });
    p.views += x.views;
    p.plays += x.plays;
  }));

  const published = videos.filter((v) => v.status === 'published');
  const totalViews = videos.reduce((a, v) => a + v.views, 0);
  const top = [...videos]
    .map((v) => ({ ...v, periodViews: (periodBySlug[v.slug] || {}).views || 0, periodPlays: (periodBySlug[v.slug] || {}).plays || 0 }))
    .sort((a, b) => b.periodViews - a.periodViews || b.views - a.views)
    .slice(0, 8);
  const topMax = Math.max(1, ...top.map((v) => v.periodViews));

  const byCategory = categories
    .map((c) => ({
      ...c,
      views: videos.filter((v) => v.category === c.slug).reduce((a, v) => a + v.views, 0),
      periodViews: videos.filter((v) => v.category === c.slug).reduce((a, v) => a + ((periodBySlug[v.slug] || {}).views || 0), 0),
    }))
    .sort((a, b) => b.views - a.views);
  const catMax = Math.max(1, ...byCategory.map((c) => c.views));

  const chartMax = Math.max(...current.map((d) => d.views), 0);

  res.render('admin/dashboard', {
    title: 'Dashboard',
    range,
    kpi: {
      videos: videos.length,
      published: published.length,
      drafts: videos.length - published.length,
      totalViews,
      periodViews,
      viewsChange: change(periodViews, prevViews),
      periodPlays,
      playsChange: change(periodPlays, prevPlays),
      playRate: periodViews ? Math.round((periodPlays / periodViews) * 100) : null,
    },
    chart: { days: current, max: chartMax },
    top,
    topMax,
    byCategory,
    catMax,
    recent: videos.slice(0, 5),
  });
});

// ---------- Daftar video ----------
router.get('/videos', (req, res) => {
  const { videos, categories } = store.load({ includeDrafts: true });
  const commentCounts = store.commentCounts();
  videos.forEach((v) => { v.comments = commentCounts[v.slug] || 0; });
  const q = String(req.query.q || '').trim().toLowerCase();
  const cat = String(req.query.kategori || '');
  const status = String(req.query.status || '');
  const list = videos.filter((v) =>
    (!q || v.title.toLowerCase().includes(q)) &&
    (!cat || v.category === cat) &&
    (!status || v.status === status)
  );
  res.render('admin/videos', { title: 'Video', list, categories, filters: { q: req.query.q || '', cat, status } });
});

// ---------- Form video ----------
function emptyVideo() {
  return {
    title: '', slug: '', source: 'upload', youtubeId: '', youtubeUrl: '', category: '', duration: '',
    date: store.today(), author: '', status: 'published', featured: false, excerpt: '', body: [], tags: [],
  };
}

function renderForm(res, { video, isNew, errors = [], status = 200 }) {
  const { categories } = store.load({ includeDrafts: true });
  res.status(status).render('admin/video-form', {
    title: isNew ? 'Tambah Video' : 'Edit Video',
    video,
    isNew,
    errors,
    categories,
    maxVideoMb: MAX_VIDEO_MB,
  });
}

router.get('/videos/baru', (req, res) => renderForm(res, { video: emptyVideo(), isNew: true }));

router.get('/videos/:slug/edit', (req, res, next) => {
  const raw = store.getDb().videos.find((v) => v.slug === req.params.slug);
  if (!raw) return next();
  const video = { source: 'youtube', status: 'published', ...raw };
  video.youtubeUrl = video.youtubeId ? `https://www.youtube.com/watch?v=${video.youtubeId}` : '';
  renderForm(res, { video, isNew: false });
});

// Gabungkan isian form dengan data lama; kembalikan { record, errors }.
function buildRecord(req, existing) {
  const db = store.getDb();
  const b = req.body || {};
  const errors = [];
  if (req.uploadError) errors.push(req.uploadError);

  const title = String(b.title || '').trim();
  if (!title) errors.push('Judul wajib diisi.');
  const category = String(b.category || '');
  if (!db.categories.some((c) => c.slug === category)) errors.push('Pilih kategori.');

  const taken = new Set(db.videos.filter((v) => v !== existing).map((v) => v.slug));
  const wanted = slugify(b.slug || title);
  const slug = uniqueSlug(wanted, taken);

  const source = b.source === 'youtube' ? 'youtube' : 'upload';
  const newVideoFile = uploadedRel(req, 'videoFile');
  const newThumb = uploadedRel(req, 'thumbFile');
  let youtubeId = null;
  if (source === 'youtube') {
    youtubeId = parseYoutubeId(b.youtubeUrl);
    if (!youtubeId) errors.push('Link atau ID YouTube tidak valid.');
  } else if (!newVideoFile && !(existing && existing.source === 'upload' && existing.videoFile)) {
    if (!req.uploadError) errors.push('Pilih file video untuk diupload.');
  }

  const duration = String(b.duration || '').trim();
  if (duration && !/^(\d{1,2}:)?\d{1,2}:\d{2}$/.test(duration)) errors.push('Durasi harus berformat m:ss atau j:mm:ss.');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : store.today();

  const record = {
    slug,
    source,
    title,
    category,
    duration: duration || '0:00',
    date,
    views: existing ? existing.views || 0 : 0,
    author: String(b.author || '').trim() || db.site.name,
    status: b.status === 'draft' ? 'draft' : 'published',
    featured: b.featured === 'on',
    excerpt: String(b.excerpt || '').trim(),
    body: String(b.body || '').split(/\r?\n\s*\r?\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean),
    tags: String(b.tags || '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean),
    createdAt: existing ? existing.createdAt || new Date().toISOString() : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  if (source === 'youtube') record.youtubeId = youtubeId;
  else record.videoFile = newVideoFile || (existing && existing.videoFile) || null;

  const keepThumb = existing && existing.thumbnail && b.removeThumb !== 'on';
  if (newThumb) record.thumbnail = newThumb;
  else if (keepThumb) record.thumbnail = existing.thumbnail;

  return { record, errors, newVideoFile, newThumb };
}

function formEcho(req, record) {
  return { ...record, youtubeUrl: req.body.youtubeUrl || '', slug: req.body.slug || '' };
}

router.post('/videos/baru', handleUpload, (req, res) => {
  const { record, errors, newVideoFile, newThumb } = buildRecord(req, null);
  if (errors.length) {
    removeUpload(newVideoFile);
    removeUpload(newThumb);
    return renderForm(res, { video: formEcho(req, record), isNew: true, errors, status: 422 });
  }
  const db = store.getDb();
  db.videos.push(record);
  store.saveDb();
  res.redirect(`/admin/videos?ok=dibuat`);
});

router.post('/videos/:slug/edit', handleUpload, (req, res, next) => {
  const db = store.getDb();
  const existing = db.videos.find((v) => v.slug === req.params.slug);
  if (!existing) {
    removeUpload(uploadedRel(req, 'videoFile'));
    removeUpload(uploadedRel(req, 'thumbFile'));
    return next();
  }
  const { record, errors, newVideoFile, newThumb } = buildRecord(req, existing);
  if (errors.length) {
    removeUpload(newVideoFile);
    removeUpload(newThumb);
    return renderForm(res, { video: { ...formEcho(req, record), videoFile: existing.videoFile, thumbnail: existing.thumbnail }, isNew: false, errors, status: 422 });
  }
  // Bersihkan file lama yang tidak dipakai lagi.
  if (existing.videoFile && existing.videoFile !== record.videoFile) removeUpload(existing.videoFile);
  if (existing.thumbnail && existing.thumbnail !== record.thumbnail) removeUpload(existing.thumbnail);
  db.videos[db.videos.indexOf(existing)] = record;
  store.saveDb();
  store.renameStats(existing.slug, record.slug);
  res.redirect(`/admin/videos?ok=diperbarui`);
});

router.post('/videos/:slug/hapus', (req, res, next) => {
  const db = store.getDb();
  const idx = db.videos.findIndex((v) => v.slug === req.params.slug);
  if (idx === -1) return next();
  const [removed] = db.videos.splice(idx, 1);
  store.saveDb();
  removeUpload(removed.videoFile);
  removeUpload(removed.thumbnail);
  store.removeStats(removed.slug);
  res.redirect('/admin/videos?ok=dihapus');
});

// ---------- Kategori ----------
router.get('/kategori', (req, res) => {
  const { categories } = store.load({ includeDrafts: true });
  res.render('admin/categories', { title: 'Kategori', categories, error: null });
});

router.post('/kategori', (req, res) => {
  const db = store.getDb();
  const name = String(req.body.name || '').trim();
  if (!name) {
    const { categories } = store.load({ includeDrafts: true });
    return res.status(422).render('admin/categories', { title: 'Kategori', categories, error: 'Nama kategori wajib diisi.' });
  }
  const slug = uniqueSlug(slugify(name) || 'kategori', new Set(db.categories.map((c) => c.slug)));
  db.categories.push({ slug, name, description: String(req.body.description || '').trim() });
  store.saveDb();
  res.redirect('/admin/kategori?ok=kat-dibuat');
});

router.post('/kategori/:slug', (req, res, next) => {
  const cat = store.getDb().categories.find((c) => c.slug === req.params.slug);
  if (!cat) return next();
  const name = String(req.body.name || '').trim();
  if (name) cat.name = name;
  cat.description = String(req.body.description || '').trim();
  store.saveDb();
  res.redirect('/admin/kategori?ok=kat-diperbarui');
});

router.post('/kategori/:slug/hapus', (req, res, next) => {
  const db = store.getDb();
  const idx = db.categories.findIndex((c) => c.slug === req.params.slug);
  if (idx === -1) return next();
  if (db.videos.some((v) => v.category === req.params.slug)) return res.redirect('/admin/kategori?ok=kat-terpakai');
  db.categories.splice(idx, 1);
  store.saveDb();
  res.redirect('/admin/kategori?ok=kat-dihapus');
});

// ---------- Komentar ----------
router.get('/komentar', (req, res) => {
  const { videos } = store.load({ includeDrafts: true });
  const titles = Object.fromEntries(videos.map((v) => [v.slug, v.title]));
  const video = String(req.query.video || '');
  const status = String(req.query.status || '');
  const all = store.listComments({ includeHidden: true });
  const list = all.filter((c) => (!video || c.videoSlug === video) && (!status || c.status === status));
  const timeFmt = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  res.render('admin/comments', {
    title: 'Komentar',
    list: list.map((c) => ({ ...c, videoTitle: titles[c.videoSlug] || c.videoSlug, when: timeFmt.format(new Date(c.createdAt)) })),
    videos: videos.filter((v) => all.some((c) => c.videoSlug === v.slug)),
    filters: { video, status },
    total: all.length,
  });
});

function backToComments(req, code) {
  const ref = req.get('referer') || '';
  const base = ref.includes('/admin/komentar') ? new URL(ref).pathname + new URL(ref).search : '/admin/komentar';
  const url = new URL(base, 'http://x');
  url.searchParams.set('ok', code);
  return url.pathname + url.search;
}

router.post('/komentar/:id/status', (req, res, next) => {
  const status = req.body.status === 'hidden' ? 'hidden' : 'visible';
  if (!store.setCommentStatus(req.params.id, status)) return next();
  res.redirect(backToComments(req, status === 'hidden' ? 'kom-disembunyikan' : 'kom-ditampilkan'));
});

router.post('/komentar/:id/hapus', (req, res, next) => {
  if (!store.deleteComment(req.params.id)) return next();
  res.redirect(backToComments(req, 'kom-dihapus'));
});

router.use((req, res) => {
  res.status(404).render('admin/notfound', { title: 'Tidak ditemukan' });
});

module.exports = router;
