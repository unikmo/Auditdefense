'use strict';

const CASE_TIERS = [
  { id: 'essential', max: 100000, standard: 99900, member: 29900 },
  { id: 'priority', max: 250000, standard: 149900, member: 44900 },
  { id: 'major', max: Infinity, standard: 199900, member: 59900 },
];

const SUBSCRIPTIONS = {
  solo: { id: 'solo', amount: 9900, interval: 'month', name: 'AuditReady Solo' },
  practice: { id: 'practice', amount: 24900, interval: 'month', name: 'AuditReady Practice' },
};

const WAIT_MS = 90 * 24 * 60 * 60 * 1000;

function tierFor(exposure) {
  const amount = Number(exposure);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return CASE_TIERS.find((tier) => amount <= tier.max) || CASE_TIERS[CASE_TIERS.length - 1];
}

function parseTime(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function membershipFromStripe({ subscriptions = [], now = Date.now() } = {}) {
  const active = subscriptions
    .filter((sub) => sub && (sub.status === 'active' || sub.status === 'trialing'))
    .sort((a, b) => (parseTime(a.start_date || a.created) || 0) - (parseTime(b.start_date || b.created) || 0));
  if (!active.length) return null;
  const current = active[active.length - 1];
  const startedAt = parseTime(current.start_date || current.created);
  return {
    status: current.status,
    startedAt,
    continuous: startedAt != null && now >= startedAt,
    subscriptionId: current.id || null,
    plan: current.metadata?.plan || current.items?.data?.[0]?.price?.nickname || null,
  };
}

function memberDiscountEligible({ membership, auditKnownAt, now = Date.now() } = {}) {
  if (!membership || (membership.status !== 'active' && membership.status !== 'trialing')) {
    return { eligible: false, reason: 'no_active_membership' };
  }
  const startedAt = parseTime(membership.startedAt);
  if (startedAt == null) return { eligible: false, reason: 'missing_membership_start' };
  if (now - startedAt < WAIT_MS) return { eligible: false, reason: 'under_90_days' };
  const knownAt = parseTime(auditKnownAt);
  if (knownAt == null) return { eligible: false, reason: 'audit_known_date_required' };
  if (knownAt < startedAt) return { eligible: false, reason: 'preexisting_audit' };
  if (knownAt < startedAt + WAIT_MS) return { eligible: false, reason: 'known_during_waiting_window' };
  return { eligible: true, reason: 'eligible' };
}

function quoteCase({ exposure, membership, auditKnownAt, now = Date.now(), clientMemberStatus } = {}) {
  void clientMemberStatus;
  const tier = tierFor(exposure);
  if (!tier) return null;
  const eligibility = memberDiscountEligible({ membership, auditKnownAt, now });
  return {
    tier: tier.id,
    amount: eligibility.eligible ? tier.member : tier.standard,
    memberEligible: eligibility.eligible,
    eligibility,
    currency: 'usd',
  };
}

function checkoutPaymentSettings() {
  return {
    currency: 'usd',
    payment_method_types: ['card', 'us_bank_account'],
  };
}

module.exports = {
  CASE_TIERS,
  SUBSCRIPTIONS,
  WAIT_MS,
  tierFor,
  membershipFromStripe,
  memberDiscountEligible,
  quoteCase,
  checkoutPaymentSettings,
};
