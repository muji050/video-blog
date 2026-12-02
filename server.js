const path = require('path');
const fs = require('fs');

// Muat .env (ADMIN_PASSWORD, SESSION_SECRET) sebelum modul lain membacanya.
try {
  process.loadEnvFile(path.join(__dirname, '.env'));
} catch {
  /* .env opsional */
}

const express = require('express');
const store = require('./lib/store');
const adminRouter = require('./routes/admin');

const app = express();
const PORT = process.env.PORT || 3100;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1); // di belakang proxy Hostinger
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

// Versi aset dari waktu ubah file, supaya browser mengambil CSS/JS baru setelah diedit.
const ASSETS = ['css/style.css', 'js/main.js', 'css/admin.css', 'js/admin.js'].map((f) => path.join(__dirname, 'public', f));
function assetVersion() {
  return Math.max(...ASSETS.map((f) => fs.statSync(f).mtimeMs)).toString(36).slice(0, 8);
}

const dateFmt = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
const numFmt = new Intl.NumberFormat('id-ID');

app.use((req, res, next) => {
  res.locals.assetVersion = assetVersion();
  next();
});

app.use('/admin', adminRouter);

// ---------- Situs publik ----------
app.use((req, res, next) => {
  const data = store.load();
  req.data = data;
  res.locals.site = data.site;
  res.locals.categories = data.categories;
  res.locals.popular = [...data.videos].sort((a, b) => b.views - a.views).slice(0, 5);
  res.locals.currentPath = req.path;
  res.locals.query = '';
  res.locals.formatDate = (d) => dateFmt.format(new Date(d + 'T00:00:00'));
  res.locals.formatViews = (n) => numFmt.format(n);
  res.locals.year = new Date().getFullYear();
  next();
});

// Hitung satu tayangan/putar per pengunjung per video tiap 30 menit (cegah refresh berulang).
const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless/i;
const seen = new Map();
function shouldCount(req, slug, type) {
  if (BOT_RE.test(req.get('user-agent') || '')) return false;
  const key = `${req.ip}|${slug}|${type}`;
  const now = Date.now();
  if (seen.has(key) && now - seen.get(key) < 30 * 60 * 1000) return false;
  seen.set(key, now);
  if (seen.size > 50000) {
    for (const [k, t] of seen) if (now - t > 30 * 60 * 1000) seen.delete(k);
  }
  return true;
}

app.get('/', (req, res) => {
  const { videos, categories } = req.data;
  const featured = videos.filter((v) => v.featured);
  const hero = featured[0] || videos[0];
  const heroSide = (featured.length >= 3 ? featured.slice(1, 3) : videos.filter((v) => v !== hero).slice(0, 2));
  const latest = videos.slice(0, 8);
  const sections = categories
    .map((c) => ({ ...c, videos: videos.filter((v) => v.category === c.slug).slice(0, 4) }))
    .filter((s) => s.videos.length);
  if (!hero) return res.render('empty', { title: null });
  res.render('index', { title: null, hero, heroSide, latest, sections });
});

app.get('/kategori/:slug', (req, res, next) => {
  const category = req.data.categories.find((c) => c.slug === req.params.slug);
  if (!category) return next();
  const videos = req.data.videos.filter((v) => v.category === category.slug);
  res.render('category', { title: category.name, category, videos });
});

app.get('/video/:slug', (req, res, next) => {
  const { videos } = req.data;
  const video = videos.find((v) => v.slug === req.params.slug);
  if (!video) return next();
  if (shouldCount(req, video.slug, 'views')) {
    store.track(video.slug, 'views');
    video.views += 1;
  }
  renderVideo(req, res, video, {
    commentSent: req.query.komentar === 'terkirim',
  });
});

function renderVideo(req, res, video, { commentErrors = [], commentForm = {}, commentSent = false } = {}) {
  const { videos } = req.data;
  const sameCat = videos.filter((v) => v.category === video.category && v.slug !== video.slug);
  const others = videos.filter((v) => v.category !== video.category);
  const related = [...sameCat, ...others].slice(0, 4);
  const idx = videos.indexOf(video);
  res.render('video', {
    title: video.title,
    video,
    related,
    prev: videos[idx + 1] || null,
    next: videos[idx - 1] || null,
    comments: store.listComments({ slug: video.slug }).map(publicComment),
    commentErrors,
    commentForm,
    commentSent,
  });
}

