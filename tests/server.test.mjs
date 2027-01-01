import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heaude-'));
process.env.HEAUDE_DATA_DIR = tmp;
process.env.ADMIN_USER = 'admin@heaude.test';
process.env.ADMIN_PASSWORD = 'admin-pass-1';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.PUBLIC_SITE_URL = 'http://127.0.0.1';
process.env.MAIL_TRANSPORT = 'mock';

const { createServer } = await import('../server.mjs');
const { getDb, closeDb } = require('../lib/db.js');
const billing = require('../api/lib/billing.js');

const server = createServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

async function req(urlPath, options = {}) {
  const response = await fetch(base + urlPath, options);
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { response, text, json };
}

const home = await req('/');
assert.equal(home.response.status, 200);
assert.match(home.text, /Clarity and control after a payer audit/);

for (const privatePath of ['/app', '/admin', '/triage', '/auth', '/sign-in', '/provider/workspace', '/attorney/workspace', '/api/auth/me']) {
  const result = await req(privatePath);
  assert.equal(result.response.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive', privatePath);
}

const adminDenied = await req('/admin');
assert.equal(adminDenied.response.status, 401);
const adminApiDenied = await req('/api/admin/review');
assert.equal(adminApiDenied.response.status, 401);

const adminOk = await req('/api/admin/review', {
  headers: { Authorization: 'Basic ' + Buffer.from('admin@heaude.test:admin-pass-1').toString('base64') },
});
assert.equal(adminOk.response.status, 200);
assert.ok(Array.isArray(adminOk.json.triageCases));

const signup = await req('/api/auth/signup', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: base },
  body: JSON.stringify({ email: 'provider@example.com', password: 'secret1' }),
});
assert.equal(signup.response.status, 200);
assert.equal(signup.json.pending, true);

const blocked = await req('/api/auth/signin', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'provider@example.com', password: 'secret1' }),
});
assert.equal(blocked.response.status, 403);

const mailer = require('../lib/mailer.js');
let verifyMail = null;
for (let i = 0; i < 50 && !verifyMail; i += 1) {
  verifyMail = mailer.getSentMail().find((row) => row.to === 'provider@example.com');
  if (!verifyMail) await new Promise((resolve) => setTimeout(resolve, 20));
}
assert.ok(verifyMail);
const code = verifyMail.text.match(/\b(\d{6})\b/)[1];
const verified = await req('/api/auth/verify', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'provider@example.com', code }),
});
assert.equal(verified.response.status, 200);
const cookie = verified.response.headers.get('set-cookie');
assert.match(cookie, /HttpOnly/i);
assert.match(cookie, /SameSite=Lax/i);

const userId = verified.json.user.uid;
const started = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000).toISOString();
getDb().prepare('INSERT INTO memberships (user_id, plan, status, started_at, stripe_customer_id, stripe_subscription_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
  userId, 'solo', 'active', started, 'cus_test', 'sub_test', new Date().toISOString(),
);

const eligible = await req('/api/quote', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Cookie: cookie.split(';')[0] },
  body: JSON.stringify({ exposure: 90000, auditKnownAt: new Date().toISOString().slice(0, 10), memberStatus: 'standard' }),
});
assert.equal(eligible.response.status, 200);
assert.equal(eligible.json.amount, 29900);
assert.equal(eligible.json.memberEligible, true);

const known = await req('/api/quote', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Cookie: cookie.split(';')[0] },
  body: JSON.stringify({ exposure: 90000, auditKnownAt: '2020-01-01', memberStatus: 'member90' }),
});
assert.equal(known.json.memberEligible, false);
assert.equal(known.json.amount, 99900);

const freshStart = new Date().toISOString();
getDb().prepare('UPDATE memberships SET started_at = ? WHERE user_id = ?').run(freshStart, userId);
const waiting = await req('/api/quote', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Cookie: cookie.split(';')[0] },
  body: JSON.stringify({ exposure: 90000, auditKnownAt: new Date().toISOString().slice(0, 10), memberStatus: 'member90' }),
});
assert.equal(waiting.json.eligibility.reason, 'under_90_days');
assert.equal(waiting.json.amount, 99900);

assert.equal(billing.checkoutPaymentSettings().currency, 'usd');

await new Promise((resolve) => server.close(resolve));
closeDb();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Server, robots, admin auth, SQLite membership quote tests passed.');
