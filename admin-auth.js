// ============================================================================
// ROU7 PERFUME — Admin Authentication Module (admin-auth.js)
// Enforces Supabase Auth login + server-verified app_metadata.role === 'admin'
// ============================================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.RoohAdminAuth = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SESSION_KEY = 'rooh-admin-session';
  const EXPIRY_SKEW_MS = 60 * 1000;

  /**
   * Verifies admin privilege strictly from server-signed app_metadata.
   * Never trusts user_metadata, which is user-editable on signup/update.
   */
  function isAdminUser(user) {
    if (!user || typeof user !== 'object') return false;
    const appMeta = user.app_metadata;
    if (!appMeta || typeof appMeta !== 'object') return false;
    if (String(appMeta.role || '').toLowerCase() === 'admin') return true;
    if (Array.isArray(appMeta.roles)) {
      return appMeta.roles.some(r => String(r || '').toLowerCase() === 'admin');
    }
    return false;
  }

  /**
   * Staff roles from server-signed app_metadata: admin, packer, support. The legacy role 'admin' counts.
   */
  function staffRoles(user) {
    const appMeta = user && typeof user === 'object' ? user.app_metadata : null;
    if (!appMeta || typeof appMeta !== 'object') return [];
    const list = (Array.isArray(appMeta.roles) ? appMeta.roles : []).concat(appMeta.role || []).map(r => String(r || '').toLowerCase());
    return ['admin', 'packer', 'support'].filter(r => list.includes(r));
  }

  /**
   * Computes session expiration epoch milliseconds from Supabase token payload.
   */
  function parseExpiryMs(session) {
    if (!session || typeof session !== 'object') return 0;
    if (typeof session.expires_at === 'number' && Number.isFinite(session.expires_at)) {
      return session.expires_at > 1e12 ? session.expires_at : session.expires_at * 1000;
    }
    if (typeof session.expires_in === 'number' && typeof session._issued_at_ms === 'number') {
      return session._issued_at_ms + session.expires_in * 1000;
    }
    return 0;
  }

  function createAuthError(code, message) {
    const err = new Error(message || code);
    err.code = code;
    return err;
  }

  function hasSecondFactor(token) {
    try {
      const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(atob(payload)).aal === 'aal2';
    } catch (_) {
      return false;
    }
  }

  function getVerifiedFactors(user) {
    return Array.isArray(user?.factors) ? user.factors.filter(factor => factor.status === 'verified') : [];
  }

  function describeSession(session) {
    const verifiedFactors = getVerifiedFactors(session.user);
    const requiresMfa = Boolean(verifiedFactors.length) && !hasSecondFactor(session.access_token);
    return {
      authenticated: !requiresMfa,
      user: session.user,
      requiresMfa,
      mfaFactors: verifiedFactors.filter(factor => factor.factor_type === 'totp'),
    };
  }

  /**
   * Creates an authenticated session controller backed by Supabase Auth GoTrue HTTP API.
   */
  function createAdminAuth(options = {}) {
    const supabaseUrl = String(
      options.supabaseUrl ||
      (typeof window !== 'undefined' && window.RoohConstants?.SUPABASE_URL) ||
      ''
    ).replace(/\/+$/, '');
    const supabaseAnon = String(
      options.supabaseAnon ||
      (typeof window !== 'undefined' && window.RoohConstants?.SUPABASE_ANON) ||
      ''
    );
    const storage = options.storage !== undefined
      ? options.storage
      : (typeof window !== 'undefined' ? window.sessionStorage : null);
    const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const nowMs = options.nowMs || (() => Date.now());
    const onAuthLost = typeof options.onAuthLost === 'function' ? options.onAuthLost : () => {};
    // /admin lets staff roles in too (staffRoles below); the old admin.html (now redirected to /admin) kept admin only. The DB checks roles again on every request.
    const isAllowedUser = typeof options.isAllowedUser === 'function' ? options.isAllowedUser : isAdminUser;

    let activeSession = null;
    let refreshPromise = null;
    let sessionVersion = 0;
    let enrollmentFactorId = null;

    function assertConfigured() {
      if (!supabaseUrl || !supabaseAnon) {
        throw createAuthError('CONFIG_MISSING', 'Missing Supabase URL or anon key');
      }
      if (!fetchImpl) {
        throw createAuthError('FETCH_UNAVAILABLE', 'Fetch API unavailable');
      }
    }

    function readStoredSession() {
      if (!storage) return null;
      try {
        const raw = storage.getItem(SESSION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || !parsed.access_token) return null;
        return parsed;
      } catch (_) {
        return null;
      }
    }

    function writeStoredSession(session) {
      activeSession = session;
      if (!storage) return;
      try {
        storage.setItem(SESSION_KEY, JSON.stringify(session));
      } catch (_) {}
    }

    function clearSession() {
      sessionVersion += 1;
      activeSession = null;
      refreshPromise = null;
      enrollmentFactorId = null;
      if (!storage) return;
      try {
        storage.removeItem(SESSION_KEY);
      } catch (_) {}
    }

    function assertActiveVersion(version) {
      if (version !== sessionVersion) {
        throw createAuthError('SESSION_CHANGED', 'The admin session has changed');
      }
    }

    async function verifyUserOnServer(accessToken) {
      assertConfigured();
      if (!accessToken) {
        throw createAuthError('AUTH_REQUIRED', 'Missing access token');
      }
      const res = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'apikey': supabaseAnon,
          'Authorization': `Bearer ${accessToken}`,
        },
      });
      if (res.status === 401 || res.status === 403) {
        throw createAuthError('INVALID_TOKEN', 'Session expired or revoked');
      }
      if (!res.ok) {
        throw createAuthError('AUTH_SERVER_ERROR', `Auth verification failed (${res.status})`);
      }
      const user = await res.json();
      if (!user || !user.id) {
        throw createAuthError('INVALID_USER', 'Invalid auth user response');
      }
      return user;
    }

    async function revokeTokenBestEffort(accessToken) {
      if (!accessToken || !fetchImpl || !supabaseUrl || !supabaseAnon) return;
      try {
        await fetchImpl(`${supabaseUrl}/auth/v1/logout?scope=local`, {
          method: 'POST',
          keepalive: true,
          headers: {
            'apikey': supabaseAnon,
            'Authorization': `Bearer ${accessToken}`,
          },
        });
      } catch (_) {}
    }

    async function refreshSession(refreshToken, version) {
      if (refreshPromise) return refreshPromise;
      const pending = (async () => {
        assertConfigured();
        if (!refreshToken) {
          throw createAuthError('AUTH_REQUIRED', 'Missing refresh token');
        }
        const res = await fetchImpl(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
          method: 'POST',
          headers: {
            'apikey': supabaseAnon,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
        assertActiveVersion(version);
        if (!res.ok) {
          throw createAuthError('SESSION_EXPIRED', 'Failed to refresh session');
        }
        const payload = await res.json();
        assertActiveVersion(version);
        if (!payload?.access_token) {
          throw createAuthError('SESSION_EXPIRED', 'Invalid refresh response');
        }
        const verifiedUser = await verifyUserOnServer(payload.access_token);
        assertActiveVersion(version);
        if (!isAllowedUser(verifiedUser)) {
          await revokeTokenBestEffort(payload.access_token);
          throw createAuthError('NOT_ADMIN', 'Admin privilege revoked');
        }
        const stored = {
          access_token: payload.access_token,
          refresh_token: payload.refresh_token || refreshToken,
          expires_at: payload.expires_at || Math.floor(nowMs() / 1000) + Number(payload.expires_in || 3600),
          user: verifiedUser,
        };
        writeStoredSession(stored);
        return stored;
      })().finally(() => {
        if (refreshPromise === pending) refreshPromise = null;
      });
      refreshPromise = pending;
      return pending;
    }

    async function signInWithPassword(email, password) {
      assertConfigured();
      const cleanEmail = String(email || '').trim();
      const rawPassword = String(password || '');
      if (!cleanEmail || !rawPassword) {
        throw createAuthError('MISSING_CREDENTIALS', 'Email and password are required');
      }
      clearSession();
      const version = sessionVersion;

      const res = await fetchImpl(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          'apikey': supabaseAnon,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: cleanEmail, password: rawPassword }),
      });
      assertActiveVersion(version);

      if (!res.ok) {
        let detail = '';
        try {
          const errJson = await res.json();
          detail = errJson?.error_description || errJson?.msg || errJson?.message || '';
        } catch (_) {}
        if (res.status === 400 || res.status === 401) {
          throw createAuthError('INVALID_CREDENTIALS', detail || 'Invalid email or password');
        }
        if (res.status === 429) {
          throw createAuthError('RATE_LIMITED', 'Too many login attempts. Try again later.');
        }
        throw createAuthError('AUTH_FAILED', detail || `Login failed (${res.status})`);
      }

      const payload = await res.json();
      assertActiveVersion(version);
      if (!payload?.access_token) {
        throw createAuthError('AUTH_FAILED', 'No access token returned');
      }

      const verifiedUser = await verifyUserOnServer(payload.access_token);
      assertActiveVersion(version);
      if (!isAllowedUser(verifiedUser)) {
        await revokeTokenBestEffort(payload.access_token);
        throw createAuthError('NOT_ADMIN', 'This account does not have administrator permissions');
      }

      const stored = {
        access_token: payload.access_token,
        refresh_token: payload.refresh_token || '',
        expires_at: payload.expires_at || Math.floor(nowMs() / 1000) + Number(payload.expires_in || 3600),
        user: verifiedUser,
      };
      writeStoredSession(stored);
      return describeSession(stored);
    }

    async function restoreAndVerifySession() {
      const version = sessionVersion;
      const candidate = activeSession || readStoredSession();
      if (!candidate || !candidate.access_token) {
        clearSession();
        return { authenticated: false, reason: 'missing' };
      }

      try {
        const expMs = parseExpiryMs(candidate);
        if (expMs > 0 && nowMs() >= expMs - EXPIRY_SKEW_MS) {
          if (!candidate.refresh_token) {
            clearSession();
            return { authenticated: false, reason: 'expired' };
          }
          const refreshed = await refreshSession(candidate.refresh_token, version);
          assertActiveVersion(version);
          return describeSession(refreshed);
        }

        const verifiedUser = await verifyUserOnServer(candidate.access_token);
        assertActiveVersion(version);
        if (!isAllowedUser(verifiedUser)) {
          await revokeTokenBestEffort(candidate.access_token);
          assertActiveVersion(version);
          clearSession();
          return { authenticated: false, reason: 'forbidden' };
        }

        const verifiedSession = {
          access_token: candidate.access_token,
          refresh_token: candidate.refresh_token || '',
          expires_at: candidate.expires_at || 0,
          user: verifiedUser,
        };
        writeStoredSession(verifiedSession);
        return describeSession(verifiedSession);
      } catch (err) {
        if (version !== sessionVersion) return { authenticated: false, reason: 'superseded' };
        clearSession();
        if (err && err.code === 'NOT_ADMIN') {
          return { authenticated: false, reason: 'forbidden' };
        }
        if (err && (err.code === 'INVALID_TOKEN' || err.code === 'SESSION_EXPIRED')) {
          return { authenticated: false, reason: 'expired' };
        }
        return { authenticated: false, reason: 'network' };
      }
    }

    async function getValidAccessToken() {
      const version = sessionVersion;
      let current = activeSession || readStoredSession();
      if (!current || !current.access_token) {
        clearSession();
        onAuthLost('missing');
        throw createAuthError('AUTH_REQUIRED', 'Admin sign-in required');
      }

      const expMs = parseExpiryMs(current);
      if (expMs > 0 && nowMs() >= expMs - EXPIRY_SKEW_MS) {
        if (!current.refresh_token) {
          clearSession();
          onAuthLost('expired');
          throw createAuthError('SESSION_EXPIRED', 'Admin session expired');
        }
        try {
          current = await refreshSession(current.refresh_token, version);
          assertActiveVersion(version);
        } catch (err) {
          assertActiveVersion(version);
          clearSession();
          onAuthLost(err?.code === 'NOT_ADMIN' ? 'forbidden' : 'expired');
          throw err;
        }
      }

      if (!isAllowedUser(current.user)) {
        clearSession();
        onAuthLost('forbidden');
        throw createAuthError('NOT_ADMIN', 'Admin role required');
      }
      if (describeSession(current).requiresMfa) {
        throw createAuthError('MFA_REQUIRED', 'Authenticator verification is required');
      }

      activeSession = current;
      return current.access_token;
    }

    async function factorRequest(path, body, token, version) {
      const response = await fetchImpl(`${supabaseUrl}/auth/v1/factors${path}`, {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'apikey': supabaseAnon,
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      assertActiveVersion(version);
      if (response.status === 429) throw createAuthError('RATE_LIMITED', 'Too many verification attempts');
      if (!response.ok) throw createAuthError('MFA_REQUEST_FAILED', 'Authenticator verification failed');
      const payload = await response.json();
      assertActiveVersion(version);
      return payload;
    }

    async function enrollTotp() {
      const version = sessionVersion;
      const token = await getValidAccessToken();
      assertActiveVersion(version);
      // A setup left half done blocks a new one (Supabase: mfa_factor_name_conflict), so it is removed first.
      const user = (activeSession || readStoredSession())?.user;
      for (const old of (Array.isArray(user?.factors) ? user.factors : []).filter(f => f.factor_type === 'totp' && f.status !== 'verified')) {
        const res = await fetchImpl(`${supabaseUrl}/auth/v1/factors/${encodeURIComponent(old.id)}`, {
          method: 'DELETE', cache: 'no-store', headers: { 'apikey': supabaseAnon, 'Authorization': `Bearer ${token}` },
        });
        assertActiveVersion(version);
        if (!res.ok && res.status !== 404) throw createAuthError('MFA_REQUEST_FAILED', 'Could not reset the authenticator setup');
      }
      const factor = await factorRequest('', { factor_type: 'totp', issuer: 'Rou7 Perfume' }, token, version);
      if (!factor?.id || !factor.totp?.secret || !factor.totp?.qr_code) {
        throw createAuthError('MFA_REQUEST_FAILED', 'Incomplete authenticator setup response');
      }
      enrollmentFactorId = factor.id;
      return { id: factor.id, secret: factor.totp.secret, qrCode: factor.totp.qr_code };
    }

    async function verifyTotp(factorId, code) {
      if (!/^\d{6}$/.test(code)) throw createAuthError('INVALID_MFA_CODE', 'Enter a six digit code');
      const version = sessionVersion;
      const current = activeSession;
      const availableFactors = getVerifiedFactors(current?.user);
      const knownFactor = availableFactors.some(factor => factor.id === factorId && factor.factor_type === 'totp');
      if (!current?.access_token || !factorId || (!knownFactor && factorId !== enrollmentFactorId)) {
        throw createAuthError('MFA_REQUEST_FAILED', 'Authenticator setup is no longer active');
      }
      const factorPath = '/' + encodeURIComponent(factorId);
      const challenge = await factorRequest(factorPath + '/challenge', {}, current.access_token, version);
      if (!challenge?.id) throw createAuthError('MFA_REQUEST_FAILED', 'Missing authenticator challenge');
      const payload = await factorRequest(factorPath + '/verify', {
        challenge_id: challenge.id,
        code,
      }, current.access_token, version);
      if (!hasSecondFactor(payload?.access_token) || !payload.refresh_token) {
        throw createAuthError('MFA_REQUEST_FAILED', 'Verification did not return a verified session');
      }
      const user = await verifyUserOnServer(payload.access_token);
      assertActiveVersion(version);
      if (!isAllowedUser(user)) throw createAuthError('NOT_ADMIN', 'Admin role required');
      const session = {
        access_token: payload.access_token,
        refresh_token: payload.refresh_token,
        expires_at: payload.expires_at || Math.floor(nowMs() / 1000) + Number(payload.expires_in || 3600),
        user,
      };
      enrollmentFactorId = null;
      writeStoredSession(session);
      return describeSession(session);
    }

    async function getAuthHeaders(extraHeaders = {}) {
      const version = sessionVersion;
      const token = await getValidAccessToken();
      assertActiveVersion(version);
      return {
        ...extraHeaders,
        'apikey': supabaseAnon,
        'Authorization': `Bearer ${token}`,
      };
    }

    async function signOut() {
      const current = activeSession || readStoredSession();
      clearSession();
      if (current?.access_token) {
        await revokeTokenBestEffort(current.access_token);
      }
    }

    function handleAuthHttpStatus(status, authorization) {
      if (status === 401 || status === 403) {
        const current = activeSession || readStoredSession();
        if (!authorization || authorization === `Bearer ${current?.access_token}`) {
          clearSession();
          onAuthLost(status === 403 ? 'forbidden' : 'expired');
        }
        return true;
      }
      return false;
    }

    function getCurrentSession() {
      return activeSession || readStoredSession();
    }

    return {
      SESSION_KEY,
      isAdminUser,
      signInWithPassword,
      restoreAndVerifySession,
      getValidAccessToken,
      getAuthHeaders,
      enrollTotp,
      verifyTotp,
      signOut,
      handleAuthHttpStatus,
      getCurrentSession,
    };
  }

  return {
    SESSION_KEY,
    isAdminUser,
    staffRoles,
    parseExpiryMs,
    createAdminAuth,
  };
});
