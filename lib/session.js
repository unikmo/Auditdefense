'use strict';

const crypto = require('node:crypto');
const { getDb, nowIso } = require('./db');

const COOKIE = 'heaude_session';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const VERIFY_MS = 24 * 60 * 60 * 1000;

function secret() {
  return (process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || 'heaude-dev-session-secret').trim();
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const next = crypto.scryptSync(String(password), salt, 64);
  const prev = Buffer.from(hash, 'hex');
  return prev.length === next.length && crypto.timingSafeEqual(prev, next);
}

function sign(value) {
  return crypto.createHmac('sha256', secret()).update(value).digest('hex');
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  });
  return out;
}

function cookieHeader(token, { clear = false, secure = false } = {}) {
  const parts = [
    `${COOKIE}=${clear ? '' : encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  parts.push(clear ? 'Max-Age=0' : `Max-Age=${Math.floor(WEEK_MS / 1000)}`);
  return parts.join('; ');
}

function hashSecret(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function isActive(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return String(user.status || 'active') === 'active';
}

function createUser({ email, password, role = 'provider', status }) {
  const db = getDb();
  const id = crypto.randomUUID();
  const nextStatus = status || (role === 'admin' ? 'active' : 'pending');
  db.prepare('INSERT INTO users (id, email, password_hash, role, created_at, status) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    String(email).trim().toLowerCase(),
    hashPassword(password),
    role,
    nowIso(),
    nextStatus,
  );
  return getUserById(id);
}

function getUserByEmail(email) {
  return getDb().prepare('SELECT id, email, password_hash, role, created_at, status, verify_token_hash, verify_code_hash, verify_expires_at FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase()) || null;
}

function getUserById(id) {
  return getDb().prepare('SELECT id, email, role, created_at, status FROM users WHERE id = ?').get(id) || null;
}

function issueVerification(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const expires = new Date(Date.now() + VERIFY_MS).toISOString();
  getDb().prepare('UPDATE users SET verify_token_hash = ?, verify_code_hash = ?, verify_expires_at = ?, status = ? WHERE id = ?').run(
    hashSecret(token),
    hashSecret(code),
    expires,
    'pending',
    userId,
  );
  return { token, code, expires };
}

function verificationExpired(user) {
  return !user?.verify_expires_at || Date.parse(user.verify_expires_at) < Date.now();
}

function activateUser(userId) {
  getDb().prepare('UPDATE users SET status = ?, verify_token_hash = NULL, verify_code_hash = NULL, verify_expires_at = NULL WHERE id = ?').run('active', userId);
  return getUserById(userId);
}

function verifyByToken(token) {
  const hash = hashSecret(String(token || '').trim());
  if (!hash || !String(token || '').trim()) return null;
  const user = getDb().prepare('SELECT id, email, role, created_at, status, verify_token_hash, verify_expires_at FROM users WHERE verify_token_hash = ?').get(hash);
  if (!user || verificationExpired(user)) return null;
  return activateUser(user.id);
}

function verifyByCode(email, code) {
  const user = getUserByEmail(email);
  if (!user || isActive(user)) return isActive(user) ? getUserById(user.id) : null;
  if (verificationExpired(user)) return null;
  const expected = Buffer.from(String(user.verify_code_hash || ''), 'hex');
  const actual = Buffer.from(hashSecret(String(code || '').trim()), 'hex');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  return activateUser(user.id);
}

function createSession(userId) {
  const id = crypto.randomBytes(24).toString('hex');
  const created = nowIso();
  const expires = new Date(Date.now() + WEEK_MS).toISOString();
  getDb().prepare('INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(id, userId, expires, created);
  return `${id}.${sign(id)}`;
}

function destroySession(token) {
  const id = String(token || '').split('.')[0];
  if (id) getDb().prepare('DELETE FROM sessions WHERE id = ?').run(id);
}

function userFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE];
  if (!token) return null;
  const [id, mac] = token.split('.');
  if (!id || !mac || sign(id) !== mac) return null;
  const row = getDb().prepare('SELECT sessions.user_id AS user_id, sessions.expires_at AS expires_at FROM sessions WHERE id = ?').get(id);
  if (!row || Date.parse(row.expires_at) < Date.now()) return null;
  const user = getUserById(row.user_id);
  if (!user || !isActive(user)) return null;
  return user;
}

function publicUser(user) {
  if (!user) return null;
  return { uid: user.id, email: user.email, role: user.role, emailVerified: isActive(user), status: user.status || 'active' };
}

function ensureAdminUser() {
  const email = (process.env.ADMIN_USER || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !password) return null;
  const existing = getUserByEmail(email);
  if (existing) {
    if (existing.role !== 'admin' || existing.status !== 'active') {
      getDb().prepare('UPDATE users SET role = ?, password_hash = ?, status = ? WHERE id = ?').run('admin', hashPassword(password), 'active', existing.id);
    }
    return getUserById(existing.id);
  }
  return createUser({ email, password, role: 'admin', status: 'active' });
}

module.exports = {
  COOKIE,
  hashPassword,
  verifyPassword,
  parseCookies,
  cookieHeader,
  createUser,
  getUserByEmail,
  getUserById,
  createSession,
  destroySession,
  userFromRequest,
  publicUser,
  ensureAdminUser,
  isActive,
  issueVerification,
  verifyByToken,
  verifyByCode,
};
