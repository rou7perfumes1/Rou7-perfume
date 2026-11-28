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

    let activeSession = null;
    let refreshPromise = null;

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
      activeSession = null;
      if (!storage) return;
      try {
        storage.removeItem(SESSION_KEY);
      } catch (_) {}
    }

    async function verifyUserOnServer(accessToken) {
      assertConfigured();
      if (!accessToken) {
        throw createAuthError('AUTH_REQUIRED', 'Missing access token');
      }
      const res = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
        method: 'GET',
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
        await fetchImpl(`${supabaseUrl}/auth/v1/logout`, {
          method: 'POST',
          headers: {
            'apikey': supabaseAnon,
            'Authorization': `Bearer ${accessToken}`,
          },
        });
      } catch (_) {}
    }

    async function refreshSession(refreshToken) {
      if (refreshPromise) return refreshPromise;
      refreshPromise = (async () => {
        assertConfigured();
        if (!refreshToken) {
          clearSession();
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
        if (!res.ok) {
          clearSession();
          throw createAuthError('SESSION_EXPIRED', 'Failed to refresh session');
        }
        const payload = await res.json();
        if (!payload?.access_token) {
          clearSession();
          throw createAuthError('SESSION_EXPIRED', 'Invalid refresh response');
        }
        const verifiedUser = await verifyUserOnServer(payload.access_token);
        if (!isAdminUser(verifiedUser)) {
          await revokeTokenBestEffort(payload.access_token);
          clearSession();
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
        refreshPromise = null;
      });
      return refreshPromise;
    }

    async function signInWithPassword(email, password) {
      assertConfigured();
      const cleanEmail = String(email || '').trim();
      const rawPassword = String(password || '');
      if (!cleanEmail || !rawPassword) {
        throw createAuthError('MISSING_CREDENTIALS', 'Email and password are required');
      }

      const res = await fetchImpl(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          'apikey': supabaseAnon,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: cleanEmail, password: rawPassword }),
      });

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
      if (!payload?.access_token) {
        throw createAuthError('AUTH_FAILED', 'No access token returned');
      }

      const verifiedUser = await verifyUserOnServer(payload.access_token);
      if (!isAdminUser(verifiedUser)) {
        await revokeTokenBestEffort(payload.access_token);
        clearSession();
        throw createAuthError('NOT_ADMIN', 'This account does not have administrator permissions');
      }

      const stored = {
        access_token: payload.access_token,
        refresh_token: payload.refresh_token || '',
        expires_at: payload.expires_at || Math.floor(nowMs() / 1000) + Number(payload.expires_in || 3600),
        user: verifiedUser,
      };
      writeStoredSession(stored);
      return { user: verifiedUser, session: stored };
    }

    async function restoreAndVerifySession() {
      const candidate = activeSession || readStoredSession();
      if (!candidate || !candidate.access_token) {
        clearSession();
        return { authenticated: false, reason: 'missing' };
      }

      try {
        let sessionToVerify = candidate;
        const expMs = parseExpiryMs(candidate);
        if (expMs > 0 && nowMs() >= expMs - EXPIRY_SKEW_MS) {
          if (!candidate.refresh_token) {
            clearSession();
            return { authenticated: false, reason: 'expired' };
          }
          sessionToVerify = await refreshSession(candidate.refresh_token);
        }

        const verifiedUser = await verifyUserOnServer(sessionToVerify.access_token);
        if (!isAdminUser(verifiedUser)) {
          await revokeTokenBestEffort(sessionToVerify.access_token);
          clearSession();
          return { authenticated: false, reason: 'forbidden' };
        }

        const verifiedSession = {
          access_token: sessionToVerify.access_token,
          refresh_token: sessionToVerify.refresh_token || '',
          expires_at: sessionToVerify.expires_at || 0,
          user: verifiedUser,
        };
        writeStoredSession(verifiedSession);
        return { authenticated: true, user: verifiedUser, session: verifiedSession };
      } catch (err) {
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
          current = await refreshSession(current.refresh_token);
        } catch (err) {
          clearSession();
          onAuthLost(err?.code || 'expired');
          throw err;
        }
      }

      if (!isAdminUser(current.user)) {
        clearSession();
        onAuthLost('forbidden');
        throw createAuthError('NOT_ADMIN', 'Admin role required');
      }

      activeSession = current;
      return current.access_token;
    }

    async function getAuthHeaders(extraHeaders = {}) {
      const token = await getValidAccessToken();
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

    function handleAuthHttpStatus(status) {
      if (status === 401 || status === 403) {
        clearSession();
        onAuthLost(status === 403 ? 'forbidden' : 'expired');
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
      signOut,
      handleAuthHttpStatus,
      getCurrentSession,
    };
  }

  return {
    SESSION_KEY,
    isAdminUser,
    parseExpiryMs,
    createAdminAuth,
  };
});
