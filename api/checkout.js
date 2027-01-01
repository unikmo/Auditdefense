'use strict';

const Stripe = require('stripe');
const { sameOrigin, siteUrl, parseJsonBody } = require('./lib/http');
const { currentUser } = require('./lib/auth');
const { quoteCase, SUBSCRIPTIONS, checkoutPaymentSettings } = require('./lib/billing');

function stripeClient() {
  const key = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!key) return null;
  return new Stripe(key);
}

function lineItem({ priceId, name, amount, recurring }) {
  if (priceId) return { price: priceId, quantity: 1 };
  const item = {
    quantity: 1,
    price_data: {
      currency: 'usd',
      unit_amount: amount,
      product_data: { name },
    },
  };
  if (recurring) item.price_data.recurring = { interval: recurring };
  return item;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Request origin is not allowed.' });

  const stripe = stripeClient();
  if (!stripe) return res.status(503).json({ error: 'Checkout is temporarily unavailable.' });

  const body = parseJsonBody(req);
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Invalid request.' });

  const kind = String(body.kind || '');
  const origin = siteUrl(req);
  const payments = checkoutPaymentSettings();
  const user = currentUser(req);
  if (user && !user.emailVerified) return res.status(403).json({ error: 'Verify your email before checkout.' });

  try {
    if (kind === 'subscription') {
      const plan = SUBSCRIPTIONS[body.plan];
      if (!plan) return res.status(400).json({ error: 'Choose Solo or Practice. Enterprise is handled through the contact form.' });
      if (!user) return res.status(401).json({ error: 'Sign in is required to start AuditReady membership.' });
      const priceEnv = plan.id === 'solo' ? process.env.STRIPE_PRICE_AUDITREADY_SOLO : process.env.STRIPE_PRICE_AUDITREADY_PRACTICE;
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        currency: payments.currency,
        payment_method_types: payments.payment_method_types,
        customer_email: user.email || undefined,
        client_reference_id: user.uid,
        success_url: `${origin}/provider/onboarding?checkout=success`,
        cancel_url: `${origin}/#auditready`,
        line_items: [lineItem({ priceId: (priceEnv || '').trim(), name: plan.name, amount: plan.amount, recurring: plan.interval })],
        metadata: { kind: 'subscription', plan: plan.id, uid: user.uid },
        subscription_data: { metadata: { plan: plan.id, uid: user.uid, heaude_uid: user.uid } },
      });
      return res.status(200).json({ url: session.url, id: session.id });
    }

    if (kind === 'case') {
      const membership = user && typeof req.membershipLookup === 'function' ? req.membershipLookup(user.uid) : null;
      const quote = quoteCase({
        exposure: body.exposure,
        membership,
        auditKnownAt: body.auditKnownAt,
        clientMemberStatus: body.memberStatus,
      });
      if (!quote) return res.status(400).json({ error: 'Asserted exposure is required.' });
      const priceMap = {
        99900: process.env.STRIPE_PRICE_CASE_999,
        149900: process.env.STRIPE_PRICE_CASE_1499,
        199900: process.env.STRIPE_PRICE_CASE_1999,
        29900: process.env.STRIPE_PRICE_CASE_299,
        44900: process.env.STRIPE_PRICE_CASE_449,
        59900: process.env.STRIPE_PRICE_CASE_599,
      };
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        currency: payments.currency,
        payment_method_types: payments.payment_method_types,
        customer_email: user?.email || (typeof body.email === 'string' ? body.email : undefined),
        client_reference_id: user?.uid || undefined,
        success_url: `${origin}/provider/onboarding?checkout=success`,
        cancel_url: `${origin}/provider/onboarding?checkout=cancel`,
        line_items: [lineItem({
          priceId: (priceMap[quote.amount] || '').trim(),
          name: `Heaude case fee (${quote.tier})`,
          amount: quote.amount,
        })],
        metadata: {
          kind: 'case',
          uid: user?.uid || '',
          tier: quote.tier,
          amount: String(quote.amount),
          memberEligible: quote.memberEligible ? 'true' : 'false',
          eligibility: quote.eligibility.reason,
        },
      });
      return res.status(200).json({ url: session.url, id: session.id, amount: quote.amount, memberEligible: quote.memberEligible });
    }

    return res.status(400).json({ error: 'Unknown checkout type.' });
  } catch (error) {
    console.error('checkout-failed', error && error.code ? error.code : 'UNKNOWN');
    return res.status(502).json({ error: 'Checkout could not be started.' });
  }
};
