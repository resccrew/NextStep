/* global React, Icon, Loader, Logo, Avatar, MatchCol, JobRow, STATUS, STATUS_ORDER, EXP_LEVELS, FORMAT_OPTS, SKILL_CATALOG, relTime, splitSkills, normalizeSalary, formatPln, plural, profileCompleteness */
const { useState: useStateH, useMemo: useMemoH, useEffect: useEffectH, useCallback: useCallbackH, useRef: useRefH } = React;

// ============ local-only stores (backend only knows "saved") ============
// try/catch-guarded localStorage used for everything the API does not model:
// application status beyond "Zapisana", hidden jobs, viewed jobs, saved searches.
function readLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) { return fallback; }
}
function writeLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable: keep in memory only */ }
}

// One shared in-memory copy per key, so every mounted page sees the same value.
const localStores = {};
function useSharedLocal(key, fallback) {
  if (!localStores[key]) localStores[key] = { value: readLocal(key, fallback), listeners: new Set() };
  const store = localStores[key];
  const value = React.useSyncExternalStore(
    (cb) => { store.listeners.add(cb); return () => store.listeners.delete(cb); },
    () => store.value
  );
  const set = useCallbackH((updater) => {
    const next = typeof updater === 'function' ? updater(store.value) : updater;
    store.value = next;
    writeLocal(key, next);
    store.listeners.forEach((l) => l());
  }, [key]);
  return [value, set];
}

function useJobStatuses() {
  const [statuses, setAll] = useSharedLocal('ns_job_statuses', {});
  const [dates, setDates] = useSharedLocal('ns_job_status_dates', {});
  const setStatus = useCallbackH((jobId, status) => {
    setAll((prev) => {
      const next = { ...prev };
      if (status) next[jobId] = status; else delete next[jobId];
      return next;
    });
    setDates((prev) => {
      const next = { ...prev };
      if (status) next[jobId] = new Date().toISOString(); else delete next[jobId];
      return next;
    });
  }, []);
  return [statuses, setStatus, dates];
}

function useHiddenJobs() {
  const [hidden, setHidden] = useSharedLocal('ns_hidden_jobs', []);
  const hide = useCallbackH((jobId) => setHidden((prev) => [...new Set([...prev, jobId])]), []);
  const unhide = useCallbackH((jobId) => setHidden((prev) => prev.filter((id) => id !== jobId)), []);
  return [hidden, hide, unhide];
}

function useViewedJobs() {
  const [viewed, setViewed] = useSharedLocal('ns_viewed_jobs', []);
  const markViewed = useCallbackH((jobId) => setViewed((prev) => (prev.includes(jobId) ? prev : [...prev, jobId])), []);
  return [viewed, markViewed];
}

// "Widoczny dla pracodawców" — used by Ustawienia and Zaproszenia.
function useVisibility({ user, fetchWithAuth, onUserPatch, onToast }) {
  const [visible, setVisible] = useStateH(!!user.visible_to_employers);
  const [busy, setBusy] = useStateH(false);

  const send = (value) => fetchWithAuth(`${window.API_BASE}/api/users/settings/`, {
    method: 'PATCH',
    body: JSON.stringify({ visible_to_employers: value })
  });

  const toggle = async () => {
    if (busy || !fetchWithAuth) return;
    const next = !visible;
    setVisible(next);
    setBusy(true);
    try {
      const res = await send(next);
      if (!res.ok) throw new Error('save failed');
      onUserPatch && onUserPatch({ visible_to_employers: next });
      onToast && onToast(next ? 'Profil jest widoczny dla pracodawców.' : 'Profil ukryty przed pracodawcami.', 'Cofnij', () => {
        setVisible(!next);
        send(!next).then(() => onUserPatch && onUserPatch({ visible_to_employers: !next }));
      });
    } catch (err) {
      setVisible(!next);
      onToast && onToast('Nie udało się zapisać ustawienia. Spróbuj ponownie.');
    } finally {
      setBusy(false);
    }
  };
  return { visible, busy, toggle };
}

function PageHead({ title, children, right }) {
  return (
    <div className="page-head">
      <div className="page-head-text">
        <h1 className="page-title">{title}</h1>
        {children && <p className="page-sub">{children}</p>}
      </div>
      {right}
    </div>
  );
}

function Toggle({ on, onClick, label, disabled }) {
  return (
    <button type="button" className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on}
      aria-label={label} disabled={disabled} onClick={onClick}><span className="knob"></span></button>
  );
}

// ============ Home ============
function HomePage({ user, profile, jobs = [], onOpenJob, savedIds, onSave, onNav, onOpenRecs, onToast, pendingInvitations = 0 }) {
  const [statuses] = useJobStatuses();
  const [hidden, hideJob, unhideJob] = useHiddenJobs();
  const [alerts, setAlerts] = useSharedLocal('ns_saved_searches', []);

  const recommended = useMemoH(() => jobs.filter(j => !hidden.includes(j.id)).sort((a, b) => b.match - a.match), [jobs, hidden]);
  const top3 = recommended.slice(0, 3);
  const mySkills = profile.skills || [];

  const firstName = (user.name || user.username || '').split(' ')[0] || 'Ty';

  const counts = useMemoH(() => {
    const values = Object.values(statuses);
    return {
      newMatches: recommended.filter(j => j.match >= 80).length,
      sent: values.filter(s => s === 'sent').length,
      interview: values.filter(s => s === 'interview').length,
      offer: values.filter(s => s === 'offer').length
    };
  }, [statuses, recommended]);

  const nextSteps = useMemoH(() => {
    const list = [];
    if (pendingInvitations > 0) {
      list.push({ color: 'var(--st-interview)', title: `${pendingInvitations} ${plural(pendingInvitations, 'zaproszenie czeka', 'zaproszenia czekają', 'zaproszeń czeka')} na odpowiedź`, meta: 'Firmy znalazły Cię po anonimowym profilu', cta: 'Zobacz', go: () => onNav('invitations') });
    }
    jobs.filter(j => statuses[j.id] === 'interview').slice(0, 1).forEach(j => {
      list.push({ color: 'var(--st-interview)', title: `Rozmowa: ${j.title}`, meta: `${j.company} · status: Rozmowa`, cta: 'Zobacz', go: () => onOpenJob(j) });
    });
    const mine = new Set(mySkills.map(s => String(s).toLowerCase()));
    const freq = {};
    recommended.slice(0, 20).forEach(j => (j.tags || []).forEach(t => {
      if (!mine.has(String(t).toLowerCase())) freq[t] = (freq[t] || 0) + 1;
    }));
    const missing = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 2);
    if (missing.length) {
      list.push({ color: 'var(--indic)', title: `Dodaj ${missing.length} ${plural(missing.length, 'umiejętność', 'umiejętności', 'umiejętności')} do profilu`, meta: `${missing.map(m => m[0]).join(' i ')} ${missing.length > 1 ? 'pojawiają' : 'pojawia'} się w Twoich ofertach`, cta: 'Uzupełnij', go: () => onNav('profile') });
    }
    const savedNoApp = jobs.filter(j => savedIds.includes(j.id) && (!statuses[j.id] || statuses[j.id] === 'saved')).length;
    if (savedNoApp > 0) {
      list.push({ color: 'var(--st-sent)', title: `${savedNoApp} ${plural(savedNoApp, 'zapisana oferta', 'zapisane oferty', 'zapisanych ofert')} bez aplikacji`, meta: 'Sprawdź, czy chcesz aplikować', cta: 'Przejrzyj', go: () => onNav('saved') });
    }
    if (list.length === 0) {
      list.push({ color: 'var(--indic)', title: 'Przejrzyj Rekomendacje', meta: 'Pełnoekranowy przegląd najlepszych ofert', cta: 'Otwórz', go: onOpenRecs });
    }
    return list.slice(0, 3);
  }, [pendingInvitations, jobs, statuses, recommended, mySkills, savedIds, onNav, onOpenJob, onOpenRecs]);

  const todayLabel = new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });

  const completeness = profileCompleteness(profile);

  const handleHide = (job) => {
    hideJob(job.id);
    onToast && onToast('Ukryto ofertę.', 'Cofnij', () => unhideJob(job.id));
  };

  const toggleAlert = (id) => setAlerts(prev => prev.map(a => a.id === id ? { ...a, notify: !a.notify } : a));

  const stats = [
    { label: 'Nowe dopasowania', value: counts.newMatches, hint: 'oferty 80%+', color: 'var(--st-offer)', go: 'search' },
    { label: 'Wysłane', value: counts.sent, hint: 'aplikacje w toku', color: 'var(--st-sent)', go: 'saved' },
    { label: 'Rozmowy', value: counts.interview, hint: 'zaplanowane lub trwające', color: 'var(--st-interview)', go: 'saved' },
    { label: 'Oferty', value: counts.offer, hint: counts.offer ? 'czeka na decyzję' : 'jeszcze brak', color: 'var(--st-offer)', go: 'saved' }
  ];

  return (
    <>
      <PageHead title={`Cześć, ${firstName}`}
        right={<button type="button" className="btn btn-primary" onClick={() => onNav('search')}>Przeglądaj oferty<Icon.Arrow /></button>}>
        {recommended.length ? (
          <>
            <strong>{counts.newMatches} {plural(counts.newMatches, 'oferta', 'oferty', 'ofert')}</strong>
            <span className="muted"> pasuje do Ciebie w 80%+ · {todayLabel}</span>
          </>
        ) : <span className="muted">Szukamy dla Ciebie najlepszych ofert...</span>}
      </PageHead>

      <div className="stat-grid">
        {stats.map(s => (
          <button key={s.label} type="button" className="card stat-card" onClick={() => onNav(s.go)}>
            <span className="stat-label"><span className="dot" style={{ background: s.color }}></span>{s.label}</span>
            <span className="stat-value">{s.value}</span>
            <span className="hint">{s.hint}</span>
          </button>
        ))}
      </div>

      <section className="panel" aria-labelledby="h-next">
        <div className="ph"><h2 id="h-next" className="h2-md">Twój następny krok</h2><span className="hint">{nextSteps.length} {plural(nextSteps.length, 'rzecz', 'rzeczy', 'rzeczy')}</span></div>
        {nextSteps.map((d, i) => (
          <div key={i} className="job" style={{ gap: 14 }}>
            <span className="dot" style={{ background: d.color }}></span>
            <span className="jm" style={{ gap: 2 }}>
              <span style={{ fontWeight: 600 }}>{d.title}</span>
              <span className="meta">{d.meta}</span>
            </span>
            <button type="button" className="dd" onClick={d.go}>{d.cta}<Icon.Arrow /></button>
          </div>
        ))}
      </section>

      <div className="split">
        <section className="split-main" aria-labelledby="h-top">
          <div className="sec-head">
            <h2 id="h-top" className="h2-lg">Najlepsze dla Ciebie dziś</h2>
            <button type="button" className="link-btn" onClick={() => onNav('search')}>Wszystkie oferty →</button>
          </div>
          <div className="panel">
            {top3.length > 0 ? top3.map(j => (
              <JobRow key={j.id} job={j} mySkills={mySkills} saved={savedIds.includes(j.id)} status={statuses[j.id]}
                onSave={() => onSave(j.id)} onHide={() => handleHide(j)} onOpen={() => onOpenJob(j, top3, 'Home')} />
            )) : (
              <div className="muted" style={{ padding: 20 }}>Oferty wciąż się wczytują...</div>
            )}
          </div>
        </section>

        <div className="split-side">
          <section className="card" aria-labelledby="h-prof">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 id="h-prof" className="h2-md">Twój profil</h2>
              <button type="button" className="link-btn" style={{ fontSize: 13 }} onClick={() => onNav('profile')}>Edytuj</button>
            </div>
            <div className="col gap-6">
              <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
                <span className="muted">Uzupełniony</span><strong>{completeness}%</strong>
              </div>
              <span className="bar bar-full" style={{ height: 6 }}><span className="bar-in" style={{ width: `${completeness}%` }}></span></span>
            </div>
            <div className="col">
              {[
                { k: 'Stanowisko', v: profile.role || '—' },
                { k: 'Poziom', v: EXP_LEVELS.find(e => e.id === profile.experience)?.label || '—' },
                { k: 'Format', v: (profile.formats || []).map(f => FORMAT_OPTS.find(o => o.id === f)?.label || f).join(', ') || '—' },
                { k: 'Wynagrodzenie', v: profile.salary ? `od ${formatPln(normalizeSalary(profile.salary))}` : '—' }
              ].map(f => (
                <div key={f.k} className="kv-row"><span>{f.k}</span><span>{f.v}</span></div>
              ))}
            </div>
            <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
              {mySkills.slice(0, 6).map(k => <span key={k} className="chip-n">{k}</span>)}
            </div>
          </section>

          <section className="panel" aria-labelledby="h-alerts">
            <div className="ph"><h2 id="h-alerts" className="h2-md">Alerty</h2><button type="button" className="link-btn" onClick={() => onNav('settings')}>Zarządzaj</button></div>
            {alerts.length === 0 ? (
              <div className="muted" style={{ padding: '16px 18px', fontSize: 13 }}>
                Brak alertów. Użyj „Zapisz jako alert” na liście ofert.
              </div>
            ) : alerts.slice(0, 3).map(a => (
              <div key={a.id} className="job" style={{ gap: 12, padding: '12px 18px' }}>
                <span className="jm" style={{ gap: 0 }}>
                  <span style={{ fontWeight: 600 }}>{a.q}</span>
                  <span className="meta">{[a.format && a.format !== 'all' ? a.format : '', a.minMatch ? `${a.minMatch}%+` : ''].filter(Boolean).join(' · ') || 'Wszystkie oferty'}</span>
                </span>
                <Toggle on={!!a.notify} label={`Powiadomienia: ${a.q}`} onClick={() => toggleAlert(a.id)} />
              </div>
            ))}
          </section>
        </div>
      </div>
    </>
  );
}