// ---------- Komentar ----------
const commentTimeFmt = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta',
});
// Email & IP tidak pernah dikirim ke publik.
function publicComment(c) {
  return { id: c.id, name: c.name, body: c.body, createdAt: c.createdAt, when: commentTimeFmt.format(new Date(c.createdAt)) };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const commentLog = new Map(); // ip -> [waktu kirim]
function commentRateLimited(ip) {
  const now = Date.now();
  const recent = (commentLog.get(ip) || []).filter((t) => now - t < 60 * 60 * 1000);
  commentLog.set(ip, recent);
  if (recent.length && now - recent[recent.length - 1] < 30 * 1000) return 'Tunggu 30 detik sebelum mengirim komentar lagi.';
  if (recent.length >= 10) return 'Batas komentar tercapai. Coba lagi nanti.';
  return null;
}

app.post('/video/:slug/komentar', express.urlencoded({ extended: false, limit: '20kb' }), express.json({ limit: '20kb' }), (req, res, next) => {
  const video = req.data.videos.find((v) => v.slug === req.params.slug);
  if (!video) return next();
  const wantsJson = (req.get('accept') || '').includes('application/json');
  const b = req.body || {};
  const form = {
    name: String(b.name || '').trim().replace(/\s+/g, ' '),
    email: String(b.email || '').trim().toLowerCase(),
    body: String(b.body || '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(),
  };

  // Honeypot: kolom tersembunyi yang hanya diisi bot. Pura-pura berhasil.
  if (b.website) {
    return wantsJson ? res.json({ ok: true, comment: null }) : res.redirect(`/video/${video.slug}?komentar=terkirim#komentar`);
  }

  const errors = [];
  if (form.name.length < 2 || form.name.length > 60) errors.push('Nama harus 2–60 karakter.');
  if (!EMAIL_RE.test(form.email) || form.email.length > 120) errors.push('Alamat email tidak valid.');
  if (form.body.length < 3 || form.body.length > 2000) errors.push('Komentar harus 3–2.000 karakter.');
  if (!errors.length) {
    const limited = commentRateLimited(req.ip);
    if (limited) errors.push(limited);
  }

  if (errors.length) {
    if (wantsJson) return res.json({ ok: false, errors });
    return renderVideo(req, res, video, { commentErrors: errors, commentForm: form });
  }

  commentLog.get(req.ip).push(Date.now());
  const comment = store.addComment({ videoSlug: video.slug, ...form, ip: req.ip });
  if (wantsJson) return res.json({ ok: true, comment: publicComment(comment) });
  res.redirect(`/video/${video.slug}?komentar=terkirim#komentar`);
});

// Dipanggil oleh main.js saat tombol putar diklik.
app.post('/api/videos/:slug/play', (req, res) => {
  const video = req.data.videos.find((v) => v.slug === req.params.slug);
  if (!video) return res.status(404).end();
  if (shouldCount(req, video.slug, 'plays')) store.track(video.slug, 'plays');
  res.status(204).end();
});

app.get('/cari', (req, res) => {
  const q = String(req.query.q || '').trim();
  const needle = q.toLowerCase();
  const results = needle
    ? req.data.videos.filter((v) =>
        [v.title, v.excerpt, v.categoryName, ...(v.tags || [])].join(' ').toLowerCase().includes(needle)
      )
    : [];
  res.render('search', { title: q ? `Cari: ${q}` : 'Cari', query: q, results });
});

// API JSON sederhana (hanya video terbit).
app.get('/api/videos', (req, res) => {
  res.json(req.data.videos.map(({ trackedViews, baseViews, ...v }) => v));
});

app.use((req, res) => {
  res.status(404).render('404', { title: 'Halaman tidak ditemukan' });
});

app.listen(PORT, () => {
  console.log(`Video blog berjalan di http://localhost:${PORT}`);
  console.log(`CMS admin: http://localhost:${PORT}/admin${process.env.ADMIN_PASSWORD ? '' : ' (belum aktif: isi ADMIN_PASSWORD di .env)'}`);
});
