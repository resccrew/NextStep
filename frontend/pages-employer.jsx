/* global React, Icon, Loader, ErrorState, EMPLOYER_STATUS, PageHead, MatchCol, plural, relTime */
const { useState: useStateE, useEffect: useEffectE, useRef: useRefE, useCallback: useCallbackE } = React;

const AI_DISCLAIMER_FALLBACK = 'AI tylko rekomenduje — decyzję podejmuje człowiek.';
const LEVEL_LABEL = { junior: 'Junior', middle: 'Mid-level', senior: 'Senior', lead: 'Lead / Expert' };
const FORMAT_LABEL_E = { remote: 'Zdalnie', hybrid: 'Hybrydowo', office: 'Biuro', relocation: 'Otwarty na relokację' };
const INVITE_STATUS = {
  pending:   { label: 'Zaproszenie wysłane', color: 'var(--st-interview)' },
  accepted:  { label: 'Zaakceptowane',       color: 'var(--st-offer)' },
  declined:  { label: 'Odrzucone',           color: 'var(--st-rejected)' },
  withdrawn: { label: 'Wycofane',            color: 'var(--st-saved)' }
};
const POLL_EVERY_MS = 3000;
const MAX_CANDIDATE_POLLS = 10;
const PAGE_SIZE = 50;

async function readJson(res) {
  try { return await res.json(); } catch (e) { return {}; }
}

// ============ Banner (verification states) ============
function CompanyStatusBanner({ company }) {
  if (!company || company.status === 'verified') return null;
  const rejected = company.status === 'rejected';
  return (
    <div className={`status-banner ${rejected ? 'is-rejected' : 'is-pending'}`} role="status">
      <span className="dot" style={{ background: EMPLOYER_STATUS[company.status].color, width: 10, height: 10 }}></span>
      <span>
        {rejected
          ? 'Weryfikacja konta została odrzucona. Skontaktuj się z nami, jeśli to pomyłka.'
          : 'Konto czeka na weryfikację. Zwykle potwierdzamy ręcznie w ciągu 1 dnia roboczego.'}
      </span>
    </div>
  );
}

