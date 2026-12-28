(async function () {
  const status = document.getElementById('adminStatus');
  try {
    const response = await fetch('/api/admin/review', { credentials: 'include' });
    if (response.status === 401) {
      status.textContent = 'Admin authentication required.';
      return;
    }
    if (!response.ok) throw new Error('Review data unavailable.');
    const data = await response.json();
    status.textContent = 'Signed in for admin review.';
    const triage = document.getElementById('triageRows');
    const members = document.getElementById('memberRows');
    triage.innerHTML = (data.triageCases || []).map((row) => `<tr><td>${row.id}</td><td>${row.exposure ?? ''}</td><td>${row.known_audit ? 'yes' : 'no'}</td><td>${row.status}</td><td>${row.created_at}</td></tr>`).join('') || '<tr><td colspan="5">No triage records.</td></tr>';
    members.innerHTML = (data.memberships || []).map((row) => `<tr><td>${row.user_id}</td><td>${row.plan || ''}</td><td>${row.status}</td><td>${row.started_at || ''}</td></tr>`).join('') || '<tr><td colspan="4">No memberships.</td></tr>';
  } catch (error) {
    status.textContent = error.message || 'Admin review unavailable.';
  }
})();
