/* global window */
// NextStep API client (Milestone 1, F1).
// - Base URL only from window.API_BASE (config.js).
// - Bearer JWT from localStorage, one shared refresh on 401, then a single retry.
// - Errors normalised to { kind, status, code, message, fields, retryAfter }.
// - Mock mode: ?mock=1 (remembered in localStorage.nextstep_mock), ?mock=0 turns it off.
//   mocks.js then answers every API_BASE request in the browser (no backend needed).
(function () {
  const params = new URLSearchParams(window.location.search);
  const hashQ = window.location.hash.indexOf('?');
  const hashParams = new URLSearchParams(hashQ >= 0 ? window.location.hash.slice(hashQ + 1) : '');
  const mockParam = params.get('mock') !== null ? params.get('mock') : hashParams.get('mock');
  if (mockParam === '1') localStorage.setItem('nextstep_mock', '1');
  if (mockParam === '0') localStorage.removeItem('nextstep_mock');
  const isMock = localStorage.getItem('nextstep_mock') === '1';

  const MSG = {
    network: 'Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.',
    auth: 'Sesja wygasła. Zaloguj się ponownie.',
    forbidden: 'Brak dostępu do tej sekcji.',
    not_found: 'Nie znaleziono zasobu.',
    rate_limit: 'Zbyt wiele prób. Spróbuj ponownie za chwilę.',
    server: 'Serwer nie odpowiedział poprawnie. Spróbuj ponownie za chwilę.',
    validation: 'Sprawdź poprawność danych.'
  };

  const url = (path) => (/^https?:/.test(path) ? path : `${window.API_BASE}${path}`);
  const getAccess = () => localStorage.getItem('access_token');
  const getRefresh = () => localStorage.getItem('refresh_token');

  function setTokens({ access, refresh }) {
    if (access) localStorage.setItem('access_token', access);
    if (refresh) localStorage.setItem('refresh_token', refresh);
  }

  function clearTokens() {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('nextstep_user');
  }

  function sessionExpired() {
    window.dispatchEvent(new CustomEvent('nextstep:session-expired'));
  }

  // One refresh at a time: parallel 401s wait for the same promise.
  let refreshing = null;
  function refreshAccess() {
    const refresh = getRefresh();
    if (!refresh) return Promise.resolve('expired');
    if (!refreshing) {
      refreshing = fetch(url('/api/users/token/refresh/'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh })
      })
        .then(async (res) => {
          if (!res.ok) return 'expired';
          const data = await res.json();
          setTokens(data);
          const saved = JSON.parse(localStorage.getItem('nextstep_user') || 'null');
          if (saved) localStorage.setItem('nextstep_user', JSON.stringify({ ...saved, access: data.access }));
          return 'ok';
        })
        .catch(() => 'network')
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  // Drop-in replacement for the old fetchWithAuth: returns a Response.
  // A failed refresh fires 'nextstep:session-expired'; a network failure keeps the session.
  async function fetchWithAuth(input, options = {}) {
    const build = () => {
      const token = getAccess();
      const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
      const headers = { ...(options.body !== undefined && !isFormData ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) };
      if (token) headers.Authorization = `Bearer ${token}`;
      return { ...options, headers };
    };
    const first = await fetch(url(input), build());
    if (first.status !== 401 || options.noRefresh) return first;
    const outcome = await refreshAccess();
    if (outcome === 'expired') { sessionExpired(); return first; }
    if (outcome === 'network') return first;
    return fetch(url(input), build());
  }

  function retryAfterOf(res, data) {
    const header = res && res.headers && res.headers.get('Retry-After');
    const n = Number(header || (data && (data.retry_after ?? data.cooldown_seconds)));
    return Number.isFinite(n) && n > 0 ? Math.ceil(n) : null;
  }

  function firstMessage(data) {
    if (!data || typeof data !== 'object') return '';
    if (typeof data.detail === 'string') return data.detail;
    if (typeof data.error === 'string') return data.error;
    const flat = Object.values(data).flat().find((v) => typeof v === 'string');
    return flat || '';
  }

  function normalizeError(res, data) {
    const status = res ? res.status : 0;
    const code = data && typeof data.code === 'string' ? data.code : '';
    let kind;
    if (!res) kind = 'network';
    else if (status === 400) kind = 'validation';
    else if (status === 401) kind = 'auth';
    else if (status === 403) kind = 'forbidden';
    else if (status === 404) kind = 'not_found';
    else if (status === 429) kind = 'rate_limit';
    else if (status >= 500) kind = 'server';
    else kind = 'validation';
    const fields = {};
    if (kind === 'validation' && data && typeof data === 'object') {
      Object.entries(data).forEach(([k, v]) => {
        if (['detail', 'code', 'error'].includes(k)) return;
        const msg = Array.isArray(v) ? v.find((x) => typeof x === 'string') : (typeof v === 'string' ? v : '');
        if (msg) fields[k] = msg;
      });
    }
    // 5xx bodies are not shown: they may be HTML or internal details.
    const message = kind === 'server' || kind === 'network' ? MSG[kind] : (firstMessage(data) || MSG[kind]);
    return { kind, status, code, message, fields, retryAfter: kind === 'rate_limit' ? retryAfterOf(res, data) : null, data: data || null };
  }

  async function readBody(res) {
    if (res.status === 204) return null;
    const text = await res.text();
    if (!text) return null;
    try { return JSON.parse(text); } catch (e) { return null; }
  }

  // High-level call: always resolves, never throws.
  // → { ok, status, data, error }  (error is null when ok)
  async function request(path, { method = 'GET', body, auth = true, headers } = {}) {
    const options = { method, headers: { ...(headers || {}) } };
    if (body !== undefined) {
      options.body = JSON.stringify(body);
      options.headers['Content-Type'] = 'application/json';
    }
    let res;
    try {
      res = auth ? await fetchWithAuth(path, options) : await fetch(url(path), options);
    } catch (e) {
      return { ok: false, status: 0, data: null, error: normalizeError(null, null) };
    }
    const data = await readBody(res);
    if (res.ok) return { ok: true, status: res.status, data, error: null };
    return { ok: false, status: res.status, data, error: normalizeError(res, data) };
  }

  const api = {
    get: (path, opts) => request(path, { ...opts, method: 'GET' }),
    post: (path, body, opts) => request(path, { ...opts, method: 'POST', body }),
    patch: (path, body, opts) => request(path, { ...opts, method: 'PATCH', body }),
    del: (path, opts) => request(path, { ...opts, method: 'DELETE' })
  };

  // Lists come either as an array or as a DRF page {count, results}.
  const listOf = (data) => (Array.isArray(data) ? data : (data && Array.isArray(data.results) ? data.results : []));

  // Free e-mail providers: such an address means candidate or independent recruiter;
  // any other domain is treated as a company domain (company recruiter).
  // Must match backend recruiting/services/email_domains.py — the backend decides, this only drives the UI hint.
  const PUBLIC_EMAIL_DOMAINS = ['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
    'yahoo.com', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com', 'wp.pl', 'o2.pl', 'onet.pl', 'onet.eu',
    'interia.pl', 'interia.eu', 'op.pl', 'gazeta.pl', 'tlen.pl', 'poczta.fm', 'vp.pl', 'ukr.net', 'i.ua', 'meta.ua',
    'gmx.com', 'gmx.net', 'mail.com', 'yandex.com', 'aol.com', 'zoho.com'];

  // '' | 'public' | 'company' (+ domain) for a typed e-mail.
  function emailKind(email) {
    const m = /^[^\s@]+@([^\s@]+\.[^\s@]{2,})$/.exec(String(email || '').trim().toLowerCase());
    if (!m) return { kind: '', domain: '' };
    return { kind: PUBLIC_EMAIL_DOMAINS.includes(m[1]) ? 'public' : 'company', domain: m[1] };
  }

  window.NSApi = { isMock, url, request, fetchWithAuth, setTokens, clearTokens, normalizeError, listOf, MSG, PUBLIC_EMAIL_DOMAINS, emailKind, ...api };
})();
