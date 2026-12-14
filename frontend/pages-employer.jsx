/* global React, Icon, EMPLOYER_STATUS, PageHead, MatchCol, plural */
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

  if (loading) return <div className="muted" style={{ padding: 24 }}>Wczytywanie profilu firmy…</div>;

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
      {verified && loading && <div className="muted" style={{ padding: 24 }}>Wczytywanie ofert…</div>}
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
        {state.loading && <p className="muted">Wczytywanie…</p>}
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
        <div className="pending-banner" role="status">
          <span className="live-dot"></span>
          {status === 'computing' ? 'Szukamy kandydatów…' : 'Wczytywanie…'}
        </div>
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
