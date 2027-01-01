import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { getDb, closeDb, nowIso } = require('./lib/db.js');
const session = require('./lib/session.js');
const billing = require('./api/lib/billing.js');
const contactHandler = require('./api/contact.js');
const checkoutHandler = require('./api/checkout.js');
const webhookHandler = require('./api/stripe-webhook.js');
const { sendMail, fireAndForget } = require('./lib/mailer.js');
const { notifyAdmin } = require('./lib/notify.js');

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 39130);
const ROBOTS = 'noindex, nofollow, noarchive';

const ROUTES = {
  '/': 'index.html',
  '/terms': 'terms.html',
  '/privacy': 'privacy.html',
  '/contact': 'contact.html',
  '/triage': 'triage.html',
  '/provider': 'provider.html',
  '/provider/onboarding': 'provider-onboarding.html',
  '/provider-onboarding': 'provider-onboarding.html',
  '/provider/workspace': 'provider-workspace.html',
  '/provider/demo': 'provider-workspace.html',
  '/attorney': 'attorney.html',
  '/law-firm': 'attorney.html',
  '/attorney/workspace': 'attorney-workspace.html',
  '/attorney/demo': 'attorney-workspace.html',
  '/attorneys': 'attorneys.html',
  '/attorney-directory': 'attorneys.html',
  '/resources': 'resources.html',
  '/policies': 'policies.html',
  '/app': 'app.html',
  '/dashboard': 'app.html',
  '/auth': 'auth.html',
  '/auth/verify': 'auth.html',
  '/sign-in': 'auth.html',
  '/admin': 'admin.html',
  '/healthcare-payer-audit-response': 'healthcare-payer-audit-response.html',
  '/healthcare-overpayment-demand': 'healthcare-overpayment-demand.html',
  '/medicaid-provider-audit': 'medicaid-provider-audit.html',
  '/behavioral-health-audit-response': 'behavioral-health-audit-response.html',
  '/aba-provider-audit': 'aba-provider-audit.html',
  '/npi-provider-enrollment-audit': 'npi-provider-enrollment-audit.html',
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
};

const adminAttempts = new Map();
const resendAttempts = new Map();

function isPrivatePath(urlPath) {
  return /^\/(app|admin|workspace|triage|auth|sign-in|api)(\/|$)/.test(urlPath)
    || urlPath.startsWith('/provider/workspace')
    || urlPath.startsWith('/attorney/workspace')
    || urlPath.startsWith('/dashboard')
    || urlPath.startsWith('/provider/onboarding')
    || urlPath.startsWith('/provider-onboarding');
}

function applyCommonHeaders(res, urlPath) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isPrivatePath(urlPath)) res.setHeader('X-Robots-Tag', ROBOTS);
}

function wrapRes(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(payload));
  };
  return res;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function safePublicFile(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const mapped = ROUTES[decoded] || decoded.replace(/^\//, '');
  const resolved = path.normalize(path.join(PUBLIC_DIR, mapped));
  if (!resolved.startsWith(PUBLIC_DIR)) return null;
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return resolved;
  if (!path.extname(resolved)) {
    const html = `${resolved}.html`;
    if (html.startsWith(PUBLIC_DIR) && fs.existsSync(html) && fs.statSync(html).isFile()) return html;
  }
  return null;
}

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
}

function adminRateLimited(ip) {
  const now = Date.now();
  const row = adminAttempts.get(ip) || { count: 0, reset: now + 15 * 60 * 1000 };
  if (now > row.reset) {
    row.count = 0;
    row.reset = now + 15 * 60 * 1000;
  }
  row.count += 1;
  adminAttempts.set(ip, row);
  return row.count > 20;
}

function resendRateLimited(key) {
  const now = Date.now();
  const row = resendAttempts.get(key) || { count: 0, reset: now + 15 * 60 * 1000 };
  if (now > row.reset) {
    row.count = 0;
    row.reset = now + 15 * 60 * 1000;
  }
  row.count += 1;
  resendAttempts.set(key, row);
  return row.count > 5;
}

