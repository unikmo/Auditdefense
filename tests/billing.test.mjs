import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const billing = require('../api/lib/billing.js');

assert.equal(billing.tierFor(100000).standard, 99900);
assert.equal(billing.tierFor(100000.01).standard, 149900);
assert.equal(billing.tierFor(250000.01).standard, 199900);

const now = Date.parse('2026-12-27T00:00:00Z');
const started = Date.parse('2026-09-01T00:00:00Z');
const membership = { status: 'active', startedAt: started };

assert.equal(billing.quoteCase({ exposure: 90000, membership: null, auditKnownAt: '2026-12-01', now, clientMemberStatus: 'member90' }).amount, 99900);
assert.equal(billing.quoteCase({ exposure: 90000, membership, auditKnownAt: '2026-12-20', now, clientMemberStatus: 'standard' }).amount, 29900);
assert.equal(billing.quoteCase({ exposure: 200000, membership, auditKnownAt: '2026-08-01', now }).memberEligible, false);
assert.equal(billing.quoteCase({ exposure: 200000, membership, auditKnownAt: '2026-10-01', now }).eligibility.reason, 'known_during_waiting_window');
assert.equal(billing.quoteCase({ exposure: 300000, membership: { status: 'active', startedAt: Date.parse('2026-12-01T00:00:00Z') }, auditKnownAt: '2026-12-20', now }).amount, 199900);
assert.equal(billing.memberDiscountEligible({ membership, auditKnownAt: null, now }).reason, 'audit_known_date_required');
assert.deepEqual(billing.checkoutPaymentSettings(), { currency: 'usd', payment_method_types: ['card', 'us_bank_account'] });

const fromStripe = billing.membershipFromStripe({
  now,
  subscriptions: [{ id: 'sub_1', status: 'active', start_date: Math.floor(started / 1000), metadata: { plan: 'solo' } }],
});
assert.equal(fromStripe.status, 'active');
assert.equal(billing.quoteCase({ exposure: 90000, membership: fromStripe, auditKnownAt: '2026-12-20', now }).amount, 29900);

console.log('Billing eligibility tests passed.');
