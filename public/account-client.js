(() => {
  const state = { status: 'booting', auth: 'initializing', user: null, error: null };
  const emit = () => {
    window.HeaudeAccount = state;
    document.dispatchEvent(new CustomEvent('auditdefend:account-status', { detail: { ...state } }));
  };
  async function api(path, options = {}) {
    const response = await fetch(path, { credentials: 'include', headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || 'Request failed.');
      error.pending = Boolean(data.pending);
      error.email = data.email || '';
      throw error;
    }
    return data;
  }
  function cleanId(v, l = 'id') {
    if (!v || typeof v !== 'string' || !/^[a-zA-Z0-9._-]{1,120}$/.test(v)) throw new Error(l + ' is invalid.');
    return v;
  }
  async function storeGet(collection, id) {
    return api(`/api/store/${collection}/${encodeURIComponent(id)}`);
  }
  async function storePut(collection, id, payload) {
    return api(`/api/store/${collection}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) });
  }
  async function storeList(collection) {
    const data = await api(`/api/store/${collection}`);
    return data.items || [];
  }
  async function boot() {
    emit();
    try {
      const data = await api('/api/auth/me');
      state.status = 'sdk-initialized';
      state.auth = 'available';
      state.user = data.user;
      state.error = null;
      emit();
    } catch (error) {
      state.status = 'initialization-error';
      state.auth = 'unavailable';
      state.error = error instanceof Error ? error.message : String(error);
      emit();
    }
  }
  const user = () => {
    if (!state.user) throw new Error('Authentication required.');
    return state.user;
  };
  const apiSurface = {
    async signUp(email, password) {
      const data = await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email, password }) });
      state.user = data.pending ? null : data.user;
      emit();
      return data.pending ? data : data.user;
    },
    async verifyEmail(payload) {
      const data = await api('/api/auth/verify', { method: 'POST', body: JSON.stringify(payload) });
      state.user = data.user;
      emit();
      return data.user;
    },
    async resendVerification(email) {
      return api('/api/auth/resend', { method: 'POST', body: JSON.stringify({ email }) });
    },
    async signIn(email, password) {
      const data = await api('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email, password }) });
      state.user = data.user;
      emit();
      return data.user;
    },
    async sendPasswordReset() { return api('/api/auth/reset', { method: 'POST', body: JSON.stringify({}) }); },
    async refreshUser() {
      const data = await api('/api/auth/me');
      state.user = data.user;
      emit();
      return data.user;
    },
    async signOut() {
      await api('/api/auth/signout', { method: 'POST', body: JSON.stringify({}) });
      state.user = null;
      emit();
    },
    async idToken() { return ''; },
    async saveSyntheticDemoCase(caseId, payload = {}) { const u = user(); cleanId(caseId, 'caseId'); return storePut('demoCases', caseId, { ...payload, ownerUid: u.uid, synthetic: true }); },
    async loadSyntheticDemoCase(caseId) { user(); cleanId(caseId, 'caseId'); return storeGet('demoCases', caseId); },
    async saveRedactedCase(caseId, payload = {}) { const u = user(); cleanId(caseId, 'caseId'); if (!Array.isArray(payload.claims)) throw new Error('Redacted case requires a claims array.'); if (payload.claims.length > 100) throw new Error('Free-pilot redacted case is limited to 100 claim lines.'); return storePut('redactedCases', caseId, { ...payload, ownerUid: u.uid, caseType: 'redacted-real-case-demo', redacted: true, containsPhi: false }); },
    async loadRedactedCase(caseId) { user(); cleanId(caseId, 'caseId'); return storeGet('redactedCases', caseId); },
    async deleteRedactedCase(caseId) { user(); cleanId(caseId, 'caseId'); await api(`/api/store/redactedCases/${encodeURIComponent(caseId)}`, { method: 'DELETE' }); return { caseId }; },
    async saveAttorneyProfile(payload = {}) { const u = user(); return storePut('attorneyProfiles', u.uid, { ...payload, ownerUid: u.uid, email: u.email || payload.email || null, redacted: true, containsPhi: false }); },
    async loadAttorneyProfile() { const u = user(); return storeGet('attorneyProfiles', u.uid); },
    async saveAttorneyFirm(firmId, payload = {}) { const u = user(); cleanId(firmId, 'firmId'); return storePut('attorneyFirms', firmId, { ...payload, ownerUid: u.uid, memberUids: Array.from(new Set([...(payload.memberUids || []), u.uid])), redacted: true, containsPhi: false }); },
    async loadAttorneyFirm(firmId) { user(); cleanId(firmId, 'firmId'); return storeGet('attorneyFirms', firmId); },
    async saveAttorneyClient(firmId, clientId, payload = {}) { const u = user(); cleanId(firmId, 'firmId'); cleanId(clientId, 'clientId'); return storePut('attorneyClients', `${firmId}_${clientId}`, { ...payload, firmId, clientId, createdByUid: payload.createdByUid || u.uid, redacted: true, containsPhi: false }); },
    async saveAttorneyCase(caseId, payload = {}) { const u = user(); cleanId(caseId, 'caseId'); return storePut('attorneyCases', caseId, { ...payload, createdByUid: u.uid, attorneyUids: Array.from(new Set([...(payload.attorneyUids || []), u.uid])), redacted: true, containsPhi: false }); },
    async loadAttorneyCase(caseId) { user(); cleanId(caseId, 'caseId'); return storeGet('attorneyCases', caseId); },
    async listAttorneyCases() { user(); return storeList('attorneyCases'); },
    async saveCounselNote(caseId, noteId, payload = {}) { const u = user(); cleanId(caseId, 'caseId'); cleanId(noteId, 'noteId'); return storePut('counselNotes', `${caseId}_${noteId}`, { ...payload, caseId, authorUid: u.uid, counselOnly: true, redacted: true, containsPhi: false }); },
    async listCounselNotes(caseId) { user(); cleanId(caseId, 'caseId'); return (await storeList('counselNotes')).filter((row) => row.caseId === caseId); },
    async createAttorneyInvite(inviteId, payload = {}) { const u = user(); cleanId(inviteId, 'inviteId'); cleanId(payload.caseId, 'caseId'); return storePut('attorneyInvites', inviteId, { ...payload, creatorUid: u.uid, inviteeEmail: String(payload.email || payload.inviteeEmail || '').trim().toLowerCase(), status: 'Pending', redacted: true, containsPhi: false }); },
    async listAttorneyInvites() { user(); return storeList('attorneyInvites'); },
    async cancelAttorneyInvite(inviteId) { user(); cleanId(inviteId, 'inviteId'); return storePut('attorneyInvites', inviteId, { status: 'Cancelled' }); },
    async saveProviderProfile(payload = {}) { const u = user(); return storePut('providerProfiles', u.uid, { ...payload, ownerUid: u.uid, email: u.email || payload.email || null, redacted: true, containsPhi: false }); },
    async loadProviderProfile() { const u = user(); return storeGet('providerProfiles', u.uid); },
    async saveProviderOrganization(orgId, payload = {}) { const u = user(); cleanId(orgId, 'organizationId'); return storePut('providerOrganizations', orgId, { ...payload, ownerUid: u.uid, memberUids: Array.from(new Set([...(payload.memberUids || []), u.uid])), redacted: true, containsPhi: false }); },
    async loadProviderOrganization(orgId) { user(); cleanId(orgId, 'organizationId'); return storeGet('providerOrganizations', orgId); },
    async saveProviderCase(caseId, payload = {}) { const u = user(); cleanId(caseId, 'caseId'); return storePut('providerCases', caseId, { ...payload, createdByUid: u.uid, providerUids: Array.from(new Set([...(payload.providerUids || []), u.uid])), redacted: true, containsPhi: false }); },
    async loadProviderCase(caseId) { user(); cleanId(caseId, 'caseId'); return storeGet('providerCases', caseId); },
    async listProviderCases() { user(); return storeList('providerCases'); },
    async createProviderInvite(inviteId, payload = {}) { const u = user(); cleanId(inviteId, 'inviteId'); cleanId(payload.caseId, 'caseId'); return storePut('providerInvites', inviteId, { ...payload, creatorUid: u.uid, inviteeEmail: String(payload.email || payload.inviteeEmail || '').trim().toLowerCase(), status: 'Invitation sent', redacted: true, containsPhi: false }); },
    async listProviderInvites() { user(); return storeList('providerInvites'); },
    async listIncomingProviderInvites() { const u = user(); return (await storeList('providerInvites')).filter((row) => row.inviteeEmail === String(u.email || '').toLowerCase()); },
    async submitAttorneyIntake(caseId, payload = {}) { const u = user(); cleanId(caseId, 'caseId'); const responseId = `${caseId}_${u.uid}`; await storePut('attorneyIntakeResponses', responseId, { ...payload, caseId, submittedByUid: u.uid, providerEmail: u.email || null, status: 'Provider intake submitted', redacted: true, containsPhi: false }); return { responseId, caseId }; },
    async listAttorneyIntakeResponses(caseId) { user(); cleanId(caseId, 'caseId'); return (await storeList('attorneyIntakeResponses')).filter((row) => row.caseId === caseId); },
    async advanceProviderEngagement(inviteId, status) { user(); cleanId(inviteId, 'inviteId'); return storePut('providerInvites', inviteId, { status, attorneyUid: user().uid }); },
    async grantProviderCaseAccess(caseId, inviteId, attorneyUid) { const u = user(); cleanId(caseId, 'caseId'); cleanId(inviteId, 'inviteId'); cleanId(attorneyUid, 'attorneyUid'); const current = await storeGet('providerCases', caseId); await storePut('providerCases', caseId, { ...current, attorneyUids: Array.from(new Set([...(current.attorneyUids || []), attorneyUid])) }); await storePut('providerInvites', inviteId, { status: 'Provider grants access', attorneyUid, accessGrantedAt: new Date().toISOString(), creatorUid: u.uid }); return { caseId, inviteId, attorneyUid }; },
    async cancelProviderInvite(inviteId) { user(); cleanId(inviteId, 'inviteId'); return storePut('providerInvites', inviteId, { status: 'Cancelled' }); },
    async submitAttorneyDirectoryClaim(profileId, payload = {}) { const u = user(); cleanId(profileId, 'profileId'); return storePut('attorneyDirectoryClaims', `${profileId}_${u.uid}`, { ...payload, profileId, claimantUid: u.uid, accountEmail: u.email || null, status: 'Pending', redacted: true, containsPhi: false }); },
    async loadAttorneyDirectoryClaim(profileId) { const u = user(); cleanId(profileId, 'profileId'); return storeGet('attorneyDirectoryClaims', `${profileId}_${u.uid}`); },
    getState() { return { ...state }; },
  };
  window.HeaudeAPI = Object.freeze(apiSurface);
  boot();
})();
