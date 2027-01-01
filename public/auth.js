(() => {
  const form = document.getElementById('authForm');
  const verifyForm = document.getElementById('verifyForm');
  const email = document.getElementById('email');
  const password = document.getElementById('password');
  const verifyEmail = document.getElementById('verifyEmail');
  const verifyCode = document.getElementById('verifyCode');
  const status = document.getElementById('status');
  const submitBtn = document.getElementById('submitBtn');
  const verifyBtn = document.getElementById('verifyBtn');
  const signInMode = document.getElementById('signInMode');
  const signUpMode = document.getElementById('signUpMode');
  const resetBtn = document.getElementById('resetBtn');
  const resendBtn = document.getElementById('resendBtn');
  const heading = document.getElementById('heading');
  const subheading = document.getElementById('subheading');

  let mode = 'signin';
  const params = new URLSearchParams(location.search);
  const nextPath = (() => { const value = params.get('next'); return value && value.startsWith('/') && !value.startsWith('//') ? value : null; })();

  function setStatus(message, kind = '') {
    status.className = `status ${kind}`.trim();
    status.textContent = message;
  }

  function showVerify(prefill) {
    mode = 'verify';
    form.classList.add('hidden');
    verifyForm.classList.remove('hidden');
    signInMode.classList.remove('active');
    signUpMode.classList.remove('active');
    heading.textContent = 'Verify email';
    subheading.textContent = 'Enter the 6-digit code from your email.';
    if (prefill) verifyEmail.value = prefill;
  }

  function setMode(next) {
    mode = next;
    const creating = next === 'signup';
    form.classList.remove('hidden');
    verifyForm.classList.add('hidden');
    signInMode.classList.toggle('active', !creating);
    signUpMode.classList.toggle('active', creating);
    heading.textContent = creating ? 'Create account' : 'Sign in';
    subheading.textContent = creating ? 'Create an account, then verify your email.' : 'Sign in to open your workspace.';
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
      else if (params.get('verified') === '1') setStatus('Email verified. You can open your workspace.', 'ok');
      else if (params.get('verify') === 'failed') setStatus('The verification link is invalid or expired.', 'error');
      else setStatus('Account service ready.', 'ok');
    } else if (detail.status === 'initialization-error') {
      setStatus('Please try again later.', 'error');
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
      if (mode === 'signup') {
        const result = await window.HeaudeAPI.signUp(email.value.trim(), password.value);
        showVerify(result.email || email.value.trim());
        setStatus('Check your email for a verification link and 6-digit code.', 'ok');
      } else {
        const user = await window.HeaudeAPI.signIn(email.value.trim(), password.value);
        setStatus(`Signed in as ${user.email}.`, 'ok');
        if (nextPath) setTimeout(() => { location.href = nextPath; }, 350);
      }
    } catch (error) {
      if (error.pending) {
        showVerify(error.email || email.value.trim());
        setStatus('Verify your email before signing in.', 'warn');
      } else {
        setStatus(error.message || 'The email or password is incorrect.', 'error');
      }
    } finally {
      submitBtn.disabled = false;
    }
  });

  verifyForm.addEventListener('submit', async event => {
    event.preventDefault();
    verifyBtn.disabled = true;
    try {
      const user = await window.HeaudeAPI.verifyEmail({ email: verifyEmail.value.trim(), code: verifyCode.value.trim() });
      setStatus(`Signed in as ${user.email}.`, 'ok');
      if (nextPath) setTimeout(() => { location.href = nextPath; }, 350);
    } catch (error) {
      setStatus(error.message || 'The verification link or code is invalid or expired.', 'error');
    } finally {
      verifyBtn.disabled = false;
    }
  });

  resendBtn.addEventListener('click', async () => {
    const target = (verifyEmail.value || email.value).trim();
    if (!target) {
      setStatus('Enter your account email first.', 'warn');
      return;
    }
    try {
      await window.HeaudeAPI.resendVerification(target);
      showVerify(target);
      setStatus('If that account is pending, a new code was sent.', 'ok');
    } catch (error) {
      setStatus(error.message || 'Please try again later.', 'error');
    }
  });

  resetBtn.addEventListener('click', async () => {
    if (!email.value.trim()) {
      setStatus('Enter your account email first.', 'warn');
      return;
    }
    setStatus('If that account exists, use the contact form if you need help signing in.', 'ok');
  });

  const token = params.get('token');
  if (location.pathname === '/auth/verify' && token) {
    window.HeaudeAPI.verifyEmail({ token }).then((user) => {
      setStatus(`Signed in as ${user.email}.`, 'ok');
    }).catch((error) => setStatus(error.message || 'The verification link is invalid or expired.', 'error'));
  }
})();
