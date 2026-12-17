/* global React, ReactDOM, Icon, Loader, ErrorState, EMPLOYER_STATUS, PageHead, MatchCol, Avatar, CandidateAvatar, plural, relTime */
const { useState: useStateE, useEffect: useEffectE, useMemo: useMemoE, useRef: useRefE, useCallback: useCallbackE } = React;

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
      <CandidateAvatar candidate={{ id: card.candidate_id, display_name: 'Kandydat anonimowy', is_anonymous: card.invitation_status !== 'accepted', certificate_grade: card.certificate_grade }} size={44} showBadge />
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

// ============ Custom animated checkbox (no native square) ============
function CustomCheckbox({ checked, onChange, label, id }) {
  return (
    <label className={`ns-check ${checked ? 'is-checked' : ''}`} onClick={(e) => e.stopPropagation()}>
      <input id={id} type="checkbox" checked={!!checked} onChange={onChange} aria-label={label} />
      <span className="ns-check-box" aria-hidden="true">
        <Icon.Check width={12} height={12} strokeWidth={3} />
      </span>
    </label>
  );
}

// ============ Shimmer skeleton list while candidates load ============
function CandidateSkeletonList({ count = 5 }) {
  return (
    <div className="panel" aria-busy="true" aria-label="Wczytywanie kandydatów">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="cand-skel-row">
          <span className="skel cand-skel-chk"></span>
          <span className="skel cand-skel-ava"></span>
          <div className="cand-skel-match">
            <span className="skel" style={{ width: 42, height: 22, borderRadius: 6 }}></span>
            <span className="skel" style={{ width: 44, height: 4, borderRadius: 99 }}></span>
          </div>
          <div className="col gap-8" style={{ flex: 1, minWidth: 0 }}>
            <div className="row gap-8">
              <span className="skel" style={{ width: '34%', height: 18, borderRadius: 6 }}></span>
              <span className="skel" style={{ width: 78, height: 18, borderRadius: 99 }}></span>
            </div>
            <span className="skel" style={{ width: '58%', height: 13, borderRadius: 6 }}></span>
            <span className="skel" style={{ width: '74%', height: 12, borderRadius: 6 }}></span>
          </div>
          <div className="row gap-6">
            <span className="skel" style={{ width: 34, height: 34, borderRadius: 99 }}></span>
            <span className="skel" style={{ width: 76, height: 34, borderRadius: 99 }}></span>
          </div>
        </div>
      ))}
    </div>
  );
}

const OFFER_STATUS_CAND = {
  sent:     { label: 'Oferta wysłana',    color: 'var(--st-sent)' },
  viewed:   { label: 'Oferta wyświetlona', color: 'var(--st-interview)' },
  accepted: { label: 'Oferta przyjęta',   color: 'var(--st-offer)' },
  declined: { label: 'Oferta odrzucona',  color: 'var(--st-rejected)' }
};

