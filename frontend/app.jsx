/* global React, ReactDOM, Icon, LoginPage, OnboardingPage, HomePage, SearchPage, ProfilePage, SavedPage, SettingsPage, InvitationsPage, CompanyProfilePage, CompanyJobsPage, CandidatesPage, CandidatesCatalogPage, RecommendationsFeed, Sidebar, EmployerSidebar, VerifyEmailStep, Stage2Stub, MyJobsPage, RecruiterCompanyJobsPage, TalentSearchPage, JobCandidatesPage, RecruiterOffersPage, CandidateOffersPage, ChatPage, JobPage, Toast, ErrorState, ErrorBoundary, Loader, JOBS, STATUS, useJobStatuses, relTime, profileCompleteness */
const { useState, useEffect, useMemo, useCallback, useRef } = React;

const SESSION_EXPIRED = 'Sesja wygasła. Zaloguj się ponownie.';

// ---- Hash routing (F1): '#/my-jobs/12/edit' <-> page state 'my-jobs/12/edit'. ----
const AUTH_ROUTES = ['login', 'register', 'reset-password', 'verify-email'];
const readHashRoute = () => decodeURIComponent(window.location.hash.replace(/^#\/?/, '')).split('?')[0].replace(/\/+$/, '');
const routeBase = (route) => String(route || '').split('/')[0];
// 'recruiter' is the new contract; 'employer' is the legacy employer account (back-compat).
const isRecruiterType = (u) => !!u && ['recruiter', 'employer'].includes(u.account_type);
const CANDIDATE_ROUTES = ['home', 'search', 'saved', 'invitations', 'my-jobs', 'chat', 'profile', 'settings'];
const RECRUITER_ROUTES = ['candidates', 'company-jobs', 'jobs', 'company', 'my-jobs', 'talent-search', 'offers', 'chat', 'profile', 'settings'];
const defaultRouteFor = (u) => {
  if (!u) return 'search';
  if (u.account_type === 'employer') return 'jobs';
  if (u.account_type === 'recruiter') return 'candidates';
  return 'search';
};
// Company recruiters must confirm the e-mail code (F3) before they see the cabinet.
const needsEmailCode = (u) => !!u && u.account_type === 'recruiter' && !!u.recruiter && u.recruiter.kind === 'company' && u.recruiter.email_verified === false;
// Deep link opened while logged out: remembered here and used after login.
let deepLinkRoute = (() => { const r = readHashRoute(); return r && !AUTH_ROUTES.includes(routeBase(r)) ? r : ''; })();
// Write the route into the address bar; replace instead of push when coming from an auth screen or nothing.
function writeHashRoute(route, { replace = false } = {}) {
  const target = `#/${route}`;
  if (window.location.hash === target) return;
  const fromAuth = !readHashRoute() || AUTH_ROUTES.includes(routeBase(readHashRoute()));
  const url = `${window.location.pathname}${window.location.search}${target}`;
  if (replace || fromAuth) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
}
const SHOW_DEV_TOOLS = new URLSearchParams(window.location.search).has('dev');
const PAGE_TITLES = {
  home: 'Home', search: 'Oferty', saved: 'Aplikacje', invitations: 'Zaproszenia', profile: 'Profil',
  settings: 'Ustawienia', jobs: 'Oferty firmy', company: 'Profil firmy',
  candidates: 'Kandydaci', 'company-jobs': 'Oferty firmy', 'my-jobs': 'Własne oferty',
  'talent-search': 'Kandydaci', offers: 'Oferty wysłane', chat: 'Czat'
};

const WORK_MODE_LABEL = { remote: 'Zdalnie', hybrid: 'Hybrydowo', office: 'Biuro' };
const LEVEL_LABEL_APP = { junior: 'Junior', middle: 'Mid', senior: 'Senior', lead: 'Lead' };

function DevJump({ onLogin, onJump }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return <button className="dev-jump-trigger" title="Dev shortcuts" aria-label="Dev shortcuts" onClick={() => setOpen(true)}><Icon.Bolt /></button>;
  }
  return (
    <div className="dev-jump-panel">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="eyebrow">Dev preview</span>
        <button onClick={() => setOpen(false)} aria-label="Zamknij" style={{ padding: 4 }}><Icon.X width={14} height={14} /></button>
      </div>
      <button onClick={onLogin}>Onboarding</button>
      <div className="dev-jump-grid">
        <button onClick={() => onJump('home')}>Home</button>
        <button onClick={() => onJump('search')}>Oferty</button>
        <button onClick={() => onJump('saved')}>Aplikacje</button>
        <button onClick={() => onJump('profile')}>Profil</button>
        <button onClick={() => onJump('settings')}>Ustawienia</button>
      </div>
    </div>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState({
    role: '',
    skills: [],
    experience: 'middle',
    formats: ['remote'],
    salary: 200,
    onboardingDone: false
  });
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const [authAttempt, setAuthAttempt] = useState(0);
  const [authRoute, setAuthRoute] = useState(() => {
    const base = routeBase(readHashRoute());
    return ['register', 'reset-password'].includes(base) ? base : 'login';
  });
  const [page, setPage] = useState('search');
  const [feedOpen, setFeedOpen] = useState(false);
  const [toast, setToast] = useState({ msg: '', actionLabel: '', action: null });
  const [searchMeta, setSearchMeta] = useState({ count: 0, next: null, previous: null });
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [employerProfile, setEmployerProfile] = useState(null);
  const [employerLoading, setEmployerLoading] = useState(false);
  const [candidateJob, setCandidateJob] = useState(null);
  const [companyMeta, setCompanyMeta] = useState({ hasVacancies: true, pendingClaims: 0 });
  const [offerDraftCtx, setOfferDraftCtx] = useState(null);
  const [activeConvId, setActiveConvId] = useState(null);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [applyingJobId, setApplyingJobId] = useState(null);
  const [jobCtx, setJobCtx] = useState(null);
  const [pendingInvitations, setPendingInvitations] = useState(0);

  const [jobs, setJobs] = useState([]);
  const [isLoadingJobs, setIsLoadingJobs] = useState(false);
  const [jobsError, setJobsError] = useState(false);
  const [jobsAttempt, setJobsAttempt] = useState(0);

  const [savedVacancies, setSavedVacancies] = useState([]);
  const [statuses, setJobStatus] = useJobStatuses();

  const [theme, setTheme] = useState(() => {
    return user?.theme || localStorage.getItem('theme') || 'light';
  });

  // Keeps the local snapshot from drifting after the initial login/reload hydration;
  // /me/ stays the single source of truth whenever the page is reloaded.
  const handleUserPatch = (patch) => {
    setUser(prev => ({ ...prev, ...patch }));
    const saved = JSON.parse(localStorage.getItem('nextstep_user') || 'null');
    if (saved) localStorage.setItem('nextstep_user', JSON.stringify({ ...saved, ...patch }));
  };

  // Deep link from the address bar wins; otherwise each role starts on its own default screen.
  const initialRouteFor = (u) => {
    const fromHash = readHashRoute();
    if (fromHash && !AUTH_ROUTES.includes(routeBase(fromHash))) return fromHash;
    if (deepLinkRoute) { const r = deepLinkRoute; deepLinkRoute = ''; return r; }
    return defaultRouteFor(u);
  };

  const showToast = useCallback((msg, actionLabel, action) => {
    setToast({ msg, actionLabel: actionLabel || '', action: action || null });
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('access_token');
    const refresh = localStorage.getItem('refresh_token');

    if (!token && !refresh) {
      setAuthLoading(false);
      return;
    }

    const clearSession = (notice) => {
      localStorage.removeItem('access_token');
      localStorage.removeItem('refresh_token');
      localStorage.removeItem('nextstep_user');
      if (notice) setAuthNotice(notice);
    };
    // /me/ returns the same fresh snapshot as login (theme, search_preference, saved_vacancies,
    // profile fields). We rehydrate from it on every reload instead of trusting the
    // localStorage copy, which only ever reflects whatever was true at the last login and
    // goes stale the moment the user changes theme or search without logging in again.
    const loadMe = (accessToken) => fetch(`${window.API_BASE}/api/users/me/`, {
      headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
    });

    (async () => {
      setAuthLoading(true);
      setAuthError(false);
      try {
        let res = await loadMe(token);
        if (res.status === 401 && refresh) {
          const refreshRes = await fetch(`${window.API_BASE}/api/users/token/refresh/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh })
          });
          if (!refreshRes.ok) { clearSession(SESSION_EXPIRED); return; }
          const refreshData = await refreshRes.json();
          localStorage.setItem('access_token', refreshData.access);
          res = await loadMe(refreshData.access);
        }
        if (res.status === 401) { clearSession(SESSION_EXPIRED); return; }
        if (!res.ok) { setAuthError(true); return; }

        const meData = await res.json();
        localStorage.setItem('nextstep_user', JSON.stringify(meData));

        setUser(meData);
        setPage(initialRouteFor(meData));
        setProfile(prev => ({ ...prev, ...meData }));
        if (meData.saved_vacancies) setSavedVacancies(meData.saved_vacancies);
        if (meData.theme) setTheme(meData.theme);
        if (meData.search_preference) {
          const pref = meData.search_preference;
          setSearchQuery(pref.query || '');
          setProfile(prev => ({ ...prev, searchPreference: pref }));
        }
        setNeedsOnboarding(!isRecruiterType(meData) && !meData.onboarding_done);
      } catch (err) {
        setAuthError(true);
      } finally {
        setAuthLoading(false);
      }
    })();
  }, [authAttempt]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);

    if (user && !user.isDevMock) {
      const token = localStorage.getItem('access_token') || user.access;
      fetch(`${window.API_BASE}/api/users/settings/`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ theme: theme })
      }).catch(() => {});
      // Keep the local snapshot in sync too: /me/ is the source of truth on reload, but
      // nothing else should be left holding a theme that no longer matches the backend.
      handleUserPatch({ theme });
    }
  }, [theme, user?.id]);

  const [searchStatus, setSearchStatus] = useState('idle'); // 'idle' | 'pending' | 'completed' | 'failed'
  const [searchNotice, setSearchNotice] = useState(''); // 'network' | 'timeout' | 'error' | 'cancelled'
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchMoreBusy, setSearchMoreBusy] = useState(false);
  const [pollAttempts, setPollAttempts] = useState(0);
  const searchRun = useRef(0);
  const lastSearch = useRef({ workMode: '', mode: 'classic' });

  const POLL_INTERVAL_MS = 3000;
  const MAX_POLLS = 20;
  const SEARCH_PAGE_SIZE = 50;

  const [lastSearchMode, setLastSearchMode] = useState('classic');

  const applySearchData = (data, page) => {
    const mapped = (data.results || []).map(formatJob);
    setSearchResults(prev => page > 1 ? [...prev, ...mapped.filter(m => !prev.some(p => p.id === m.id))] : mapped);
    setSearchMeta({ count: data.count || 0, next: data.next || null, previous: data.previous || null, page, source: data.source || '' });
    setSearchStatus('completed');
    setSearchMoreBusy(false);
    setPollAttempts(0);
  };

  const searchUrl = (q, workMode, page, mode) => {
    const params = new URLSearchParams({ q, page, mode, page_size: SEARCH_PAGE_SIZE });
    if (workMode) params.append('work_mode', workMode);
    return `${window.API_BASE}/api/jobs/search/?${params}`;
  };

  // Polls the scraper status with a hard limit, so the "AI szuka" banner can never hang forever.
  const waitForSearch = async (q, workMode, mode, run) => {
    for (let attempt = 1; attempt <= MAX_POLLS; attempt++) {
      await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
      if (run !== searchRun.current) return 'stale';
      setPollAttempts(attempt);
      try {
        const res = await fetchWithAuth(`${window.API_BASE}/api/jobs/search/status/?q=${encodeURIComponent(q)}&mode=${mode}`);
        const data = await res.json().catch(() => ({}));
        if (run !== searchRun.current) return 'stale';
        if (res.ok && data.status === 'completed') {
          const jobsRes = await fetchWithAuth(searchUrl(q, workMode, 1, mode));
          const jobsData = await jobsRes.json().catch(() => ({}));
          if (run !== searchRun.current) return 'stale';
          if (!jobsRes.ok) return 'error';
          applySearchData(jobsData, 1);
          return 'done';
        }
        if (res.status === 404 || data.status === 'failed' || data.status === 'not_found') return 'error';
      } catch (err) {
        // transient network error: keep polling until the limit
      }
    }
    return 'timeout';
  };

  const searchJobs = async ({ query, workMode = '', page = 1, mode = 'classic' } = {}) => {
    const q = (query || '').trim().toLowerCase();
    if (!q) return;

    const run = ++searchRun.current;
    const more = page > 1;
    lastSearch.current = { workMode, mode };
    if (more) {
      setSearchMoreBusy(true);
    } else {
      setSearchQuery(q);
      setSearchStatus('pending');
      setSearchNotice('');
      setLastSearchMode(mode);
      setSearchResults([]);
      setPollAttempts(0);
    }

    const fail = (notice) => {
      if (run !== searchRun.current) return;
      setSearchMoreBusy(false);
      if (!more) {
        setSearchStatus('failed');
        setSearchNotice(notice);
      }
      showToast(more ? 'Nie udało się wczytać kolejnych ofert.' : 'Wyszukiwanie nie powiodło się. Spróbuj ponownie.');
    };

    try {
      const res = await fetchWithAuth(searchUrl(q, workMode, page, mode));
      if (run !== searchRun.current) return;
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.status === 'completed') {
        applySearchData(data, page);
      } else if (res.ok && data.status === 'pending' && !more) {
        const outcome = await waitForSearch(q, workMode, mode, run);
        if (outcome === 'timeout' || outcome === 'error') fail(outcome);
      } else {
        fail('error');
      }
    } catch (err) {
      fail('network');
    }
  };

  const cancelSearch = () => {
    searchRun.current += 1;
    setSearchStatus('failed');
    setSearchNotice('cancelled');
    setSearchMoreBusy(false);
  };

  const formatJob = (j) => {
    const tags = j.tags || [];
    const matchScore = j.match_percent || 0;
    const sourceName = j.source_name || 'praca.pl';

    const why = (tags.length
      ? `Dopasowano z ofert ${sourceName}. Wspólne tagi z Twoim profilem: ${tags.slice(0, 3).join(', ')}.`
      : 'Silne dopasowanie na podstawie Twojego profilu i poziomu doświadczenia.');

    const workMode = j.work_mode || '';
    return {
      id: j.id,
      title: j.title,
      company: j.company?.name || j.company || 'Nieznana firma',
      logo: j.company?.logo_letter || j.logo || '?',
        logoUrl: j.company?.logo_url || '',
      location: j.location || '',
      salary: j.salary || 'do negocjacji',
      workMode,
      type: WORK_MODE_LABEL[workMode] || workMode || j.employment_type || 'pełny etat',
      level: LEVEL_LABEL_APP[j.experience_level] || '',
      tags,
      description: j.description || '',
      url: j.original_url || j.url,
      sourceName: sourceName,
      posted: relTime(j.published_at || j.scraped_at) || 'Niedawno',
      match: matchScore,
      why,
      featured: matchScore >= 85,
      employerOnSkillproof: !!j.employer_on_skillproof,
      can_apply_direct: !!j.can_apply_direct,
      applied: !!j.applied
    };
  };

  const handleLogout = (notice) => {
    searchRun.current += 1;
    setAuthNotice(typeof notice === 'string' ? notice : 'Wylogowano.');
    setUser(null);
    setPage('search');
    setAuthRoute('login');
    writeHashRoute('login', { replace: true });
    setEmployerProfile(null);
    setCandidateJob(null);
    setJobCtx(null);
    setPendingInvitations(0);
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('nextstep_user');

    setSearchQuery('');
    setSearchStatus('idle');
    setSearchResults([]);
    setSearchMeta({ count: 0, next: null, previous: null });
    setPollAttempts(0);
    setSearchNotice('');
    setSavedVacancies([]);
    setJobs([]);

    setProfile({
      role: '',
      skills: [],
      experience: 'middle',
      formats: ['remote'],
      salary: 200,
      onboardingDone: false
    });
  };

  // F1: one API client for the whole app (api.js) — Bearer JWT, shared refresh on 401, mock mode.
  const fetchWithAuth = (url, options = {}) => window.NSApi.fetchWithAuth(url, options);

  useEffect(() => {
    const onExpired = () => { if (userRef.current) handleLogout(SESSION_EXPIRED); };
    window.addEventListener('nextstep:session-expired', onExpired);
    return () => window.removeEventListener('nextstep:session-expired', onExpired);
  }, []);

  // Keep page state and the address bar in sync, so reload and back/forward work.
  const userRef = useRef(null);
  userRef.current = user;
  const verifyPending = needsEmailCode(user);
  useEffect(() => {
    if (authLoading) return;
    if (!user) writeHashRoute(authRoute, { replace: true });
    else if (verifyPending) writeHashRoute('verify-email', { replace: true });
    else if (!needsOnboarding) writeHashRoute(page);
  }, [page, user?.id, needsOnboarding, authLoading, authRoute, verifyPending]);
  useEffect(() => {
    const onRoute = () => {
      const route = readHashRoute();
      if (!userRef.current) {
        const base = routeBase(route);
        setAuthRoute(['register', 'reset-password'].includes(base) ? base : 'login');
        return;
      }
      if (!route || AUTH_ROUTES.includes(routeBase(route))) return;
      setJobCtx(null);
      setCandidateJob(null);
      setPage(prev => (prev === route ? prev : route));
    };
    window.addEventListener('popstate', onRoute);
    window.addEventListener('hashchange', onRoute);
    return () => {
      window.removeEventListener('popstate', onRoute);
      window.removeEventListener('hashchange', onRoute);
    };
  }, []);

  const fetchAllJobs = async () => {
    let url = `${window.API_BASE}/api/jobs/?page_size=100`;
    let allJobs = [];
    while (url) {
      const res = await fetchWithAuth(url);
      if (!res.ok) throw new Error('Network response was not ok');
      const data = await res.json();
      const items = Array.isArray(data) ? data : (data.results || []);
      allJobs = [...allJobs, ...items.map(formatJob)];
      url = Array.isArray(data) ? null : data.next;
    }
    return allJobs;
  };

  // Re-reads jobs without the loading screen, so match percentages follow profile changes.
  const refreshJobs = () => {
    if (!user || user.isDevMock) return;
    fetchAllJobs().then(setJobs).catch(() => {});
  };

  const savedIds = useMemo(() => savedVacancies.map(sv => sv.job), [savedVacancies]);

  const isLegacyEmployer = user?.account_type === 'employer';
  const isRecruiter = isRecruiterType(user);
  const isCompanyRecruiter = user?.account_type === 'recruiter' && user?.recruiter?.kind === 'company';
  const isIndependentRecruiter = user?.account_type === 'recruiter' && user?.recruiter?.kind === 'independent';

  useEffect(() => {
    if (!isCompanyRecruiter || !user || user.isDevMock) return;
    const rec = user.recruiter || {};
    const scraping = rec.company_scrape_status === 'pending' || rec.company_scrape_status === 'in_progress';
    setCompanyMeta((prev) => ({ ...prev, hasVacancies: scraping ? true : rec.has_vacancies !== false }));
    window.NSApi.get('/api/recruiting/company-jobs/status/')
      .then((res) => {
        if (!res.ok || !res.data) return;
        const st = res.data.status;
        const stillScanning = st === 'pending' || st === 'in_progress';
        setCompanyMeta({
          hasVacancies: stillScanning || res.data.has_vacancies !== false,
          pendingClaims: Number(res.data.pending_claims) || 0
        });
      })
      .catch(() => {});
  }, [user?.id, isCompanyRecruiter, user?.recruiter?.has_vacancies, user?.recruiter?.company_scrape_status]);

  // F4: role-based route guard (soft redirect + toast).
  useEffect(() => {
    if (!user || authLoading || verifyPending || needsOnboarding) return;
    const base = routeBase(page);
    if (!isRecruiter && RECRUITER_ROUTES.includes(base) && !CANDIDATE_ROUTES.includes(base)) {
      setPage('search');
      writeHashRoute('search', { replace: true });
      showToast('Ta sekcja jest dostępna tylko dla rekruterów.');
      return;
    }
    if (isRecruiter && CANDIDATE_ROUTES.includes(base) && !RECRUITER_ROUTES.includes(base)) {
      const target = defaultRouteFor(user);
      setPage(target);
      writeHashRoute(target, { replace: true });
      showToast('Przekierowano do panelu rekrutera.');
      return;
    }
    if (isIndependentRecruiter && ['company-jobs', 'jobs', 'company'].includes(base)) {
      setPage('my-jobs');
      writeHashRoute('my-jobs', { replace: true });
      showToast('Oferty firmy są dostępne tylko dla kont firmowych.');
      return;
    }
    if (isCompanyRecruiter && ['jobs', 'company'].includes(base)) {
      setPage('company-jobs');
      writeHashRoute('company-jobs', { replace: true });
    }
  }, [page, user?.id, authLoading, verifyPending, needsOnboarding, isRecruiter, isCompanyRecruiter, isIndependentRecruiter]);

  const countPending = (list) => (Array.isArray(list) ? list.filter(i => i.status === 'pending').length : 0);

  useEffect(() => {
    if (!user || user.isDevMock || isLegacyEmployer) return;
    window.NSApi.get('/api/chat/conversations/')
      .then((res) => {
        if (!res.ok) return;
        const list = window.NSApi.listOf(res.data);
        setUnreadMessages(list.reduce((sum, c) => sum + (Number(c.unread_count) || 0), 0));
      })
      .catch(() => {});
  }, [user?.id, isLegacyEmployer]);

  useEffect(() => {
    if (!user || user.isDevMock || isRecruiter) return;
    window.NSApi.get('/api/recruiting/offers/')
      .then((res) => {
        if (!res.ok) return;
        const list = window.NSApi.listOf(res.data);
        setPendingInvitations(list.filter((o) => o.status === 'sent' || o.status === 'viewed').length);
      })
      .catch(() => {});
  }, [user?.id, isRecruiter]);

  useEffect(() => {
    if (!user || user.isDevMock || !isLegacyEmployer) return;
    setEmployerLoading(true);
    fetchWithAuth(`${window.API_BASE}/api/employers/profile/`)
      .then(res => {
        if (res.status === 404) return null;
        if (!res.ok) throw new Error('profile');
        return res.json();
      })
      .then(data => setEmployerProfile(data))
      .catch(() => showToast('Nie udało się wczytać profilu firmy. Odśwież stronę.'))
      .finally(() => setEmployerLoading(false));
  }, [user?.id, isLegacyEmployer]);

  useEffect(() => {
    if (!user) return;

    if (user.isDevMock) return;

    if (isRecruiter) return;

    setIsLoadingJobs(true);
    setJobsError(false);
    fetchAllJobs()
      .then(allJobs => setJobs(allJobs))
      .catch(() => setJobsError(true))
      .finally(() => setIsLoadingJobs(false));

    fetchWithAuth(`${window.API_BASE}/api/users/saved-vacancies/?page_size=100`)
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(data => {
        const items = Array.isArray(data) ? data : (data.results || []);
        setSavedVacancies(items);
      })
      .catch(() => {});
  }, [user?.id, jobsAttempt]);

  const handleLogin = (u) => {
    const userData = u.user ? { ...u.user, access: u.access } : u;

    if (u.access) localStorage.setItem('access_token', u.access);
    if (u.refresh) localStorage.setItem('refresh_token', u.refresh);

    localStorage.setItem('nextstep_user', JSON.stringify(userData));

    setUser({ ...userData, title: userData.role || userData.title || '' });
    setPage(initialRouteFor(userData));
    setCandidateJob(null);

    if (!isRecruiterType(userData) && !userData.isDevMock) {
      setProfile(prev => ({
        ...prev,
        role: userData.role || prev.role,
        skills: userData.skills || prev.skills,
        experience: userData.experience || prev.experience,
        formats: userData.formats || prev.formats,
        salary: userData.salary || prev.salary
      }));
    }

    if (userData.saved_vacancies) setSavedVacancies(userData.saved_vacancies);
    if (userData.theme) setTheme(userData.theme);

    if (userData.search_preference) {
      const pref = userData.search_preference;
      setSearchQuery(pref.query || '');
      setProfile(prev => ({ ...prev, searchPreference: pref }));
    }

    setNeedsOnboarding(!isRecruiterType(userData) && !userData.onboarding_done && !userData.isDevMock);
  };

  const handleDirectApply = async (job) => {
    if (!job || job.applied || applyingJobId) return;
    setApplyingJobId(job.id);
    const res = await window.NSApi.post('/api/recruiting/applications/', { job: job.id });
    setApplyingJobId(null);
    if (!res.ok) {
      showToast(res.error.message || 'Nie udało się wysłać aplikacji.');
      return;
    }
    setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, applied: true } : j)));
    setSearchResults((prev) => prev.map((j) => (j.id === job.id ? { ...j, applied: true } : j)));
    setJobCtx((prev) => (prev && prev.job.id === job.id ? { ...prev, job: { ...prev.job, applied: true } } : prev));
    changeJobStatus(job.id, 'sent');
    showToast('Aplikacja wysłana bezpośrednio przez NextStep.');
  };

  const handleSaveOnboarding = (p) => {
    setProfile(prev => ({ ...prev, ...p }));
    setNeedsOnboarding(false);
    setPage('search');
    showToast('Profil zapisany. Lista ofert zaktualizowana.');
    if (p.role) {
      searchJobs({
        query: p.role,
        workMode: p.formats?.includes('remote') ? 'remote' : '',
        mode: 'ai',
      });
    }
  };

  const saveSearchPreference = useCallback((data) => {
    if (!user || user.isDevMock) return;

    clearTimeout(saveSearchPreference._timer);
    saveSearchPreference._timer = setTimeout(() => {
      fetchWithAuth(`${window.API_BASE}/api/users/search-preference/`, {
        method: 'PATCH',
        body: JSON.stringify(data)
      })
        // Same reasoning as the theme effect: the backend is the source of truth on reload
        // (via /me/), but keep the local snapshot from drifting in the meantime too.
        .then(res => res.ok ? res.json() : null)
        .then(saved => saved && handleUserPatch({ search_preference: saved }))
        .catch(err => console.error('Failed to save search preference:', err));
    }, 1000);
  }, [user]);

  const savingIds = useRef(new Set());

  const toggleSave = async (jobId) => {
    if (savingIds.current.has(jobId)) return;
    const existingSave = savedVacancies.find(sv => sv.job === jobId);

    if (user?.isDevMock) {
      setSavedVacancies(prev => existingSave
        ? prev.filter(sv => sv.job !== jobId)
        : [...prev, { id: Date.now(), job: jobId }]);
      return;
    }

    savingIds.current.add(jobId);
    try {
      if (existingSave) {
        const res = await fetchWithAuth(`${window.API_BASE}/api/users/saved-vacancies/${existingSave.id}/`, { method: 'DELETE' });
        if (!res.ok) { showToast('Nie udało się usunąć oferty z zapisanych.'); return; }
        setSavedVacancies(prev => prev.filter(sv => sv.id !== existingSave.id));
        showToast('Usunięto z zapisanych.', 'Cofnij', () => toggleSave(jobId));
        return;
      }
      const jobData = jobs.find(j => j.id === jobId);
      const res = await fetchWithAuth(`${window.API_BASE}/api/users/saved-vacancies/`, {
        method: 'POST',
        body: JSON.stringify({ job: jobId, title: jobData ? jobData.title : 'Zapisana oferta' })
      });
      if (!res.ok) { showToast('Nie udało się zapisać oferty.'); return; }
      const created = await res.json();
      setSavedVacancies(prev => [...prev, created]);
      showToast('Oferta zapisana!', 'Cofnij', () => toggleSave(jobId));
    } catch (err) {
      showToast('Brak połączenia z serwerem. Spróbuj ponownie.');
    } finally {
      savingIds.current.delete(jobId);
    }
  };

  const goPage = (p) => { setJobCtx(null); setPage(p); window.scrollTo(0, 0); };

  const openJobPage = (job, list = [], from = 'Oferty') => {
    setJobCtx({ job, list, from });
    window.scrollTo(0, 0);
  };

  const changeJobStatus = (jobId, status) => {
    const previous = statuses[jobId];
    setJobStatus(jobId, status);
    showToast(`Status zmieniony na „${STATUS[status].label}”.`, 'Cofnij', () => setJobStatus(jobId, previous || null));
  };

  const saveSkills = async (list) => {
    if (user.isDevMock) return true;
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/users/onboarding/`, {
        method: 'PATCH',
        body: JSON.stringify({ skills: list })
      });
      return res.ok;
    } catch (err) {
      return false;
    }
  };

  const addSkillToProfile = async (skill) => {
    const current = profile.skills || [];
    if (current.some(s => String(s).toLowerCase() === skill.toLowerCase())) return;
    const next = [...current, skill];
    setProfile(prev => ({ ...prev, skills: next }));
    if (!(await saveSkills(next))) {
      setProfile(prev => ({ ...prev, skills: current }));
      showToast('Nie udało się dodać umiejętności. Spróbuj ponownie.');
      return;
    }
    refreshJobs();
    showToast(`Dodano ${skill} do profilu.`, 'Cofnij', async () => {
      setProfile(prev => ({ ...prev, skills: current }));
      await saveSkills(current);
      refreshJobs();
    });
  };

  const devJump = (target) => {
    setUser({ name: 'Dev User', email: 'dev@nextstep.local', title: 'Frontend Developer', isDevMock: true });
    setNeedsOnboarding(false);
    setProfile(prev => ({ ...prev, role: 'Frontend Developer', skills: ['React', 'TypeScript', 'CSS'], onboardingDone: true }));
    if (typeof JOBS !== 'undefined' && jobs.length === 0) {
      setJobs(JOBS);
    }
    setPage(target);
  };

  useEffect(() => {
    const base = isRecruiter ? `${PAGE_TITLES[page] || 'Rekruter'}` : (jobCtx ? jobCtx.job.title : (PAGE_TITLES[page] || 'NextStep'));
    document.title = user ? `${base} — NextStep` : 'Logowanie — NextStep';
  }, [user, page, jobCtx, isRecruiter]);

  if (authError) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: 'var(--bg)', color: 'var(--ink)' }}>
        <ErrorState title="Nie można połączyć się z serwerem"
          text="Sprawdź połączenie z internetem. Twoja sesja jest bezpieczna — spróbuj ponownie za chwilę."
          onRetry={() => setAuthAttempt(n => n + 1)} />
      </div>
    );
  }

  if (authLoading) {
    return <Loader fullscreen text="Wczytywanie…" />;
  }

  if (!user) {
    return (
      <>
        <LoginPage onLogin={handleLogin} notice={authNotice} onNoticeSeen={() => setAuthNotice('')}
          route={authRoute} onRoute={(r) => { setAuthRoute(r); writeHashRoute(r); }} />
        {SHOW_DEV_TOOLS && (
          <DevJump
            onLogin={() => handleLogin({ name: 'Dev User', email: 'dev@nextstep.local', isDevMock: true })}
            onJump={devJump}
          />
        )}
      </>
    );
  }

  if (verifyPending) {
    return (
      <VerifyEmailStep user={user} onLogout={() => handleLogout('Wylogowano.')}
        onVerified={(fresh) => {
          const recruiter = { ...(user.recruiter || {}), ...((fresh && fresh.recruiter) || {}), email_verified: true };
          handleUserPatch({ ...(fresh || {}), recruiter });
          setPage('company-jobs');
          showToast('Adres e-mail potwierdzony. Szukamy ofert Twojej firmy.');
        }} />
    );
  }

  if (needsOnboarding) {
    return (
      <OnboardingPage
        profile={profile}
        fetchWithAuth={fetchWithAuth}
        onSave={handleSaveOnboarding}
        onSkip={() => { setNeedsOnboarding(false); setPage('search'); }}
      />
    );
  }

  const completeness = profileCompleteness(profile);


  if (isRecruiter) {
    const goRecruiter = (p) => { setCandidateJob(null); setPage(p); window.scrollTo(0, 0); };
    const employerToast = (
      <Toast message={toast.msg} actionLabel={toast.actionLabel} onAction={toast.action}
        onDone={() => setToast({ msg: '', actionLabel: '', action: null })} />
    );
    let employerContent;
    if (candidateJob) {
      employerContent = isLegacyEmployer
        ? <CandidatesPage job={candidateJob} fetchWithAuth={fetchWithAuth}
            onToast={showToast} onBack={() => { setCandidateJob(null); window.scrollTo(0, 0); }} />
        : <JobCandidatesPage user={user} job={candidateJob} onToast={showToast}
            onBack={() => { setCandidateJob(null); window.scrollTo(0, 0); }}
            onCreateOffer={(ctx) => { setOfferDraftCtx(ctx); goRecruiter('offers'); }}
            onOpenChat={(convId) => { setActiveConvId(convId); goRecruiter('chat'); }}
            onOpenFullProfile={(id) => { setCandidateJob(null); goRecruiter(`profile/${id}`); }} />;
    } else if (page === 'company' && isLegacyEmployer) {
      employerContent = <CompanyProfilePage company={employerProfile} loading={employerLoading}
        fetchWithAuth={fetchWithAuth} onCreated={setEmployerProfile} onToast={showToast} />;
    } else if (page === 'settings') {
      employerContent = <SettingsPage user={user} theme={theme} onThemeChange={setTheme}
        onLogout={handleLogout} onToast={showToast} fetchWithAuth={fetchWithAuth} isEmployer />;
    } else if (page === 'my-jobs') {
      employerContent = typeof MyJobsPage !== 'undefined'
        ? <MyJobsPage user={user} onToast={showToast}
            onOpenCandidates={(j) => { setCandidateJob(j); window.scrollTo(0, 0); }} />
        : <Stage2Stub title="Własne oferty" description="Zarządzanie własnymi ofertami pracy." />;
    } else if (page === 'candidates' || page === 'talent-search') {
      employerContent = <CandidatesCatalogPage user={user} initialMode="ai" onToast={showToast}
        onCreateOffer={(ctx) => { setOfferDraftCtx(ctx); goRecruiter('offers'); }}
        onOpenChat={(convId) => { setActiveConvId(convId); goRecruiter('chat'); }}
        onOpenFullProfile={(id) => goRecruiter(`profile/${id}`)} />;
    } else if (page === 'offers') {
      employerContent = <RecruiterOffersPage user={user} draftCtx={offerDraftCtx}
        onClearDraft={() => setOfferDraftCtx(null)}
        onOpenChat={(convId) => { setActiveConvId(convId); goRecruiter('chat'); }}
        onNav={goRecruiter} onToast={showToast} />;
    } else if (page === 'chat') {
      employerContent = <ChatPage user={user} initialConvId={activeConvId}
        onUnreadChange={setUnreadMessages} onNav={goRecruiter} onToast={showToast} />;
    } else if (/^profile\/\d+$/.test(page)) {
      const targetId = Number(page.split('/')[1]);
      employerContent = <PublicProfilePage userId={targetId}
        onBack={() => goRecruiter(defaultRouteFor(user))}
        fetchWithAuth={fetchWithAuth} onToast={showToast} />;
    } else if (isCompanyRecruiter) {
      employerContent = typeof RecruiterCompanyJobsPage !== 'undefined'
        ? <RecruiterCompanyJobsPage user={user} onToast={showToast} onNav={goRecruiter}
            onMetaChange={(meta) => setCompanyMeta((prev) => ({ ...prev, ...meta }))}
            onOpenCandidates={(j) => { setCandidateJob(j); window.scrollTo(0, 0); }} />
        : <Stage2Stub title="Oferty firmy" description="Wyszukiwanie i potwierdzanie ofert Twojej firmy." />;
    } else {
      employerContent = <CompanyJobsPage company={employerProfile} fetchWithAuth={fetchWithAuth}
        onToast={showToast} onOpenCandidates={(j) => { setCandidateJob(j); window.scrollTo(0, 0); }} />;
    }
    return (
      <div className="shell" data-screen-label={`NextStep — rekruter — ${page}`}>
        <EmployerSidebar page={page} onNav={goRecruiter} user={user}
          company={employerProfile}
          hasCompanyVacancies={companyMeta.hasVacancies}
          pendingClaims={companyMeta.pendingClaims}
          unreadMessages={unreadMessages} />
        <main className="main">
          <div key={`${page}-${candidateJob ? 'c' : 'l'}`} className={`main-inner ${page === 'settings' ? 'is-narrow' : ''}`}>{employerContent}</div>
        </main>
        {employerToast}
      </div>
    );
  }

  let content;
  if (page === 'home') {
    content = <HomePage user={user} profile={profile} jobs={jobs}
      onOpenJob={openJobPage} savedIds={savedIds} onSave={toggleSave} onNav={goPage}
      onOpenRecs={() => setFeedOpen(true)} onToast={showToast} pendingInvitations={pendingInvitations} />;
  } else if (page === 'search') {
    content = <SearchPage
      user={user}
      userId={user?.id}
      profile={profile}
      jobs={jobs}
      onOpenJob={openJobPage}
      savedIds={savedIds}
      onSave={toggleSave}
      onSearch={searchJobs}
      searchStatus={searchStatus}
      searchResults={searchResults}
      searchQuery={searchQuery}
      searchNotice={searchNotice}
      searchMoreBusy={searchMoreBusy}
      maxPolls={MAX_POLLS}
      pollAttempts={pollAttempts}
      searchMeta={searchMeta}
      onCancelSearch={cancelSearch}
      onSearchMore={() => searchJobs({ query: searchQuery, page: (searchMeta.page || 1) + 1, workMode: lastSearch.current.workMode, mode: lastSearchMode })}
      profileFilters={{ ...profile }}
      onSavePreference={saveSearchPreference}
      onToast={showToast}
      onOpenRecs={() => setFeedOpen(true)}
    />;
  } else if (page === 'profile') {
    content = <ProfilePage
      user={user}
      profile={profile}
      jobs={jobs}
      onSave={(p) => { setProfile(prev => ({ ...prev, ...p })); refreshJobs(); }}
      onUserPatch={handleUserPatch}
      onToast={showToast}
      fetchWithAuth={fetchWithAuth}
    />;
  } else if (/^profile\/\d+$/.test(page)) {
    const targetId = Number(page.split('/')[1]);
    content = <PublicProfilePage
      userId={targetId}
      onBack={() => goPage('profile')}
      onEditOwn={() => goPage('profile')}
      fetchWithAuth={fetchWithAuth}
      onToast={showToast}
    />;
  } else if (page === 'saved') {
    content = <SavedPage
      user={user}
      jobs={jobs}
      savedIds={savedIds}
      onOpenJob={openJobPage}
      onSave={toggleSave}
      fetchWithAuth={fetchWithAuth}
      onToast={showToast}
    />;
  } else if (page === 'settings') {
    content = <SettingsPage user={user} theme={theme} onThemeChange={setTheme}
      onLogout={handleLogout} onToast={showToast} fetchWithAuth={fetchWithAuth}
      onUserPatch={handleUserPatch} />;
  } else if (page === 'invitations') {
    content = typeof CandidateOffersPage !== 'undefined'
      ? <CandidateOffersPage user={user}
          onOpenChat={(convId) => { setActiveConvId(convId); goPage('chat'); }}
          onToast={showToast}
          onChanged={(list) => setPendingInvitations(list.filter((o) => o.status === 'sent' || o.status === 'viewed').length)} />
      : <InvitationsPage user={user} profile={profile} fetchWithAuth={fetchWithAuth}
          onToast={showToast} onUserPatch={handleUserPatch} onChanged={(list) => setPendingInvitations(countPending(list))} />;
  } else if (page === 'my-jobs') {
    content = typeof MyJobsPage !== 'undefined'
      ? <MyJobsPage user={user} onToast={showToast} />
      : <Stage2Stub title="Własne oferty" description="Twórz i publikuj własne ogłoszenia o pracę." />;
  } else if (page === 'chat') {
    content = <ChatPage user={user} initialConvId={activeConvId}
      onUnreadChange={setUnreadMessages} onNav={goPage} onToast={showToast} />;
  } else {
    content = <ErrorState title="Nie znaleziono strony" text="Ta podstrona nie istnieje albo została przeniesiona."
      onRetry={() => goPage('home')} retryLabel="Wróć do Home" />;
  }

  const needsJobs = ['home', 'search', 'saved'].includes(page);

  return (
    <div className="shell" data-screen-label={`NextStep — ${page}`}>
      <Sidebar page={page} onNav={goPage} user={user} completeness={completeness}
        onOpenRecs={() => setFeedOpen(true)} pendingInvitations={pendingInvitations} unreadMessages={unreadMessages} />
      <main className="main">
        <div key={page} className={`main-inner ${page === 'settings' && !jobCtx ? 'is-narrow' : ''}`}>
          {jobCtx && (
            <JobPage job={jobCtx.job} list={jobCtx.list} jobs={jobs} backLabel={jobCtx.from}
              onBack={() => setJobCtx(null)}
              onOpen={(j) => openJobPage(j, jobCtx.list, jobCtx.from)}
              mySkills={profile.skills}
              saved={savedIds.includes(jobCtx.job.id)}
              onSave={() => toggleSave(jobCtx.job.id)}
              status={statuses[jobCtx.job.id]}
              onStatusChange={(st) => changeJobStatus(jobCtx.job.id, st)}
              onAddSkill={addSkillToProfile}
              onDirectApply={handleDirectApply}
              applying={applyingJobId === jobCtx.job.id} />
          )}
          <div style={{ display: jobCtx ? 'none' : 'contents' }}>
            {needsJobs && isLoadingJobs ? (
              <Loader text="Szukamy ofert dla Ciebie…" />
            ) : needsJobs && jobsError ? (
              <ErrorState title="Nie udało się wczytać ofert"
                text="Sprawdź połączenie z internetem i spróbuj ponownie."
                onRetry={() => setJobsAttempt(n => n + 1)} />
            ) : (
              content
            )}
          </div>
        </div>
      </main>
      {feedOpen && (
        <RecommendationsFeed
          jobs={jobs}
          mySkills={profile.skills}
          savedIds={savedIds}
          onSave={toggleSave}
          onOpenJob={(j) => { setFeedOpen(false); openJobPage(j, [], 'Oferty'); }}
          onClose={() => setFeedOpen(false)}
        />
      )}
      <Toast message={toast.msg} actionLabel={toast.actionLabel} onAction={toast.action}
        onDone={() => setToast({ msg: '', actionLabel: '', action: null })} />
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<ErrorBoundary><App /></ErrorBoundary>);
