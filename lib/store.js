// Penyimpanan berbasis file JSON: data/videos.json (konten) dan data/stats.json (statistik).
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const VIDEOS_FILE = path.join(DATA_DIR, 'videos.json');
const STATS_FILE = path.join(DATA_DIR, 'stats.json');
const TZ = 'Asia/Jakarta';

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw err;
  }
}

// Tulis ke file sementara lalu rename, supaya file tidak rusak bila proses mati di tengah jalan.
function writeJSON(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

// ---------- Konten ----------
let db = null;
let dbMtime = 0;

function getDb() {
  const mtime = fs.statSync(VIDEOS_FILE).mtimeMs;
  // Muat ulang bila file diedit manual.
  if (!db || mtime !== dbMtime) {
    db = readJSON(VIDEOS_FILE);
    dbMtime = mtime;
  }
  return db;
}

function saveDb() {
  writeJSON(VIDEOS_FILE, db);
  dbMtime = fs.statSync(VIDEOS_FILE).mtimeMs;
}

// ---------- Statistik ----------
let stats = readJSON(STATS_FILE, { videos: {}, daily: {} });
let statsTimer = null;

function flushStats() {
  clearTimeout(statsTimer);
  statsTimer = null;
  writeJSON(STATS_FILE, stats);
}

function scheduleStatsFlush() {
  if (!statsTimer) statsTimer = setTimeout(flushStats, 3000);
}

process.on('exit', () => { if (statsTimer) flushStats(); });
['SIGINT', 'SIGTERM'].forEach((sig) => process.on(sig, () => process.exit(0)));

const dayFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
function today(offsetDays = 0) {
  return dayFmt.format(new Date(Date.now() + offsetDays * 86400000));
}

// type: 'views' (halaman detail dibuka) atau 'plays' (tombol putar diklik)
function track(slug, type) {
  const v = (stats.videos[slug] ||= { views: 0, plays: 0 });
  v[type] += 1;
  const d = (stats.daily[today()] ||= {});
  const dv = (d[slug] ||= { views: 0, plays: 0 });
  dv[type] += 1;
  scheduleStatsFlush();
}

function videoStats(slug) {
  return stats.videos[slug] || { views: 0, plays: 0 };
}

// ---------- Komentar ----------
const COMMENTS_FILE = path.join(DATA_DIR, 'comments.json');
let comments = readJSON(COMMENTS_FILE, []);

function saveComments() {
  writeJSON(COMMENTS_FILE, comments);
}

// status: 'visible' (tampil) atau 'hidden' (disembunyikan admin)
function listComments({ slug = null, includeHidden = false } = {}) {
  return comments
    .filter((c) => (!slug || c.videoSlug === slug) && (includeHidden || c.status === 'visible'))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function addComment({ videoSlug, name, email, body, ip }) {
  const comment = {
    id: require('crypto').randomBytes(6).toString('hex'),
    videoSlug,
    name,
    email,
    body,
    ip,
    status: 'visible',
    createdAt: new Date().toISOString(),
  };
  comments.push(comment);
  saveComments();
  return comment;
}

function setCommentStatus(id, status) {
  const c = comments.find((x) => x.id === id);
  if (!c) return false;
  c.status = status;
  saveComments();
  return true;
}

function deleteComment(id) {
  const before = comments.length;
  comments = comments.filter((c) => c.id !== id);
  if (comments.length !== before) saveComments();
  return comments.length !== before;
}

function commentCounts() {
  const out = {};
  comments.forEach((c) => { out[c.videoSlug] = (out[c.videoSlug] || 0) + 1; });
  return out;
}

function renameStats(oldSlug, newSlug) {
  if (oldSlug === newSlug) return;
  if (comments.some((c) => c.videoSlug === oldSlug)) {
    comments.forEach((c) => { if (c.videoSlug === oldSlug) c.videoSlug = newSlug; });
    saveComments();
  }
  if (stats.videos[oldSlug]) {
    stats.videos[newSlug] = stats.videos[oldSlug];
    delete stats.videos[oldSlug];
  }
  Object.values(stats.daily).forEach((d) => {
    if (d[oldSlug]) { d[newSlug] = d[oldSlug]; delete d[oldSlug]; }
  });
  flushStats();
}

function removeStats(slug) {
  if (comments.some((c) => c.videoSlug === slug)) {
    comments = comments.filter((c) => c.videoSlug !== slug);
    saveComments();
  }
  delete stats.videos[slug];
  Object.values(stats.daily).forEach((d) => delete d[slug]);
  flushStats();
}

// Deret harian N hari terakhir (termasuk hari ini).
function dailySeries(days) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = today(-i);
    const d = stats.daily[date] || {};
    let views = 0;
    let plays = 0;
    Object.values(d).forEach((x) => { views += x.views; plays += x.plays; });
    out.push({ date, views, plays, bySlug: d });
  }
  return out;
}

// ---------- Tampilan data ----------
function thumbFor(v) {
  if (v.thumbnail) return v.thumbnail;
  if (v.source !== 'upload' && v.youtubeId) return `https://i.ytimg.com/vi/${v.youtubeId}/hqdefault.jpg`;
  return '/img/placeholder.svg';
}

// Data lengkap untuk dirender. includeDrafts hanya untuk admin.
function load({ includeDrafts = false } = {}) {
  const raw = getDb();
  const categories = raw.categories.map((c) => ({ ...c }));
  const catMap = Object.fromEntries(categories.map((c) => [c.slug, c]));
  const videos = raw.videos
    .filter((v) => includeDrafts || (v.status || 'published') === 'published')
    .map((v) => {
      const s = videoStats(v.slug);
      return {
        ...v,
        source: v.source || 'youtube',
        status: v.status || 'published',
        baseViews: v.views || 0,
        views: (v.views || 0) + s.views,
        trackedViews: s.views,
        plays: s.plays,
        categoryName: catMap[v.category] ? catMap[v.category].name : v.category,
        thumb: thumbFor(v),
        url: `/video/${v.slug}`,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  categories.forEach((c) => {
    c.count = videos.filter((v) => v.category === c.slug).length;
  });
  return { site: raw.site, categories, videos };
}

module.exports = {
  getDb, saveDb, load, track, dailySeries, renameStats, removeStats, today, videoStats,
  listComments, addComment, setCommentStatus, deleteComment, commentCounts,
};