// ============ Profil firmy ============
function CompanyProfilePage({ company, loading, fetchWithAuth, onCreated, onToast }) {
  const [name, setName] = useStateE('');
  const [saving, setSaving] = useStateE(false);
  const [error, setError] = useStateE('');

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) { setError('Podaj nazwę firmy.'); return; }
    setSaving(true); setError('');
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/employers/profile/`, {
        method: 'POST',
        body: JSON.stringify({ company_name: name.trim() })
      });
      const data = await readJson(res);
      if (res.status === 201 || res.status === 200) {
        onCreated(data);
        onToast('Profil firmy utworzony. Czeka na weryfikację.');
      } else if (res.status === 409) {
        setError(data.detail || 'Profil pracodawcy już istnieje.');
      } else {
        setError((data.company_name && data.company_name[0]) || data.detail || 'Nie udało się utworzyć profilu.');
      }
    } catch (err) {
      onToast('Brak połączenia z serwerem. Spróbuj ponownie.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Loader text="Wczytywanie profilu firmy…" />;

  if (!company) {
    return (
      <>
        <PageHead title="Profil firmy">
          <span className="muted">Podaj nazwę firmy, aby zacząć. Konto zweryfikujemy ręcznie.</span>
        </PageHead>
        <form className="card card-lg form-card" onSubmit={submit}>
          <div className="field">
            <label htmlFor="company-name" className="field-label">Nazwa firmy</label>
            <input id="company-name" className="input" value={name} onChange={(e) => setName(e.target.value)}
              placeholder="np. Acme Software" maxLength={255} />
            <span className="field-hint">Oferty firmy o tej nazwie będziesz mógł powiązać po weryfikacji.</span>
          </div>
          {error && <div className="auth2-error">{error}</div>}
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Zapisywanie…' : 'Utwórz profil firmy'}
          </button>
        </form>
      </>
    );
  }

  const st = EMPLOYER_STATUS[company.status] || EMPLOYER_STATUS.pending;
  return (
    <>
      <PageHead title="Profil firmy"><span className="muted">Dane konta pracodawcy.</span></PageHead>
      <CompanyStatusBanner company={company} />
      <section className="panel" aria-label="Dane firmy">
        <div className="srow2">
          <div className="srow2-text"><span className="label">{company.company}</span><span className="hint">Nazwa firmy</span></div>
          <span className="st"><span className="dot" style={{ background: st.color }}></span>{st.label}</span>
        </div>
        <div className="srow2">
          <div className="srow2-text"><span className="label">Utworzono</span><span className="hint">{company.created_at ? new Date(company.created_at).toLocaleDateString('pl-PL') : '—'}</span></div>
        </div>
      </section>
    </>
  );
}

// ============ Oferty firmy ============
function CompanyJobsPage({ company, fetchWithAuth, onToast, onOpenCandidates }) {
  const [jobs, setJobs] = useStateE([]);
  const [loading, setLoading] = useStateE(true);
  const [busyId, setBusyId] = useStateE(null);
  const verified = company && company.status === 'verified';

  const load = useCallbackE(async () => {
    setLoading(true);
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/employers/jobs/`);
      if (res.ok) {
        const data = await readJson(res);
        setJobs(data.results || []);
      } else {
        onToast('Nie udało się wczytać ofert firmy.');
      }
    } catch (err) {
      onToast('Brak połączenia z serwerem.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffectE(() => { if (verified) load(); else setLoading(false); }, [verified]);

  const setLinked = async (job, link) => {
    setBusyId(job.id);
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/employers/jobs/${job.id}/${link ? 'link' : 'unlink'}/`, { method: 'POST' });
      const data = await readJson(res);
      if (res.ok) {
        setJobs(prev => prev.map(j => j.id === job.id ? { ...j, ...data } : j));
        onToast(link ? 'Oferta powiązana. Szukamy kandydatów.' : 'Oferta odpięta.', 'Cofnij', () => setLinked(job, !link));
      } else {
        onToast(data.detail || 'Nie udało się zmienić powiązania oferty.');
      }
    } catch (err) {
      onToast('Brak połączenia z serwerem.');
    } finally {
      setBusyId(null);
    }
  };

  const linkedCount = jobs.filter(j => j.linked).length;

  return (
    <>
      <PageHead title="Oferty firmy">
        {verified && !loading
          ? <><strong>{jobs.length} {plural(jobs.length, 'oferta', 'oferty', 'ofert')}</strong><span className="muted"> · {linkedCount} powiązanych z NextStep</span></>
          : <span className="muted">Powiąż ofertę z NextStep, aby zobaczyć dopasowanych kandydatów.</span>}
      </PageHead>
      <CompanyStatusBanner company={company} />
      {!company && (
        <div className="empty-state">
          <div className="empty-state-title">Najpierw utwórz profil firmy</div>
          <span className="muted">Przejdź do zakładki „Profil firmy”.</span>
        </div>
      )}
      {company && !verified && (
        <div className="empty-state">
          <div className="empty-state-title">Oferty będą dostępne po weryfikacji</div>
          <span className="muted">Do tego czasu nie możesz powiązać ofert ani przeglądać kandydatów.</span>
        </div>
      )}
      {verified && loading && <Loader text="Wczytywanie ofert…" />}
      {verified && !loading && jobs.length === 0 && (
        <div className="empty-state">
          <div className="empty-state-title">Brak ofert firmy {company.company}</div>
          <span className="muted">Oferty pojawią się, gdy trafią do naszej bazy.</span>
        </div>
      )}
      {verified && !loading && jobs.length > 0 && (
        <section className="panel" aria-label="Oferty firmy">
          {jobs.map(job => (
            <div key={job.id} className="job" style={{ flexWrap: 'wrap' }}>
              <div className="jm" style={{ flex: '1 1 280px', gap: 4 }}>
                <div className="jt-line">
                  <span className="jt">{job.title}</span>
                  {job.linked && <span className="badge badge-outline">Powiązana</span>}
                </div>
                <div className="meta">
                  {[job.location, job.work_mode, LEVEL_LABEL[job.experience_level], job.salary].filter(Boolean).join(' · ') || 'Brak szczegółów'}
                </div>
                {(job.required_skills && job.required_skills.length > 0) && (
                  <div className="sk"><span className="have">Wymagane: {job.required_skills.join(', ')}</span></div>
                )}
              </div>
              <div className="row gap-8">
                {job.linked && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpenCandidates(job)}>
                    Kandydaci dla Ciebie
                  </button>
                )}
                <button type="button" className="dd" disabled={busyId === job.id}
                  onClick={() => setLinked(job, !job.linked)}>
                  {job.linked ? 'Odepnij' : 'Powiąż'}
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

// ============ Candidate card ============
function CandidateCard({ card, onInvite, onViewProfile }) {
  const st = card.invitation_status ? INVITE_STATUS[card.invitation_status] : null;
  const have = card.matched_skills || [];
  const miss = card.missing_skills || [];
  const canInvite = !['pending', 'accepted'].includes(card.invitation_status);
  return (
    <div className="job" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
      <MatchCol value={card.match_percent} />
      <div className="jm" style={{ flex: '1 1 280px', gap: 5 }}>
        <div className="jt-line">
          <span className="jt">Kandydat anonimowy</span>
          {card.level && <span className="kind">{LEVEL_LABEL[card.level] || card.level}</span>}
          {card.certificate_grade && <span className="badge badge-outline">Certyfikat {card.certificate_grade}</span>}
        </div>
        <div className="sk">
          {have.length > 0 && <span className="have">✓ {have.join(', ')}</span>}
          {miss.length > 0 && <span className="miss">{have.length > 0 ? ' · ' : ''}brak: {miss.join(', ')}</span>}
          {have.length === 0 && miss.length === 0 && <span className="miss">Brak danych o umiejętnościach</span>}
        </div>
        {card.ai_summary && <div className="candidate-summary">{card.ai_summary}</div>}
        {st && <span className="st" style={{ fontSize: 12, color: 'var(--muted)' }}><span className="dot" style={{ background: st.color }}></span>{st.label}</span>}
      </div>
      <div className="candidate-actions">
        {card.invitation_status === 'accepted' && (
          <button type="button" className="btn btn-sec btn-sm" onClick={() => onViewProfile(card)}>Zobacz pełny profil</button>
        )}
        <button type="button" className="btn btn-sec btn-sm" disabled={!canInvite} onClick={() => onInvite(card)}>
          Zaproś na rozmowę
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled title="Wkrótce — testy SkillProof">
          Zaproś do testu
        </button>
      </div>
    </div>
  );
}

// ============ Invite modal ============
function InviteModal({ card, fetchWithAuth, jobId, onClose, onSent, onToast }) {
  const [message, setMessage] = useStateE('');
  const [sending, setSending] = useStateE(false);

  const send = async () => {
    setSending(true);
    try {
      const res = await fetchWithAuth(`${window.API_BASE}/api/employers/jobs/${jobId}/candidates/${card.candidate_id}/invite/`, {
        method: 'POST',
        body: JSON.stringify({ kind: 'interview', message: message.trim() })
      });
      const data = await readJson(res);
      if (res.status === 201) {
        onSent(card.candidate_id, 'pending');
        onToast('Zaproszenie wysłane.');
        onClose();
      } else if (res.status === 409) {
        if (data.invitation_status) onSent(card.candidate_id, data.invitation_status);
        onToast(data.detail || 'Zaproszenie już istnieje.');
        onClose();
      } else if (res.status === 404) {
        onToast('Kandydat nie jest już dostępny.');
        onClose();
      } else {
        onToast((data.message && data.message[0]) || data.detail || 'Nie udało się wysłać zaproszenia.');
      }
    } catch (err) {
      onToast('Brak połączenia z serwerem.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-small" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 style={{ fontSize: 22 }}>Zaproś na rozmowę</h2>
          <button type="button" onClick={onClose} className="ico plain" aria-label="Zamknij"><Icon.X /></button>
        </div>
        <p className="muted" style={{ fontSize: 13, margin: '8px 0 14px' }}>
          Kandydat zobaczy nazwę firmy, ofertę i Twoją wiadomość. Twoje dane osobowe zobaczysz dopiero po jego zgodzie.
        </p>
        <label className="field">
          <span className="field-label">Wiadomość (opcjonalnie)</span>
          <textarea className="input" rows={5} maxLength={1000} value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Krótko opisz, dlaczego zapraszasz tego kandydata." />
          <span className="field-hint">{message.length}/1000</span>
        </label>
        <div className="row gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Anuluj</button>
          <button type="button" className="btn btn-primary" disabled={sending} onClick={send}>
            {sending ? 'Wysyłanie…' : 'Wyślij zaproszenie'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============ Full profile modal (only after consent) ============
function FullProfileModal({ card, jobId, fetchWithAuth, onClose }) {
  const [state, setState] = useStateE({ loading: true, data: null, error: '' });

  useEffectE(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithAuth(`${window.API_BASE}/api/employers/jobs/${jobId}/candidates/${card.candidate_id}/profile/`);
        const data = await readJson(res);
        if (cancelled) return;
        if (res.ok) setState({ loading: false, data, error: '' });
        else if (res.status === 403) setState({ loading: false, data: null, error: 'Kandydat wycofał zgodę lub ukrył profil.' });
        else setState({ loading: false, data: null, error: 'Nie udało się wczytać profilu.' });
      } catch (err) {
        if (!cancelled) setState({ loading: false, data: null, error: 'Brak połączenia z serwerem.' });
      }
    })();
    return () => { cancelled = true; };
  }, [card.candidate_id]);

  const d = state.data;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 style={{ fontSize: 22 }}>Pełny profil kandydata</h2>
          <button type="button" onClick={onClose} className="ico plain" aria-label="Zamknij"><Icon.X /></button>
        </div>
        {state.loading && <Loader text="Wczytywanie…" />}
        {state.error && <div className="auth2-error" style={{ marginTop: 14 }}>{state.error}</div>}
        {d && (
          <div className="col gap-16" style={{ marginTop: 16 }}>
            <div className="info-rows">
              {[
                ['Imię i nazwisko', d.name],
                ['E-mail', d.email],
                ['Stanowisko', d.role || '—'],
                ['Poziom', LEVEL_LABEL[d.experience] || d.experience || '—'],
                ['Formaty pracy', (d.formats || []).map(f => FORMAT_LABEL_E[f] || f).join(', ') || '—'],
                ['Oczekiwania', d.salary ? `${d.salary} PLN` : '—']
              ].map(([label, value]) => (
                <div key={label} className="info-row">
                  <span>{label}</span><span>{value}</span>
                </div>
              ))}
            </div>
            <div className="col gap-8">
              <span className="eyebrow">Umiejętności</span>
              <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
                {(d.skills || []).map(s => <span key={s} className="chip-n">{s}</span>)}
                {(!d.skills || d.skills.length === 0) && <span className="muted">Brak</span>}
              </div>
            </div>
            <div className="col gap-8">
              <span className="eyebrow">CV</span>
              <div className="cv-box">{d.cv_text || 'Kandydat nie dodał CV.'}</div>
            </div>
            <p className="ai-disclaimer">{d.ai_disclaimer || AI_DISCLAIMER_FALLBACK}</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ============ Kandydaci dla Ciebie ============
function CandidatesPage({ job, fetchWithAuth, onToast, onBack }) {
  const [items, setItems] = useStateE([]);
  const [count, setCount] = useStateE(0);
  const [status, setStatus] = useStateE('loading'); // loading | computing | ready | stalled | error
  const [loadingMore, setLoadingMore] = useStateE(false);
  const [disclaimer, setDisclaimer] = useStateE(AI_DISCLAIMER_FALLBACK);
  const [inviteFor, setInviteFor] = useStateE(null);
  const [profileFor, setProfileFor] = useStateE(null);
  const pollsRef = useRefE(0);
  const timerRef = useRefE(null);

  const fetchPage = useCallbackE(async (offset) => {
    const res = await fetchWithAuth(`${window.API_BASE}/api/employers/jobs/${job.id}/candidates/?limit=${PAGE_SIZE}&offset=${offset}`);
    if (!res.ok) {
      const err = new Error('http');
      err.status = res.status;
      throw err;
    }
    return readJson(res);
  }, [job.id]);

  const loadFirst = useCallbackE(async () => {
    clearTimeout(timerRef.current);
    try {
      const data = await fetchPage(0);
      if (data.ai_disclaimer) setDisclaimer(data.ai_disclaimer);
      if (data.status === 'computing') {
        setItems([]); setCount(0);
        if (pollsRef.current >= MAX_CANDIDATE_POLLS) {
          setStatus('stalled');
          return;
        }
        pollsRef.current += 1;
        setStatus('computing');
        timerRef.current = setTimeout(loadFirst, POLL_EVERY_MS);
        return;
      }
      setItems(data.candidates || []);
      setCount(data.count || 0);
      setStatus('ready');
    } catch (err) {
      setStatus('error');
      onToast(err.status === 403 ? 'Brak dostępu. Konto pracodawcy musi być zweryfikowane.' : 'Nie udało się wczytać kandydatów.');
    }
  }, [fetchPage]);

  const refresh = () => { pollsRef.current = 0; setStatus('loading'); loadFirst(); };

  useEffectE(() => {
    pollsRef.current = 0;
    setStatus('loading');
    loadFirst();
    return () => clearTimeout(timerRef.current);
  }, [job.id]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const data = await fetchPage(items.length);
      setItems(prev => [...prev, ...(data.candidates || [])]);
      setCount(data.count || 0);
    } catch (err) {
      onToast('Nie udało się wczytać kolejnych kandydatów.');
    } finally {
      setLoadingMore(false);
    }
  };

  const setInvitationStatus = (candidateId, invitationStatus) => {
    setItems(prev => prev.map(c => c.candidate_id === candidateId ? { ...c, invitation_status: invitationStatus } : c));
  };

  return (
    <>
      <div className="job-page-top">
        <button type="button" className="back-link" onClick={onBack}><Icon.ArrowLeft />Oferty firmy</button>
      </div>
      <PageHead title="Kandydaci dla Ciebie">
        <span className="muted">{job.title}{status === 'ready' ? ` · ${count} ${plural(count, 'kandydat', 'kandydatów', 'kandydatów')}` : ''}</span>
      </PageHead>

      {(status === 'loading' || status === 'computing') && (
        <Loader text={status === 'computing' ? 'Szukamy kandydatów…' : 'Wczytywanie…'} />
      )}
      {status === 'stalled' && (
        <div className="empty-state">
          <div className="empty-state-title">Obliczenia trwają dłużej niż zwykle</div>
          <span className="muted">Spróbuj odświeżyć za chwilę.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={refresh}>Odśwież</button>
        </div>
      )}
      {status === 'error' && (
        <div className="empty-state">
          <div className="empty-state-title">Nie udało się wczytać kandydatów</div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={refresh}>Odśwież</button>
        </div>
      )}
      {status === 'ready' && items.length === 0 && (
        <div className="empty-state">
          <div className="empty-state-title">Brak kandydatów spełniających kryteria</div>
          <span className="muted">Brak kandydatów spełniających kryteria — poziom ±1, format pracy, widełki +20%.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={refresh}>Odśwież</button>
        </div>
      )}
      {status === 'ready' && items.length > 0 && (
        <section className="panel" aria-label="Kandydaci">
          {items.map(card => (
            <CandidateCard key={card.candidate_id} card={card}
              onInvite={setInviteFor} onViewProfile={setProfileFor} />
          ))}
        </section>
      )}
      {status === 'ready' && items.length < count && (
        <div className="center">
          <button type="button" className="btn btn-ghost" disabled={loadingMore} onClick={loadMore}>
            {loadingMore ? 'Wczytywanie…' : 'Załaduj więcej'}
          </button>
        </div>
      )}

      <p className="ai-disclaimer">{disclaimer}</p>

      {inviteFor && (
        <InviteModal card={inviteFor} jobId={job.id} fetchWithAuth={fetchWithAuth}
          onClose={() => setInviteFor(null)} onSent={setInvitationStatus} onToast={onToast} />
      )}
      {profileFor && (
        <FullProfileModal card={profileFor} jobId={job.id} fetchWithAuth={fetchWithAuth}
          onClose={() => setProfileFor(null)} />
      )}
    </>
  );
}

Object.assign(window, { CompanyProfilePage, CompanyJobsPage, CandidatesPage, CompanyStatusBanner });

// ============ F6 / F7 / F8 / F9: Recruiter company jobs, scraping & claims triage ============
const SCRAPE_MAX_POLLS = 20;

function fmtCooldownE(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function SourceBadge({ source }) {
  const s = String(source || 'NextStep').toLowerCase();
  const cls = s.includes('protocol') ? 'is-protocol' : s.includes('praca') ? 'is-praca' : 'is-nextstep';
  return <span className={`source-badge ${cls}`}>{source || 'NextStep'}</span>;
}

function RecruiterCompanyJobsPage({ user, onToast, onNav, onMetaChange, onOpenCandidates }) {
  const companyName = (user && user.recruiter && user.recruiter.company_name) || 'Twojej firmy';
  const [scrapeStatus, setScrapeStatus] = useStateE(
    (user && user.recruiter && user.recruiter.company_scrape_status) || 'pending'
  );
  const [pending, setPending] = useStateE([]);
  const [confirmed, setConfirmed] = useStateE([]);
  const [initialLoading, setInitialLoading] = useStateE(true);
  const [loadError, setLoadError] = useStateE('');
  const [timedOut, setTimedOut] = useStateE(false);
  const [cooldown, setCooldown] = useStateE(0);
  const [refreshing, setRefreshing] = useStateE(false);
  const [busyClaimId, setBusyClaimId] = useStateE(null);

  const pollTimer = useRefE(null);
  const pollCount = useRefE(0);
  const mounted = useRefE(true);

  useEffectE(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
  }, []);

  // Countdown timer for "Pobierz nowe oferty" cooldown (F8)
  useEffectE(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((n) => Math.max(0, n - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const notifyMeta = useCallbackE((nextPending, nextConfirmed, status) => {
    if (!onMetaChange) return;
    const scanning = status === 'pending' || status === 'in_progress';
    const hasAny = scanning || nextPending.length > 0 || nextConfirmed.length > 0;
    onMetaChange({ hasVacancies: hasAny, pendingClaims: nextPending.length });
  }, [onMetaChange]);

  const loadClaims = useCallbackE(async (statusOverride) => {
    const [pRes, cRes] = await Promise.all([
      window.NSApi.get('/api/recruiting/claims/?status=pending'),
      window.NSApi.get('/api/recruiting/claims/?status=confirmed')
    ]);
    if (!mounted.current) return;
    if (!pRes.ok || !cRes.ok) {
      setLoadError((!pRes.ok ? pRes.error.message : cRes.error.message) || 'Nie udało się pobrać ofert firmy.');
      return;
    }
    const pList = window.NSApi.listOf(pRes.data);
    const cList = window.NSApi.listOf(cRes.data);
    setPending(pList);
    setConfirmed(cList);
    notifyMeta(pList, cList, statusOverride || scrapeStatus);
  }, [notifyMeta, scrapeStatus]);

  const pollStatus = useCallbackE(async () => {
    if (pollTimer.current) { clearTimeout(pollTimer.current); pollTimer.current = null; }
    const res = await window.NSApi.get('/api/recruiting/company-jobs/status/');
    if (!mounted.current) return;
    setInitialLoading(false);
    if (!res.ok) {
      setLoadError(res.error.message || 'Nie udało się sprawdzić statusu wyszukiwania.');
      return;
    }
    setLoadError('');
    const data = res.data || {};
    const st = data.status || 'completed';
    setScrapeStatus(st);
    if (typeof data.refresh_available_in === 'number' && data.refresh_available_in > 0) {
      setCooldown(data.refresh_available_in);
    }

    if (st === 'pending' || st === 'in_progress') {
      pollCount.current += 1;
      if (pollCount.current >= SCRAPE_MAX_POLLS) {
        setTimedOut(true);
        return;
      }
      setTimedOut(false);
      pollTimer.current = setTimeout(pollStatus, POLL_EVERY_MS);
    } else {
      pollCount.current = 0;
      setTimedOut(false);
      await loadClaims(st);
    }
  }, [loadClaims]);

  useEffectE(() => {
    pollCount.current = 0;
    pollStatus();
  }, [user && user.id]);

  // F8: Trigger refresh ("Pobierz nowe oferty") with 429 cooldown handling
  const triggerRefresh = async () => {
    if (refreshing || cooldown > 0) return;
    setRefreshing(true);
    setLoadError('');
    setTimedOut(false);
    const res = await window.NSApi.post('/api/recruiting/company-jobs/refresh/', {});
    if (!mounted.current) return;
    setRefreshing(false);
    if (!res.ok) {
      if (res.error.kind === 'rate_limit') {
        const wait = res.error.retryAfter || 30;
        setCooldown(wait);
      }
      onToast && onToast(res.error.message || 'Nie udało się uruchomić pobierania nowych ofert.');
      return;
    }
    setScrapeStatus((res.data && res.data.status) || 'pending');
    pollCount.current = 0;
    onToast && onToast('Szukamy nowych ofert Twojej firmy…');
    pollTimer.current = setTimeout(pollStatus, POLL_EVERY_MS);
  };

  // F7: Decide on a claim ("Moja" / "Nie moja") with undo toast
  const decideClaim = async (claim, nextStatus) => {
    if (busyClaimId) return;
    const prevStatus = claim.status;
    setBusyClaimId(claim.id);
    const res = await window.NSApi.patch(`/api/recruiting/claims/${claim.id}/`, { status: nextStatus });
    if (!mounted.current) return;
    setBusyClaimId(null);
    if (!res.ok) {
      onToast && onToast(res.error.message || 'Nie udało się zapisać wyboru.');
      return;
    }
    const updated = res.data;
    const nextPending = nextStatus === 'pending'
      ? [updated, ...pending.filter((c) => c.id !== claim.id)]
      : pending.filter((c) => c.id !== claim.id);
    const nextConfirmed = nextStatus === 'confirmed'
      ? [updated, ...confirmed.filter((c) => c.id !== claim.id)]
      : confirmed.filter((c) => c.id !== claim.id);
    setPending(nextPending);
    setConfirmed(nextConfirmed);
    notifyMeta(nextPending, nextConfirmed, scrapeStatus);

    if (nextStatus === 'confirmed') {
      onToast && onToast(`Dodano „${claim.job.title}” do Moich ofert.`, 'Cofnij', () => undoClaim(claim, prevStatus));
    } else if (nextStatus === 'rejected') {
      onToast && onToast(`Odrzucono „${claim.job.title}”.`, 'Cofnij', () => undoClaim(claim, prevStatus));
    }
  };

  const undoClaim = async (claim, restoreStatus) => {
    const res = await window.NSApi.patch(`/api/recruiting/claims/${claim.id}/`, { status: restoreStatus || 'pending' });
    if (!mounted.current || !res.ok) return;
    await loadClaims(scrapeStatus);
    onToast && onToast('Cofnięto zmianę.');
  };

  const isScanning = scrapeStatus === 'pending' || scrapeStatus === 'in_progress';
  const hasExisting = pending.length > 0 || confirmed.length > 0;

  // Initial load
  if (initialLoading) {
    return <Loader text="Sprawdzamy oferty Twojej firmy…" />;
  }

  // Network / API error
  if (loadError && !hasExisting) {
    return <ErrorState title="Nie udało się pobrać ofert firmy" text={loadError} onRetry={pollStatus} />;
  }

  // F6: Scraping screen (when scanning and nothing is shown yet, or timed out)
  if (isScanning && !hasExisting) {
    if (timedOut) {
      return (
        <>
          <PageHead title="Oferty firmy">
            <span className="muted">{companyName}</span>
          </PageHead>
          <div className="card card-lg stub-card" role="status">
            <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Wyszukiwanie trwa dłużej niż zwykle</h2>
            <p className="muted" style={{ margin: 0, maxWidth: 500, lineHeight: 1.5 }}>
              Nadal nie otrzymaliśmy wyników dla firmy {companyName}. Możesz ponowić próbę albo dodać własną ofertę ręcznie.
            </p>
            <div className="row gap-8" style={{ flexWrap: 'wrap', marginTop: 6 }}>
              <button type="button" className="btn btn-primary" onClick={triggerRefresh} disabled={refreshing}>
                <Icon.Refresh />Spróbuj ponownie
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => onNav && onNav('my-jobs')}>
                <Icon.Plus />Dodaj własną ofertę
              </button>
            </div>
          </div>
        </>
      );
    }

    return (
      <>
        <PageHead title="Szukamy ofert Twojej firmy…">
          <span className="muted">Sprawdzamy aktualne ogłoszenia <strong>{companyName}</strong> na theprotocol.it i praca.pl.</span>
        </PageHead>
        <div className="card card-lg scrape-card" role="status" aria-live="polite">
          <Loader text={scrapeStatus === 'in_progress'
            ? 'Analizujemy znalezione oferty i dopasowujemy je do firmy…'
            : 'Łączymy się z portalami pracy (theprotocol.it, praca.pl)…'} />
          <div className="scrape-steps">
            <span className="scrape-step is-done"><span className="dot" style={{ background: 'var(--st-offer)' }}></span>E-mail potwierdzony</span>
            <span className={`scrape-step ${scrapeStatus === 'in_progress' ? 'is-done' : 'is-now'}`}>
              <span className="dot" style={{ background: scrapeStatus === 'in_progress' ? 'var(--st-offer)' : 'var(--st-interview)' }}></span>
              Pobieranie ogłoszeń
            </span>
            <span className={`scrape-step ${scrapeStatus === 'in_progress' ? 'is-now' : ''}`}>
              <span className="dot" style={{ background: scrapeStatus === 'in_progress' ? 'var(--st-interview)' : 'var(--toggleOff)' }}></span>
              Przygotowanie listy do wyboru
            </span>
          </div>
        </div>
      </>
    );
  }

  // F6: Failed scrape with no existing offers
  if (scrapeStatus === 'failed' && !hasExisting) {
    return (
      <>
        <PageHead title="Oferty firmy">
          <span className="muted">{companyName}</span>
        </PageHead>
        <div className="card card-lg stub-card" role="alert">
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Nie udało się pobrać ofert firmy {companyName}</h2>
          <p className="muted" style={{ margin: 0, maxWidth: 520, lineHeight: 1.5 }}>
            Wystąpił problem podczas skanowania portali pracy. Możesz ponowić wyszukiwanie albo od razu dodać własne ogłoszenie.
          </p>
          <div className="row gap-8" style={{ flexWrap: 'wrap', marginTop: 6 }}>
            <button type="button" className="btn btn-primary" onClick={triggerRefresh} disabled={refreshing || cooldown > 0}>
              <Icon.Refresh />{cooldown > 0 ? `Spróbuj ponownie za ${fmtCooldownE(cooldown)}` : 'Spróbuj ponownie'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => onNav && onNav('my-jobs')}>
              <Icon.Plus />Dodaj własną ofertę
            </button>
          </div>
        </div>
      </>
    );
  }

  // F9: Completed scan with 0 vacancies (has_vacancies === false)
  if (!isScanning && !hasExisting) {
    return (
      <>
        <PageHead title="Oferty firmy">
          <span className="muted">{companyName}</span>
        </PageHead>
        <div className="card card-lg stub-card" data-empty-company-jobs="true">
          <div className="stub-icon" aria-hidden="true"><Icon.Briefcase width="22" height="22" /></div>
          <h2 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Nie znaleźliśmy otwartych ofert dla {companyName}</h2>
          <p className="muted" style={{ margin: 0, maxWidth: 540, lineHeight: 1.55 }}>
            Nie znaleźliśmy aktywnych ogłoszeń Twojej firmy na theprotocol.it ani praca.pl (lub wszystkie zostały odrzucone).
            Możesz dodać własną ofertę bezpośrednio w NextStep albo wyszukać kandydatów przez AI.
          </p>
          <div className="row gap-8" style={{ flexWrap: 'wrap', marginTop: 8 }}>
            <button type="button" className="btn btn-primary" onClick={() => onNav && onNav('my-jobs')}>
              <Icon.Plus />Dodaj własną ofertę
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => onNav && onNav('talent-search')}>
              <Icon.AI />Wyszukaj kandydatów AI
            </button>
            <button type="button" className="btn btn-ghost" onClick={triggerRefresh} disabled={refreshing || cooldown > 0}>
              <Icon.Refresh />{cooldown > 0 ? `Sprawdź ponownie za ${fmtCooldownE(cooldown)}` : 'Sprawdź ponownie'}
            </button>
          </div>
        </div>
      </>
    );
  }

  // F7 + F8: Pending claims triage + Confirmed "Moje oferty"
  return (
    <>
      <PageHead title="Moje oferty" right={
        <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-ghost" onClick={triggerRefresh}
            disabled={refreshing || isScanning || cooldown > 0}>
            <Icon.Refresh />
            {isScanning ? 'Szukamy nowych ofert…'
              : cooldown > 0 ? `Pobierz nowe za ${fmtCooldownE(cooldown)}`
              : 'Pobierz nowe oferty'}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onNav && onNav('my-jobs')}>
            <Icon.Plus />Własne oferty
          </button>
        </div>
      }>
        <span className="muted">
          {companyName} · {confirmed.length} {plural(confirmed.length, 'potwierdzona oferta', 'potwierdzone oferty', 'potwierdzonych ofert')}
          {pending.length > 0 ? ` · ${pending.length} do rozpatrzenia` : ''}
        </span>
      </PageHead>

      {isScanning && (
        <div className="pending-banner" role="status" style={{ marginBottom: 16 }}>
          <Icon.Refresh />
          <span>Trwa wyszukiwanie nowych ofert dla {companyName}… Nowe ogłoszenia pojawią się automatycznie.</span>
        </div>
      )}

      {/* F7: Pending claims triage ("Moja" / "Nie moja") */}
      {pending.length > 0 && (
        <section className="col gap-12" style={{ marginBottom: 24 }} aria-label="Oferty do potwierdzenia">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
            <h2 className="sec-title" style={{ margin: 0 }}>
              Znalezione oferty do potwierdzenia ({pending.length})
            </h2>
            <span className="muted" style={{ fontSize: 13 }}>Zaznacz, które ogłoszenia należą do Ciebie.</span>
          </div>

          {pending.map((claim) => {
            const job = claim.job || {};
            const busy = busyClaimId === claim.id;
            return (
              <article key={claim.id} className={`card claim-card ${claim.is_new ? 'is-new' : ''}`} data-claim-id={claim.id}>
                <div className="vac-card-head">
                  <div className="col gap-6" style={{ minWidth: 0 }}>
                    <div className="row gap-8" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                      <SourceBadge source={job.source_name} />
                      {claim.is_new && <span className="new-pill">Nowa</span>}
                      <h3 className="vac-card-title">{job.title}</h3>
                    </div>
                    <div className="vac-meta">
                      {job.experience_level && <span>{LEVEL_LABEL[job.experience_level] || job.experience_level}</span>}
                      {job.work_mode && <><span>·</span><span>{FORMAT_LABEL_E[job.work_mode] || job.work_mode}</span></>}
                      {job.location && <><span>·</span><span>{job.location}</span></>}
                      {job.salary && <><span>·</span><strong>{job.salary}</strong></>}
                      {job.published_at && <><span>·</span><span>{relTime(job.published_at)}</span></>}
                    </div>
                  </div>
                  <div className="row gap-8 vac-actions">
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy}
                      onClick={() => decideClaim(claim, 'confirmed')}>
                      <Icon.Check />Moja
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                      onClick={() => decideClaim(claim, 'rejected')}>
                      <Icon.X />Nie moja
                    </button>
                  </div>
                </div>
                {Array.isArray(job.tags) && job.tags.length > 0 && (
                  <div className="tags">
                    {job.tags.map((t) => <span key={t} className="tag">{t}</span>)}
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}

      {/* F8: Confirmed company jobs ("Moje oferty") */}
      <section className="col gap-12" aria-label="Potwierdzone oferty firmy">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
          <h2 className="sec-title" style={{ margin: 0 }}>
            Potwierdzone oferty ({confirmed.length})
          </h2>
        </div>

        {confirmed.length === 0 ? (
          <div className="card card-lg" style={{ gap: 8 }}>
            <p className="muted" style={{ margin: 0 }}>
              Potwierdź oferty z listy powyżej klikając <strong>Moja</strong>, żeby pojawiły się tutaj.
            </p>
          </div>
        ) : (
          confirmed.map((claim) => {
            const job = claim.job || {};
            const busy = busyClaimId === claim.id;
            return (
              <article key={claim.id} className={`card vac-card ${claim.is_new ? 'is-new' : ''}`} data-confirmed-claim-id={claim.id}>
                <div className="vac-card-head">
                  <div className="col gap-6" style={{ minWidth: 0 }}>
                    <div className="row gap-8" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                      <SourceBadge source={job.source_name} />
                      {claim.is_new && <span className="new-pill">Nowa</span>}
                      <h3 className="vac-card-title">{job.title}</h3>
                    </div>
                    <div className="vac-meta">
                      {job.experience_level && <span>{LEVEL_LABEL[job.experience_level] || job.experience_level}</span>}
                      {job.work_mode && <><span>·</span><span>{FORMAT_LABEL_E[job.work_mode] || job.work_mode}</span></>}
                      {job.location && <><span>·</span><span>{job.location}</span></>}
                      {job.salary && <><span>·</span><strong>{job.salary}</strong></>}
                      {job.published_at && <><span>·</span><span>{relTime(job.published_at)}</span></>}
                    </div>
                  </div>
                  <div className="row gap-8 vac-actions">
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                      onClick={() => decideClaim(claim, 'rejected')}>
                      Odepnij
                    </button>
                  </div>
                </div>
                {Array.isArray(job.tags) && job.tags.length > 0 && (
                  <div className="tags">
                    {job.tags.map((t) => <span key={t} className="tag">{t}</span>)}
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>
    </>
  );
}
