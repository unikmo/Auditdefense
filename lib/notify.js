'use strict';

const { sendMail, fireAndForget } = require('./mailer');

function adminEmail() {
  return String(process.env.ADMIN_NOTIFY_EMAIL || 'mbanwie@gmail.com').trim();
}

function clip(value, max = 240) {
  const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…`;
}

function displayName(name, email) {
  const cleaned = clip(name, 80);
  if (cleaned) return cleaned;
  const local = String(email || '').split('@')[0];
  return local || 'Unknown';
}

function alertSubject(eventType, userName, userEmail) {
  return `[Heaude] New ${eventType}: ${userName} (${userEmail})`;
}

function alertBody({ timestamp, name, email, details, action }) {
  const lines = [
    `Timestamp: ${timestamp}`,
    `Name: ${name}`,
    `Email: ${email}`,
    'Submitted details:',
    details || '(none)',
    `Action taken: ${action}`,
  ];
  return lines.join('\n');
}

function notifyAdmin({ eventType, name, email, details, action }) {
  const userEmail = clip(email, 254) || 'unknown';
  const userName = displayName(name, userEmail);
  const subject = alertSubject(eventType, userName, userEmail);
  const text = alertBody({
    timestamp: new Date().toISOString(),
    name: userName,
    email: userEmail,
    details: clip(details, 800),
    action: clip(action, 240),
  });
  fireAndForget(
    () => sendMail({ to: adminEmail(), subject, text }),
    eventType,
  );
  return subject;
}

module.exports = { notifyAdmin, alertSubject, adminEmail, clip, displayName };
