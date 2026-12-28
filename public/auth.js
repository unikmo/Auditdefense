(() => {
  const form = document.getElementById('authForm');
  const email = document.getElementById('email');
  const password = document.getElementById('password');
  const status = document.getElementById('status');
  const submitBtn = document.getElementById('submitBtn');
  const signInMode = document.getElementById('signInMode');
  const signUpMode = document.getElementById('signUpMode');
  const resetBtn = document.getElementById('resetBtn');
  const heading = document.getElementById('heading');
  const subheading = document.getElementById('subheading');

  let mode = 'signin';
  const nextPath = (() => { const value = new URLSearchParams(location.search).get('next'); return value && value.startsWith('/') && !value.startsWith('//') ? value : null; })();

  function setStatus(message, kind = '') {
    status.className = `status ${kind}`.trim();
    status.textContent = message;
  }

  function setMode(next) {
    mode = next;
    const creating = next === 'signup';
    signInMode.classList.toggle('active', !creating);
    signUpMode.classList.toggle('active', creating);
    heading.textContent = creating ? 'Create account' : 'Sign in';
    subheading.textContent = creating
      ? 'Create your Heaude account to continue.'
      : 'Sign in to continue to your Heaude workspace.';
    submitBtn.textContent = creating ? 'Create account' : 'Sign in';
    password.autocomplete = creating ? 'new-password' : 'current-password';
  }

  function apiReady() {
    return window.HeaudeAPI && window.HeaudeAccount?.status === 'sdk-initialized';
  }

  function renderAccountState(detail = window.HeaudeAccount) {
    if (!detail) return;
    if (detail.status === 'sdk-initialized') {
      if (detail.user) setStatus(`Signed in as ${detail.user.email || detail.user.uid}.`, 'ok');
      else setStatus('Account service ready.', 'ok');
    } else if (detail.status === 'initialization-error') {
      setStatus('The account service is temporarily unavailable. Please try again later.', 'error');
    } else {
      setStatus('Connecting to the account service…');
    }
  }

  document.addEventListener('auditdefend:account-status', event => renderAccountState(event.detail));
  renderAccountState();

  signInMode.addEventListener('click', () => setMode('signin'));
  signUpMode.addEventListener('click', () => setMode('signup'));

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!apiReady()) {
      setStatus('The account service is not ready yet.', 'error');
      return;
    }
    submitBtn.disabled = true;
    try {
      const user = mode === 'signup'
        ? await window.HeaudeAPI.signUp(email.value.trim(), password.value)
        : await window.HeaudeAPI.signIn(email.value.trim(), password.value);
      setStatus(mode === 'signup' ? `Account created for ${user.email}.` : `Signed in as ${user.email}.`, 'ok');
      if (nextPath) setTimeout(() => { location.href = nextPath; }, 350);
    } catch (error) {
      setStatus(error.message || 'The email or password is incorrect.', 'error');
    } finally {
      submitBtn.disabled = false;
    }
  });

  resetBtn.addEventListener('click', async () => {
    if (!email.value.trim()) {
      setStatus('Enter your account email first.', 'warn');
      return;
    }
    setStatus('If that account exists, use the contact form if you need help signing in.', 'ok');
  });
})();
