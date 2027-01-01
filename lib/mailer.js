'use strict';

const nodemailer = require('nodemailer');

const sent = [];
let mockHold = null;
let smtpTransport = null;
let queue = Promise.resolve();
let mockPolicy = { failConcurrent: false, failFirstAttempt: false };
let mockInFlight = 0;
let mockMaxInFlight = 0;
const mockAttempts = new Map();

function env(name, alias, fallback = '') {
  const primary = String(process.env[name] || '').trim();
  if (primary) return primary;
  if (alias) {
    const secondary = String(process.env[alias] || '').trim();
    if (secondary) return secondary;
  }
  return fallback;
}

function transportName() {
  return String(process.env.MAIL_TRANSPORT || 'smtp').trim().toLowerCase() || 'smtp';
}

function fromAddress() {
  return env('MAIL_FROM', '', 'Heaude <noreply@heaude.com>');
}

function smtpConfig() {
  const secureRaw = env('SMTP_SECURE', '', 'true').toLowerCase();
  return {
    host: env('SMTP_HOST', 'CONTACT_SMTP_HOST', 'mail.heaude.com'),
    port: Number(env('SMTP_PORT', 'CONTACT_SMTP_PORT', '465')) || 465,
    secure: secureRaw !== 'false' && secureRaw !== '0',
    user: env('SMTP_USER', 'CONTACT_SMTP_USER'),
    pass: env('SMTP_PASSWORD', 'CONTACT_SMTP_PASSWORD').replace(/\s/g, ''),
  };
}

function retryDelays() {
  const raw = String(process.env.MAIL_RETRY_BACKOFF_MS || '').trim();
  if (raw) {
    const parsed = raw.split(',').map((part) => Number(part.trim())).filter((value) => Number.isFinite(value) && value >= 0);
    if (parsed.length) return parsed;
  }
  if (transportName() === 'mock') return [0, 0, 0];
  return [2000, 5000, 15000];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransient(error) {
  const code = String(error && error.code ? error.code : '');
  const responseCode = Number(error && error.responseCode);
  const message = String(error && error.message ? error.message : error || '');
  if (['ECONNRESET', 'ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'ECONNREFUSED', 'EAI_AGAIN', 'ETIMEDOUT'].includes(code)) return true;
  if (responseCode >= 400 && responseCode < 500) return true;
  return /ECONNRESET|ETIMEDOUT|ECONNECTION|ESOCKET|timeout|421|450|451|452/i.test(message);
}

function getSmtpTransport() {
  if (smtpTransport) return smtpTransport;
  const cfg = smtpConfig();
  smtpTransport = nodemailer.createTransport({
    pool: true,
    maxConnections: 1,
    maxMessages: 50,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.user && cfg.pass ? { user: cfg.user, pass: cfg.pass } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return smtpTransport;
}

function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.then(() => undefined, () => undefined);
  return run;
}

function resetMailer() {
  sent.length = 0;
  mockHold = null;
  mockPolicy = { failConcurrent: false, failFirstAttempt: false };
  mockInFlight = 0;
  mockMaxInFlight = 0;
  mockAttempts.clear();
  queue = Promise.resolve();
  if (smtpTransport && typeof smtpTransport.close === 'function') {
    try { smtpTransport.close(); } catch {}
  }
  smtpTransport = null;
}

function getSentMail() {
  return sent.slice();
}

function setMockHold(promise) {
  mockHold = promise;
}

function setMockPolicy(next = {}) {
  mockPolicy = {
    failConcurrent: Boolean(next.failConcurrent),
    failFirstAttempt: Boolean(next.failFirstAttempt),
  };
}

function getMockStats() {
  return {
    maxInFlight: mockMaxInFlight,
    attempts: Object.fromEntries(mockAttempts.entries()),
  };
}

async function sendSmtp(message) {
  const result = await getSmtpTransport().sendMail(message);
  if (!result.accepted || !result.accepted.length || (result.rejected && result.rejected.length)) {
    throw new Error('smtp-rejected');
  }
  return result;
}

async function sendResend(message) {
  const key = env('RESEND_API_KEY');
  if (!key) throw new Error('resend-unconfigured');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: message.from,
      to: [message.to],
      subject: message.subject,
      text: message.text,
      html: message.html,
      reply_to: message.replyTo || undefined,
    }),
  });
  if (!response.ok) {
    const error = new Error('resend-failed');
    error.responseCode = response.status;
    throw error;
  }
  return { accepted: [message.to] };
}

async function sendMailgun(message) {
  const key = env('MAILGUN_API_KEY');
  const domain = env('MAILGUN_DOMAIN');
  if (!key || !domain) throw new Error('mailgun-unconfigured');
  const body = new URLSearchParams();
  body.set('from', message.from);
  body.set('to', message.to);
  body.set('subject', message.subject);
  body.set('text', message.text || '');
  if (message.html) body.set('html', message.html);
  if (message.replyTo) body.set('h:Reply-To', message.replyTo);
  const response = await fetch(`https://api.mailgun.net/v3/${encodeURIComponent(domain)}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`api:${key}`).toString('base64')}`,
    },
    body,
  });
  if (!response.ok) {
    const error = new Error('mailgun-failed');
    error.responseCode = response.status;
    throw error;
  }
  return { accepted: [message.to] };
}

function mockKey(message) {
  return `${message.to}|${message.subject}`;
}

async function sendMock(message) {
  mockInFlight += 1;
  mockMaxInFlight = Math.max(mockMaxInFlight, mockInFlight);
  try {
    if (mockHold) await mockHold;
    if (mockPolicy.failConcurrent && mockInFlight > 1) {
      const error = new Error('concurrent-smtp');
      error.code = 'ECONNRESET';
      throw error;
    }
    const key = mockKey(message);
    const attempt = (mockAttempts.get(key) || 0) + 1;
    mockAttempts.set(key, attempt);
    if (mockPolicy.failFirstAttempt && attempt === 1) {
      const error = new Error('temporary-smtp');
      error.code = 'ETIMEDOUT';
      throw error;
    }
    sent.push({ ...message, at: new Date().toISOString() });
    return { accepted: [message.to] };
  } finally {
    mockInFlight -= 1;
  }
}

async function dispatch(message) {
  const kind = transportName();
  if (kind === 'mock') return sendMock(message);
  if (kind === 'resend') return sendResend(message);
  if (kind === 'mailgun') return sendMailgun(message);
  return sendSmtp(message);
}

async function sendWithRetry(message) {
  const delays = retryDelays();
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await dispatch(message);
    } catch (error) {
      lastError = error;
      if (attempt === 3 || !isTransient(error)) throw error;
      await sleep(delays[attempt - 1] ?? delays[delays.length - 1] ?? 0);
    }
  }
  throw lastError;
}

async function sendMail({ to, subject, text, html, replyTo }) {
  const message = {
    from: fromAddress(),
    to: String(to || '').trim(),
    subject: String(subject || ''),
    text: String(text || ''),
    html: html || undefined,
    replyTo: replyTo || undefined,
  };
  if (!message.to) throw new Error('missing-recipient');
  return enqueue(() => sendWithRetry(message));
}

function fireAndForget(task, eventType) {
  Promise.resolve()
    .then(task)
    .catch(() => {
      console.error('mail-send-failed', eventType || 'mail');
    });
}

module.exports = {
  sendMail,
  fireAndForget,
  fromAddress,
  smtpConfig,
  transportName,
  resetMailer,
  getSentMail,
  setMockHold,
  setMockPolicy,
  getMockStats,
  isTransient,
};