// ============ F12: Candidate profile drawer (mirror of JobPage: prev/next, keys, skill coverage, sticky side) ============
function CandidateProfileDrawer({
  candidate, list = [], onSelect, onClose, onCreateOffer, onOpenChat, onOpenFullProfile,
  shortlisted = false, onToggleShortlist, aiDisclaimer
}) {
  const [recentPosts, setRecentPosts] = useStateE([]);
  const candId = candidate ? candidate.id : null;
  const candAnon = candidate ? !!candidate.is_anonymous : true;
  useEffectE(() => {
    setRecentPosts([]);
    if (!candId || candAnon || !window.NSApi || !window.NSApi.fetchWithAuth) return undefined;
    let alive = true;
    window.NSApi.fetchWithAuth(`${window.API_BASE}/api/users/posts/?user_id=${candId}`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (!alive) return;
        const items = Array.isArray(data) ? data : (data.results || []);
        setRecentPosts(items.slice(0, 3));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [candId, candAnon]);
  const idx = candidate ? list.findIndex((c) => c.id === candidate.id) : -1;
  const prev = idx > 0 ? list[idx - 1] : null;
  const next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;

  useEffectE(() => {
    if (!candidate) return undefined;
    const onKey = (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      if (e.key === 'Escape') { e.preventDefault(); onClose && onClose(); }
      else if (e.key === 'ArrowLeft' && prev && onSelect) { e.preventDefault(); onSelect(prev); }
      else if (e.key === 'ArrowRight' && next && onSelect) { e.preventDefault(); onSelect(next); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [candidate && candidate.id, prev && prev.id, next && next.id, onClose, onSelect]);

  // Lock page scroll (with scrollbar width compensation) & keep DEMO button out of drawer footer
  const isOpen = !!candidate;
  useEffectE(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    const prevPad = document.body.style.paddingRight;
    const sbw = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (sbw > 0) document.body.style.paddingRight = `${sbw}px`;
    document.body.classList.add('ns-drawer-open');
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.paddingRight = prevPad;
      document.body.classList.remove('ns-drawer-open');
    };
  }, [isOpen]);

  if (!candidate) return null;
  const isApplied = candidate.source === 'applied';
  const have = candidate.matched_skills || [];
  const miss = candidate.missing_skills || [];
  const totalReq = have.length + miss.length;
  const coveragePct = totalReq > 0 ? Math.round((have.length / totalReq) * 100) : (candidate.match_percent || 0);
  const extraSkills = (candidate.skills || []).filter(
    (s) => !have.some((h) => h.toLowerCase() === s.toLowerCase())
  );
  const offerSt = candidate.offer_status ? OFFER_STATUS_CAND[candidate.offer_status] : null;

  const drawerNode = (
    <div className="modal-overlay drawer-overlay" role="dialog" aria-modal="true"
      aria-label={`Profil: ${candidate.display_name}`}>
      <div className="drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <div className="drawer-panel drawer-panel-wide">
        <div className="drawer-head">
          <div className="row gap-8" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            {idx >= 0 && (
              <div className="drawer-nav" aria-label="Nawigacja po liście kandydatów">
                <span className="drawer-counter">{idx + 1} z {list.length}</span>
                <button type="button" className="btn btn-ghost btn-sm" disabled={!prev}
                  title="Poprzedni kandydat (←)"
                  onClick={() => prev && onSelect && onSelect(prev)}>
                  <Icon.ChevronLeft />Poprzedni
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={!next}
                  title="Następny kandydat (→)"
                  onClick={() => next && onSelect && onSelect(next)}>
                  Następny<Icon.ChevronRight />
                </button>
                <span className="drawer-kbd-hint mono" aria-hidden="true">← → Esc</span>
              </div>
            )}
          </div>
          <button type="button" className="ico plain" title="Zamknij (Esc)" aria-label="Zamknij profil" onClick={onClose}>
            <Icon.X />
          </button>
        </div>

        <div className="drawer-body drawer-body-grid" key={candidate.id}>
          <div className="drawer-main col gap-18">
            <section className="card" style={{ gap: 12 }}>
              <div className="row gap-8" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                <span className={`cand-source-badge ${isApplied ? 'is-applied' : 'is-open'}`}>
                  {isApplied ? 'APLIKOWAŁ' : 'OTWARTY NA OFERTY'}
                </span>
                {candidate.certificate_grade && (
                  <span className="badge badge-outline">CERTYFIKAT {candidate.certificate_grade}</span>
                )}
                {candidate.is_new && <span className="badge">NOWY</span>}
                {candidate.created_at && <span className="hint">Aktywny {relTime(candidate.created_at)}</span>}
              </div>

              <div className="row gap-14" style={{ alignItems: 'center' }}>
                <CandidateAvatar candidate={candidate} size={60} showBadge />
                <div className="col gap-4" style={{ minWidth: 0 }}>
                  <h2 style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.15 }}>{candidate.display_name}</h2>
                  <span className="muted" style={{ fontSize: 14 }}>{candidate.role}</span>
                </div>
              </div>

              <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
                {candidate.experience && <span className="tagx" style={{ fontWeight: 600 }}>{LEVEL_LABEL[candidate.experience] || candidate.experience}</span>}
                {candidate.years_exp && <span className="tagx">{candidate.years_exp} doświadczenia</span>}
                {candidate.location && <span className="tagx">{candidate.location}</span>}
                {(candidate.formats || []).map((f) => <span key={f} className="tagx">{FORMAT_LABEL_E[f] || f}</span>)}
                {!candidate.is_anonymous && candidate.salary > 0 && (
                  <span className="tagx" style={{ fontWeight: 600 }}>~{Number(candidate.salary).toLocaleString('pl-PL')} zł</span>
                )}
              </div>
              {!candidate.is_anonymous && candidate.bio && (
                <p className="profile-bio-text" style={{ marginTop: 4 }}>{candidate.bio}</p>
              )}
            </section>

            <section className="card" aria-labelledby="cand-why-h" style={{ gap: 14 }}>
              <h3 id="cand-why-h" className="h2-md">Dlaczego {candidate.match_percent || 0}% dopasowania</h3>
              {candidate.why && (
                <div className="pending-banner" role="note">
                  <Icon.AI />
                  <span>{candidate.why}</span>
                </div>
              )}
              {totalReq > 0 && (
                <div className="col gap-6">
                  <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
                    <span className="muted">Pokrycie kluczowych umiejętności</span>
                    <strong>{have.length} z {totalReq} ({coveragePct}%)</strong>
                  </div>
                  <span className="bar bar-full" style={{ height: 6 }}>
                    <span className="bar-in" style={{ width: `${coveragePct}%` }}></span>
                  </span>
                </div>
              )}
              {(have.length > 0 || miss.length > 0) && (
                <div className="srows">
                  {have.map((s) => (
                    <div key={`h-${s}`} className="srow">
                      <span className="row gap-10">
                        <span className="okm"><Icon.Check width={12} height={12} strokeWidth={3} /></span>
                        <span style={{ fontWeight: 500 }}>{s}</span>
                      </span>
                      <span className="hint" style={{ color: 'var(--accent)' }}>Spełnia wymaganie</span>
                    </div>
                  ))}
                  {miss.map((s) => (
                    <div key={`m-${s}`} className="srow">
                      <span className="row gap-10">
                        <span className="nom"></span>
                        <span className="muted">{s}</span>
                      </span>
                      <span className="hint">Brak w profilu</span>
                    </div>
                  ))}
                </div>
              )}
              {extraSkills.length > 0 && (
                <div className="col gap-8">
                  <span className="eyebrow">Dodatkowe umiejętności w profilu</span>
                  <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
                    {extraSkills.map((s) => <span key={s} className="chip-n">{s}</span>)}
                  </div>
                </div>
              )}
            </section>

            <section className="card" style={{ gap: 10 }}>
              <h3 className="h2-md">Kontakt i CV</h3>
              {candidate.is_anonymous ? (
                <div className="privacy-box">
                  <Icon.Shield />
                  <span>Profil jest anonimowy. Imię, e-mail i pełne CV otworzą się automatycznie, gdy kandydat zaakceptuje Twoją ofertę.</span>
                </div>
              ) : (
                <div className="col gap-10">
                  <div className="info-rows">
                    <div className="info-row"><span>Imię i nazwisko</span><strong>{candidate.name}</strong></div>
                    {candidate.email && <div className="info-row"><span>E-mail</span><span>{candidate.email}</span></div>}
                    {candidate.salary > 0 && <div className="info-row"><span>Oczekiwania</span><span>~{Number(candidate.salary).toLocaleString('pl-PL')} zł</span></div>}
                  </div>
                  {candidate.cv_text && (
                    <div className="cv-box">{candidate.cv_text}</div>
                  )}
                </div>
              )}
            </section>

            {!candidate.is_anonymous && recentPosts.length > 0 && (
              <section className="card" style={{ gap: 10 }}>
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 className="h2-md">Ostatnie wpisy</h3>
                  {onOpenFullProfile && (
                    <button type="button" className="dd" style={{ height: 30 }}
                      onClick={() => { onClose(); onOpenFullProfile(candidate.id); }}>
                      Zobacz wszystkie
                    </button>
                  )}
                </div>
                <div className="col gap-8">
                  {recentPosts.map((post) => (
                    <div key={post.id} className="post-card">
                      <span className="post-card-time">{relTime(post.created_at)}</span>
                      <p className="post-card-body">{post.content}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          <aside className="drawer-side" aria-label="Akcje dla kandydata">
            <div className="row gap-8" style={{ alignItems: 'baseline' }}>
              <span className="big">{candidate.match_percent || 0}%</span>
              <span className="muted" style={{ fontSize: 13 }}>dopasowania</span>
            </div>

            {onCreateOffer && (
              <button type="button" className="btn btn-primary" style={{ width: '100%' }}
                onClick={() => { onCreateOffer([candidate]); onClose(); }}>
                <Icon.Send />Wyślij ofertę AI
              </button>
            )}

            {candidate.conversation_id && onOpenChat && (
              <button type="button" className="btn btn-sec" style={{ width: '100%' }}
                onClick={() => { onOpenChat(candidate.conversation_id); onClose(); }}>
                <Icon.Chat />Otwórz czat
              </button>
            )}

            {onOpenFullProfile && !candidate.is_anonymous && (
              <button type="button" className="btn btn-sec" style={{ width: '100%' }}
                onClick={() => { onClose(); onOpenFullProfile(candidate.id); }}>
                <Icon.External />Otwórz pełny profil
              </button>
            )}

            {onToggleShortlist && (
              <button type="button"
                className={`btn btn-ghost shortlist-btn ${shortlisted ? 'is-starred' : ''}`}
                style={{ width: '100%' }}
                aria-pressed={shortlisted}
                onClick={() => onToggleShortlist(candidate)}>
                <Icon.Star filled={shortlisted} />
                {shortlisted ? 'Na shortliście' : 'Dodaj do shortlisty'}
              </button>
            )}

            {offerSt && (
              <div className="side-sep">
                <span className="eyebrow">Status oferty</span>
                <span className="st" style={{ padding: '4px 0' }}>
                  <span className="dot" style={{ background: offerSt.color }}></span>
                  {offerSt.label}
                </span>
              </div>
            )}

            <div className="side-sep">
              <span className="eyebrow">Prywatność</span>
              <span className="hint" style={{ lineHeight: 1.5 }}>
                {candidate.is_anonymous
                  ? 'Kandydat pozostaje anonimowy do momentu akceptacji oferty.'
                  : 'Kandydat udostępnił pełne dane kontaktowe i CV.'}
              </span>
            </div>

            <div className="note-line">
              <Icon.Shield />
              <span>{aiDisclaimer || AI_DISCLAIMER_FALLBACK}</span>
            </div>
          </aside>
        </div>

        <div className="drawer-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Zamknij</button>
          <div className="row gap-8">
            {onOpenFullProfile && !candidate.is_anonymous && (
              <button type="button" className="btn btn-sec"
                onClick={() => { onClose(); onOpenFullProfile(candidate.id); }}>
                <Icon.External />Otwórz pełny profil
              </button>
            )}
            {onCreateOffer && (
              <button type="button" className="btn btn-primary" onClick={() => { onCreateOffer([candidate]); onClose(); }}>
                <Icon.Send />Utwórz ofertę dla kandydata
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
  return typeof ReactDOM !== 'undefined' && ReactDOM.createPortal
    ? ReactDOM.createPortal(drawerNode, document.body)
    : drawerNode;
}

// ============ Kandydaci — Full-featured recruiter catalog (mirror of Oferty / SearchPage) ============
const EXP_RANK = { junior: 1, middle: 2, senior: 3, lead: 4 };
const CAND_LEVEL_FILTERS = [
  { id: 'junior', label: 'Junior' },
  { id: 'middle', label: 'Mid' },
  { id: 'senior', label: 'Senior' },
  { id: 'lead', label: 'Lead' }
];
const CAND_FORMAT_FILTERS = [
  { id: 'remote', label: 'Zdalnie' },
  { id: 'hybrid', label: 'Hybrydowo' },
  { id: 'office', label: 'Biuro' }
];
const CAND_MATCH_FILTERS = [60, 75, 85];
const CAND_SORTS = [
  { id: 'match', label: 'Dopasowanie' },
  { id: 'recent', label: 'Najnowsze' },
  { id: 'experience', label: 'Poziom' }
];
const CAND_QUICK_SUGGESTIONS = [
  'Senior React TypeScript zdalnie',
  'DevOps AWS Kubernetes',
  'Java Spring Boot Kraków',
  'QA Playwright TypeScript',
  'Lead Full-Stack zdalnie',
  'Python ML AWS',
  'Product Designer Figma'
];

function readLocalIds(key) {
  try {
    const arr = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}

function CandidatesCatalogPage({
  user, initialJob = null, initialMode = 'ai', onBack, onToast, onCreateOffer, onOpenChat, onOpenFullProfile
}) {
  const shortlistKey = `ns_cand_shortlist_${(user && user.id) || 'anon'}`;
  const hiddenKey = `ns_cand_hidden_${(user && user.id) || 'anon'}`;

  const [contextJobId, setContextJobId] = useStateE(initialJob ? initialJob.id : '');
  const [contextJobs, setContextJobs] = useStateE(initialJob ? [initialJob] : []);
  const [mode, setMode] = useStateE(initialMode === 'classic' ? 'classic' : 'ai'); // ai | classic
  const [query, setQuery] = useStateE('');
  const [activeAiQuery, setActiveAiQuery] = useStateE('');
  const [searchId, setSearchId] = useStateE(null);
  const [parsed, setParsed] = useStateE(null);
  const [skillDraft, setSkillDraft] = useStateE('');

  const [results, setResults] = useStateE([]);
  const [aiDisclaimer, setAiDisclaimer] = useStateE(AI_DISCLAIMER_FALLBACK);
  const [loading, setLoading] = useStateE(true);
  const [aiBusy, setAiBusy] = useStateE(false);
  const [loadError, setLoadError] = useStateE('');

  const [collection, setCollection] = useStateE('all'); // all | top | applied | open | remote | shortlist
  const [levelFilter, setLevelFilter] = useStateE('all');
  const [formatFilter, setFormatFilter] = useStateE('all');
  const [minMatch, setMinMatch] = useStateE(0);
  const [view, setView] = useStateE('detailed'); // detailed | compact
  const [sortBy, setSortBy] = useStateE('match'); // match | recent | experience
  const [sortOpen, setSortOpen] = useStateE(false);

  const [selectedIds, setSelectedIds] = useStateE([]);
  const [shortlistIds, setShortlistIds] = useStateE(() => readLocalIds(shortlistKey));
  const [hiddenIds, setHiddenIds] = useStateE(() => readLocalIds(hiddenKey));
  const [activeCand, setActiveCand] = useStateE(null);

  useEffectE(() => {
    setShortlistIds(readLocalIds(shortlistKey));
    setHiddenIds(readLocalIds(hiddenKey));
  }, [shortlistKey, hiddenKey]);

  useEffectE(() => {
    try { localStorage.setItem(shortlistKey, JSON.stringify(shortlistIds)); } catch (e) {}
  }, [shortlistKey, shortlistIds]);

  useEffectE(() => {
    try { localStorage.setItem(hiddenKey, JSON.stringify(hiddenIds)); } catch (e) {}
  }, [hiddenKey, hiddenIds]);

  useEffectE(() => {
    if (initialJob && initialJob.id) {
      setContextJobId(initialJob.id);
      setContextJobs((prev) => (prev.some((j) => j.id === initialJob.id) ? prev : [initialJob, ...prev]));
    }
  }, [initialJob && initialJob.id]);

  // Close sort menu on outside click
  useEffectE(() => {
    if (!sortOpen) return undefined;
    const close = () => setSortOpen(false);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [sortOpen]);

  // Load recruiter's confirmed + own jobs for the context selector
  useEffectE(() => {
    let cancelled = false;
    (async () => {
      const [cRes, mRes] = await Promise.all([
        window.NSApi.get('/api/recruiting/claims/?status=confirmed'),
        window.NSApi.get('/api/recruiting/my-jobs/')
      ]);
      if (cancelled) return;
      const merged = [];
      const seen = new Set();
      if (initialJob && initialJob.id) { merged.push(initialJob); seen.add(initialJob.id); }
      if (cRes.ok) {
        window.NSApi.listOf(cRes.data).forEach((cl) => {
          if (cl.job && !seen.has(cl.job.id)) { merged.push(cl.job); seen.add(cl.job.id); }
        });
      }
      if (mRes.ok) {
        window.NSApi.listOf(mRes.data).forEach((j) => {
          if (!seen.has(j.id)) { merged.push(j); seen.add(j.id); }
        });
      }
      setContextJobs(merged);
    })();
    return () => { cancelled = true; };
  }, [user && user.id]);

  const activeJob = useMemoE(
    () => contextJobs.find((j) => String(j.id) === String(contextJobId)) || null,
    [contextJobs, contextJobId]
  );

  // Fetch base candidates for current contextJobId & mode
  const loadCatalog = useCallbackE(async () => {
    setLoading(true);
    setLoadError('');
    const endpoint = contextJobId
      ? `/api/recruiting/jobs/${contextJobId}/candidates/?mode=${mode}&source=all`
      : `/api/recruiting/candidates/?mode=${mode}&source=all`;
    const res = await window.NSApi.get(endpoint);
    setLoading(false);
    if (!res.ok) {
      setLoadError(res.error.message || 'Nie udało się wczytać listy kandydatów.');
      return;
    }
    setResults(res.data.results || []);
    setAiDisclaimer(res.data.ai_disclaimer || AI_DISCLAIMER_FALLBACK);
  }, [contextJobId, mode]);

  useEffectE(() => {
    if (!activeAiQuery) loadCatalog();
  }, [loadCatalog, activeAiQuery]);

  // Run free-text AI search (F10 integrated into Kandydaci)
  const runAiSearch = async (rawQuery, overrideParsed) => {
    const q = String(rawQuery !== undefined ? rawQuery : query).trim();
    if (!q && !overrideParsed) {
      setActiveAiQuery('');
      setParsed(null);
      setSearchId(null);
      loadCatalog();
      return;
    }
    if (mode === 'classic' && !overrideParsed) {
      setActiveAiQuery('');
      setParsed(null);
      return;
    }
    setAiBusy(true);
    setLoadError('');
    const payload = overrideParsed ? { query: q || (parsed && parsed.role) || '', parsed: overrideParsed } : { query: q };
    const res = await window.NSApi.post('/api/recruiting/talent-search/', payload);
    setAiBusy(false);
    if (!res.ok) {
      setLoadError(res.error.message || 'Nie udało się przeanalizować zapytania AI.');
      return;
    }
    setSearchId(res.data.id || null);
    setParsed(res.data.parsed || null);
    setActiveAiQuery(q || (res.data.parsed && res.data.parsed.role) || 'Zapytanie AI');
    setResults(res.data.results || []);
    setAiDisclaimer(res.data.ai_disclaimer || AI_DISCLAIMER_FALLBACK);
    if (contextJobId) setContextJobId('');
  };

  const clearAiSearch = () => {
    setQuery('');
    setActiveAiQuery('');
    setParsed(null);
    setSearchId(null);
  };

  const handleModeSwitch = (nextMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    if (nextMode === 'classic') {
      setActiveAiQuery('');
      setParsed(null);
      setSearchId(null);
    } else if (query.trim()) {
      runAiSearch(query.trim());
    }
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

  const toggleParsedFormat = (fmt) => {
    if (!parsed) return;
    setParsed((p) => {
      const cur = Array.isArray(p.formats) ? p.formats : [];
      return { ...p, formats: cur.includes(fmt) ? cur.filter((x) => x !== fmt) : [...cur, fmt] };
    });
  };

  // Visible candidates (excluding hidden + classic text match if not in active AI query)
  const visibleBase = useMemoE(() => {
    const q = query.trim().toLowerCase();
    return results.filter((c) => {
      if (hiddenIds.includes(c.id)) return false;
      if (q && !activeAiQuery) {
        const hay = [
          c.display_name, c.role, c.location, LEVEL_LABEL[c.experience] || c.experience,
          ...(c.skills || []), ...(c.formats || []).map((f) => FORMAT_LABEL_E[f] || f)
        ].join(' ').toLowerCase();
        return q.split(/\s+/).every((tok) => hay.includes(tok));
      }
      return true;
    });
  }, [results, hiddenIds, query, activeAiQuery]);

  // Collection counts
  const collectionCounts = useMemoE(() => ({
    all: visibleBase.length,
    top: visibleBase.filter((c) => (c.match_percent || 0) >= 80).length,
    applied: visibleBase.filter((c) => c.source === 'applied').length,
    open: visibleBase.filter((c) => c.source === 'open_to_offers').length,
    remote: visibleBase.filter((c) => (c.formats || []).includes('remote')).length,
    shortlist: visibleBase.filter((c) => shortlistIds.includes(c.id)).length
  }), [visibleBase, shortlistIds]);

  // Apply collection first so filter-chip counts accurately show what's in the current tab
  const inCollection = useMemoE(() => {
    if (collection === 'top') return visibleBase.filter((c) => (c.match_percent || 0) >= 80);
    if (collection === 'applied') return visibleBase.filter((c) => c.source === 'applied');
    if (collection === 'open') return visibleBase.filter((c) => c.source === 'open_to_offers');
    if (collection === 'remote') return visibleBase.filter((c) => (c.formats || []).includes('remote'));
    if (collection === 'shortlist') return visibleBase.filter((c) => shortlistIds.includes(c.id));
    return visibleBase;
  }, [visibleBase, collection, shortlistIds]);

  // Dynamic counts inside each filter chip (never blind-click into empty!)
  const levelCounts = useMemoE(() => {
    const base = inCollection
      .filter((c) => formatFilter === 'all' || (c.formats || []).includes(formatFilter))
      .filter((c) => (c.match_percent || 0) >= minMatch);
    return {
      junior: base.filter((c) => c.experience === 'junior').length,
      middle: base.filter((c) => c.experience === 'middle').length,
      senior: base.filter((c) => c.experience === 'senior').length,
      lead: base.filter((c) => c.experience === 'lead').length
    };
  }, [inCollection, formatFilter, minMatch]);

  const formatCounts = useMemoE(() => {
    const base = inCollection
      .filter((c) => levelFilter === 'all' || c.experience === levelFilter)
      .filter((c) => (c.match_percent || 0) >= minMatch);
    return {
      remote: base.filter((c) => (c.formats || []).includes('remote')).length,
      hybrid: base.filter((c) => (c.formats || []).includes('hybrid')).length,
      office: base.filter((c) => (c.formats || []).includes('office')).length
    };
  }, [inCollection, levelFilter, minMatch]);

  const matchCounts = useMemoE(() => {
    const base = inCollection
      .filter((c) => levelFilter === 'all' || c.experience === levelFilter)
      .filter((c) => formatFilter === 'all' || (c.formats || []).includes(formatFilter));
    const map = {};
    CAND_MATCH_FILTERS.forEach((m) => { map[m] = base.filter((c) => (c.match_percent || 0) >= m).length; });
    return map;
  }, [inCollection, levelFilter, formatFilter]);

  const filtered = useMemoE(() => {
    return inCollection
      .filter((c) => levelFilter === 'all' || c.experience === levelFilter)
      .filter((c) => formatFilter === 'all' || (c.formats || []).includes(formatFilter))
      .filter((c) => (c.match_percent || 0) >= minMatch)
      .slice()
      .sort((a, b) => {
        if (sortBy === 'recent') return Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0) || (b.match_percent - a.match_percent);
        if (sortBy === 'experience') return (EXP_RANK[b.experience] || 0) - (EXP_RANK[a.experience] || 0) || (b.match_percent - a.match_percent);
        return (b.match_percent || 0) - (a.match_percent || 0);
      });
  }, [inCollection, levelFilter, formatFilter, minMatch, sortBy]);

  // Keep selectedIds valid when list changes
  useEffectE(() => {
    setSelectedIds((prev) => prev.filter((id) => results.some((c) => c.id === id) && !hiddenIds.includes(id)));
  }, [results, hiddenIds]);

  const allSelected = filtered.length > 0 && filtered.every((c) => selectedIds.includes(c.id));
  const toggleOne = (id) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleAll = () => {
    if (allSelected) setSelectedIds((prev) => prev.filter((id) => !filtered.some((c) => c.id === id)));
    else setSelectedIds((prev) => Array.from(new Set([...prev, ...filtered.map((c) => c.id)])));
  };

  const toggleShortlist = (cand) => {
    const exists = shortlistIds.includes(cand.id);
    setShortlistIds((prev) => (exists ? prev.filter((x) => x !== cand.id) : [cand.id, ...prev]));
    onToast && onToast(exists ? `Usunięto ${cand.display_name} z shortlisty.` : `Dodano ${cand.display_name} do shortlisty.`);
  };

  const handleHide = (cand) => {
    setHiddenIds((prev) => (prev.includes(cand.id) ? prev : [...prev, cand.id]));
    setSelectedIds((prev) => prev.filter((x) => x !== cand.id));
    if (activeCand && activeCand.id === cand.id) setActiveCand(null);
    onToast && onToast(`Ukryto profil ${cand.display_name}.`, 'Cofnij', () => {
      setHiddenIds((prev) => prev.filter((x) => x !== cand.id));
    });
  };

  const clearAllFilters = () => {
    setCollection('all');
    setLevelFilter('all');
    setFormatFilter('all');
    setMinMatch(0);
    clearAiSearch();
  };

  const hasActives = levelFilter !== 'all' || formatFilter !== 'all' || minMatch > 0 || collection !== 'all' || !!activeAiQuery;
  const selectedList = results.filter((c) => selectedIds.includes(c.id));

  const sendOfferFor = (cands) => {
    if (!onCreateOffer) return;
    onCreateOffer({
      candidates: cands,
      job: activeJob || null,
      talentSearch: parsed ? { id: searchId, query: activeAiQuery || query, parsed } : null
    });
  };

  const totalAvail = visibleBase.length;
  const match80 = visibleBase.filter((c) => (c.match_percent || 0) >= 80).length;
  const appliedCount = visibleBase.filter((c) => c.source === 'applied').length;
  const listAnimKey = `${collection}-${levelFilter}-${formatFilter}-${minMatch}-${sortBy}-${contextJobId}-${activeAiQuery}`;

  const COLLECTIONS_CAND = [
    { id: 'all', label: 'Wszyscy' },
    { id: 'top', label: 'Najlepsze 80%+' },
    { id: 'applied', label: 'Aplikowali' },
    { id: 'open', label: 'Otwarci na oferty' },
    { id: 'remote', label: 'Remote' },
    { id: 'shortlist', label: 'Shortlista' }
  ];

  return (
    <>
      {onBack && (
        <div className="job-page-top">
          <button type="button" className="back-link" onClick={onBack}>
            <Icon.ArrowLeft />Wróć do ofert
          </button>
        </div>
      )}

      <PageHead
        title={activeJob ? `Kandydaci: ${activeJob.title}` : 'Kandydaci'}
        right={
          <div className="row gap-10" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            {contextJobs.length > 0 && (
              <label className="context-select-pill" title="Wybierz kontekst dopasowania kandydatów">
                <Icon.Briefcase width={14} height={14} />
                <select
                  aria-label="Kontekst dopasowania kandydatów"
                  value={contextJobId}
                  onChange={(e) => {
                    setContextJobId(e.target.value);
                    setActiveAiQuery('');
                    setParsed(null);
                  }}>
                  <option value="">Wszyscy kandydaci</option>
                  {contextJobs.map((j) => (
                    <option key={j.id} value={j.id}>Oferta: {j.title}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        }>
        <span className="status-summary-line">
          Dostępnych <strong>{totalAvail} {plural(totalAvail, 'kandydat', 'kandydatów', 'kandydatów')}</strong>
          <span className="muted"> · {match80} z dopasowaniem 80%+ · {appliedCount} aplikowało bezpośrednio</span>
        </span>
      </PageHead>

      {/* Smart search + AI / Classic segmented switch */}
      <section className="col gap-10" aria-label="Wyszukiwanie kandydatów">
        <form className="search-row" onSubmit={(e) => { e.preventDefault(); runAiSearch(); }}>
          <div className="search-field">
            <Icon.Search width={18} height={18} style={{ color: 'var(--muted)', flexShrink: 0 }} />
            <label htmlFor="cand-search" className="sr">Szukaj kandydatów</label>
            <input
              id="cand-search"
              placeholder={mode === 'ai'
                ? 'Opisz kogo szukasz (np. Senior React TypeScript zdalnie) albo wpisz technologię…'
                : 'Filtruj po roli, technologii, mieście lub poziomie…'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" className="clear-btn" title="Wyczyść wyszukiwanie" aria-label="Wyczyść wyszukiwanie"
                onClick={clearAiSearch}>
                <Icon.X width={14} height={14} />
              </button>
            )}
            <div className="seg" role="group" aria-label="Tryb wyszukiwania kandydatów">
              <button type="button" className={mode === 'ai' ? 'on' : ''} aria-pressed={mode === 'ai'}
                onClick={() => handleModeSwitch('ai')}>
                <Icon.Spark width={12} height={12} />Dopasowanie AI
              </button>
              <button type="button" className={mode === 'classic' ? 'on' : ''} aria-pressed={mode === 'classic'}
                onClick={() => handleModeSwitch('classic')}>
                Filtry klasyczne
              </button>
            </div>
            <button type="submit" className={`btn btn-sec btn-sm ${aiBusy ? 'is-busy' : ''}`}
              disabled={aiBusy || (mode === 'ai' && !query.trim() && !activeAiQuery)}>
              {aiBusy ? 'Analizuję…' : 'Szukaj'}
            </button>
          </div>
        </form>

        <p className="mode-help">
          {mode === 'ai'
            ? 'AI rozumie naturalny opis roli i wyciąga kluczowe kryteria, porządkując kandydatów według dopasowania.'
            : 'Filtry klasyczne zawężają listę dokładnie po wpisanych słowach, poziomie, formacie i minimalnym dopasowaniu.'}
        </p>

        {/* Live quick suggestion chips */}
        <div className="row gap-6" style={{ flexWrap: 'wrap', alignItems: 'center' }} aria-label="Popularne wyszukiwania">
          <span className="hint" style={{ marginRight: 2 }}>Podpowiedzi:</span>
          {CAND_QUICK_SUGGESTIONS.map((s) => (
            <button key={s} type="button" className={`quick-chip ${query === s ? 'is-on' : ''}`}
              onClick={() => {
                setQuery(s);
                if (mode === 'ai') runAiSearch(s);
              }}>
              {s}
            </button>
          ))}
        </div>

        {/* Editable AI parsed criteria directly beneath search (F10 integrated) */}
        {mode === 'ai' && parsed && (
          <section className="card parsed-box" aria-label="Rozpoznane kryteria AI">
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div className="row gap-8" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="stage-badge"><Icon.AI width={13} height={13} />Rozpoznane przez AI</span>
                <span className="muted" style={{ fontSize: 13 }}>Popraw kryteria poniżej i przelicz dopasowanie.</span>
              </div>
              <div className="row gap-8">
                <button type="button" className="btn btn-ghost btn-sm" onClick={clearAiSearch}>Wyczyść AI</button>
                <button type="button" className={`btn btn-primary btn-sm ${aiBusy ? 'is-busy' : ''}`} disabled={aiBusy}
                  onClick={() => runAiSearch(query, parsed)}>
                  <Icon.Refresh />Zastosuj i przelicz
                </button>
              </div>
            </div>

            <div className="vac-grid-3">
              <div className="field">
                <label htmlFor="parsed-role" className="field-label" style={{ fontSize: 12 }}>Rola</label>
                <input id="parsed-role" className="input" style={{ height: 36 }} value={parsed.role || ''}
                  onChange={(e) => setParsed((p) => ({ ...p, role: e.target.value }))} />
              </div>
              <div className="field">
                <label htmlFor="parsed-exp" className="field-label" style={{ fontSize: 12 }}>Poziom</label>
                <select id="parsed-exp" className="input" style={{ height: 36 }} value={parsed.experience || ''}
                  onChange={(e) => setParsed((p) => ({ ...p, experience: e.target.value }))}>
                  <option value="">Dowolny</option>
                  <option value="junior">Junior</option>
                  <option value="middle">Mid-level</option>
                  <option value="senior">Senior</option>
                  <option value="lead">Lead / Expert</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="parsed-loc" className="field-label" style={{ fontSize: 12 }}>Lokalizacja</label>
                <input id="parsed-loc" className="input" style={{ height: 36 }} placeholder="Dowolna" value={parsed.location || ''}
                  onChange={(e) => setParsed((p) => ({ ...p, location: e.target.value }))} />
              </div>
            </div>

            <div className="row gap-14" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <div className="row gap-6" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="hint" style={{ fontWeight: 600 }}>Format:</span>
                {CAND_FORMAT_FILTERS.map((f) => {
                  const on = (parsed.formats || []).includes(f.id);
                  return (
                    <button key={f.id} type="button" className={on ? 'chip-on' : 'chip-off'}
                      aria-pressed={on} onClick={() => toggleParsedFormat(f.id)}>
                      {f.label}
                    </button>
                  );
                })}
              </div>

              <div className="row gap-6" style={{ flexWrap: 'wrap', alignItems: 'center', flex: 1 }}>
                <span className="hint" style={{ fontWeight: 600 }}>Umiejętności:</span>
                {(parsed.skills || []).map((s) => (
                  <span key={s} className="chip-on">
                    {s}
                    <button type="button" className="chip-rm" aria-label={`Usuń ${s}`} onClick={() => removeParsedSkill(s)}>
                      <Icon.X width={11} height={11} />
                    </button>
                  </span>
                ))}
                <div className="row gap-6" style={{ alignItems: 'center' }}>
                  <input className="input" style={{ height: 30, width: 136, fontSize: 12, padding: '0 10px' }}
                    placeholder="Dodaj skill…" value={skillDraft}
                    onChange={(e) => setSkillDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addParsedSkill(); } }} />
                  <button type="button" className="dd" style={{ height: 30, padding: '0 10px' }}
                    title="Dodaj umiejętność" onClick={addParsedSkill}>
                    <Icon.Plus width={12} height={12} />
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}
      </section>

      {/* Collection tabs with live counts */}
      <div className="cand-tabs" role="tablist" aria-label="Kolekcje kandydatów">
        {COLLECTIONS_CAND.map((c) => (
          <button key={c.id} type="button" role="tab"
            aria-selected={collection === c.id}
            className={`cand-tab ${collection === c.id ? 'is-active' : ''}`}
            data-collection={c.id}
            onClick={() => setCollection(c.id)}>
            <span>{c.label}</span>
            <span className="cand-tab-cnt">{collectionCounts[c.id] ?? 0}</span>
          </button>
        ))}
      </div>

      {/* Filter chips with counts inside + View toggle (Szczegóły/Kompakt) + Sort */}
      <div className="cand-toolbar">
        <div className="cand-chip-groups">
          <div className="pill-group" role="group" aria-label="Filtr poziomu">
            {CAND_LEVEL_FILTERS.map((l) => {
              const on = levelFilter === l.id;
              return (
                <button key={l.id} type="button" className={`dd dd-chip ${on ? 'on' : ''}`}
                  aria-pressed={on} data-filter-level={l.id}
                  onClick={() => setLevelFilter(on ? 'all' : l.id)}>
                  {l.label}<span className="chip-cnt">{levelCounts[l.id] ?? 0}</span>
                </button>
              );
            })}
          </div>

          <span className="toolbar-sep" aria-hidden="true"></span>

          <div className="pill-group" role="group" aria-label="Filtr formatu pracy">
            {CAND_FORMAT_FILTERS.map((f) => {
              const on = formatFilter === f.id;
              return (
                <button key={f.id} type="button" className={`dd dd-chip ${on ? 'on' : ''}`}
                  aria-pressed={on} data-filter-format={f.id}
                  onClick={() => setFormatFilter(on ? 'all' : f.id)}>
                  {f.label}<span className="chip-cnt">{formatCounts[f.id] ?? 0}</span>
                </button>
              );
            })}
          </div>

          <span className="toolbar-sep" aria-hidden="true"></span>

          <div className="pill-group" role="group" aria-label="Minimalne dopasowanie">
            {CAND_MATCH_FILTERS.map((m) => {
              const on = minMatch === m;
              return (
                <button key={m} type="button" className={`dd dd-chip ${on ? 'on' : ''}`}
                  aria-pressed={on} data-filter-match={m}
                  onClick={() => setMinMatch(on ? 0 : m)}>
                  {m}%+<span className="chip-cnt">{matchCounts[m] ?? 0}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="row gap-8 cand-toolbar-right">
          <div className="seg" role="group" aria-label="Widok listy kandydatów">
            <button type="button" className={view === 'detailed' ? 'on' : ''} aria-pressed={view === 'detailed'}
              onClick={() => setView('detailed')}>Szczegóły</button>
            <button type="button" className={view === 'compact' ? 'on' : ''} aria-pressed={view === 'compact'}
              onClick={() => setView('compact')}>Kompakt</button>
          </div>

          <div style={{ position: 'relative' }}>
            <button type="button" className="sort-btn" aria-haspopup="menu" aria-expanded={sortOpen}
              onClick={(e) => { e.stopPropagation(); setSortOpen((o) => !o); }}>
              <span className="muted">Sortuj:</span>
              <strong style={{ fontWeight: 600 }}>{(CAND_SORTS.find((s) => s.id === sortBy) || CAND_SORTS[0]).label}</strong>
              <Icon.Chevron />
            </button>
            {sortOpen && (
              <div className="menu-pop right" role="menu">
                {CAND_SORTS.map((s) => (
                  <button key={s.id} type="button" role="menuitem"
                    className={`menu-item ${sortBy === s.id ? 'is-on' : ''}`}
                    onClick={() => { setSortBy(s.id); setSortOpen(false); }}>
                    {s.label}{sortBy === s.id && <Icon.Check style={{ marginLeft: 'auto' }} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Active filters removable chips + Select all */}
      <div className="actives-row" style={{ justifyContent: 'space-between' }}>
        <div className="row gap-6" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
          {hasActives ? (
            <>
              <span className="muted" style={{ fontSize: 13 }}>Aktywne:</span>
              {activeAiQuery && (
                <button type="button" className="chip-n" onClick={clearAiSearch}>
                  AI: {activeAiQuery.slice(0, 32)}{activeAiQuery.length > 32 ? '…' : ''}<Icon.X width={12} height={12} />
                </button>
              )}
              {collection !== 'all' && (
                <button type="button" className="chip-n" onClick={() => setCollection('all')}>
                  {(COLLECTIONS_CAND.find((c) => c.id === collection) || {}).label}<Icon.X width={12} height={12} />
                </button>
              )}
              {levelFilter !== 'all' && (
                <button type="button" className="chip-n" onClick={() => setLevelFilter('all')}>
                  {LEVEL_LABEL[levelFilter] || levelFilter}<Icon.X width={12} height={12} />
                </button>
              )}
              {formatFilter !== 'all' && (
                <button type="button" className="chip-n" onClick={() => setFormatFilter('all')}>
                  {FORMAT_LABEL_E[formatFilter] || formatFilter}<Icon.X width={12} height={12} />
                </button>
              )}
              {minMatch > 0 && (
                <button type="button" className="chip-n" onClick={() => setMinMatch(0)}>
                  {minMatch}%+<Icon.X width={12} height={12} />
                </button>
              )}
              <button type="button" className="reset-link" onClick={clearAllFilters}>Wyczyść filtry</button>
            </>
          ) : (
            <span className="hint">Pokazujemy {filtered.length} {plural(filtered.length, 'kandydata', 'kandydatów', 'kandydatów')}</span>
          )}
        </div>

        {filtered.length > 0 && (
          <div className="row gap-8 select-all-wrap" onClick={toggleAll}>
            <CustomCheckbox checked={allSelected} onChange={toggleAll} label="Zaznacz wszystkich widocznych kandydatów" />
            <span className="hint" style={{ color: 'var(--ink2)', fontWeight: 500, cursor: 'pointer' }}>
              Zaznacz wszystkich ({filtered.length})
            </span>
          </div>
        )}
      </div>

      {/* Results list / Skeleton / Error / Empty */}
      {loading || aiBusy ? (
        <CandidateSkeletonList count={5} />
      ) : loadError ? (
        <ErrorState title="Nie udało się wczytać kandydatów" text={loadError} onRetry={loadCatalog} />
      ) : filtered.length === 0 ? (
        <div className="empty-state" data-empty-candidates="true">
          <div className="stub-icon" aria-hidden="true"><Icon.Users width={22} height={22} /></div>
          <span className="empty-state-title">Brak kandydatów dla wybranych filtrów</span>
          <span className="muted" style={{ maxWidth: 440 }}>
            {collection === 'shortlist'
              ? 'Twoja shortlista jest pusta. Kliknij ikonę gwiazdki przy kandydacie, aby zapisać go na później.'
              : 'Spróbuj poluzować kryteria poziomu, formatu albo minimalnego dopasowania.'}
          </span>
          <button type="button" className="btn btn-ghost" style={{ marginTop: 8 }} onClick={clearAllFilters}>
            Wyczyść filtry
          </button>
        </div>
      ) : (
        <div className="panel cand-panel" key={listAnimKey}
          style={{ marginBottom: selectedList.length > 0 ? 78 : 0 }}
          aria-label="Lista kandydatów">
          {filtered.map((cand, i) => {
            const checked = selectedIds.includes(cand.id);
            const starred = shortlistIds.includes(cand.id);
            const isApplied = cand.source === 'applied';
            const have = cand.matched_skills || [];
            const miss = cand.missing_skills || [];
            const offerSt = cand.offer_status ? OFFER_STATUS_CAND[cand.offer_status] : null;
            const metaParts = [
              cand.role,
              LEVEL_LABEL[cand.experience] || cand.experience,
              (cand.formats || []).map((f) => FORMAT_LABEL_E[f] || f).join(', '),
              cand.location,
              cand.years_exp,
              !cand.is_anonymous && cand.salary ? `~${Number(cand.salary).toLocaleString('pl-PL')} zł` : ''
            ].filter(Boolean);

            return (
              <div
                key={cand.id}
                className={`job is-click cand-row-v5 cand-list-item ${checked ? 'is-selected' : ''}`}
                style={{ '--stagger-i': Math.min(i, 8) }}
                data-candidate-id={cand.id}
                role="button"
                tabIndex={0}
                onClick={() => setActiveCand(cand)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setActiveCand(cand);
                  }
                }}>
                <CustomCheckbox
                  checked={checked}
                  onChange={() => toggleOne(cand.id)}
                  label={`Wybierz ${cand.display_name}`}
                />
                <CandidateAvatar candidate={cand} size={48} showBadge />
                <MatchCol value={cand.match_percent || 0} />

                <div className="jm">
                  <div className="jt-line">
                    <span className="jt">{cand.display_name}</span>
                    <span className={`cand-source-badge ${isApplied ? 'is-applied' : 'is-open'}`}>
                      {isApplied ? 'APLIKOWAŁ' : 'OTWARTY NA OFERTY'}
                    </span>
                    {cand.certificate_grade && (
                      <span className="badge badge-outline">CERTYFIKAT {cand.certificate_grade}</span>
                    )}
                    {cand.is_new && <span className="badge">NOWY</span>}
                    {offerSt && (
                      <span className="st" style={{ fontSize: 12, color: 'var(--muted)' }}>
                        <span className="dot" style={{ background: offerSt.color }}></span>{offerSt.label}
                      </span>
                    )}
                  </div>

                  <div className="meta">{metaParts.join(' · ')}</div>

                  {view === 'detailed' && (
                    <>
                      {(have.length > 0 || miss.length > 0 || (cand.skills || []).length > 0) && (
                        <div className="sk cand-skill-line">
                          {have.length > 0 ? (
                            <span className="have">✓ {have.slice(0, 4).join(', ')}</span>
                          ) : (
                            <span className="have">✓ {(cand.skills || []).slice(0, 4).join(', ')}</span>
                          )}
                          {miss.length > 0 && (
                            <span className="miss"> · brak: {miss.slice(0, 3).join(', ')}</span>
                          )}
                        </div>
                      )}
                      {cand.why && <div className="cand-why-line">{cand.why}</div>}
                    </>
                  )}
                </div>

                <div className="cand-row-actions" onClick={(e) => e.stopPropagation()}>
                  <button type="button"
                    className={`ico plain shortlist-btn ${starred ? 'is-starred' : ''}`}
                    title={starred ? 'Usuń z shortlisty' : 'Dodaj do shortlisty'}
                    aria-label={starred ? `Usuń ${cand.display_name} z shortlisty` : `Dodaj ${cand.display_name} do shortlisty`}
                    aria-pressed={starred}
                    onClick={() => toggleShortlist(cand)}>
                    <Icon.Star filled={starred} />
                  </button>
                  <button type="button" className="btn btn-sec btn-sm"
                    title="Utwórz spersonalizowaną ofertę AI"
                    onClick={() => sendOfferFor([cand])}>
                    <Icon.Send width={13} height={13} />Oferta
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm"
                    onClick={() => setActiveCand(cand)}>
                    Profil
                  </button>
                  <button type="button" className="ico plain"
                    title="Ukryj kandydata"
                    aria-label={`Ukryj ${cand.display_name}`}
                    onClick={() => handleHide(cand)}>
                    <Icon.X />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="ai-disclaimer-bar" role="note">
        <Icon.Shield />
        <span>{aiDisclaimer || AI_DISCLAIMER_FALLBACK}</span>
      </div>

      {/* Floating bulk selection bar */}
      {selectedList.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="Zaznaczeni kandydaci">
          <div className="row gap-10" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="avatar-stack" aria-hidden="true">
              {selectedList.slice(0, 4).map((c) => (
                <CandidateAvatar key={c.id} candidate={c} size={28} />
              ))}
              {selectedList.length > 4 && (
                <span className="avatar-stack-more">+{selectedList.length - 4}</span>
              )}
            </div>
            <span className="bulk-count-pill">{selectedList.length}</span>
            <strong>Wybrano {selectedList.length} {plural(selectedList.length, 'kandydata', 'kandydatów', 'kandydatów')}</strong>
            <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>
              {allSelected ? 'Odznacz wszystkich' : 'Zaznacz wszystkich'}
            </button>
            <button type="button" className="link-btn" style={{ fontSize: 13 }} onClick={() => setSelectedIds([])}>
              Wyczyść
            </button>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => sendOfferFor(selectedList)}>
            <Icon.Send />Utwórz ofertę ({selectedList.length})
          </button>
        </div>
      )}

      <CandidateProfileDrawer
        candidate={activeCand}
        list={filtered}
        onSelect={setActiveCand}
        onClose={() => setActiveCand(null)}
        onCreateOffer={sendOfferFor}
        onOpenChat={onOpenChat}
        onOpenFullProfile={onOpenFullProfile}
        shortlisted={!!(activeCand && shortlistIds.includes(activeCand.id))}
        onToggleShortlist={toggleShortlist}
        aiDisclaimer={aiDisclaimer}
      />
    </>
  );
}

// Back-compatible wrappers for F10 (#/talent-search) & F13 (job candidates)
function TalentSearchPage(props) {
  return <CandidatesCatalogPage {...props} initialMode="ai" />;
}

function JobCandidatesPage({ job, onBack, onToast, onCreateOffer, onOpenChat, onOpenFullProfile, user }) {
  return (
    <CandidatesCatalogPage
      user={user}
      initialJob={job}
      initialMode="ai"
      onBack={onBack}
      onToast={onToast}
      onCreateOffer={onCreateOffer}
      onOpenChat={onOpenChat}
      onOpenFullProfile={onOpenFullProfile}
    />
  );
}

Object.assign(window, { CandidatesCatalogPage, TalentSearchPage, JobCandidatesPage, CandidateProfileDrawer, RecruiterCompanyJobsPage });
