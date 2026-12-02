// Login admin sederhana: satu kata sandi dari .env, sesi di cookie bertanda tangan HMAC.
const crypto = require('crypto');

const COOKIE = 'lk_admin';
const SESSION_MS = 8 * 60 * 60 * 1000; // 8 jam
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function sign(value) {
  return crypto.createHmac('sha256', SECRET).update(value).digest('base64url');
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function isLoggedIn(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return false;
  const [payload, exp, sig] = token.split('.');
  if (payload !== 'admin' || !exp || !sig) return false;
  if (!safeEqual(sig, sign(`${payload}.${exp}`))) return false;
  return Number(exp) > Date.now();
}

function cookieOptions(req) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return `Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

function login(req, res) {
  const exp = Date.now() + SESSION_MS;
  const value = `admin.${exp}.${sign(`admin.${exp}`)}`;
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Max-Age=${SESSION_MS / 1000}; ${cookieOptions(req)}`);
}

function logout(req, res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Max-Age=0; ${cookieOptions(req)}`);
}

function passwordConfigured() {
  return Boolean(process.env.ADMIN_PASSWORD);
}

function checkPassword(input) {
  return passwordConfigured() && safeEqual(input || '', process.env.ADMIN_PASSWORD);
}

// Batasi percobaan login: 5 gagal per 15 menit per IP.
const attempts = new Map();
function tooManyAttempts(ip) {
  const a = attempts.get(ip);
  if (!a) return false;
  if (Date.now() - a.first > 15 * 60 * 1000) { attempts.delete(ip); return false; }
  return a.count >= 5;
}
function recordFailure(ip) {
  const a = attempts.get(ip);
  if (!a || Date.now() - a.first > 15 * 60 * 1000) attempts.set(ip, { first: Date.now(), count: 1 });
  else a.count += 1;
}
function clearFailures(ip) { attempts.delete(ip); }

function requireAdmin(req, res, next) {
  if (isLoggedIn(req)) return next();
  if (req.method === 'GET') return res.redirect(`/admin/login?next=${encodeURIComponent(req.originalUrl)}`);
  return res.status(401).send('Sesi berakhir. Silakan masuk lagi.');
}

// Tolak POST dari situs lain (lapisan tambahan selain SameSite=Strict).
function sameOrigin(req, res, next) {
  if (req.method !== 'POST') return next();
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) return res.status(403).send('Permintaan ditolak.');
    } catch {
      return res.status(403).send('Permintaan ditolak.');
    }
  }
  next();
}

module.exports = {
  isLoggedIn, login, logout, checkPassword, passwordConfigured, requireAdmin, sameOrigin,
  tooManyAttempts, recordFailure, clearFailures,
};