function siteUrl() {
  return String(process.env.PUBLIC_SITE_URL || 'https://heaude.com').replace(/\/$/, '');
}

function sendVerificationEmail(user, issued) {
  const link = `${siteUrl()}/auth/verify?token=${encodeURIComponent(issued.token)}`;
  fireAndForget(
    () => sendMail({
      to: user.email,
      subject: 'Verify your Heaude account',
      text: `Verify your Heaude account.\n\nOpen this link: ${link}\n\nOr enter this 6-digit code: ${issued.code}\n\nThis code expires in 24 hours. Do not enter patient identifiers or PHI.`,
    }),
    'Verification',
  );
}

function requireVerifiedUser(req, res) {
  const user = session.userFromRequest(req);
  if (!user) {
    sendJson(res, 401, { error: 'Authentication required.' });
    return null;
  }
  if (!session.isActive(user)) {
    sendJson(res, 403, { error: 'Verify your email before continuing.' });
    return null;
  }
  return user;
}

function checkBasicAdmin(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const idx = decoded.indexOf(':');
  const user = decoded.slice(0, idx);
  const pass = decoded.slice(idx + 1);
  const expectedUser = process.env.ADMIN_USER || '';
  const expectedPass = process.env.ADMIN_PASSWORD || '';
  return Boolean(expectedUser && expectedPass && user === expectedUser && pass === expectedPass);
}

function requireAdmin(req, res) {
  const ip = clientIp(req);
  if (adminRateLimited(ip)) {
    sendJson(res, 429, { error: 'Too many admin requests.' });
    return null;
  }
  const user = session.userFromRequest(req);
  if ((user && user.role === 'admin') || checkBasicAdmin(req)) return user || { id: 'basic-admin', role: 'admin' };
  res.setHeader('WWW-Authenticate', 'Basic realm="Heaude admin"');
  sendJson(res, 401, { error: 'Admin authentication required.' });
  return null;
}

function membershipForUser(userId) {
  if (!userId) return null;
  const row = getDb().prepare('SELECT * FROM memberships WHERE user_id = ?').get(userId);
  if (!row) return null;
  return { status: row.status, startedAt: row.started_at, plan: row.plan, subscriptionId: row.stripe_subscription_id };
}

function upsertMembership({ userId, plan, status, startedAt, customerId, subscriptionId }) {
  if (!userId) return;
  getDb().prepare(`
    INSERT INTO memberships (user_id, plan, status, started_at, stripe_customer_id, stripe_subscription_id, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      plan=excluded.plan,
      status=excluded.status,
      started_at=COALESCE(memberships.started_at, excluded.started_at),
      stripe_customer_id=excluded.stripe_customer_id,
      stripe_subscription_id=excluded.stripe_subscription_id,
      updated_at=excluded.updated_at
  `).run(userId, plan || null, status || 'inactive', startedAt || null, customerId || null, subscriptionId || null, nowIso());
}

function recordWebhook(event) {
  const existing = getDb().prepare('SELECT id FROM stripe_webhook_events WHERE id = ?').get(event.id);
  if (existing) return false;
  getDb().prepare('INSERT INTO stripe_webhook_events (id, event_type, payload_summary, processed_at) VALUES (?, ?, ?, ?)').run(
    event.id,
    event.type,
    JSON.stringify({ id: event.data?.object?.id || null, type: event.type }),
    nowIso(),
  );
  return true;
}