// ============ Oferty (main offers screen) ============
const COLLECTIONS = [
  { id: 'all', label: 'Dla Ciebie' },
  { id: 'new', label: 'Nowe' },
  { id: 'remote', label: 'Zdalnie' },
  { id: 'high', label: 'Wysokie zarobki' },
  { id: 'junior', label: 'Bez doświadczenia' }
];
const FORMAT_FILTERS = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'remote', label: 'Zdalnie' },
  { id: 'hybrid', label: 'Hybrydowo' },
  { id: 'office', label: 'Biuro' }
];
const SORTS = [
  { id: 'match', label: 'Dopasowanie' },
  { id: 'recent', label: 'Najnowsze' }
];

function SearchPage({ user, userId, profile, jobs = [], onOpenJob, savedIds, onSave,
  onSearch, searchStatus, searchResults, searchQuery, pollAttempts, searchMeta,
  onSearchPage, profileFilters, onSavePreference, onToast, onOpenRecs }) {

  const [statuses] = useJobStatuses();
  const [hidden, hideJob, unhideJob] = useHiddenJobs();
  const [viewed, markViewed] = useViewedJobs();
  const [, setAlerts] = useSharedLocal('ns_saved_searches', []);

  const [query, setQuery] = useStateH(profileFilters?.role || '');
  const [minMatch, setMinMatch] = useStateH(profileFilters?.searchPreference?.min_match || 0);
  const [activeTags, setActiveTags] = useStateH(
    profileFilters?.searchPreference?.active_tags || profileFilters?.skills || []);
  const [format, setFormat] = useStateH(
    profileFilters?.searchPreference?.format ||
    (profileFilters?.formats?.length ? profileFilters.formats[0] : 'all')
  );
  const [useAI, setUseAI] = useStateH(true);
  const [collection, setCollection] = useStateH('all');
  const [view, setView] = useStateH('detailed'); // detailed | compact
  const [sort, setSort] = useStateH('match'); // match | recent
  const [sortOpen, setSortOpen] = useStateH(false);
  const [filtersOpen, setFiltersOpen] = useStateH(false);
  const [shown, setShown] = useStateH(10);
  const PAGE_STEP = 10;
  const mySkills = profile.skills || [];

  useEffectH(() => {
    if (!userId) { setQuery(''); setMinMatch(0); setActiveTags([]); setFormat('all'); return; }
    const pref = profileFilters?.searchPreference;
    setQuery(pref?.query || profileFilters?.role || '');
    setMinMatch(pref?.min_match || 0);
    setActiveTags(pref?.active_tags || profileFilters?.skills || []);
    setFormat(pref?.format || (profileFilters?.formats?.[0]) || 'all');
  }, [userId]);

  useEffectH(() => {
    if (onSavePreference && userId) {
      onSavePreference({ query, active_tags: activeTags, format, min_match: minMatch });
    }
  }, [query, minMatch, activeTags, format]);

  useEffectH(() => {
    if (!sortOpen) return undefined;
    const close = () => setSortOpen(false);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [sortOpen]);

  const isLiveSearch = searchStatus !== 'idle' && searchQuery === query.trim().toLowerCase();
  const sourceJobs = isLiveSearch && searchStatus === 'completed' ? searchResults : jobs;
  useEffectH(() => { setShown(PAGE_STEP); }, [query, activeTags, minMatch, format, collection, sort]);

  useEffectH(() => {
    if (profileFilters?.role && searchStatus === 'idle') {
      setQuery(profileFilters.role);
      setActiveTags(profileFilters.skills || []);
      if (profileFilters.formats?.length) setFormat(profileFilters.formats[0]);
      if (onSearch) {
        onSearch({
          query: profileFilters.role,
          workMode: profileFilters.formats?.includes('remote') ? 'remote' : '',
          mode: useAI ? 'ai' : 'classic',
        });
      }
    }
  }, [profileFilters]);

  const allTags = useMemoH(() => {
    const t = new Set(activeTags);
    sourceJobs.forEach((j) => j.tags.forEach((x) => t.add(x)));
    return [...t];
  }, [sourceJobs, activeTags]);

  const toggleTag = (t) => setActiveTags((prev) => prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]);

  const visibleJobs = useMemoH(() => sourceJobs.filter(j => !hidden.includes(j.id)), [sourceJobs, hidden]);

  const isRemote = (j) => j.workMode === 'remote' || (j.location || '').toLowerCase().includes('remote');
  const collectionCounts = useMemoH(() => ({
    all: visibleJobs.length,
    new: visibleJobs.filter(j => j.featured).length,
    remote: visibleJobs.filter(isRemote).length,
    high: visibleJobs.filter(j => j.match >= 80).length,
    junior: visibleJobs.filter(j => (j.tags || []).length <= 2).length
  }), [visibleJobs]);

  const minSalary = normalizeSalary(profileFilters?.salary);
  const results = useMemoH(() => {
    if (isLiveSearch && searchStatus === 'pending') return [];
    let r = [...visibleJobs];
    if (query.trim() && !isLiveSearch) {
      const q = query.toLowerCase();
      r = r.filter((j) => j.title.toLowerCase().includes(q) || j.company.toLowerCase().includes(q) || j.tags.join(' ').toLowerCase().includes(q));
    }
    if (activeTags.length) r = r.filter((j) => activeTags.some((t) => j.tags.includes(t)));
    if (format !== 'all') r = r.filter((j) => j.workMode === format || j.location.toLowerCase().includes(format));
    r = r.filter((j) => j.match >= minMatch);
    if (collection === 'new') r = r.filter(j => j.featured);
    if (collection === 'remote') r = r.filter(isRemote);
    if (collection === 'high') r = r.filter(j => j.match >= 80);
    if (collection === 'junior') r = r.filter(j => (j.tags || []).length <= 2);
    if (minSalary) {
      r = r.filter(j => {
        if (!j.salary || j.salary === 'Negotiable') return true;
        const num = parseInt(j.salary.replace(/\D/g, ''));
        return isNaN(num) || num >= minSalary;
      });
    }
    r.sort((a, b) => sort === 'match' ? b.match - a.match : (b.id - a.id));
    return r;
  }, [query, activeTags, minMatch, format, visibleJobs, isLiveSearch, searchStatus, collection, sort, minSalary]);

  const topJobs = useMemoH(() => [...visibleJobs].sort((a, b) => b.match - a.match).slice(0, 3), [visibleJobs]);
  const pagedResults = results.slice(0, shown);
  const hasActives = activeTags.length > 0 || format !== 'all' || minMatch > 0;
  const filterCount = (activeTags.length > 0 ? 1 : 0) + (format !== 'all' ? 1 : 0) + (minMatch > 0 ? 1 : 0);

  const handleSearch = () => {
    if (onSearch && query.trim()) {
      onSearch({ query: query.trim(), workMode: format !== 'all' ? format : '', mode: useAI ? 'ai' : 'classic' });
    }
  };

  const handleHide = (job) => {
    hideJob(job.id);
    onToast && onToast('Ukryto ofertę.', 'Cofnij', () => unhideJob(job.id));
  };

  const saveAsAlert = () => {
    const entry = { id: Date.now(), q: query || '(wszystkie)', format, minMatch, tags: activeTags, notify: true };
    setAlerts(prev => [...prev, entry]);
    onToast && onToast('Zapisano jako alert.');
  };

  const openJob = (job) => { markViewed(job.id); onOpenJob(job, results, 'Dla Ciebie'); };
  const newToday = jobs.length;
  const goodCount = results.filter(j => j.match >= 80).length;

  return (
    <>
      <PageHead title="Oferty"
        right={<span className="status-inline"><span className="live-dot"></span>praca.pl · zaktualizowano niedawno</span>}>
        <strong>{newToday} {plural(newToday, 'nowa oferta', 'nowe oferty', 'nowych ofert')} dziś</strong>
        <span className="muted"> · {goodCount} z dopasowaniem 80%+</span>
      </PageHead>

      {topJobs.length > 0 && !(isLiveSearch && searchStatus === 'pending') && (
        <section className="sec" aria-labelledby="topc">
          <div className="sec-head">
            <h2 id="topc" className="h2-lg">Najlepsze dla Ciebie dziś</h2>
            <button type="button" className="link-btn" onClick={onOpenRecs}>Przeglądaj w Rekomendacjach →</button>
          </div>
          <div className="tcard-grid">
            {topJobs.map(t => {
              const { have, miss } = splitSkills(t, mySkills);
              return (
                <article key={t.id} className="tcard">
                  <div className="row gap-8" style={{ alignItems: 'baseline' }}>
                    <span className="big">{t.match}%</span><span className="muted" style={{ fontSize: 13 }}>dopasowania</span>
                  </div>
                  <div className="col gap-4">
                    <h3 style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.25 }}>{t.title}</h3>
                    <span className="meta">{[t.company, t.location, t.type, t.posted].filter(Boolean).join(' · ')}</span>
                  </div>
                  <span className="sal">{t.salary}</span>
                  <div className="why">
                    <span><span style={{ color: 'var(--accent)', fontWeight: 600 }}>Masz:</span> {have.join(', ') || '—'}</span>
                    <span><strong>Brakuje:</strong> {miss.join(', ') || '—'}</span>
                  </div>
                  <div className="row gap-8" style={{ marginTop: 'auto' }}>
                    <button type="button" className="btn btn-ghost" style={{ height: 40, padding: '0 14px' }} onClick={() => onSave(t.id)}>
                      <Icon.Bookmark />{savedIds.includes(t.id) ? 'Zapisano' : 'Zapisz'}
                    </button>
                    <button type="button" className="btn btn-sec" style={{ height: 40, flex: 1 }} onClick={() => openJob(t)}>Zobacz ofertę</button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="sec" aria-labelledby="allc">
        <h2 id="allc" className="h2-lg">Wszystkie oferty</h2>
        <div className="search-row">
          <div className="search-field">
            <Icon.Search width={18} height={18} style={{ color: 'var(--muted)', flexShrink: 0 }} />
            <label htmlFor="qc" className="sr">Czego szukasz</label>
            <input id="qc" placeholder="Stanowisko, umiejętność lub firma" value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()} />
            {query && <button type="button" className="clear-btn" aria-label="Wyczyść wyszukiwanie" onClick={() => setQuery('')}><Icon.X width={14} height={14} /></button>}
            <div className="seg" role="group" aria-label="Tryb wyszukiwania">
              <button type="button" className={useAI ? 'on' : ''} aria-pressed={useAI} onClick={() => setUseAI(true)}>AI</button>
              <button type="button" className={!useAI ? 'on' : ''} aria-pressed={!useAI} onClick={() => setUseAI(false)}>Słowa kluczowe</button>
            </div>
            <button type="button" className="btn btn-sec btn-sm" onClick={handleSearch} disabled={searchStatus === 'pending' || !query.trim()}>
              {searchStatus === 'pending' ? 'Szukam...' : 'Szukaj'}
            </button>
          </div>
          <button type="button" className={`dd filter-btn ${filtersOpen ? 'on' : ''}`} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(o => !o)}>
            <Icon.Filter />Filtry{filterCount > 0 && <span className="cnt" style={{ marginLeft: 2 }}>{filterCount}</span>}
          </button>
        </div>
        <p className="mode-help">{useAI ? 'AI rozumie podobne stanowiska i umiejętności, nawet jeśli nie są wpisane dosłownie.' : 'Szukamy dokładnych słów w tytule, firmie i tagach.'}</p>

        {filtersOpen && (
          <div className="card filter-panel">
            <div className="filter-group">
              <span className="filter-group-label">Format pracy</span>
              <div className="pill-group">
                {FORMAT_FILTERS.map(f => (
                  <button key={f.id} type="button" className={`dd ${format === f.id ? 'on' : ''}`} aria-pressed={format === f.id} onClick={() => setFormat(f.id)}>{f.label}</button>
                ))}
              </div>
            </div>
            <div className="filter-group">
              <span className="filter-group-label">Minimalne dopasowanie</span>
              <div className="pill-group">
                {[0, 60, 80].map(m => (
                  <button key={m} type="button" className={`dd ${minMatch === m ? 'on' : ''}`} aria-pressed={minMatch === m} onClick={() => setMinMatch(m)}>
                    {m === 0 ? 'Każde' : `${m}%+`}
                  </button>
                ))}
              </div>
            </div>
            <div className="filter-group">
              <span className="filter-group-label">Umiejętności</span>
              <div className="pill-group">
                {allTags.slice(0, 16).map((s) => (
                  <button key={s} type="button" className={activeTags.includes(s) ? 'chip-on' : 'chip-off'} aria-pressed={activeTags.includes(s)} onClick={() => toggleTag(s)}>
                    {activeTags.includes(s) ? <Icon.Check width={12} height={12} /> : <Icon.Plus width={12} height={12} />}{s}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="pill-row">
          <div className="pill-group">
            {COLLECTIONS.map(c => (
              <button key={c.id} type="button" className={`dd ${collection === c.id ? 'on' : ''}`} aria-pressed={collection === c.id} onClick={() => setCollection(c.id)}>
                {c.label} · {collectionCounts[c.id] ?? 0}
              </button>
            ))}
          </div>
          <div className="row gap-8">
            <div className="seg" role="group" aria-label="Widok listy">
              <button type="button" className={view === 'detailed' ? 'on' : ''} onClick={() => setView('detailed')}>Szczegóły</button>
              <button type="button" className={view === 'compact' ? 'on' : ''} onClick={() => setView('compact')}>Kompakt</button>
            </div>
            <div style={{ position: 'relative' }}>
              <button type="button" className="sort-btn" aria-haspopup="menu" aria-expanded={sortOpen}
                onClick={(e) => { e.stopPropagation(); setSortOpen(o => !o); }}>
                <span className="muted">Sortuj:</span><strong style={{ fontWeight: 600 }}>{SORTS.find(s => s.id === sort).label}</strong><Icon.Chevron />
              </button>
              {sortOpen && (
                <div className="menu-pop right" role="menu">
                  {SORTS.map(s => (
                    <button key={s.id} type="button" role="menuitem" className={`menu-item ${sort === s.id ? 'is-on' : ''}`}
                      onClick={() => { setSort(s.id); setSortOpen(false); }}>
                      {s.label}{sort === s.id && <Icon.Check style={{ marginLeft: 'auto' }} />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {hasActives && (
          <div className="actives-row">
            <span className="muted" style={{ fontSize: 13 }}>Aktywne:</span>
            {activeTags.map(t => (
              <button key={t} type="button" className="chip-n" aria-label={`Usuń filtr ${t}`} onClick={() => toggleTag(t)}>{t}<Icon.X width={12} height={12} /></button>
            ))}
            {format !== 'all' && <button type="button" className="chip-n" onClick={() => setFormat('all')}>{FORMAT_FILTERS.find(f => f.id === format)?.label || format}<Icon.X width={12} height={12} /></button>}
            {minMatch > 0 && <button type="button" className="chip-n" onClick={() => setMinMatch(0)}>{minMatch}%+<Icon.X width={12} height={12} /></button>}
            <button type="button" className="reset-link" onClick={() => { setActiveTags([]); setMinMatch(0); setFormat('all'); }}>Wyczyść</button>
            <button type="button" className="dd" style={{ marginLeft: 'auto' }} onClick={saveAsAlert}><Icon.Bell />Zapisz jako alert</button>
          </div>
        )}

        {isLiveSearch && searchStatus === 'pending' && (
          <Loader text={`${useAI ? 'AI szuka najlepszych dopasowań' : 'Pobieramy świeże oferty'} dla „${searchQuery}”…${pollAttempts > 0 ? ` próba ${pollAttempts}/30` : ''}`} />
        )}
        {isLiveSearch && searchStatus === 'failed' && (
          <div className="auth2-error">Wyszukiwanie nie powiodło się. Spróbuj ponownie.</div>
        )}

        {!(isLiveSearch && searchStatus === 'pending') && (
          results.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state-title">Brak ofert dla tych kryteriów</span>
              <span className="muted">Spróbuj usunąć część filtrów albo wyszukać w sieci.</span>
              <button type="button" className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => { setActiveTags([]); setMinMatch(0); setFormat('all'); setCollection('all'); }}>Pokaż wszystkie oferty</button>
            </div>
          ) : (
            <>
              <div className="panel">
                {pagedResults.map(j => (
                  <JobRow key={j.id} job={j} mySkills={mySkills} saved={savedIds.includes(j.id)} status={statuses[j.id]}
                    detailed={view === 'detailed'} seen={viewed.includes(j.id)}
                    onSave={() => onSave(j.id)}
                    onHide={() => handleHide(j)}
                    onOpen={() => openJob(j)} />
                ))}
              </div>
              {results.length > shown ? (
                <div className="center">
                  <button type="button" className="btn btn-ghost" onClick={() => setShown(n => n + PAGE_STEP)}>Pokaż więcej ofert ({results.length - shown})</button>
                </div>
              ) : (
                <div className="end-of-list">
                  <span style={{ fontWeight: 600 }}>To wszystkie oferty dla tych kryteriów</span>
                  <span className="muted" style={{ fontSize: 13 }}>Nowe pojawiają się kilka razy dziennie. Włącz alert, aby nic nie przegapić.</span>
                  <button type="button" className="btn btn-ghost" onClick={saveAsAlert}><Icon.Bell />Ustaw alert</button>
                </div>
              )}
            </>
          )
        )}
      </section>
    </>
  );
}

// ============ Profile ============
const LEVEL_SHORT = { junior: 'Junior', middle: 'Mid', senior: 'Senior', lead: 'Lead' };
const FORMAT_SHORT = { remote: 'Zdalnie', hybrid: 'Hybrydowo', office: 'Biuro', relocation: 'Relokacja' };

function ProfilePostsPanel({ posts = [], loading = false, canPost = false, onPublish, onDelete, publishing = false, onClose }) {
  const [draft, setDraft] = useStateH('');
  const maxLen = 1000;
  const trimmed = draft.trim();
  const isOver = draft.length > maxLen;

  const submit = async (e) => {
    e.preventDefault();
    if (!trimmed || isOver || publishing) return;
    const ok = await onPublish(trimmed);
    if (ok) setDraft('');
  };

  return (
    <aside className="profile-posts-aside" aria-label="Ostatnie wpisy">
      <div className="profile-posts-head">
        <h2>
          <Icon.Chat width={15} height={15} />
          Ostatnie wpisy
          <span className="profile-posts-count">{posts.length}</span>
        </h2>
        {onClose && (
          <button type="button" className="post-del-btn" aria-label="Ukryj panel wpisów" title="Ukryj panel wpisów" onClick={onClose}>
            <Icon.X width={14} height={14} />
          </button>
        )}
      </div>

      {canPost && (
        <form className="post-composer" onSubmit={submit}>
          <label htmlFor="post-draft" className="sr">Nowy wpis</label>
          <textarea
            id="post-draft"
            placeholder="Co nowego? Podziel się myślą, projektem lub krótką notatką…"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submit(e); }}
            maxLength={maxLen + 50}
          />
          <div className="post-composer-foot">
            <span className={`post-char-count ${isOver ? 'is-over' : ''}`}>{draft.length} / {maxLen}</span>
            <button type="submit" className="btn btn-primary" style={{ height: 32, padding: '0 12px', fontSize: 13 }}
              disabled={!trimmed || isOver || publishing}>
              <Icon.Send width={13} height={13} />
              {publishing ? 'Publikuję…' : 'Opublikuj'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="hint" style={{ margin: '8px 0' }}>Wczytywanie wpisów…</p>
      ) : posts.length === 0 ? (
        <p className="hint" style={{ margin: '4px 0', lineHeight: 1.5 }}>
          {canPost
            ? 'Brak wpisów. Napisz pierwszy post — będzie widoczny na Twoim publicznym profilu.'
            : 'Ten użytkownik nie opublikował jeszcze żadnych wpisów.'}
        </p>
      ) : (
        <div className="post-list">
          {posts.map(post => (
            <article key={post.id} className="post-card">
              <div className="post-card-head">
                <Avatar name={post.author_name || '?'} size={28} avatarUrl={post.author_avatar_url} />
                <div className="post-card-meta">
                  <span className="post-card-author">{post.author_name}</span>
                  <span className="post-card-time">{relTime(post.created_at)}</span>
                </div>
                {post.is_owner && onDelete && (
                  <button type="button" className="post-del-btn" aria-label="Usuń wpis" title="Usuń wpis"
                    onClick={() => onDelete(post.id)}>
                    <Icon.Trash width={13} height={13} />
                  </button>
                )}
              </div>
              <p className="post-card-body">{post.content}</p>
            </article>
          ))}
        </div>
      )}
    </aside>
  );
}

function PublicProfileContent({
  name, username, role, experience, bio, avatarUrl, coverUrl, skills = [], formats = [], salary = 0,
  cvText = '', postsCount = 0, isMe = false, onToggleFeed
}) {
  const formatText = formats.length > 0 ? formats.map(f => FORMAT_SHORT[f] || f).join(', ') : 'Nie określono';
  const wordCount = cvText ? cvText.trim().split(/\s+/).filter(Boolean).length : 0;
  const resolvedCover = coverUrl ? resolveMediaUrl(coverUrl) : '';

  return (
    <div className="profile-main">
      <section className="profile-banner-card" aria-label="Wizytówka profilu">
        <div className="profile-cover">
          {resolvedCover ? (
            <img className="profile-cover-img" src={resolvedCover} alt="" />
          ) : (
            <svg className="profile-cover-art" viewBox="0 0 960 140" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <defs>
                <pattern id="ns-prof-grid" width="28" height="28" patternUnits="userSpaceOnUse">
                  <path d="M 28 0 L 0 0 0 28" fill="none" stroke="currentColor" strokeOpacity="0.07" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width="960" height="140" fill="url(#ns-prof-grid)" />
              {/* Bauhaus geometric composition (NextStep brand palette) */}
              <rect x="260" y="18" width="54" height="54" rx="10" className="bh-mint" />
              <circle cx="348" cy="45" r="27" className="bh-ink" />
              <path d="M 386 18 L 440 18 A 54 54 0 0 1 386 72 Z" className="bh-green" />
              <rect x="462" y="42" width="84" height="28" rx="14" className="bh-outline" />
              <circle cx="584" cy="94" r="36" className="bh-mint-soft" />
              <rect x="610" y="16" width="44" height="44" rx="6" transform="rotate(14 632 38)" className="bh-green-soft" />
              <rect x="690" y="64" width="68" height="68" rx="12" className="bh-outline" />
              <circle cx="724" cy="98" r="14" className="bh-green" />
              <path d="M 792 140 A 56 56 0 0 1 904 140 Z" className="bh-mint" />
              <rect x="164" y="86" width="38" height="38" rx="8" className="bh-outline" />
              <circle cx="222" cy="105" r="10" className="bh-green" />
            </svg>
          )}
          <span className="profile-cover-badge">
            <span className="dot" style={{ background: 'var(--indic)' }}></span>
            {role ? `${role}` : 'Profil NextStep'}
          </span>
        </div>
        <div className="profile-banner-body">
          <div className="profile-banner-head">
            <span className="profile-banner-avatar">
              <Avatar name={name || username || '?'} size={100} avatarUrl={avatarUrl} />
            </span>
          </div>

          <div className="profile-banner-identity">
            <h2 className="profile-banner-name">{name || username || 'Użytkownik'}</h2>
            <div className="profile-banner-sub">
              {role && <strong>{role}</strong>}
              {experience && <span className="chip-off">{LEVEL_SHORT[experience] || experience}</span>}
              {username && <span className="profile-banner-handle">@{username}</span>}
            </div>
          </div>

          <p className="profile-banner-bio">
            {bio || (isMe
              ? 'Dodaj krótkie bio w edycji profilu — opisz czym się zajmujesz, jakie technologie lubisz i jakich wyzwań szukasz.'
              : 'Ten użytkownik nie dodał jeszcze opisu „O mnie”.')}
          </p>
        </div>
      </section>

      <section className="profile-stats-grid" aria-label="Podsumowanie profilu">
        <div className="profile-stat-tile">
          <span className="profile-stat-label">Poziom</span>
          <span className="profile-stat-val">{experience ? (LEVEL_SHORT[experience] || experience) : '—'}</span>
        </div>
        <div className="profile-stat-tile">
          <span className="profile-stat-label">Umiejętności</span>
          <span className="profile-stat-val">{skills.length}</span>
        </div>
        <div className="profile-stat-tile">
          <span className="profile-stat-label">Tryb pracy</span>
          <span className="profile-stat-val" title={formatText}>{formatText}</span>
        </div>
        <div className="profile-stat-tile" style={{ cursor: onToggleFeed ? 'pointer' : 'default' }} onClick={onToggleFeed}>
          <span className="profile-stat-label">Wpisy</span>
          <span className="profile-stat-val">{postsCount}</span>
        </div>
      </section>

      <section className="profile-section-card" aria-label="Umiejętności i preferencje">
        <div className="sec-head" style={{ marginBottom: 0 }}>
          <h3 className="h2-lg">Stack technologiczny i umiejętności</h3>
          <span className="hint" style={{ fontSize: 13 }}>{skills.length} {plural(skills.length, 'umiejętność', 'umiejętności', 'umiejętności')}</span>
        </div>
        {skills.length > 0 ? (
          <div className="profile-skill-grid">
            {skills.map(s => <span key={s} className="profile-skill-pill">{s}</span>)}
          </div>
        ) : (
          <p className="hint" style={{ margin: 0 }}>Brak dodanych umiejętności.</p>
        )}
        {(formats.length > 0 || salary > 0) && (
          <div className="row gap-8" style={{ flexWrap: 'wrap', paddingTop: 10, borderTop: '1px solid var(--hair)' }}>
            {formats.map(f => <span key={f} className="profile-format-pill">{FORMAT_SHORT[f] || f}</span>)}
            {isMe && salary > 0 && <span className="profile-format-pill">Oczekiwania: od {formatPln(salary)}</span>}
          </div>
        )}
      </section>

      <section className="profile-section-card" aria-label="CV i doświadczenie">
        <div className="sec-head" style={{ marginBottom: 0 }}>
          <h3 className="h2-lg" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon.FileText width={17} height={17} /> CV i doświadczenie
          </h3>
          {cvText && <span className="hint" style={{ fontSize: 12.5 }}>{wordCount} słów</span>}
        </div>
        {cvText ? (
          <pre className="profile-cv-doc">{cvText}</pre>
        ) : (
          <div className="profile-cv-doc" style={{ color: 'var(--muted)', minHeight: 96 }}>
            {isMe
              ? 'Nie dodałeś jeszcze treści CV. Kliknij „Edytuj profil”, aby wkleić doświadczenie zawodowe, projekty i linki (GitHub, LinkedIn).'
              : 'Użytkownik nie dodał jeszcze treści CV.'}
          </div>
        )}
      </section>
    </div>
  );
}

function ProfilePage({ user, profile, jobs = [], onSave, onUserPatch, fetchWithAuth, onToast }) {
  const [data, setData] = useStateH(null);
  const [editing, setEditing] = useStateH(false);
  const [saveState, setSaveState] = useStateH('saved'); // saved | saving | error
  const [skillInput, setSkillInput] = useStateH('');
  const [avatarUrl, setAvatarUrl] = useStateH(user.avatar_url || null);
  const [avatarBusy, setAvatarBusy] = useStateH(false);
  const [coverUrl, setCoverUrl] = useStateH(user.cover_url || null);
  const [coverBusy, setCoverBusy] = useStateH(false);
  const [cvText, setCvText] = useStateH('');
  const [cvLoaded, setCvLoaded] = useStateH(false);
  const [cvSaving, setCvSaving] = useStateH(false);
  const [posts, setPosts] = useStateH([]);
  const [postsLoading, setPostsLoading] = useStateH(true);
  const [publishingPost, setPublishingPost] = useStateH(false);
  const [feedVisible, setFeedVisible] = useStateH(true);
  const fileRef = useRefH(null);
  const coverFileRef = useRefH(null);
  const pending = useRefH({});
  const timer = useRefH(null);

  useEffectH(() => { setAvatarUrl(user.avatar_url || null); }, [user.avatar_url]);
  useEffectH(() => { setCoverUrl(user.cover_url || null); }, [user.cover_url]);

  useEffectH(() => {
    if (user.isDevMock) {
      setData({ bio: '', ...profile });
      setCvLoaded(true);
      setPostsLoading(false);
      return;
    }
    fetchWithAuth(`${window.API_BASE}/api/users/onboarding/`)
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(setData)
      .catch(() => setData({ bio: user.bio || '', ...profile }));

    fetchWithAuth(`${window.API_BASE}/api/users/my-cv/`)
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(d => { setCvText(d.cv_text || ''); setCvLoaded(true); })
      .catch(() => setCvLoaded(true));

    fetchWithAuth(`${window.API_BASE}/api/users/posts/`)
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(d => { setPosts(Array.isArray(d) ? d : (d.results || [])); setPostsLoading(false); })
      .catch(() => setPostsLoading(false));
  }, []);

  const flush = async () => {
    const body = pending.current;
    pending.current = {};
    if (Object.keys(body).length === 0) return;
    if (user.isDevMock) { onSave(body); setSaveState('saved'); return; }
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/users/onboarding/`, { method: 'PATCH', body: JSON.stringify(body) });
      if (!res.ok) throw new Error('save failed');
      onSave(body);
      if (body.bio !== undefined && onUserPatch) onUserPatch({ bio: body.bio });
      setSaveState(Object.keys(pending.current).length ? 'saving' : 'saved');
    } catch (err) {
      setSaveState('error');
      onToast('Nie udało się zapisać profilu. Spróbuj ponownie.');
    }
  };

  useEffectH(() => () => { clearTimeout(timer.current); flush(); }, []);

  const update = (patch) => {
    setData(prev => ({ ...prev, ...patch }));
    Object.assign(pending.current, patch);
    setSaveState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
  };

  const handleAvatarPick = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      onToast('Plik jest za duży (maksymalnie 3 MB).');
      return;
    }
    if (user.isDevMock) {
      const url = URL.createObjectURL(file);
      setAvatarUrl(url);
      if (onUserPatch) onUserPatch({ avatar_url: url });
      return;
    }
    setAvatarBusy(true);
    try {
      const form = new FormData();
      form.append('avatar', file);
      const res = await fetchWithAuth(`${window.API_BASE}/api/users/avatar/`, { method: 'POST', body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (Array.isArray(body.avatar) && body.avatar[0]) || body.detail || 'Nie udało się zapisać zdjęcia.';
        throw new Error(msg);
      }
      setAvatarUrl(body.avatar_url || null);
      if (onUserPatch) onUserPatch({ avatar_url: body.avatar_url || null });
      onToast('Zdjęcie profilowe zostało zaktualizowane.');
    } catch (err) {
      onToast(err.message || 'Nie udało się zapisać zdjęcia.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarRemove = async () => {
    if (user.isDevMock) {
      setAvatarUrl(null);
      if (onUserPatch) onUserPatch({ avatar_url: null });
      return;
    }
    setAvatarBusy(true);
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/users/avatar/`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      setAvatarUrl(null);
      if (onUserPatch) onUserPatch({ avatar_url: null });
      onToast('Usunięto zdjęcie profilowe.');
    } catch {
      onToast('Nie udało się usunąć zdjęcia.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleCoverPick = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      onToast('Plik jest za duży (maksymalnie 5 MB).');
      return;
    }
    if (user.isDevMock) {
      const url = URL.createObjectURL(file);
      setCoverUrl(url);
      if (onUserPatch) onUserPatch({ cover_url: url });
      return;
    }
    setCoverBusy(true);
    try {
      const form = new FormData();
      form.append('cover', file);
      const res = await fetchWithAuth(`${window.API_BASE}/api/users/cover/`, { method: 'POST', body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (Array.isArray(body.cover) && body.cover[0]) || body.detail || 'Nie udało się zapisać tła.';
        throw new Error(msg);
      }
      setCoverUrl(body.cover_url || null);
      if (onUserPatch) onUserPatch({ cover_url: body.cover_url || null });
      onToast('Tło profilu zostało zaktualizowane.');
    } catch (err) {
      onToast(err.message || 'Nie udało się zapisać tła.');
    } finally {
      setCoverBusy(false);
    }
  };

  const handleCoverRemove = async () => {
    if (user.isDevMock) {
      setCoverUrl(null);
      if (onUserPatch) onUserPatch({ cover_url: null });
      return;
    }
    setCoverBusy(true);
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/users/cover/`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      setCoverUrl(null);
      if (onUserPatch) onUserPatch({ cover_url: null });
      onToast('Przywrócono domyślne tło profilu.');
    } catch {
      onToast('Nie udało się usunąć tła.');
    } finally {
      setCoverBusy(false);
    }
  };

  const handleSaveCV = async () => {
    if (user.isDevMock) { onToast('Zapisano CV.'); return; }
    setCvSaving(true);
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/users/my-cv/`, {
        method: 'PATCH',
        body: JSON.stringify({ cv_text: cvText })
      });
      if (!res.ok) throw new Error();
      onToast('CV zostało zapisane.');
    } catch {
      onToast('Nie udało się zapisać CV.');
    } finally {
      setCvSaving(false);
    }
  };

  const handlePublishPost = async (content) => {
    if (user.isDevMock) {
      setPosts(prev => [{ id: Date.now(), author_id: user.id, author_name: user.name || user.username, author_avatar_url: avatarUrl, content, created_at: new Date().toISOString(), is_owner: true }, ...prev]);
      return true;
    }
    setPublishingPost(true);
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/users/posts/`, {
        method: 'POST',
        body: JSON.stringify({ content })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((Array.isArray(body.content) && body.content[0]) || body.detail || 'Nie udało się opublikować wpisu.');
      setPosts(prev => [body, ...prev]);
      onToast('Wpis został opublikowany.');
      return true;
    } catch (err) {
      onToast(err.message || 'Nie udało się opublikować wpisu.');
      return false;
    } finally {
      setPublishingPost(false);
    }
  };

  const handleDeletePost = async (postId) => {
    if (user.isDevMock) { setPosts(prev => prev.filter(p => p.id !== postId)); return; }
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/users/posts/${postId}/`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      setPosts(prev => prev.filter(p => p.id !== postId));
      onToast('Wpis został usunięty.');
    } catch {
      onToast('Nie udało się usunąć wpisu.');
    }
  };

  const p = data || profile;
  const skills = p.skills || [];
  const formats = p.formats || [];
  const salary = normalizeSalary(p.salary) || 15000;

  const toggleSkill = (s) => update({ skills: skills.includes(s) ? skills.filter(x => x !== s) : [...skills, s] });
  const addTyped = () => {
    const typed = skillInput.trim();
    if (!typed) return;
    const known = SKILL_CATALOG.find(s => s.toLowerCase() === typed.toLowerCase());
    const value = known || typed;
    if (!skills.some(s => s.toLowerCase() === value.toLowerCase())) update({ skills: [...skills, value] });
    setSkillInput('');
  };

  const suggestions = useMemoH(() => {
    const mine = new Set(skills.map(s => String(s).toLowerCase()));
    const freq = {};
    jobs.forEach(j => (j.tags || []).forEach(t => { if (!mine.has(String(t).toLowerCase())) freq[t] = (freq[t] || 0) + 1; }));
    return Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 6).map(e => e[0]);
  }, [jobs, skills]);

  const checklist = [
    { label: 'Stanowisko', done: !!p.role, target: 'pf-role', cta: 'Dodaj' },
    { label: 'Poziom', done: !!p.experience, target: 'pf-level', cta: 'Ustaw' },
    { label: (skills.length >= 3 ? 'Umiejętności' : `Umiejętności — dodaj jeszcze ${3 - skills.length}`), done: skills.length >= 3, target: 'pf-skills', cta: 'Dodaj' },
    { label: 'Format i wynagrodzenie', done: formats.length > 0 && !!p.salary, target: 'pf-format', cta: 'Ustaw' }
  ];
  const checkDone = checklist.filter(c => c.done).length;
  const completeness = Math.round((checkDone / checklist.length) * 100);

  const goTo = (id) => {
    const el = document.getElementById(id);
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); const f = el.querySelector('input, button, textarea'); if (f) f.focus({ preventScroll: true }); }
  };

  if (!data) return <Loader text="Wczytywanie profilu..." />;

  const saveLabel = saveState === 'saving' ? 'Zapisuję…' : saveState === 'error' ? 'Błąd zapisu' : 'Zapisano';
  const saveColor = saveState === 'saved' ? 'var(--indic)' : saveState === 'error' ? 'var(--st-rejected)' : 'var(--st-interview)';

  if (!editing) {
    return (
      <>
        <PageHead title="Profil"
          right={(
            <div className="row gap-8" style={{ alignItems: 'center' }}>
              <button type="button" className="btn btn-primary" style={{ height: 34 }} onClick={() => setEditing(true)}>
                <Icon.Edit width={13} height={13} /> Edytuj profil
              </button>
              <button type="button" className={`dd ${feedVisible ? 'on' : ''}`} style={{ height: 34 }}
                onClick={() => setFeedVisible(v => !v)}>
                <Icon.Chat width={13} height={13} /> Wpisy ({posts.length})
              </button>
            </div>
          )}>
          <span className="muted">Tak widzą Twój profil inni uczestnicy platformy.</span>
        </PageHead>

        <div className={`profile-layout ${feedVisible ? '' : 'no-aside'}`}>
          <PublicProfileContent
            name={user.name || user.username}
            username={user.username}
            role={p.role}
            experience={p.experience}
            bio={p.bio}
            avatarUrl={avatarUrl}
            coverUrl={coverUrl}
            skills={skills}
            formats={formats}
            salary={p.salary ? salary : 0}
            cvText={cvText}
            postsCount={posts.length}
            isMe={true}
            onEdit={() => setEditing(true)}
            onToggleFeed={() => setFeedVisible(v => !v)}
          />

          {feedVisible && (
            <ProfilePostsPanel
              posts={posts}
              loading={postsLoading}
              canPost={true}
              publishing={publishingPost}
              onPublish={handlePublishPost}
              onDelete={handleDeletePost}
              onClose={() => setFeedVisible(false)}
            />
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <PageHead title="Edycja profilu"
        right={(
          <div className="row gap-8" style={{ alignItems: 'center' }}>
            <span className="st" style={{ color: 'var(--muted)' }} role="status"><span className="dot" style={{ background: saveColor }}></span>{saveLabel}</span>
            <button type="button" className="btn btn-primary" style={{ height: 34 }} onClick={() => { flush(); setEditing(false); }}>
              <Icon.Check width={13} height={13} /> Gotowe
            </button>
            <button type="button" className={`dd ${feedVisible ? 'on' : ''}`} style={{ height: 34 }}
              onClick={() => setFeedVisible(v => !v)}>
              <Icon.Chat width={13} height={13} /> Wpisy ({posts.length})
            </button>
          </div>
        )}>
        <span className="muted">Zmiany zapisują się automatycznie i od razu są widoczne na Twoim profilu.</span>
      </PageHead>

      <div className={`profile-layout ${feedVisible ? '' : 'no-aside'}`}>
        <div className="profile-main">
          <section className="profile-banner-card" aria-label="Tło profilu">
            <input ref={coverFileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr" onChange={handleCoverPick} />
            <div className="profile-cover profile-edit-cover">
              {coverUrl ? (
                <img className="profile-cover-img" src={resolveMediaUrl(coverUrl)} alt="" />
              ) : (
                <svg className="profile-cover-art" viewBox="0 0 960 140" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
                  <defs>
                    <pattern id="ns-prof-grid-ed" width="28" height="28" patternUnits="userSpaceOnUse">
                      <path d="M 28 0 L 0 0 0 28" fill="none" stroke="currentColor" strokeOpacity="0.07" strokeWidth="1" />
                    </pattern>
                  </defs>
                  <rect width="960" height="140" fill="url(#ns-prof-grid-ed)" />
                  <rect x="260" y="18" width="54" height="54" rx="10" className="bh-mint" />
                  <circle cx="348" cy="45" r="27" className="bh-ink" />
                  <path d="M 386 18 L 440 18 A 54 54 0 0 1 386 72 Z" className="bh-green" />
                  <rect x="462" y="42" width="84" height="28" rx="14" className="bh-outline" />
                  <circle cx="584" cy="94" r="36" className="bh-mint-soft" />
                  <rect x="690" y="64" width="68" height="68" rx="12" className="bh-outline" />
                  <path d="M 792 140 A 56 56 0 0 1 904 140 Z" className="bh-mint" />
                </svg>
              )}
              <div className="profile-cover-actions">
                <button type="button" className="dd" style={{ height: 32, background: 'var(--panel)' }} disabled={coverBusy}
                  onClick={() => coverFileRef.current && coverFileRef.current.click()}>
                  <Icon.Camera width={13} height={13} /> {coverBusy ? 'Zapisuję…' : 'Zmień tło'}
                </button>
                {coverUrl && (
                  <button type="button" className="dd" style={{ height: 32, background: 'var(--panel)' }} disabled={coverBusy}
                    onClick={handleCoverRemove}>
                    Przywróć domyślne
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="profile-hero" aria-label="Wizytówka profilu">
            <div className="profile-avatar-wrap">
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr" onChange={handleAvatarPick} />
              <button type="button" className="profile-avatar-btn" disabled={avatarBusy}
                aria-label="Zmień zdjęcie profilowe" onClick={() => fileRef.current && fileRef.current.click()}>
                <Avatar name={user.name || user.username || user.email} size={80} avatarUrl={avatarUrl} />
                <span className="profile-avatar-overlay">
                  <Icon.Camera width={16} height={16} />
                  <span>{avatarBusy ? '…' : 'Zmień'}</span>
                </span>
              </button>
              {avatarUrl && (
                <button type="button" className="profile-avatar-remove" disabled={avatarBusy} onClick={handleAvatarRemove}>
                  Usuń zdjęcie
                </button>
              )}
            </div>

            <div className="profile-hero-body">
              <div className="profile-hero-top">
                <div>
                  <h2 className="profile-name">{user.name || user.username || 'Użytkownik'}</h2>
                  <span className="hint">
                    {[p.role || 'Brak stanowiska', p.experience ? LEVEL_SHORT[p.experience] : null].filter(Boolean).join(' · ')}
                  </span>
                </div>
              </div>
              <label htmlFor="pf-bio" className="sr">O mnie</label>
              <textarea
                id="pf-bio"
                className="profile-bio-input"
                maxLength={600}
                placeholder="Krótki opis o Tobie — czym się zajmujesz, jakie projekty lubisz, nad czym pracujesz…"
                value={p.bio || ''}
                onChange={e => update({ bio: e.target.value })}
              />
            </div>
          </section>

          <section className="card" aria-labelledby="h-comp">
            <div className="sec-head">
              <h2 id="h-comp" className="h2-lg">Profil uzupełniony w {completeness}%</h2>
              <span className="hint" style={{ fontSize: 13 }}>Pełny profil = trafniejsze oferty i więcej zaproszeń</span>
            </div>
            <span className="bar bar-full" style={{ height: 8 }}><span className="bar-in" style={{ width: `${completeness}%` }}></span></span>
            <div className="checklist-grid">
              {checklist.map(c => (
                <div key={c.target} className={`checklist-item ${c.done ? 'is-done' : ''}`}>
                  {c.done ? <span className="okm"><Icon.Check width={12} height={12} strokeWidth={3} /></span> : <span className="nom"></span>}
                  <span>{c.label}</span>
                  {!c.done && <button type="button" className="dd" style={{ height: 30, marginLeft: 'auto' }} onClick={() => goTo(c.target)}>{c.cta}</button>}
                </div>
              ))}
            </div>
          </section>

          <section className="panel" aria-label="Dane profilu">
            <div className="frow" id="pf-role">
              <div className="frow-label"><span className="flabel">Stanowisko</span><span className="hint">Czego szukasz</span></div>
              <div className="frow-body">
                <label htmlFor="role" className="sr">Stanowisko</label>
                <input id="role" className="input" style={{ maxWidth: 420 }} value={p.role || ''} placeholder="np. Frontend Developer"
                  onChange={e => update({ role: e.target.value })} />
              </div>
            </div>
            <div className="frow" id="pf-level">
              <div className="frow-label"><span className="flabel">Poziom</span><span className="hint">Twoje doświadczenie</span></div>
              <div className="frow-body">
                <div className="seg" role="group" aria-label="Poziom" style={{ alignSelf: 'flex-start' }}>
                  {EXP_LEVELS.map(l => (
                    <button key={l.id} type="button" className={p.experience === l.id ? 'on' : ''} aria-pressed={p.experience === l.id}
                      onClick={() => update({ experience: l.id })}>{LEVEL_SHORT[l.id]}</button>
                  ))}
                </div>
              </div>
            </div>
            <div className="frow" id="pf-skills">
              <div className="frow-label"><span className="flabel">Umiejętności</span><span className="hint">{skills.length} dodanych · min. 3</span></div>
              <div className="frow-body">
                <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
                  {skills.map(s => (
                    <button key={s} type="button" className="chip-on" aria-label={`Usuń ${s}`} onClick={() => toggleSkill(s)}>{s}<Icon.X width={12} height={12} /></button>
                  ))}
                  {skills.length === 0 && <span className="hint">Dodaj pierwszą umiejętność.</span>}
                </div>
                <div className="skill-add">
                  <Icon.Plus style={{ color: 'var(--muted)' }} />
                  <label htmlFor="skill-new" className="sr">Dodaj umiejętność</label>
                  <input id="skill-new" placeholder="Dodaj umiejętność i naciśnij Enter" value={skillInput}
                    onChange={e => setSkillInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTyped(); } }} />
                </div>
                {suggestions.length > 0 && (
                  <>
                    <span className="hint">Często w Twoich ofertach:</span>
                    <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
                      {suggestions.map(s => <button key={s} type="button" className="chip-off" onClick={() => toggleSkill(s)}>+ {s}</button>)}
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="frow" id="pf-format">
              <div className="frow-label"><span className="flabel">Format pracy</span><span className="hint">Można wybrać kilka</span></div>
              <div className="frow-body">
                <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
                  {FORMAT_OPTS.map(f => (
                    <button key={f.id} type="button" className={`dd ${formats.includes(f.id) ? 'on' : ''}`} aria-pressed={formats.includes(f.id)}
                      onClick={() => update({ formats: formats.includes(f.id) ? formats.filter(x => x !== f.id) : [...formats, f.id] })}>
                      {formats.includes(f.id) && <Icon.Check />}{FORMAT_SHORT[f.id]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="frow" id="pf-salary">
              <div className="frow-label"><span className="flabel">Wynagrodzenie</span><span className="hint">Minimum brutto / mies.</span></div>
              <div className="frow-body">
                <div className="row gap-16" style={{ maxWidth: 520 }}>
                  <label htmlFor="sal" className="sr">Wynagrodzenie od</label>
                  <input id="sal" type="range" min={5000} max={40000} step={1000} value={salary} style={{ flex: 1 }}
                    onChange={e => update({ salary: +e.target.value })} />
                  <strong style={{ whiteSpace: 'nowrap', fontSize: 15 }}>od {formatPln(salary)}</strong>
                </div>
                <span className="hint">Oferty z widełkami poniżej tej kwoty nie pojawią się na liście Oferty.</span>
              </div>
            </div>
          </section>

          <section className="card" id="pf-cv" aria-labelledby="h-cv">
            <div className="sec-head">
              <h2 id="h-cv" className="h2-lg" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Icon.FileText width={16} height={16} /> CV i doświadczenie
              </h2>
              <span className="hint" style={{ fontSize: 13 }}>{cvText.length} znaków</span>
            </div>
            <p className="hint" style={{ margin: '0 0 10px' }}>
              Wklej treść swojego CV lub opisz doświadczenie zawodowe — będzie to główny element Twojego profilu.
            </p>
            <textarea
              className="profile-cv-box"
              disabled={!cvLoaded}
              placeholder="Doświadczenie zawodowe, zrealizowane projekty, wykształcenie, linki (GitHub, LinkedIn)…"
              value={cvText}
              onChange={e => setCvText(e.target.value)}
            />
            <div className="row gap-8" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-primary" style={{ height: 36 }} disabled={cvSaving || !cvLoaded} onClick={handleSaveCV}>
                {cvSaving ? 'Zapisuję…' : 'Zapisz CV'}
              </button>
            </div>
          </section>
        </div>

        {feedVisible && (
          <ProfilePostsPanel
            posts={posts}
            loading={postsLoading}
            canPost={true}
            publishing={publishingPost}
            onPublish={handlePublishPost}
            onDelete={handleDeletePost}
            onClose={() => setFeedVisible(false)}
          />
        )}
      </div>
    </>
  );
}

function PublicProfilePage({ userId, onBack, onEditOwn, fetchWithAuth, onToast }) {
  const [data, setData] = useStateH(null);
  const [loading, setLoading] = useStateH(true);
  const [notFound, setNotFound] = useStateH(false);
  const [feedVisible, setFeedVisible] = useStateH(true);

  useEffectH(() => {
    setLoading(true);
    setNotFound(false);
    fetchWithAuth(`${window.API_BASE}/api/users/profiles/${userId}/`)
      .then(async res => {
        if (res.status === 404) { setNotFound(true); setLoading(false); return; }
        if (!res.ok) throw new Error();
        setData(await res.json());
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
        onToast && onToast('Nie udało się wczytać profilu.');
      });
  }, [userId]);

  if (loading) return <Loader text="Wczytywanie profilu użytkownika..." />;
  if (notFound || !data) {
    return (
      <section className="card" style={{ padding: 28 }}>
        <h2 className="h2-lg">Nie znaleziono profilu</h2>
        <p className="muted">Ten profil nie istnieje lub konto jest nieaktywne.</p>
        {onBack && <button type="button" className="btn btn-primary" onClick={onBack}>Wróć</button>}
      </section>
    );
  }

  return (
    <>
      <PageHead
        title={data.name || data.username}
        right={(
          <div className="row gap-8">
            {data.is_me && onEditOwn && (
              <button type="button" className="btn btn-primary" style={{ height: 34 }} onClick={onEditOwn}>
                <Icon.Edit width={13} height={13} /> Edytuj profil
              </button>
            )}
            <button type="button" className={`dd ${feedVisible ? 'on' : ''}`} style={{ height: 34 }}
              onClick={() => setFeedVisible(v => !v)}>
              <Icon.Chat width={13} height={13} /> Wpisy ({data.posts_count || 0})
            </button>
            {onBack && (
              <button type="button" className="dd" style={{ height: 34 }} onClick={onBack}>
                <Icon.ArrowLeft width={14} height={14} /> Wróć
              </button>
            )}
          </div>
        )}>
        <span className="muted">
          {[data.role || 'Użytkownik NextStep', data.experience ? LEVEL_SHORT[data.experience] : null].filter(Boolean).join(' · ')}
        </span>
      </PageHead>

      <div className={`profile-layout ${feedVisible ? '' : 'no-aside'}`}>
        <PublicProfileContent
          name={data.name || data.username}
          username={data.username}
          role={data.role}
          experience={data.experience}
          bio={data.bio}
          avatarUrl={data.avatar_url}
          coverUrl={data.cover_url}
          skills={data.skills || []}
          formats={data.formats || []}
          cvText={data.cv_text || ''}
          postsCount={data.posts_count || (data.posts || []).length}
          isMe={!!data.is_me}
          onEdit={data.is_me ? onEditOwn : undefined}
          onToggleFeed={() => setFeedVisible(v => !v)}
        />

        {feedVisible && (
          <ProfilePostsPanel
            posts={data.posts || []}
            canPost={false}
            onClose={() => setFeedVisible(false)}
          />
        )}
      </div>
    </>
  );
}

// ============ Aplikacje (pipeline across statuses) ============
const APP_TABS = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'saved', label: 'Zapisane' },
  { id: 'sent', label: 'Wysłane' },
  { id: 'interview', label: 'Rozmowa' },
  { id: 'offer', label: 'Oferta' },
  { id: 'rejected', label: 'Odrzucone' }
];
const NEXT_STEP = {
  saved: 'Zapisana — jeszcze nie aplikujesz',
  sent: 'Czekasz na odpowiedź',
  interview: 'Przygotuj się do rozmowy',
  offer: 'Odpowiedz na ofertę',
  rejected: 'Rekrutacja zakończona'
};

function SavedPage({ user, jobs = [], savedIds, onOpenJob, onSave, fetchWithAuth, onToast }) {
  const [statuses, setStatus, dates] = useJobStatuses();
  const [tab, setTab] = useStateH('all');
  const [menuFor, setMenuFor] = useStateH(null);
  const [loading, setLoading] = useStateH(true);
  const [savedJobs, setSavedJobs] = useStateH([]);

  useEffectH(() => {
    if (user.isDevMock) { setSavedJobs(jobs.filter(j => savedIds.includes(j.id))); setLoading(false); return; }
    setLoading(true);
    fetchWithAuth(`${window.API_BASE}/api/users/saved-vacancies/?page_size=200`)
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(data => {
        const items = Array.isArray(data) ? data : (data.results || []);
        const enriched = items.map(sv => {
          const fullJob = jobs.find(j => j.id === sv.job);
          return fullJob || { id: sv.job, title: sv.title || 'Zapisana oferta', company: '', match: 0, tags: [], salary: '', location: '', type: '', why: '', posted: '' };
        });
        setSavedJobs(enriched);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [savedIds.length]);

  useEffectH(() => {
    if (!menuFor) return undefined;
    const close = () => setMenuFor(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [menuFor]);

  const rows = useMemoH(() => savedJobs.map(j => ({ job: j, status: statuses[j.id] || 'saved' })), [savedJobs, statuses]);
  const counts = useMemoH(() => {
    const c = { all: rows.length, saved: 0, sent: 0, interview: 0, offer: 0, rejected: 0 };
    rows.forEach(r => { c[r.status] = (c[r.status] || 0) + 1; });
    return c;
  }, [rows]);
  const filtered = tab === 'all' ? rows : rows.filter(r => r.status === tab);
  const inProgress = rows.filter(r => r.status !== 'rejected').length;
  const offerRow = rows.find(r => r.status === 'offer');

  const changeStatus = (jobId, status) => {
    const previous = statuses[jobId];
    setStatus(jobId, status);
    setMenuFor(null);
    onToast && onToast(`Status zmieniony na „${STATUS[status].label}”.`, 'Cofnij', () => setStatus(jobId, previous || null));
  };

  return (
    <>
      <PageHead title="Aplikacje">
        <strong>{inProgress} {plural(inProgress, 'oferta', 'oferty', 'ofert')} w toku</strong>
        {counts.offer > 0 && <span className="muted"> · {counts.offer} {plural(counts.offer, 'oferta czeka', 'oferty czekają', 'ofert czeka')} na Twoją odpowiedź</span>}
      </PageHead>

      {offerRow && (
        <div role="note" className="banner">
          <span className="dot" style={{ background: 'var(--st-offer)', width: 10, height: 10 }}></span>
          <span style={{ flex: 1 }}>
            <strong>Masz ofertę: {offerRow.job.title}.</strong>{' '}
            <span className="accent">{[offerRow.job.company, 'odpowiedz, gdy się zdecydujesz.'].filter(Boolean).join(' · ')}</span>
          </span>
          <button type="button" className="btn btn-primary" style={{ height: 38 }} onClick={() => onOpenJob(offerRow.job, rows.map(r => r.job), 'Aplikacje')}>Zobacz ofertę</button>
        </div>
      )}

      <div className="pill-group" role="group" aria-label="Status">
        {APP_TABS.map(t => (
          <button key={t.id} type="button" className={`dd ${tab === t.id ? 'on' : ''}`} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
            {t.id !== 'all' && <span className="dot" style={{ background: STATUS[t.id].color }}></span>}
            {t.label} · {counts[t.id] || 0}
          </button>
        ))}
      </div>

      {loading ? (
        <Loader text="Wczytywanie zapisanych ofert..." />
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-title">Nic tu jeszcze nie ma</span>
          <span className="muted">Zapisz ofertę lub oznacz aplikację na stronie oferty.</span>
        </div>
      ) : (
        <div className="t-wrap">
          <table className="t">
            <thead>
              <tr>
                <th scope="col" style={{ width: '36%' }}>Oferta</th>
                <th scope="col" style={{ width: '10%' }}>Dopas.</th>
                <th scope="col" style={{ width: '19%' }}>Status</th>
                <th scope="col" style={{ width: '23%' }}>Następny krok</th>
                <th scope="col" style={{ width: '12%' }}>Zmiana</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(({ job: j, status }) => (
                <tr key={j.id}>
                  <td>
                    <span className="cell">
                      <button type="button" className="tt" onClick={() => onOpenJob(j, filtered.map(r => r.job), 'Aplikacje')}>{j.title}</button>
                      <span className="meta">{[j.company, j.location].filter(Boolean).join(' · ')}</span>
                    </span>
                  </td>
                  <td><span style={{ fontWeight: 700, color: j.match >= 80 ? 'var(--accent)' : 'var(--muted)' }}>{j.match}%</span></td>
                  <td className="status-cell">
                    <button type="button" className="stbtn" aria-haspopup="menu" aria-expanded={menuFor === j.id}
                      onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === j.id ? null : j.id); }}>
                      <span className="dot" style={{ background: STATUS[status].color }}></span>
                      <span style={{ flex: 1 }}>{STATUS[status].label}</span>
                      <Icon.Chevron />
                    </button>
                    {menuFor === j.id && (
                      <div className="status-menu" role="menu">
                        {STATUS_ORDER.map(key => (
                          <button key={key} type="button" role="menuitem" className={`menu-item ${status === key ? 'is-on' : ''}`} onClick={() => changeStatus(j.id, key)}>
                            <span className="dot" style={{ background: STATUS[key].color }}></span>{STATUS[key].label}
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                  <td><span style={{ fontSize: 13 }}>{NEXT_STEP[status]}</span></td>
                  <td><span className="hint" style={{ fontSize: 13 }}>{dates[j.id] ? relTime(dates[j.id]) : '—'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint" style={{ textAlign: 'center', fontSize: 13 }}>Status zmieniasz tutaj albo na stronie oferty. Każdą zmianę można cofnąć.</p>
    </>
  );
}

// ============ Ustawienia ============
function SettingsPage({ user, theme, onThemeChange, onLogout, onToast, fetchWithAuth, onUserPatch, isEmployer = false }) {
  const { visible, busy: visibleBusy, toggle: toggleVisible } = useVisibility({ user, fetchWithAuth, onUserPatch, onToast });
  const [pwOpen, setPwOpen] = useStateH(false);
  const [pwCurrent, setPwCurrent] = useStateH('');
  const [pwNew, setPwNew] = useStateH('');
  const [pwConfirm, setPwConfirm] = useStateH('');
  const [pwError, setPwError] = useStateH('');
  const [pwSuccess, setPwSuccess] = useStateH(false);
  const [savedSearches, setSavedSearches] = useSharedLocal('ns_saved_searches', []);
  const [threshold, setThreshold] = useSharedLocal('ns_notif_threshold', 70);
  const [emailDigest, setEmailDigest] = useSharedLocal('ns_email_digest', true);

  const toggleSearchNotify = (id) => setSavedSearches(prev => prev.map(s => s.id === id ? { ...s, notify: !s.notify } : s));
  const removeSearch = (id) => setSavedSearches(prev => prev.filter(s => s.id !== id));

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwError(''); setPwSuccess(false);

    if (!pwCurrent || !pwNew || !pwConfirm) { setPwError('Wypełnij wszystkie pola.'); return; }
    if (pwNew !== pwConfirm) { setPwError('Nowe hasła nie są identyczne.'); return; }
    if (pwNew.length < 8) { setPwError('Nowe hasło musi mieć min. 8 znaków.'); return; }

    try {
      const token = localStorage.getItem('access_token');
      const res = await fetch(`${window.API_BASE}/api/users/change-password/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ old_password: pwCurrent, new_password: pwNew })
      });
      const data = await res.json();
      if (!res.ok) {
        const errorMsg = data.old_password?.[0] || data.new_password?.[0] || 'Nie udało się zmienić hasła.';
        throw new Error(errorMsg);
      }
      setPwSuccess(true);
      setPwCurrent(''); setPwNew(''); setPwConfirm('');
    } catch (err) {
      setPwError(err.message);
    }
  };

  const SRow = ({ label, hint, children }) => (
    <div className="srow2">
      <div className="srow2-text"><span className="label">{label}</span>{hint && <span className="hint">{hint}</span>}</div>
      {children}
    </div>
  );

  return (
    <>
      <PageHead title="Ustawienia">
        <span className="muted">{isEmployer ? 'Wygląd i konto.' : 'Powiadomienia, prywatność i konto.'}</span>
      </PageHead>

      {!isEmployer && (
        <section className="panel" aria-label="Alerty i powiadomienia">
          <div className="ph"><h2 className="h2-md">Alerty i powiadomienia</h2></div>
          {savedSearches.length === 0 && (
            <SRow label="Zapisane wyszukiwania" hint="Brak zapisanych wyszukiwań. Użyj „Zapisz jako alert” na liście ofert." />
          )}
          {savedSearches.map(s => (
            <SRow key={s.id} label={s.q} hint={`Zapisane wyszukiwanie${s.format && s.format !== 'all' ? ` · ${s.format}` : ''} · ${s.minMatch}%+`}>
              <div className="row gap-10">
                <button type="button" className="ico plain" aria-label={`Usuń alert ${s.q}`} onClick={() => removeSearch(s.id)}><Icon.X /></button>
                <Toggle on={!!s.notify} label={`Powiadomienia: ${s.q}`} onClick={() => toggleSearchNotify(s.id)} />
              </div>
            </SRow>
          ))}
          <SRow label="Powiadamiaj od dopasowania" hint="Niżej nie będziemy przeszkadzać">
            <div className="seg" role="group" aria-label="Próg">
              {[70, 80, 90].map(v => (
                <button key={v} type="button" className={threshold === v ? 'on' : ''} aria-pressed={threshold === v} onClick={() => setThreshold(v)}>{v}%</button>
              ))}
            </div>
          </SRow>
          <SRow label="Podsumowanie na e-mail" hint="Najlepsze nowe oferty raz dziennie, tylko gdy są nowe">
            <Toggle on={emailDigest} label="Podsumowanie na e-mail" onClick={() => setEmailDigest(v => !v)} />
          </SRow>
        </section>
      )}

      {!isEmployer && (
        <section className="panel" aria-label="Prywatność">
          <div className="ph"><h2 className="h2-md">Prywatność</h2></div>
          <SRow label="Widoczny dla pracodawców" hint="Firmy widzą anonimową kartę. Imię, e-mail i CV dopiero po Twojej zgodzie.">
            <Toggle on={visible} label="Widoczny dla pracodawców" disabled={visibleBusy} onClick={toggleVisible} />
          </SRow>
          <p className="panel-note">Dopasowanie liczy formuła; AI tylko rekomenduje — decyzję podejmuje człowiek.</p>
        </section>
      )}

      <section className="panel" aria-label="Wygląd">
        <div className="ph"><h2 className="h2-md">Wygląd</h2></div>
        <SRow label="Motyw" hint="Ciemny jest wygodniejszy wieczorem">
          <div className="seg" role="group" aria-label="Motyw">
            <button type="button" className={theme === 'light' ? 'on' : ''} aria-pressed={theme === 'light'} onClick={() => onThemeChange('light')}><Icon.Sun width={14} height={14} />Jasny</button>
            <button type="button" className={theme === 'dark' ? 'on' : ''} aria-pressed={theme === 'dark'} onClick={() => onThemeChange('dark')}><Icon.Moon width={14} height={14} />Ciemny</button>
          </div>
        </SRow>
      </section>

      <section className="panel" aria-label="Konto">
        <div className="ph"><h2 className="h2-md">Konto</h2></div>
        <SRow label={user.name || user.username || 'Konto'} hint={user.email} />
        <SRow label="Zmień hasło" hint="Zaktualizuj hasło do konta">
          <button className="dd" type="button" onClick={() => { setPwOpen(o => !o); setPwError(''); setPwSuccess(false); }}>
            {pwOpen ? 'Anuluj' : 'Zmień'}
          </button>
        </SRow>
        {pwOpen && (
          <form onSubmit={handlePasswordSubmit} className="pw-form">
            <input className="input" type="password" placeholder="Aktualne hasło" aria-label="Aktualne hasło" value={pwCurrent} onChange={e => setPwCurrent(e.target.value)} autoComplete="current-password" />
            <input className="input" type="password" placeholder="Nowe hasło" aria-label="Nowe hasło" value={pwNew} onChange={e => setPwNew(e.target.value)} autoComplete="new-password" />
            <input className="input" type="password" placeholder="Potwierdź nowe hasło" aria-label="Potwierdź nowe hasło" value={pwConfirm} onChange={e => setPwConfirm(e.target.value)} autoComplete="new-password" />
            {pwError && <div className="auth2-error">{pwError}</div>}
            {pwSuccess && <div className="pw-ok">Hasło zmienione.</div>}
            <button className="btn btn-primary" type="submit">Zapisz nowe hasło</button>
          </form>
        )}
        <SRow label="Wyloguj się" hint="Na tym urządzeniu">
          <button type="button" className="dd" onClick={onLogout}>Wyloguj</button>
        </SRow>
      </section>
    </>
  );
}

// ============ Zaproszenia (candidate side) ============
const INVITE_KIND_LABEL = { interview: 'Rozmowa', test: 'Test' };
const INVITE_STATUS_LABEL = {
  pending:   { label: 'Oczekuje',  color: 'var(--st-interview)' },
  accepted:  { label: 'Przyjęte',  color: 'var(--st-offer)' },
  declined:  { label: 'Odrzucone', color: 'var(--st-rejected)' },
  withdrawn: { label: 'Wycofane',  color: 'var(--st-saved)' }
};
const EXP_LABEL_I = { junior: 'Junior', middle: 'Mid-level', senior: 'Senior', lead: 'Lead / Expert' };
const FORMAT_LABEL_I = { remote: 'Zdalnie', hybrid: 'Hybrydowo', office: 'Biuro', relocation: 'Otwarty na relokację' };

function InvitationsPage({ user, profile, fetchWithAuth, onToast, onChanged, onUserPatch }) {
  const [items, setItems] = useStateH([]);
  const [loading, setLoading] = useStateH(true);
  const [busyId, setBusyId] = useStateH(null);
  const [confirmFor, setConfirmFor] = useStateH(null);
  const [cvText, setCvText] = useStateH('');
  const { visible, busy: visibleBusy, toggle: toggleVisible } = useVisibility({ user, fetchWithAuth, onUserPatch, onToast });

  const load = () => {
    setLoading(true);
    return fetchWithAuth(`${window.API_BASE}/api/users/invitations/`)
      .then(res => res.ok ? res.json() : Promise.reject())
      .then(data => { setItems(Array.isArray(data) ? data : []); onChanged && onChanged(data); })
      .catch(() => onToast('Nie udało się wczytać zaproszeń.'))
      .finally(() => setLoading(false));
  };

  useEffectH(() => {
    load();
    fetchWithAuth(`${window.API_BASE}/api/users/my-cv/`)
      .then(res => res.ok ? res.json() : null)
      .then(data => setCvText((data && data.cv_text) || ''))
      .catch(() => {});
  }, []);

  const respond = async (inv, accept) => {
    setBusyId(inv.id);
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/users/invitations/${inv.id}/respond/`, {
        method: 'POST',
        body: JSON.stringify({ accept })
      });
      if (res.ok) {
        const updated = await res.json();
        const next = items.map(i => i.id === inv.id ? updated : i);
        setItems(next);
        onChanged && onChanged(next);
        onToast(accept ? `Przyjęto zaproszenie od ${inv.company}. Firma zobaczy Twój pełny profil.` : `Odrzucono zaproszenie od ${inv.company}.`);
      } else if (res.status === 409) {
        onToast('Na to zaproszenie już odpowiedziano.');
        load();
      } else {
        onToast('Nie udało się zapisać odpowiedzi. Spróbuj ponownie.');
      }
    } catch (err) {
      onToast('Brak połączenia z serwerem.');
    } finally {
      setBusyId(null);
      setConfirmFor(null);
    }
  };

  const shared = [
    ['Imię i nazwisko', user.name || user.username || '—'],
    ['E-mail', user.email || '—'],
    ['Stanowisko', profile.role || '—'],
    ['Poziom', EXP_LABEL_I[profile.experience] || '—'],
    ['Formaty pracy', (profile.formats || []).map(f => FORMAT_LABEL_I[f] || f).join(', ') || '—'],
    ['Umiejętności', (profile.skills || []).join(', ') || '—'],
    ['CV', cvText ? `Tak (${cvText.length} znaków)` : 'Brak dodanego CV']
  ];

  const pendingItems = items.filter(i => i.status === 'pending');
  const earlier = items.filter(i => i.status !== 'pending');

  const InviteCard = ({ inv }) => {
    const st = INVITE_STATUS_LABEL[inv.status] || INVITE_STATUS_LABEL.pending;
    return (
      <article className="card" style={{ gap: 12 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div className="col" style={{ gap: 2 }}>
            <span className="row gap-8"><strong style={{ fontSize: 16 }}>{inv.company}</strong><span className="kind">{INVITE_KIND_LABEL[inv.kind] || inv.kind}</span></span>
            <span className="meta">{inv.job_title}</span>
          </div>
          <span className="st"><span className="dot" style={{ background: st.color }}></span>{st.label}</span>
        </div>
        {inv.message && <p className="inv-msg">„{inv.message}”</p>}
        {inv.status === 'pending' && (
          <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" style={{ height: 40 }} disabled={busyId === inv.id} onClick={() => setConfirmFor(inv)}>Przyjmij</button>
            <button type="button" className="btn btn-ghost" style={{ height: 40 }} disabled={busyId === inv.id} onClick={() => respond(inv, false)}>Odrzuć</button>
            <span className="hint" style={{ alignSelf: 'center' }}>Po przyjęciu firma zobaczy Twoje imię, e-mail i CV.</span>
          </div>
        )}
      </article>
    );
  };

  return (
    <>
      <PageHead title="Zaproszenia">
        <strong>{pendingItems.length} {plural(pendingItems.length, 'czeka', 'czekają', 'czeka')} na odpowiedź</strong>
        <span className="muted"> · firmy znalazły Cię po anonimowym profilu</span>
      </PageHead>

      <div className="split" style={{ gap: 24 }}>
        <div className="split-main">
          {loading && <Loader text="Wczytywanie zaproszeń…" />}
          {!loading && items.length === 0 && (
            <div className="empty-state">
              <div className="empty-state-title">Brak zaproszeń</div>
              <span className="muted">Włącz „Widoczny dla pracodawców”, aby pracodawcy mogli Cię znaleźć.</span>
            </div>
          )}
          {pendingItems.length > 0 && (
            <>
              <h2 className="h2-md">Czeka na Ciebie</h2>
              {pendingItems.map(inv => <InviteCard key={inv.id} inv={inv} />)}
            </>
          )}
          {earlier.length > 0 && (
            <>
              <h2 className="h2-md" style={{ marginTop: pendingItems.length ? 10 : 0 }}>Wcześniej</h2>
              {earlier.map(inv => <InviteCard key={inv.id} inv={inv} />)}
            </>
          )}
        </div>

        <aside className="split-side">
          <section className="card" aria-labelledby="h-vis">
            <div className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
              <h2 id="h-vis" className="h2-md">Widoczny dla pracodawców</h2>
              <Toggle on={visible} label="Widoczny dla pracodawców" disabled={visibleBusy} onClick={toggleVisible} />
            </div>
            <p className="muted" style={{ fontSize: 13 }}>Firmy widzą tylko anonimową kartę:</p>
            <ul className="privacy-list">
              <li>poziom i umiejętności,</li>
              <li>krótkie podsumowanie,</li>
              <li>dopasowanie do ich oferty.</li>
            </ul>
            <p className="muted" style={{ fontSize: 13 }}>Imię, e-mail i CV — dopiero gdy przyjmiesz zaproszenie.</p>
            <p className="note-line"><Icon.Shield style={{ flexShrink: 0 }} />AI tylko rekomenduje — decyzję podejmuje człowiek.</p>
          </section>
        </aside>
      </div>

      {confirmFor && (
        <div className="modal-overlay" onClick={() => setConfirmFor(null)}>
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="h-confirm" onClick={(e) => e.stopPropagation()}>
            <h2 id="h-confirm" style={{ fontSize: 22 }}>Co zobaczy {confirmFor.company}</h2>
            <p className="muted" style={{ fontSize: 13, margin: '8px 0 14px' }}>
              Po przyjęciu zaproszenia firma zobaczy Twój pełny profil. Do tej pory widziała tylko anonimową kartę.
            </p>
            <div className="info-rows">
              {shared.map(([label, value]) => (
                <div key={label} className="info-row"><span>{label}</span><span>{value}</span></div>
              ))}
            </div>
            <p className="muted" style={{ fontSize: 12, margin: '12px 0 0' }}>
              Dostęp działa, dopóki Twój profil jest widoczny dla pracodawców. Możesz to wyłączyć w Ustawieniach.
            </p>
            <div className="row gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmFor(null)}>Anuluj</button>
              <button type="button" className="btn btn-primary" disabled={busyId === confirmFor.id}
                onClick={() => respond(confirmFor, true)}>Przyjmij i udostępnij</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ============ Rekomendacje — fullscreen vertical feed ============
function RecommendationsFeed({ jobs = [], mySkills = [], savedIds, onSave, onClose, onOpenJob }) {
  const [hidden, hideJob] = useHiddenJobs();
  const [tab, setTab] = useStateH('all'); // all | new

  const cards = useMemoH(() => {
    let list = [...jobs].sort((a, b) => b.match - a.match);
    if (tab === 'new') list = list.filter(j => j.featured);
    return list.slice(0, 40);
  }, [jobs, tab]);

  useEffectH(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (cards.length === 0) {
    return (
      <div className="feed-overlay">
        <div className="feed-scroll" style={{ display: 'flex' }}>
          <div className="feed-slide">
            <div className="feed-empty">
              <h2>Brak ofert do pokazania</h2>
              <span style={{ color: '#B7BFBA' }}>Wróć, gdy pojawią się nowe dopasowania.</span>
              <button type="button" className="btn btn-ghost" onClick={onClose} style={{ color: '#F3F5F4', borderColor: 'rgba(255,255,255,0.2)' }}>Zamknij</button>
            </div>
          </div>
        </div>
        <button type="button" className="feed-close" aria-label="Zamknij" style={{ position: 'absolute', top: 16, right: 24 }} onClick={onClose}><Icon.X /></button>
      </div>
    );
  }

  return (
    <div className="feed-overlay">
      <div className="feed-scroll">
        {cards.map((c) => {
          const { have, miss } = splitSkills(c, mySkills);
          const isHidden = hidden.includes(c.id);
          const isSaved = savedIds.includes(c.id);
          return (
            <section key={c.id} className="feed-slide">
              <div className="feed-slide-inner">
                <div className={`feed-card ${isHidden ? 'is-hidden-dim' : ''}`}>
                  <span className="feed-reason"><Icon.Spark width={12} height={12} />Dopasowano do Twojego profilu</span>
                  <div className="feed-match">
                    <span className="pct">{c.match}%</span>
                    <span className="lbl">dopasowania</span>
                  </div>
                  <h2 className="feed-title">{c.title}</h2>
                  <span className="feed-meta">{[c.company, c.location, c.type, c.posted].filter(Boolean).join(' · ')}</span>
                  <span className="feed-salary">{c.salary}</span>
                  <div className="feed-skills">
                    {have.slice(0, 4).map(k => <span key={k} className="feed-skill-have"><Icon.Check width={12} height={12} />{k}</span>)}
                    {miss.slice(0, 3).map(k => <span key={k} className="feed-skill-miss">{k}</span>)}
                  </div>
                  <p className="feed-why">{c.why}</p>
                  {c.featured && <div className="feed-badges"><span>NOWA</span></div>}
                  {isHidden && <div className="feed-hidden-overlay">Ukryto — pokażemy mniej takich ofert</div>}
                </div>
                <div className="feed-actions">
                  <button type="button" className="feed-action-btn" onClick={() => onSave(c.id)}>
                    <span className={`circle ${isSaved ? 'is-mint' : ''}`}>{isSaved ? <Icon.Check width={20} height={20} /> : <Icon.Plus width={20} height={20} />}</span>
                    <span className="lbl">{isSaved ? 'Zapisano' : 'Zapisz'}</span>
                  </button>
                  <button type="button" className="feed-action-btn" onClick={() => hideJob(c.id)}>
                    <span className="circle"><Icon.X width={20} height={20} /></span><span className="lbl">Nie dla mnie</span>
                  </button>
                  <button type="button" className="feed-action-btn" onClick={() => onOpenJob(c)}>
                    <span className="circle" style={{ fontWeight: 700, fontSize: 18 }}>i</span><span className="lbl">Szczegóły</span>
                  </button>
                  <button type="button" className="feed-action-btn" onClick={() => c.url && window.open(c.url, '_blank')}>
                    <span className="circle is-light"><Icon.External width={20} height={20} /></span><span className="lbl">Aplikuj</span>
                  </button>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      <div className="feed-topbar">
        <Logo size={22} dark />
        <div className="feed-tabs">
          <button type="button" className={tab === 'all' ? 'is-on' : ''} onClick={() => setTab('all')}>Wszystkie</button>
          <button type="button" className={tab === 'new' ? 'is-on' : ''} onClick={() => setTab('new')}>Nowe</button>
        </div>
        <div className="row gap-12">
          <span className="feed-counter">{cards.length} ofert</span>
          <button type="button" className="feed-close" aria-label="Zamknij" onClick={onClose}><Icon.X /></button>
        </div>
      </div>
      <div className="feed-hints">↑ ↓ przewijaj · ESC zamknij</div>
    </div>
  );
}

Object.assign(window, { HomePage, SearchPage, ProfilePage, PublicProfilePage, SavedPage, SettingsPage, InvitationsPage, RecommendationsFeed, PageHead, Toggle, COLLECTIONS, APP_TABS, readLocal, writeLocal, useJobStatuses, useHiddenJobs, useViewedJobs });
