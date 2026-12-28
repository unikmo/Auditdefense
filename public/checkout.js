(function () {
  async function startCheckout(payload) {
    const response = await fetch('/api/checkout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(function () { return {}; });
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Checkout could not be started.');
    if (!data.url) throw new Error('Checkout could not be started.');
    location.href = data.url;
  }

  document.querySelectorAll('[data-checkout]').forEach(function (el) {
    el.addEventListener('click', function (event) {
      event.preventDefault();
      const kind = el.getAttribute('data-checkout');
      const payload = { kind: kind };
      if (kind === 'subscription') payload.plan = el.getAttribute('data-plan');
      if (kind === 'case') {
        payload.exposure = el.getAttribute('data-exposure') || (document.getElementById('exposure') || {}).value;
        payload.auditKnownAt = (document.getElementById('auditKnownAt') || {}).value || '';
      }
      startCheckout(payload).catch(function (error) {
        alert(error.message || 'Checkout could not be started.');
      });
    });
  });

  window.HeaudeCheckout = { startCheckout: startCheckout };
})();
