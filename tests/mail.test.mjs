import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heaude-mail-'));
process.env.HEAUDE_DATA_DIR = tmp;
process.env.ADMIN_USER = 'admin@heaude.test';
process.env.ADMIN_PASSWORD = 'admin-pass-1';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.PUBLIC_SITE_URL = 'http://127.0.0.1';
process.env.MAIL_TRANSPORT = 'mock';
process.env.MAIL_RETRY_BACKOFF_MS = '0,0,0';
process.env.ADMIN_NOTIFY_EMAIL = 'admin-notify@heaude.test';
process.env.MAIL_FROM = 'Heaude <noreply@heaude.com>';
process.env.CONTACT_TO_EMAIL = 'inbox@heaude.test';

const mailer = require('../lib/mailer.js');
const { notifyAdmin, alertSubject } = require('../lib/notify.js');
const { createServer } = await import('../server.mjs');
const { closeDb } = require('../lib/db.js');

mailer.resetMailer();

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

async function waitFor(predicate, label) {
  const start = Date.now();
  while (Date.now() - start < 4000) {
    const hit = mailer.getSentMail().find(predicate);
    if (hit) return hit;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`timed out waiting for ${label}`);
}

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (/\.(html|js|mjs|txt)$/.test(entry.name)) files.push(full);
  }
  return files;
}

for (const file of walk(path.join(process.cwd(), 'public')).concat(walk(path.join(process.cwd(), 'api')))) {
  const source = fs.readFileSync(file, 'utf8');
  if (/email unavailable|mail-not-configured|Message delivery is temporarily unavailable/i.test(source)) {
    throw new Error(`${file}: email-unavailable fallback remains`);
  }
}

assert.equal(
  alertSubject('Registration', 'Pat', 'pat@example.com'),
  '[Heaude] New Registration: Pat (pat@example.com)',
);

let release;
const hold = new Promise((resolve) => { release = resolve; });
mailer.setMockHold(hold);
const started = Date.now();
const signup = await req('/api/auth/signup', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: base },
  body: JSON.stringify({ email: 'new.user@example.com', password: 'secret1', name: 'New User' }),
});
assert.equal(signup.response.status, 200);
assert.equal(signup.json.pending, true);
assert.equal(signup.response.headers.get('set-cookie'), null);
assert.ok(Date.now() - started < 250, 'signup should not wait on mail transport');
assert.equal(mailer.getSentMail().length, 0);
release();
mailer.setMockHold(null);

const verifyMail = await waitFor((row) => row.to === 'new.user@example.com', 'verification email');
assert.match(verifyMail.text, /\/auth\/verify\?token=/);
assert.match(verifyMail.text, /\b\d{6}\b/);
const token = verifyMail.text.match(/token=([a-f0-9]+)/)[1];
const code = verifyMail.text.match(/\b(\d{6})\b/)[1];

const registrationAlert = await waitFor(
  (row) => row.subject === '[Heaude] New Registration: New User (new.user@example.com)',
  'registration alert',
);
assert.match(registrationAlert.text, /Timestamp: /);
assert.match(registrationAlert.text, /Action taken:/);
assert.equal(registrationAlert.to, 'admin-notify@heaude.test');

const blockedLogin = await req('/api/auth/signin', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'new.user@example.com', password: 'secret1' }),
});
assert.equal(blockedLogin.response.status, 403);

const storeDenied = await req('/api/store/providerCases');
assert.equal(storeDenied.response.status, 401);

const verify = await req('/api/auth/verify', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'new.user@example.com', code }),
});
assert.equal(verify.response.status, 200);
assert.equal(verify.json.user.emailVerified, true);
const cookie = verify.response.headers.get('set-cookie');
assert.match(cookie, /HttpOnly/i);

const storeOk = await req('/api/store/providerCases', { headers: { Cookie: cookie.split(';')[0] } });
assert.equal(storeOk.response.status, 200);

