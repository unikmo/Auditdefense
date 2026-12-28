'use strict';

const Stripe = require('stripe');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const secret = (process.env.STRIPE_SECRET_KEY || '').trim();
  const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  if (!secret || !webhookSecret) return res.status(503).json({ error: 'Webhook is not configured.' });

  const stripe = new Stripe(secret);
  const signature = req.headers['stripe-signature'];
  let event;
  try {
    const raw = Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.from(req.rawBody || '');
    event = stripe.webhooks.constructEvent(raw, signature, webhookSecret);
  } catch (error) {
    console.error('stripe-webhook-signature', error && error.message ? error.message : 'invalid');
    return res.status(400).json({ error: 'Invalid signature.' });
  }

  try {
    if (typeof req.onWebhookEvent === 'function') {
      const result = req.onWebhookEvent(event);
      if (result && result.duplicate) return res.status(200).json({ received: true, duplicate: true });
    }
    return res.status(200).json({ received: true });
  } catch (error) {
    console.error('stripe-webhook-handler', error && error.code ? error.code : 'UNKNOWN');
    return res.status(500).json({ error: 'Webhook handler failed.' });
  }
};
