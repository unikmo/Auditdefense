'use strict';

const nodemailer = require('nodemailer');

const sent = [];
let mockHold = null;
let smtpTransport = null;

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

function getSmtpTransport() {
  if (smtpTransport) return smtpTransport;
  const cfg = smtpConfig();
  smtpTransport = nodemailer.createTransport({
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

function resetMailer() {
  sent.length = 0;
  mockHold = null;
  smtpTransport = null;
}

function getSentMail() {
  return sent.slice();
}

function setMockHold(promise) {
  mockHold = promise;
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
  if (!response.ok) throw new Error('resend-failed');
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
  if (!response.ok) throw new Error('mailgun-failed');
  return { accepted: [message.to] };
}

async function sendMock(message) {
  if (mockHold) await mockHold;
  sent.push({ ...message, at: new Date().toISOString() });
  return { accepted: [message.to] };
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
  const kind = transportName();
  if (kind === 'mock') return sendMock(message);
  if (kind === 'resend') return sendResend(message);
  if (kind === 'mailgun') return sendMailgun(message);
  return sendSmtp(message);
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
};
