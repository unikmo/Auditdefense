'use strict';

const { sendMail } = require('../lib/mailer');
const { notifyAdmin } = require('../lib/notify');

const emailPattern = /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/;
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function contactRecipient() {
  return (
    String(process.env.CONTACT_TO_EMAIL || '').trim()
    || String(process.env.ADMIN_NOTIFY_EMAIL || '').trim()
    || String(process.env.SMTP_USER || process.env.CONTACT_SMTP_USER || '').trim()
    || 'mbanwie@gmail.com'
  );
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Request origin is not allowed.' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'Invalid request.' });
  if (JSON.stringify(body).length > 12000) return res.status(413).json({ error: 'Request is too large.' });
  if (text(body.website, 200)) return res.status(200).json({ ok: true });

  const name = text(body.name, 100);
  const email = text(body.email, 254);
  const topic = text(body.topic, 60) || 'General';
  const message = text(body.message, 5000);
  if (!name || /[\r\n\x00-\x1f]/.test(name)) return res.status(400).json({ error: 'Please enter your name.' });
  if (!emailPattern.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (message.length < 2) return res.status(400).json({ error: 'Please enter a message.' });

  try {
    await sendMail({
      to: contactRecipient(),
      replyTo: `${name.replace(/[<>"]/g, '')} <${email}>`,
      subject: `Heaude enquiry: ${topic.replace(/[\r\n]+/g, ' ')}`,
      text: `Name: ${name}\nReply address: ${email}\nTopic: ${topic}\n\n${message}`,
    });
  } catch {
    console.error('contact-mail-failed', 'Contact');
  }

  notifyAdmin({
    eventType: 'Contact',
    name,
    email,
    details: `Topic: ${topic}. Message: ${message}`,
    action: 'Contact request recorded for admin review.',
  });

  return res.status(200).json({ ok: true });
};
