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
                    {onOpenCandidates && (
                      <button type="button" className="btn btn-primary btn-sm"
                        onClick={() => onOpenCandidates(job)}>
                        <Icon.AI />Dobierz kandydatów
                      </button>
                    )}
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

// ============ F12: Candidate profile drawer (respects anonymity / privacy) ============
function CandidateProfileDrawer({ candidate, onClose, onCreateOffer }) {
  if (!candidate) return null;
  const isApplied = candidate.source === 'applied';
  return (
    <div className="modal-overlay drawer-overlay" role="dialog" aria-modal="true"
      aria-label={`Profil: ${candidate.display_name}`}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="drawer-panel">
        <div className="drawer-head">
          <div className="row gap-10" style={{ alignItems: 'center' }}>
            <MatchCol value={candidate.match_percent || 0} />
            <div className="col gap-4">
              <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>{candidate.display_name}</h2>
              <span className="muted" style={{ fontSize: 13 }}>{candidate.role}</span>
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="Zamknij profil" onClick={onClose}>
            <Icon.X />
          </button>
        </div>

        <div className="drawer-body">
          <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
            <span className={`cand-source-badge ${isApplied ? 'is-applied' : 'is-open'}`}>
              {isApplied ? 'Aplikował na ofertę' : 'Otwarty na oferty'}
            </span>
            {candidate.experience && <span className="tag">{LEVEL_LABEL[candidate.experience] || candidate.experience}</span>}
            {candidate.location && <span className="tag">{candidate.location}</span>}
            {candidate.salary > 0 && <span className="tag">~{Number(candidate.salary).toLocaleString('pl-PL')} zł</span>}
          </div>

          {candidate.why && (
            <div className="pending-banner" role="note">
              <Icon.AI />
              <span>{candidate.why}</span>
            </div>
          )}

          <section className="col gap-8">
            <h3 className="sec-title" style={{ margin: 0 }}>Umiejętności</h3>
            {(candidate.matched_skills || []).length > 0 && (
              <div className="col gap-4">
                <span className="muted" style={{ fontSize: 12 }}>Pasujące do wymagań</span>
                <div className="tags">
                  {candidate.matched_skills.map((s) => <span key={s} className="tag tag-hi">{s}</span>)}
                </div>
              </div>
            )}
            {(candidate.missing_skills || []).length > 0 && (
              <div className="col gap-4">
                <span className="muted" style={{ fontSize: 12 }}>Brakujące z wymagań</span>
                <div className="tags">
                  {candidate.missing_skills.map((s) => <span key={s} className="tag tag-miss">{s}</span>)}
                </div>
              </div>
            )}
            {(candidate.skills || []).length > 0 && (
              <div className="col gap-4">
                <span className="muted" style={{ fontSize: 12 }}>Wszystkie umiejętności</span>
                <div className="tags">
                  {candidate.skills.map((s) => <span key={s} className="tag">{s}</span>)}
                </div>
              </div>
            )}
          </section>

          {(candidate.formats || []).length > 0 && (
            <section className="col gap-6">
              <h3 className="sec-title" style={{ margin: 0 }}>Preferowany tryb pracy</h3>
              <div className="tags">
                {candidate.formats.map((f) => <span key={f} className="tag">{FORMAT_LABEL_E[f] || f}</span>)}
              </div>
            </section>
          )}

          <section className="col gap-6">
            <h3 className="sec-title" style={{ margin: 0 }}>Kontakt i CV</h3>
            {candidate.is_anonymous ? (
              <div className="privacy-box">
                <Icon.Shield />
                <span>Profil jest anonimowy. Imię, e-mail i pełne CV otworzą się automatycznie, gdy kandydat zaakceptuje Twoją ofertę.</span>
              </div>
            ) : (
              <div className="card" style={{ gap: 6 }}>
                <div><strong>{candidate.name}</strong></div>
                {candidate.email && <div className="muted" style={{ fontSize: 13 }}>{candidate.email}</div>}
                {candidate.cv_text && <p style={{ margin: '6px 0 0', fontSize: 14, lineHeight: 1.5, color: 'var(--ink2)' }}>{candidate.cv_text}</p>}
              </div>
            )}
          </section>
        </div>

        <div className="drawer-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Zamknij</button>
          {onCreateOffer && (
            <button type="button" className="btn btn-primary" onClick={() => { onCreateOffer([candidate]); onClose(); }}>
              <Icon.Send />Utwórz ofertę dla kandydata
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ============ F11: Filterable, selectable candidate list (shared by F10 & F13) ============
const EXP_RANK = { junior: 1, middle: 2, senior: 3, lead: 4 };

function TalentResultsList({ results = [], aiDisclaimer, showSourceFilter = false, sourceFilter = 'all', onSourceFilterChange, onCreateOffer }) {
  const [minMatch, setMinMatch] = useStateE(0);
  const [levelFilter, setLevelFilter] = useStateE('all');
  const [formatFilter, setFormatFilter] = useStateE('all');
  const [sortBy, setSortBy] = useStateE('match'); // match | experience
  const [selectedIds, setSelectedIds] = useStateE([]);
  const [activeCand, setActiveCand] = useStateE(null);

  useEffectE(() => {
    setSelectedIds((prev) => prev.filter((id) => results.some((c) => c.id === id)));
  }, [results]);

  const filtered = results
    .filter((c) => (c.match_percent || 0) >= minMatch)
    .filter((c) => levelFilter === 'all' || c.experience === levelFilter)
    .filter((c) => formatFilter === 'all' || (c.formats || []).includes(formatFilter))
    .slice()
    .sort((a, b) => {
      if (sortBy === 'experience') return (EXP_RANK[b.experience] || 0) - (EXP_RANK[a.experience] || 0) || (b.match_percent - a.match_percent);
      return (b.match_percent || 0) - (a.match_percent || 0);
    });

  const allSelected = filtered.length > 0 && filtered.every((c) => selectedIds.includes(c.id));
  const toggleOne = (id) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleAll = () => {
    if (allSelected) setSelectedIds((prev) => prev.filter((id) => !filtered.some((c) => c.id === id)));
    else setSelectedIds((prev) => Array.from(new Set([...prev, ...filtered.map((c) => c.id)])));
  };

  const selectedList = results.filter((c) => selectedIds.includes(c.id));

  return (
    <div className="col gap-14">
      <div className="ai-disclaimer-bar" role="note">
        <Icon.Shield />
        <span>{aiDisclaimer || AI_DISCLAIMER_FALLBACK}</span>
      </div>

      <div className="cand-filters">
        {showSourceFilter && onSourceFilterChange && (
          <div className="seg" role="tablist" aria-label="Źródło kandydatów">
            {[
              { id: 'all', label: 'Wszyscy' },
              { id: 'applied', label: 'Aplikowali' },
              { id: 'open', label: 'Otwarci na oferty' }
            ].map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={sourceFilter === t.id}
                className={sourceFilter === t.id ? 'on' : ''}
                onClick={() => onSourceFilterChange(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        )}

        <label className="filter-pill">
          <span>Min. %</span>
          <select value={minMatch} onChange={(e) => setMinMatch(Number(e.target.value))} aria-label="Minimalny procent dopasowania">
            <option value={0}>Wszystkie</option>
            <option value={50}>50%+</option>
            <option value={70}>70%+</option>
            <option value={80}>80%+</option>
          </select>
        </label>

        <label className="filter-pill">
          <span>Poziom</span>
          <select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} aria-label="Poziom doświadczenia">
            <option value="all">Wszystkie</option>
            <option value="junior">Junior</option>
            <option value="middle">Mid-level</option>
            <option value="senior">Senior</option>
            <option value="lead">Lead / Expert</option>
          </select>
        </label>

        <label className="filter-pill">
          <span>Format</span>
          <select value={formatFilter} onChange={(e) => setFormatFilter(e.target.value)} aria-label="Format pracy">
            <option value="all">Wszystkie</option>
            <option value="remote">Zdalnie</option>
            <option value="hybrid">Hybrydowo</option>
            <option value="office">Biuro</option>
          </select>
        </label>

        <label className="filter-pill">
          <span>Sortuj</span>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sortowanie kandydatów">
            <option value="match">% dopasowania</option>
            <option value="experience">Doświadczenie</option>
          </select>
        </label>

        {filtered.length > 0 && (
          <label className="select-all-chk">
            <input type="checkbox" checked={allSelected} onChange={toggleAll} />
            <span>Zaznacz wszystkich ({filtered.length})</span>
          </label>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="card card-lg" style={{ alignItems: 'center', textAlign: 'center', gap: 10 }}>
          <p className="muted" style={{ margin: 0 }}>Brak kandydatów spełniających wybrane filtry.</p>
          <button type="button" className="btn btn-ghost btn-sm"
            onClick={() => { setMinMatch(0); setLevelFilter('all'); setFormatFilter('all'); onSourceFilterChange && onSourceFilterChange('all'); }}>
            Wyczyść filtry
          </button>
        </div>
      ) : (
        <div className="col gap-12" style={{ paddingBottom: selectedList.length > 0 ? 76 : 0 }}>
          {filtered.map((cand) => {
            const checked = selectedIds.includes(cand.id);
            const isApplied = cand.source === 'applied';
            return (
              <article key={cand.id} className={`card cand-card ${checked ? 'is-selected' : ''}`} data-candidate-id={cand.id}>
                <div className="cand-row">
                  <label className="cand-chk" aria-label={`Wybierz ${cand.display_name}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggleOne(cand.id)} />
                  </label>
                  <MatchCol value={cand.match_percent || 0} />
                  <div className="col gap-6" style={{ flex: 1, minWidth: 0 }}>
                    <div className="row gap-8" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                      <h3 className="vac-card-title">{cand.display_name}</h3>
                      <span className={`cand-source-badge ${isApplied ? 'is-applied' : 'is-open'}`}>
                        {isApplied ? 'Aplikował' : 'Otwarty na oferty'}
                      </span>
                    </div>
                    <div className="vac-meta">
                      <span>{cand.role}</span>
                      {cand.experience && <><span>·</span><span>{LEVEL_LABEL[cand.experience] || cand.experience}</span></>}
                      {cand.location && <><span>·</span><span>{cand.location}</span></>}
                      {(cand.formats || []).length > 0 && <><span>·</span><span>{cand.formats.map((f) => FORMAT_LABEL_E[f] || f).join(', ')}</span></>}
                    </div>
                    {cand.why && <p className="vac-desc">{cand.why}</p>}
                    <div className="tags">
                      {(cand.matched_skills || []).map((s) => <span key={`m-${s}`} className="tag tag-hi">{s}</span>)}
                      {(cand.skills || []).filter((s) => !(cand.matched_skills || []).includes(s)).slice(0, 4).map((s) => (
                        <span key={`o-${s}`} className="tag">{s}</span>
                      ))}
                    </div>
                  </div>
                  <div className="row gap-8 vac-actions">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActiveCand(cand)}>
                      Zobacz profil
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {selectedList.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="Zaznaczeni kandydaci">
          <div className="row gap-10" style={{ alignItems: 'center' }}>
            <strong>Wybrano {selectedList.length} {plural(selectedList.length, 'kandydata', 'kandydatów', 'kandydatów')}</strong>
            <button type="button" className="link-btn" style={{ fontSize: 13 }} onClick={() => setSelectedIds([])}>Wyczyść</button>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => onCreateOffer && onCreateOffer(selectedList)}>
            <Icon.Send />Utwórz ofertę ({selectedList.length})
          </button>
        </div>
      )}

      <CandidateProfileDrawer candidate={activeCand} onClose={() => setActiveCand(null)} onCreateOffer={onCreateOffer} />
    </div>
  );
}

// ============ F10: Free-text AI talent search ============
const TALENT_EXAMPLES = [
  'Szukam Senior Frontend Developera (React, TypeScript, Next.js) do pracy zdalnej',
  'Potrzebuję DevOps Engineera z AWS, Kubernetes i Terraform, poziom Senior',
  'QA Automation z Playwright i TypeScript, hybrydowo we Wrocławiu'
];

function TalentSearchPage({ onToast, onCreateOffer }) {
  const [query, setQuery] = useStateE('');
  const [busy, setBusy] = useStateE(false);
  const [error, setError] = useStateE('');
  const [searchId, setSearchId] = useStateE(null);
  const [parsed, setParsed] = useStateE(null);
  const [skillDraft, setSkillDraft] = useStateE('');
  const [results, setResults] = useStateE([]);
  const [aiDisclaimer, setAiDisclaimer] = useStateE(AI_DISCLAIMER_FALLBACK);
  const [hasSearched, setHasSearched] = useStateE(false);

  const runSearch = async (overrideParsed) => {
    const q = query.trim();
    if (!q && !overrideParsed) { setError('Opisz, kogo szukasz.'); return; }
    setBusy(true); setError('');
    const payload = overrideParsed ? { query: q || parsed.role, parsed: overrideParsed } : { query: q };
    const res = await window.NSApi.post('/api/recruiting/talent-search/', payload);
    setBusy(false);
    if (!res.ok) {
      setError(res.error.message || 'Nie udało się wyszukać kandydatów.');
      return;
    }
    setSearchId(res.data.id || null);
    setParsed(res.data.parsed || null);
    setResults(res.data.results || []);
    setAiDisclaimer(res.data.ai_disclaimer || AI_DISCLAIMER_FALLBACK);
    setHasSearched(true);
  };

  const addParsedSkill = () => {
    const v = skillDraft.trim();
    if (!v || !parsed) return;
    if (!(parsed.skills || []).some((s) => s.toLowerCase() === v.toLowerCase())) {
      setParsed((p) => ({ ...p, skills: [...(p.skills || []), v] }));
    }
    setSkillDraft('');
  };

  const removeParsedSkill = (skill) => {
    if (!parsed) return;
    setParsed((p) => ({ ...p, skills: (p.skills || []).filter((s) => s !== skill) }));
  };

  return (
    <>
      <PageHead title="Wyszukiwanie kandydatów AI">
        <span className="muted">Opisz własnymi słowami kogo szukasz — AI rozpozna wymagania i wskaże dopasowanych kandydatów otwartych na oferty.</span>
      </PageHead>

      <form className="card card-lg" style={{ gap: 14, marginBottom: 18 }} onSubmit={(e) => { e.preventDefault(); runSearch(); }}>
        <div className="field">
          <label htmlFor="talent-query" className="field-label">Kogo szukasz i co będzie robić?</label>
          <textarea id="talent-query" className="textarea" rows="3"
            placeholder="np. Szukam Senior Frontend Developera z Reactem i TypeScriptem do rozwijania aplikacji SaaS, praca zdalna…"
            value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="tags">
          {TALENT_EXAMPLES.map((ex, i) => (
            <button key={i} type="button" className="tag tag-pick" onClick={() => setQuery(ex)}>
              {ex}
            </button>
          ))}
        </div>
        {error && <div className="auth2-error" role="alert">{error}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="submit" className={`btn btn-primary ${busy ? 'is-busy' : ''}`} disabled={busy}>
            <Icon.AI />{busy ? 'Analizuję zapytanie…' : 'Szukaj kandydatów AI'}
          </button>
        </div>
      </form>

      {parsed && (
        <section className="card parsed-box" style={{ marginBottom: 18 }} aria-label="Rozpoznane wymagania AI">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div className="row gap-8" style={{ alignItems: 'center' }}>
              <span className="stage-badge">Rozpoznane przez AI</span>
              <span className="muted" style={{ fontSize: 13 }}>Możesz poprawić kryteria i ponownie wyszukać.</span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => runSearch(parsed)}>
              <Icon.Refresh />Zastosuj i szukaj ponownie
            </button>
          </div>

          <div className="vac-grid-3">
            <div className="field">
              <label htmlFor="parsed-role" className="field-label">Rola</label>
              <input id="parsed-role" className="input" value={parsed.role || ''}
                onChange={(e) => setParsed((p) => ({ ...p, role: e.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="parsed-exp" className="field-label">Poziom</label>
              <select id="parsed-exp" className="input" value={parsed.experience || ''}
                onChange={(e) => setParsed((p) => ({ ...p, experience: e.target.value }))}>
                <option value="">Dowolny</option>
                <option value="junior">Junior</option>
                <option value="middle">Mid-level</option>
                <option value="senior">Senior</option>
                <option value="lead">Lead / Expert</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="parsed-loc" className="field-label">Lokalizacja</label>
              <input id="parsed-loc" className="input" placeholder="Dowolna" value={parsed.location || ''}
                onChange={(e) => setParsed((p) => ({ ...p, location: e.target.value }))} />
            </div>
          </div>

          <div className="field">
            <span className="field-label">Umiejętności</span>
            <div className="tags">
              {(parsed.skills || []).map((s) => (
                <span key={s} className="tag tag-hi">
                  {s}
                  <button type="button" className="tagx" aria-label={`Usuń ${s}`} onClick={() => removeParsedSkill(s)}>×</button>
                </span>
              ))}
              <div className="row gap-6" style={{ alignItems: 'center' }}>
                <input className="input" style={{ height: 30, width: 150, fontSize: 13 }} placeholder="Dodaj skill…"
                  value={skillDraft} onChange={(e) => setSkillDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addParsedSkill(); } }} />
                <button type="button" className="btn btn-ghost btn-sm" style={{ height: 30 }} onClick={addParsedSkill}>+</button>
              </div>
            </div>
          </div>
        </section>
      )}

      {busy && <Loader text="Dopasowujemy kandydatów otwartych na oferty…" />}

      {!busy && hasSearched && (
        <TalentResultsList
          results={results}
          aiDisclaimer={aiDisclaimer}
          onCreateOffer={(selected) => onCreateOffer && onCreateOffer({
            candidates: selected,
            talentSearch: { id: searchId, query, parsed },
            job: null
          })}
        />
      )}
    </>
  );
}

// ============ F13: Job-based candidates matching (Classic / AI + source filter) ============
function JobCandidatesPage({ job, onBack, onToast, onCreateOffer }) {
  const [mode, setMode] = useStateE('ai'); // classic | ai
  const [source, setSource] = useStateE('all'); // all | applied | open
  const [loading, setLoading] = useStateE(true);
  const [error, setError] = useStateE('');
  const [results, setResults] = useStateE([]);
  const [aiDisclaimer, setAiDisclaimer] = useStateE(AI_DISCLAIMER_FALLBACK);

  const load = useCallbackE(async () => {
    setLoading(true); setError('');
    const res = await window.NSApi.get(`/api/recruiting/jobs/${job.id}/candidates/?mode=${mode}&source=${source}`);
    setLoading(false);
    if (!res.ok) {
      setError(res.error.message || 'Nie udało się wczytać kandydatów dla tej oferty.');
      return;
    }
    setResults(res.data.results || []);
    setAiDisclaimer(res.data.ai_disclaimer || AI_DISCLAIMER_FALLBACK);
  }, [job.id, mode, source]);

  useEffectE(() => { load(); }, [load]);

  return (
    <>
      <button type="button" className="back-link" onClick={onBack}>
        <Icon.ArrowLeft />Wróć do ofert
      </button>
      <PageHead title={`Kandydaci: ${job.title}`} right={
        <div className="seg" role="tablist" aria-label="Tryb dopasowania">
          <button type="button" role="tab" aria-selected={mode === 'classic'} className={mode === 'classic' ? 'on' : ''}
            onClick={() => setMode('classic')}>Classic</button>
          <button type="button" role="tab" aria-selected={mode === 'ai'} className={mode === 'ai' ? 'on' : ''}
            onClick={() => setMode('ai')}>AI</button>
        </div>
      }>
        <span className="muted">
          {[job.location, job.salary].filter(Boolean).join(' · ')}
        </span>
      </PageHead>

      {loading ? (
        <Loader text={mode === 'ai' ? 'AI analizuje kandydatów pod kątem oferty…' : 'Wyszukiwanie kandydatów po tagach…'} />
      ) : error ? (
        <ErrorState title="Nie udało się pobrać kandydatów" text={error} onRetry={load} />
      ) : (
        <TalentResultsList
          results={results}
          aiDisclaimer={aiDisclaimer}
          showSourceFilter
          sourceFilter={source}
          onSourceFilterChange={setSource}
          onCreateOffer={(selected) => onCreateOffer && onCreateOffer({
            candidates: selected,
            job,
            talentSearch: null
          })}
        />
      )}
    </>
  );
}