async function handleAuth(req, res, urlPath, body) {
  const secure = String(req.headers['x-forwarded-proto'] || '').includes('https') || String(process.env.PUBLIC_SITE_URL || '').startsWith('https://');
  if (urlPath === '/api/auth/me' && req.method === 'GET') {
    return sendJson(res, 200, { user: session.publicUser(session.userFromRequest(req)) });
  }
  if (urlPath === '/api/auth/signup' && req.method === 'POST') {
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const role = body?.role === 'attorney' ? 'attorney' : 'provider';
    const name = String(body?.name || '').trim();
    if (!email || password.length < 6) return sendJson(res, 400, { error: 'Enter a valid email and a password of at least 6 characters.' });
    if (session.getUserByEmail(email)) return sendJson(res, 409, { error: 'That email already has an account. Switch to Sign in.' });
    const user = session.createUser({ email, password, role, status: 'pending' });
    const issued = session.issueVerification(user.id);
    sendVerificationEmail(user, issued);
    notifyAdmin({
      eventType: 'Registration',
      name: name || email.split('@')[0],
      email,
      details: `Role: ${role}. Account status: pending verification.`,
      action: 'Pending account created; verification email queued.',
    });
    return sendJson(res, 200, { pending: true, email, user: session.publicUser({ ...user, status: 'pending' }) });
  }
  if (urlPath === '/api/auth/signin' && req.method === 'POST') {
    const found = session.getUserByEmail(body?.email);
    if (!found || !session.verifyPassword(body?.password || '', found.password_hash)) {
      return sendJson(res, 401, { error: 'The email or password is incorrect.' });
    }
    if (!session.isActive(found)) {
      return sendJson(res, 403, { error: 'Verify your email before signing in.', pending: true, email: found.email });
    }
    const token = session.createSession(found.id);
    res.setHeader('Set-Cookie', session.cookieHeader(token, { secure }));
    return sendJson(res, 200, { user: session.publicUser(found) });
  }
  if (urlPath === '/api/auth/verify' && req.method === 'POST') {
    const token = String(body?.token || '').trim();
    const email = String(body?.email || '').trim().toLowerCase();
    const code = String(body?.code || '').trim();
    const verified = token ? session.verifyByToken(token) : session.verifyByCode(email, code);
    if (!verified) return sendJson(res, 400, { error: 'The verification link or code is invalid or expired.' });
    const sessionToken = session.createSession(verified.id);
    res.setHeader('Set-Cookie', session.cookieHeader(sessionToken, { secure }));
    return sendJson(res, 200, { user: session.publicUser(verified) });
  }
  if (urlPath === '/api/auth/resend' && req.method === 'POST') {
    const ip = clientIp(req);
    const email = String(body?.email || '').trim().toLowerCase();
    if (resendRateLimited(`${ip}:${email || 'none'}`)) return sendJson(res, 429, { error: 'Too many verification requests.' });
    const found = email ? session.getUserByEmail(email) : null;
    if (found && !session.isActive(found)) {
      const issued = session.issueVerification(found.id);
      sendVerificationEmail(found, issued);
    }
    return sendJson(res, 200, { ok: true });
  }
  if (urlPath === '/api/auth/signout' && req.method === 'POST') {
    const cookies = session.parseCookies(req.headers.cookie);
    session.destroySession(cookies[session.COOKIE]);
    res.setHeader('Set-Cookie', session.cookieHeader('', { clear: true, secure }));
    return sendJson(res, 200, { ok: true });
  }
  if (urlPath === '/api/auth/reset' && req.method === 'POST') {
    return sendJson(res, 200, { ok: true });
  }
  return false;
}

function parseRecord(row) {
  if (!row) return null;
  try { return { id: row.id, ...JSON.parse(row.data) }; } catch { return { id: row.id }; }
}