const signup2 = await req('/api/auth/signup', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'token.user@example.com', password: 'secret1' }),
});
assert.equal(signup2.json.pending, true);
const tokenMail = await waitFor((row) => row.to === 'token.user@example.com' && /verify\?token=/.test(row.text), 'token email');
const token2 = tokenMail.text.match(/token=([a-f0-9]+)/)[1];
const link = await fetch(`${base}/auth/verify?token=${token2}`, { redirect: 'manual' });
assert.equal(link.status, 302);
assert.equal(link.headers.get('location'), '/auth?verified=1');

const resend = await req('/api/auth/resend', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'missing@example.com' }),
});
assert.equal(resend.response.status, 200);

const contact = await req('/api/contact', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: base },
  body: JSON.stringify({ name: 'Casey Contact', email: 'casey@example.com', topic: 'General', message: 'Need workspace details.' }),
});
assert.equal(contact.response.status, 200);
assert.equal(contact.json.ok, true);
assert.doesNotMatch(contact.text, /unavailable/i);
await waitFor((row) => row.subject === '[Heaude] New Contact: Casey Contact (casey@example.com)', 'contact alert');

const triage = await req('/api/triage', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ exposure: 12000, auditKnownAt: '2026-12-01', knownAudit: true }),
});
assert.equal(triage.response.status, 200);
await waitFor((row) => row.subject.startsWith('[Heaude] New Triage:'), 'triage alert');

notifyAdmin({
  eventType: 'Checkout',
  name: 'Paid Buyer',
  email: 'buyer@example.com',
  details: 'Session cs_test; amount 99900 usd; kind case.',
  action: 'Paid checkout recorded.',
});
await waitFor((row) => row.subject === '[Heaude] New Checkout: Paid Buyer (buyer@example.com)', 'checkout alert');

const webhook = require('../api/stripe-webhook.js');
assert.equal(webhook.paidCheckout({ type: 'checkout.session.completed', data: { object: { payment_status: 'paid', id: 'cs_1' } } }).id, 'cs_1');
assert.equal(webhook.paidCheckout({ type: 'checkout.session.completed', data: { object: { payment_status: 'unpaid' } } }), null);
assert.ok(webhook.paidCheckout({ type: 'checkout.session.async_payment_succeeded', data: { object: { id: 'cs_ach' } } }));

mailer.resetMailer();
mailer.setMockPolicy({ failConcurrent: true, failFirstAttempt: true });
const rapidSignup = req('/api/auth/signup', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: base },
  body: JSON.stringify({ email: 'queue.user@example.com', password: 'secret1', name: 'Queue User' }),
});
const rapidContact = req('/api/contact', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: base },
  body: JSON.stringify({ name: 'Queue Contact', email: 'queue.contact@example.com', topic: 'General', message: 'Need a callback.' }),
});
const [signupResult, contactResult] = await Promise.all([rapidSignup, rapidContact]);
assert.equal(signupResult.response.status, 200);
assert.equal(contactResult.response.status, 200);
assert.equal(contactResult.json.ok, true);

await waitFor((row) => row.to === 'queue.user@example.com' && /verify\?token=/.test(row.text), 'queued verification');
await waitFor((row) => row.subject === '[Heaude] New Registration: Queue User (queue.user@example.com)', 'queued registration alert');
await waitFor((row) => row.to === 'inbox@heaude.test' && /Heaude enquiry:/.test(row.subject), 'queued contact inquiry');
await waitFor((row) => row.subject === '[Heaude] New Contact: Queue Contact (queue.contact@example.com)', 'queued contact alert');
const stats = mailer.getMockStats();
assert.equal(stats.maxInFlight, 1, 'SMTP sends must be serialized');
assert.ok(Object.keys(stats.attempts).length >= 3, 'verification, registration alert and contact inquiry must send');
assert.ok(Object.values(stats.attempts).every((count) => count >= 2), 'first-attempt failures must retry');

await new Promise((resolve) => server.close(resolve));
closeDb();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Mail, verification, alert and editorial fallback checks passed.');
