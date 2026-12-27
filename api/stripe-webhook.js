'use strict';

const Stripe = require('stripe');
const { readRawBody } = require('./lib/http');

module.exports.config = { api: { bodyParser: false } };

async function markMembership(stripe, { uid, customerId, subscription }) {
  if (!customerId) return;
  const started = subscription?.start_date || subscription?.created || Math.floor(Date.now() / 1000);
  await stripe.customers.update(customerId, {
    metadata: {
      heaude_uid: uid || subscription?.metadata?.uid || subscription?.metadata?.heaude_uid || '',
      membership_status: subscription?.status || 'inactive',
      membership_plan: subscription?.metadata?.plan || '',
      membership_started_at: String(started),
      membership_subscription_id: subscription?.id || '',
    },
  });
}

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
    const raw = await readRawBody(req);
    event = stripe.webhooks.constructEvent(raw, signature, webhookSecret);
  } catch (error) {
    console.error('stripe-webhook-signature', error && error.message ? error.message : 'invalid');
    return res.status(400).json({ error: 'Invalid signature.' });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object;
        if (session.mode === 'subscription' && session.subscription) {
          const subscription = await stripe.subscriptions.retrieve(session.subscription);
          await markMembership(stripe, {
            uid: session.client_reference_id || session.metadata?.uid,
            customerId: session.customer,
            subscription,
          });
        }
        break;
      }
      case 'checkout.session.async_payment_failed': {
        const session = event.data.object;
        console.error('stripe-async-payment-failed', session.id);
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const subscription = event.data.object;
        await markMembership(stripe, {
          uid: subscription.metadata?.uid || subscription.metadata?.heaude_uid,
          customerId: subscription.customer,
          subscription,
        });
        break;
      }
      case 'invoice.paid':
      case 'invoice.payment_failed':
        break;
      default:
        break;
    }
    return res.status(200).json({ received: true });
  } catch (error) {
    console.error('stripe-webhook-handler', error && error.code ? error.code : 'UNKNOWN');
    return res.status(500).json({ error: 'Webhook handler failed.' });
  }
};