async function handleStore(req, res, urlPath, body) {
  const user = requireVerifiedUser(req, res);
  if (!user) return;
  const match = urlPath.match(/^\/api\/store\/([a-zA-Z0-9_-]+)(?:\/([a-zA-Z0-9._-]+))?$/);
  if (!match) return false;
  const collection = match[1];
  const id = match[2];
  const db = getDb();
  if (req.method === 'GET' && !id) {
    const rows = db.prepare('SELECT id, data FROM records WHERE collection = ?').all(collection).map(parseRecord);
    const visible = rows.filter((row) => row.ownerUid === user.id || row.createdByUid === user.id || row.claimantUid === user.id || row.creatorUid === user.id || (Array.isArray(row.attorneyUids) && row.attorneyUids.includes(user.id)) || (Array.isArray(row.providerUids) && row.providerUids.includes(user.id)) || (Array.isArray(row.memberUids) && row.memberUids.includes(user.id)) || row.inviteeEmail === user.email || row.submittedByUid === user.id);
    return sendJson(res, 200, { items: visible });
  }
  if (req.method === 'GET' && id) {
    const row = parseRecord(db.prepare('SELECT id, data FROM records WHERE collection = ? AND id = ?').get(collection, id));
    if (!row) return sendJson(res, 404, { error: 'Not found.' });
    return sendJson(res, 200, row);
  }
  if ((req.method === 'PUT' || req.method === 'POST') && id) {
    const existing = parseRecord(db.prepare('SELECT id, data FROM records WHERE collection = ? AND id = ?').get(collection, id)) || {};
    const next = { ...existing, ...body, id, ownerUid: existing.ownerUid || user.id, updatedAt: nowIso() };
    db.prepare(`
      INSERT INTO records (collection, id, owner_id, data, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(collection, id) DO UPDATE SET data=excluded.data, owner_id=excluded.owner_id, updated_at=excluded.updated_at
    `).run(collection, id, next.ownerUid || user.id, JSON.stringify(next), nowIso());
    return sendJson(res, 200, next);
  }
  if (req.method === 'DELETE' && id) {
    db.prepare('DELETE FROM records WHERE collection = ? AND id = ? AND owner_id = ?').run(collection, id, user.id);
    return sendJson(res, 200, { ok: true });
  }
  return sendJson(res, 405, { error: 'Method not allowed.' });
}

async function handleApi(req, res, urlPath, raw) {
  let body = null;
  if (raw.length && urlPath !== '/api/stripe-webhook') {
    try { body = JSON.parse(raw.toString('utf8')); } catch { body = null; }
  }
  req.body = body;
  req.rawBody = raw;

  if (urlPath.startsWith('/api/auth/')) {
    const handled = await handleAuth(req, res, urlPath, body);
    if (handled !== false) return;
  }

  if (urlPath === '/api/contact') return contactHandler(req, wrapRes(res));
  if (urlPath === '/api/checkout') {
    const user = session.userFromRequest(req);
    if (user && !session.isActive(user)) return sendJson(res, 403, { error: 'Verify your email before checkout.' });
    req.membershipLookup = membershipForUser;
    return checkoutHandler(req, wrapRes(res));
  }
  if (urlPath === '/api/stripe-webhook') {
    req.onWebhookEvent = (event) => {
      if (!recordWebhook(event)) return { duplicate: true };
      const object = event.data?.object || {};
      const uid = object.client_reference_id || object.metadata?.uid || object.metadata?.heaude_uid;
      if (uid && (event.type.startsWith('customer.subscription.') || event.type.startsWith('checkout.session.'))) {
        const started = object.start_date ? new Date(object.start_date * 1000).toISOString() : nowIso();
        upsertMembership({
          userId: uid,
          plan: object.metadata?.plan || null,
          status: object.status || (event.type.includes('deleted') || event.type.includes('failed') ? 'inactive' : 'active'),
          startedAt: started,
          customerId: object.customer || null,
          subscriptionId: object.subscription || object.id || null,
        });
      }
      return { duplicate: false };
    };
    return webhookHandler(req, wrapRes(res));
  }
  if (urlPath === '/api/quote' && req.method === 'POST') {
    const user = session.userFromRequest(req);
    const quote = billing.quoteCase({
      exposure: body?.exposure,
      membership: membershipForUser(user?.id),
      auditKnownAt: body?.auditKnownAt,
      clientMemberStatus: body?.memberStatus,
    });
    if (!quote) return sendJson(res, 400, { error: 'Asserted exposure is required.' });
    return sendJson(res, 200, quote);
  }
  if (urlPath === '/api/triage' && req.method === 'POST') {
    const user = session.userFromRequest(req);
    const id = `triage-${Date.now()}`;
    getDb().prepare('INSERT INTO triage_cases (id, user_id, workspace_id, exposure, audit_known_at, known_audit, status, payload, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      id,
      user?.id || null,
      body?.workspaceId || null,
      body?.exposure == null ? null : Number(body.exposure),
      body?.auditKnownAt || null,
      body?.knownAudit ? 1 : 0,
      'received',
      JSON.stringify({ exposure: body?.exposure ?? null, auditKnownAt: body?.auditKnownAt || null }),
      nowIso(),
    );
    notifyAdmin({
      eventType: body?.lead ? 'Lead' : 'Triage',
      name: user?.email ? user.email.split('@')[0] : 'Triage visitor',
      email: user?.email || 'unknown',
      details: `Exposure: ${body?.exposure ?? 'unknown'}; audit known: ${body?.auditKnownAt || 'unknown'}; known audit: ${body?.knownAudit ? 'yes' : 'no'}.`,
      action: `Triage case ${id} stored.`,
    });
    return sendJson(res, 200, { id });
  }
  if (urlPath === '/api/admin/review' && req.method === 'GET') {
    if (!requireAdmin(req, res)) return;
    const triageCases = getDb().prepare('SELECT id, exposure, audit_known_at, known_audit, status, created_at FROM triage_cases ORDER BY created_at DESC LIMIT 200').all();
    const memberships = getDb().prepare('SELECT user_id, plan, status, started_at FROM memberships ORDER BY updated_at DESC LIMIT 200').all();
    return sendJson(res, 200, { triageCases, memberships });
  }
  if (urlPath.startsWith('/api/store/')) return handleStore(req, res, urlPath, body || {});
  sendJson(res, 404, { error: 'Not found.' });
}

function serveStatic(req, res, urlPath) {
  if (urlPath === '/admin' || urlPath === '/admin.html') {
    const user = session.userFromRequest(req);
    if (!(user && user.role === 'admin') && !checkBasicAdmin(req)) {
      if (adminRateLimited(clientIp(req))) {
        res.statusCode = 429;
        res.end('Too many admin requests.');
        return;
      }
      res.statusCode = 401;
      res.setHeader('WWW-Authenticate', 'Basic realm="Heaude admin"');
      res.end('Admin authentication required.');
      return;
    }
  }
  const file = safePublicFile(urlPath);
  if (!file) {
    res.statusCode = 404;
    res.end('Not found');
    return;
  }
  const ext = path.extname(file);
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}

export function createServer() {
  getDb();
  session.ensureAdminUser();
  return http.createServer(async (req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]) || '/';
    applyCommonHeaders(res, urlPath);
    try {
      if (urlPath.startsWith('/api/')) {
        const raw = await readBody(req);
        await handleApi(req, res, urlPath, raw);
        return;
      }
      if (urlPath === '/auth/verify' && req.method === 'GET') {
        const token = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('token') || '';
        const verified = token ? session.verifyByToken(token) : null;
        if (verified) {
          const secure = String(req.headers['x-forwarded-proto'] || '').includes('https') || String(process.env.PUBLIC_SITE_URL || '').startsWith('https://');
          const sessionToken = session.createSession(verified.id);
          res.statusCode = 302;
          res.setHeader('Set-Cookie', session.cookieHeader(sessionToken, { secure }));
          res.setHeader('Location', '/auth?verified=1');
          res.end();
          return;
        }
        res.statusCode = 302;
        res.setHeader('Location', '/auth?verify=failed');
        res.end();
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405;
        res.end('Method not allowed');
        return;
      }
      serveStatic(req, res, urlPath);
    } catch (error) {
      console.error('server-error', error && error.message ? error.message : error);
      if (!res.headersSent) sendJson(res, 500, { error: 'Server error.' });
    }
  });
}

export function startServer() {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`Heaude listening on http://${HOST}:${PORT}`);
  });
  const shutdown = () => {
    server.close(() => {
      closeDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) startServer();
