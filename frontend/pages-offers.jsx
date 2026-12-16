/* global React, Icon, Loader, ErrorState, PageHead, CandidateAvatar, relTime, plural */
const { useState: useStateO, useEffect: useEffectO, useMemo: useMemoO, useCallback: useCallbackO } = React;

const OFFER_STATUS = {
  sent:     { label: 'Wysłana',    color: 'var(--st-sent)' },
  viewed:   { label: 'Wyświetlona', color: 'var(--st-interview)' },
  accepted: { label: 'Przyjęta',   color: 'var(--st-offer)' },
  declined: { label: 'Odrzucona',  color: 'var(--st-rejected)' }
};

const DRAFTS_KEY = 'nextstep_offer_drafts';

function loadOfferDrafts() {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFTS_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch (e) { return []; }
}

function saveOfferDrafts(list) {
  try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(list.slice(0, 12))); } catch (e) {}
}

// ============ F14 + F15 + F16: Recruiter offers (editor, bulk send, sent list) ============
function RecruiterOffersPage({ user, draftCtx, onClearDraft, onOpenChat, onNav, onToast }) {
  const [tab, setTab] = useStateO(draftCtx ? 'compose' : 'sent'); // sent | compose
  const [offers, setOffers] = useStateO([]);
  const [loading, setLoading] = useStateO(true);
  const [loadError, setLoadError] = useStateO('');
  const [statusFilter, setStatusFilter] = useStateO('all');
  const [expandedId, setExpandedId] = useStateO(null);

  // Composer state (F14 + F15)
  const [title, setTitle] = useStateO('');
  const [terms, setTerms] = useStateO('');
  const [text, setText] = useStateO('');
  const [history, setHistory] = useStateO([]); // rollback stack for regenerate
  const [recipients, setRecipients] = useStateO([]); // [{ id, display_name, role, match_percent }]
  const [checkedIds, setCheckedIds] = useStateO([]);
  const [generating, setGenerating] = useStateO(false);
  const [confirmOpen, setConfirmOpen] = useStateO(false);
  const [sending, setSending] = useStateO(false);
  const [sendSummary, setSendSummary] = useStateO(null);
  const [drafts, setDrafts] = useStateO(loadOfferDrafts);
  const [formError, setFormError] = useStateO('');

  const loadOffers = useCallbackO(async () => {
    setLoading(true); setLoadError('');
    const res = await window.NSApi.get('/api/recruiting/offers/');
    setLoading(false);
    if (!res.ok) {
      setLoadError(res.error.message || 'Nie udało się wczytać wysłanych ofert.');
      return;
    }
    setOffers(window.NSApi.listOf(res.data));
  }, []);

  useEffectO(() => { loadOffers(); }, [loadOffers]);

  // Pre-fill composer when arriving from F11 / F13 with selected candidates
  useEffectO(() => {
    if (!draftCtx) return;
    const cands = draftCtx.candidates || [];
    setRecipients(cands);
    setCheckedIds(cands.map((c) => c.id));
    setTitle(draftCtx.job ? `Propozycja współpracy: ${draftCtx.job.title}` : (draftCtx.talentSearch && draftCtx.talentSearch.parsed ? `Propozycja: ${draftCtx.talentSearch.parsed.role}` : 'Propozycja współpracy'));
    setTerms(draftCtx.job ? [draftCtx.job.salary, draftCtx.job.location].filter(Boolean).join(' · ') : 'Elastyczne warunki (B2B / UoP), praca zdalna lub hybrydowa');
    setText('');
    setHistory([]);
    setSendSummary(null);
    setFormError('');
    setTab('compose');
  }, [draftCtx]);

  const generateWithAI = async () => {
    if (generating) return;
    setGenerating(true); setFormError('');
    if (text.trim()) {
      setHistory((prev) => [{ title, terms, text, savedAt: new Date().toISOString() }, ...prev].slice(0, 5));
    }
    const payload = {
      candidate_id: checkedIds[0] || (recipients[0] && recipients[0].id) || null,
      job_id: (draftCtx && draftCtx.job && draftCtx.job.id) || null,
      talent_search_id: (draftCtx && draftCtx.talentSearch && draftCtx.talentSearch.id) || null,
      variant: history.length + 1
    };
    const res = await window.NSApi.post('/api/recruiting/offers/generate/', payload);
    setGenerating(false);
    if (!res.ok) {
      setFormError(res.error.message || 'Nie udało się wygenerować oferty.');
      return;
    }
    if (res.data.title) setTitle(res.data.title);
    if (res.data.terms) setTerms(res.data.terms);
    if (res.data.text) setText(res.data.text);
    onToast && onToast('Wygenerowano treść oferty przez AI.');
  };

  const rollbackVersion = () => {
    if (!history.length) return;
    const [prev, ...rest] = history;
    setTitle(prev.title);
    setTerms(prev.terms);
    setText(prev.text);
    setHistory(rest);
    onToast && onToast('Przywrócono poprzednią wersję oferty.');
  };

  const saveDraft = () => {
    if (!title.trim() && !text.trim()) { setFormError('Wpisz tytuł lub treść przed zapisaniem szkicu.'); return; }
    const item = { id: Date.now(), title: title.trim() || 'Szkic bez tytułu', terms: terms.trim(), text: text.trim(), savedAt: new Date().toISOString() };
    const next = [item, ...drafts.filter((d) => d.title !== item.title)];
    setDrafts(next);
    saveOfferDrafts(next);
    onToast && onToast('Szkic oferty został zapisany lokalnie.');
  };

  const openDraft = (d) => {
    setTitle(d.title || '');
    setTerms(d.terms || '');
    setText(d.text || '');
    setTab('compose');
  };

  const removeDraft = (id) => {
    const next = drafts.filter((d) => d.id !== id);
    setDrafts(next);
    saveOfferDrafts(next);
  };

  const toggleRecipient = (id) => {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const openConfirmSend = () => {
    setFormError('');
    if (checkedIds.length === 0) { setFormError('Wybierz co najmniej jednego kandydata.'); return; }
    if (title.trim().length < 3) { setFormError('Podaj tytuł oferty.'); return; }
    if (text.trim().length < 20) { setFormError('Treść oferty musi mieć co najmniej 20 znaków.'); return; }
    setConfirmOpen(true);
  };

  const doSendOffers = async () => {
    if (sending) return;
    setSending(true);
    const payload = {
      candidate_ids: checkedIds,
      title: title.trim(),
      terms: terms.trim(),
      text: text.trim(),
      job_id: (draftCtx && draftCtx.job && draftCtx.job.id) || null,
      talent_search_id: (draftCtx && draftCtx.talentSearch && draftCtx.talentSearch.id) || null
    };
    const res = await window.NSApi.post('/api/recruiting/offers/', payload);
    setSending(false);
    setConfirmOpen(false);
    if (!res.ok) {
      setFormError(res.error.message || 'Nie udało się wysłać ofert.');
      return;
    }
    const sent = (res.data && res.data.sent) || [];
    const failed = (res.data && res.data.failed) || [];
    setSendSummary({ sentCount: sent.length, failedCount: failed.length });
    onToast && onToast(`Wysłano ${sent.length} ${plural(sent.length, 'ofertę', 'oferty', 'ofert')}.`);
    onClearDraft && onClearDraft();
    await loadOffers();
    setTab('sent');
  };

  const filteredOffers = useMemoO(() => {
    if (statusFilter === 'all') return offers;
    return offers.filter((o) => o.status === statusFilter);
  }, [offers, statusFilter]);

  const selectedRecipients = recipients.filter((r) => checkedIds.includes(r.id));

  return (
    <>
      <PageHead title="Oferty" right={
        <div className="seg" role="tablist" aria-label="Widok ofert">
          <button type="button" role="tab" aria-selected={tab === 'sent'} className={tab === 'sent' ? 'on' : ''}
            onClick={() => setTab('sent')}>Wysłane ({offers.length})</button>
          <button type="button" role="tab" aria-selected={tab === 'compose'} className={tab === 'compose' ? 'on' : ''}
            onClick={() => setTab('compose')}>Edytor AI</button>
        </div>
      }>
        <span className="muted">Generuj spersonalizowane oferty przez AI, wysyłaj do wybranych kandydatów i śledź odpowiedzi.</span>
      </PageHead>

      {sendSummary && tab === 'sent' && (
        <div className="pending-banner" role="status" style={{ marginBottom: 16 }}>
          <Icon.Check />
          <span>
            Wysłano {sendSummary.sentCount} {plural(sendSummary.sentCount, 'ofertę', 'oferty', 'ofert')}
            {sendSummary.failedCount > 0 ? ` · pominięto ${sendSummary.failedCount}` : ''}.
            Dla każdego kandydata otwarto wątek w czacie.
          </span>
        </div>
      )}

      {tab === 'compose' ? (
        <div className="col gap-16">
          {/* F15: Recipients picker */}
          <section className="card card-lg" style={{ gap: 12 }} aria-label="Odbiorcy oferty">
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <h2 className="sec-title" style={{ margin: 0 }}>Odbiorcy ({checkedIds.length})</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNav && onNav('candidates')}>
                <Icon.Users />Wybierz kandydatów
              </button>
            </div>
            {recipients.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: 14 }}>
                Nie wybrano jeszcze kandydatów. Możesz przygotować szkic teraz, a odbiorców zaznaczyć w Wyszukiwaniu AI lub na liście kandydatów oferty.
              </p>
            ) : (
              <div className="recipient-list">
                {recipients.map((c) => {
                  const checked = checkedIds.includes(c.id);
                  return (
                    <label key={c.id} className={`recipient-chip ${checked ? 'is-on' : ''}`}>
                      <input type="checkbox" checked={checked} onChange={() => toggleRecipient(c.id)} />
                      <CandidateAvatar candidate={c} size={22} />
                      <span><strong>{c.display_name}</strong> · {c.role} ({c.match_percent}%)</span>
                    </label>
                  );
                })}
              </div>
            )}
          </section>

          {/* F14: AI Offer Editor */}
          <section className="card card-lg vac-form" aria-label="Edytor oferty AI">
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <h2 className="sec-title" style={{ margin: 0 }}>Treść oferty</h2>
              <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
                {history.length > 0 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={rollbackVersion}>
                    Cofnij wersję ({history.length})
                  </button>
                )}
                <button type="button" className="btn btn-ghost btn-sm" disabled={generating} onClick={generateWithAI}>
                  <Icon.AI />{generating ? 'Generuję…' : text.trim() ? 'Wygeneruj ponownie' : 'Wygeneruj przez AI'}
                </button>
              </div>
            </div>

            <div className="field">
              <label htmlFor="offer-title" className="field-label">Tytuł oferty</label>
              <input id="offer-title" className="input" placeholder="np. Propozycja współpracy: Senior Frontend Developer"
                value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>

            <div className="field">
              <label htmlFor="offer-terms" className="field-label">Warunki (widełki, tryb, umowa)</label>
              <input id="offer-terms" className="input" placeholder="np. 18 000 – 24 000 zł B2B / UoP · Zdalnie"
                value={terms} onChange={(e) => setTerms(e.target.value)} />
            </div>

            <div className="field">
              <label htmlFor="offer-text" className="field-label">Wiadomość do kandydata</label>
              <textarea id="offer-text" className="textarea" rows="7"
                placeholder="Opisz rolę, projekt i dlaczego ten kandydat pasuje do zespołu — albo kliknij „Wygeneruj przez AI”…"
                value={text} onChange={(e) => setText(e.target.value)} />
            </div>

            {formError && <div className="auth2-error" role="alert">{formError}</div>}

            <div className="row gap-8" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-ghost" onClick={saveDraft}>Zapisz szkic</button>
              <button type="button" className="btn btn-primary" onClick={openConfirmSend} disabled={sending}>
                <Icon.Send />Przejdź do podglądu i wysyłki ({checkedIds.length})
              </button>
            </div>
          </section>

          {drafts.length > 0 && (
            <section className="col gap-8" aria-label="Zapisane szkice">
              <h3 className="sec-title" style={{ margin: 0 }}>Zapisane szkice ({drafts.length})</h3>
              <div className="col gap-8">
                {drafts.map((d) => (
                  <div key={d.id} className="card row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <div className="col gap-4" style={{ minWidth: 0 }}>
                      <strong>{d.title}</strong>
                      <span className="muted" style={{ fontSize: 12 }}>{relTime(d.savedAt)}</span>
                    </div>
                    <div className="row gap-8">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => openDraft(d)}>Otwórz</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeDraft(d.id)}>Usuń</button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* F16: Sent offers list */
        <div className="col gap-14">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div className="seg" role="tablist" aria-label="Filtr statusu ofert">
              {[
                { id: 'all', label: 'Wszystkie' },
                { id: 'sent', label: 'Wysłane' },
                { id: 'viewed', label: 'Wyświetlone' },
                { id: 'accepted', label: 'Przyjęte' },
                { id: 'declined', label: 'Odrzucone' }
              ].map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={statusFilter === t.id}
                  className={statusFilter === t.id ? 'on' : ''}
                  onClick={() => setStatusFilter(t.id)}>{t.label}</button>
              ))}
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onNav && onNav('candidates')}>
              <Icon.Users />Przeglądaj kandydatów
            </button>
          </div>

          {loading ? (
            <Loader text="Wczytywanie wysłanych ofert…" />
          ) : loadError ? (
            <ErrorState title="Nie udało się wczytać ofert" text={loadError} onRetry={loadOffers} />
          ) : filteredOffers.length === 0 ? (
            <div className="card card-lg stub-card">
              <div className="stub-icon" aria-hidden="true"><Icon.Send width="20" height="20" /></div>
              <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Brak wysłanych ofert</h2>
              <p className="muted" style={{ margin: 0, maxWidth: 480, lineHeight: 1.5 }}>
                Zaznacz dopasowanych kandydatów w Wyszukiwaniu AI lub na liście kandydatów dla oferty i wyślij im spersonalizowaną propozycję.
              </p>
              <button type="button" className="btn btn-primary" style={{ marginTop: 6 }} onClick={() => onNav && onNav('candidates')}>
                <Icon.Users />Przeglądaj kandydatów
              </button>
            </div>
          ) : (
            <div className="col gap-10">
              {filteredOffers.map((o) => {
                const st = OFFER_STATUS[o.status] || OFFER_STATUS.sent;
                const expanded = expandedId === o.id;
                return (
                  <article key={o.id} className="card vac-card" data-offer-id={o.id}>
                    <div className="vac-card-head">
                      <div className="row gap-12" style={{ alignItems: 'center', minWidth: 0, flex: 1 }}>
                        <CandidateAvatar
                          candidate={{
                            id: o.candidate_id,
                            display_name: o.candidate_name,
                            is_anonymous: o.candidate_is_anonymous !== undefined ? o.candidate_is_anonymous : o.status !== 'accepted',
                            avatar_url: o.candidate_avatar_url || null,
                            avatar_variant: o.candidate_avatar_variant || null
                          }}
                          size={42}
                          showBadge
                        />
                        <div className="col gap-4" style={{ minWidth: 0 }}>
                          <div className="row gap-8" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                            <h3 className="vac-card-title">{o.title || 'Oferta współpracy'}</h3>
                            <span className="vac-status">
                              <span className="dot" style={{ background: st.color }}></span>
                              {st.label}
                            </span>
                          </div>
                          <div className="vac-meta">
                            <strong>{o.candidate_name}</strong>
                            {o.job_title && <><span>·</span><span>{o.job_title}</span></>}
                            {o.terms && <><span>·</span><span>{o.terms}</span></>}
                            {o.created_at && <><span>·</span><span>{relTime(o.created_at)}</span></>}
                          </div>
                        </div>
                      </div>
                      <div className="row gap-8 vac-actions">
                        <button type="button" className="btn btn-ghost btn-sm"
                          onClick={() => setExpandedId(expanded ? null : o.id)}>
                          {expanded ? 'Zwiń treść' : 'Podgląd'}
                        </button>
                        {o.conversation_id && onOpenChat && (
                          <button type="button" className="btn btn-primary btn-sm"
                            onClick={() => onOpenChat(o.conversation_id)}>
                            <Icon.Chat />Otwórz czat
                          </button>
                        )}
                      </div>
                    </div>
                    {expanded && (
                      <div className="offer-preview-body">{o.text}</div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* F15: Bulk send confirmation modal */}
      {confirmOpen && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Potwierdzenie wysyłki ofert"
          onClick={(e) => { if (e.target === e.currentTarget && !sending) setConfirmOpen(false); }}>
          <div className="modal-card offer-confirm-modal">
            <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>
              Wysłać ofertę do {selectedRecipients.length} {plural(selectedRecipients.length, 'kandydata', 'kandydatów', 'kandydatów')}?
            </h2>
            <div className="tags">
              {selectedRecipients.map((r) => (
                <span key={r.id} className="tag tag-hi" style={{ paddingLeft: 5 }}>
                  <CandidateAvatar candidate={r} size={20} />
                  {r.display_name}
                </span>
              ))}
            </div>
            <div className="offer-preview-body">
              <div style={{ fontWeight: 700, marginBottom: 4 }}>{title}</div>
              {terms && <div className="muted" style={{ fontSize: 13, marginBottom: 8 }}>{terms}</div>}
              <div style={{ whiteSpace: 'pre-wrap' }}>{text}</div>
            </div>
            <div className="row gap-8" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" disabled={sending} onClick={() => setConfirmOpen(false)}>Wróć</button>
              <button type="button" className={`btn btn-primary ${sending ? 'is-busy' : ''}`} disabled={sending} onClick={doSendOffers}>
                <Icon.Send />{sending ? 'Wysyłanie…' : 'Potwierdź i wyślij'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ============ F17: Candidate offers page (viewed tracking, accept/decline, open chat) ============
function CandidateOffersPage({ user, onOpenChat, onToast, onChanged }) {
  const [offers, setOffers] = useStateO([]);
  const [loading, setLoading] = useStateO(true);
  const [error, setError] = useStateO('');
  const [selected, setSelected] = useStateO(null);
  const [confirmAction, setConfirmAction] = useStateO(null); // 'accepted' | 'declined' | null
  const [busy, setBusy] = useStateO(false);

  const load = useCallbackO(async () => {
    setLoading(true); setError('');
    const res = await window.NSApi.get('/api/recruiting/offers/');
    setLoading(false);
    if (!res.ok) {
      setError(res.error.message || 'Nie udało się wczytać ofert.');
      return;
    }
    const list = window.NSApi.listOf(res.data);
    setOffers(list);
  }, []);

  useEffectO(() => {
    if (!loading) onChanged && onChanged(offers);
  }, [offers, loading]);

  useEffectO(() => { load(); }, [load]);

  const openOffer = async (offer) => {
    setSelected(offer);
    setConfirmAction(null);
    if (offer.status === 'sent') {
      const res = await window.NSApi.patch(`/api/recruiting/offers/${offer.id}/`, { status: 'viewed' });
      if (res.ok && res.data) {
        setSelected(res.data);
        setOffers((prev) => prev.map((x) => (x.id === offer.id ? res.data : x)));
      }
    }
  };

  const respond = async (status) => {
    if (!selected || busy) return;
    setBusy(true);
    const res = await window.NSApi.patch(`/api/recruiting/offers/${selected.id}/`, { status });
    setBusy(false);
    setConfirmAction(null);
    if (!res.ok) {
      onToast && onToast(res.error.message || 'Nie udało się zapisać decyzji.');
      return;
    }
    const updated = res.data;
    setSelected(updated);
    setOffers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    onToast && onToast(status === 'accepted'
      ? `Zaakceptowano ofertę od ${updated.company_name}. Możesz teraz pisać w czacie.`
      : `Odrzucono ofertę od ${updated.company_name}.`);
  };

  if (selected) {
    const st = OFFER_STATUS[selected.status] || OFFER_STATUS.sent;
    const canDecide = selected.status === 'sent' || selected.status === 'viewed';
    return (
      <>
        <button type="button" className="back-link" onClick={() => { setSelected(null); setConfirmAction(null); }}>
          <Icon.ArrowLeft />Wróć do zaproszeń i ofert
        </button>
        <PageHead title={selected.title || 'Oferta od rekrutera'} right={
          <span className="vac-status">
            <span className="dot" style={{ background: st.color }}></span>{st.label}
          </span>
        }>
          <span className="muted">
            {selected.company_name}{selected.recruiter_name ? ` · ${selected.recruiter_name}` : ''}
            {selected.created_at ? ` · ${relTime(selected.created_at)}` : ''}
          </span>
        </PageHead>

        <article className="card card-lg" style={{ gap: 16 }}>
          {selected.terms && (
            <div className="pending-banner">
              <strong>Warunki:</strong><span>{selected.terms}</span>
            </div>
          )}
          <div className="offer-preview-body" style={{ fontSize: 15 }}>{selected.text}</div>

          {canDecide && !confirmAction && (
            <div className="row gap-10" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" disabled={busy}
                onClick={() => setConfirmAction('accepted')}>
                <Icon.Check />Akceptuj ofertę
              </button>
              <button type="button" className="btn btn-ghost" disabled={busy}
                onClick={() => setConfirmAction('declined')}>
                <Icon.X />Odrzuć
              </button>
              {selected.conversation_id && onOpenChat && (
                <button type="button" className="btn btn-ghost" onClick={() => onOpenChat(selected.conversation_id)}>
                  <Icon.Chat />Napisz do rekrutera
                </button>
              )}
            </div>
          )}

          {confirmAction && (
            <div className="vac-confirm" role="alertdialog" aria-label="Potwierdź decyzję">
              <span>
                {confirmAction === 'accepted'
                  ? `Zaakceptować ofertę od ${selected.company_name}? Rekruter zobaczy Twoje dane kontaktowe.`
                  : `Odrzucić ofertę od ${selected.company_name}?`}
              </span>
              <div className="row gap-8">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmAction(null)}>Anuluj</button>
                <button type="button" className={`btn btn-sm ${confirmAction === 'accepted' ? 'btn-primary' : 'btn-danger'}`}
                  disabled={busy} onClick={() => respond(confirmAction)}>
                  {busy ? 'Zapisywanie…' : confirmAction === 'accepted' ? 'Potwierdź akceptację' : 'Potwierdź odrzucenie'}
                </button>
              </div>
            </div>
          )}

          {!canDecide && selected.conversation_id && onOpenChat && (
            <div className="row gap-10">
              <button type="button" className="btn btn-primary" onClick={() => onOpenChat(selected.conversation_id)}>
                <Icon.Chat />Napisz do rekrutera
              </button>
            </div>
          )}
        </article>
      </>
    );
  }

  return (
    <>
      <PageHead title="Zaproszenia i oferty">
        <span className="muted">Bezpośrednie propozycje od rekruterów. Kliknij ofertę, żeby zobaczyć szczegóły i odpowiedzieć.</span>
      </PageHead>

      {loading ? (
        <Loader text="Wczytywanie ofert…" />
      ) : error ? (
        <ErrorState title="Nie udało się wczytać ofert" text={error} onRetry={load} />
      ) : offers.length === 0 ? (
        <div className="card card-lg stub-card">
          <div className="stub-icon" aria-hidden="true"><Icon.Mail width="20" height="20" /></div>
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Brak nowych ofert od rekruterów</h2>
          <p className="muted" style={{ margin: 0, maxWidth: 480, lineHeight: 1.5 }}>
            Gdy rekruter wyśle Ci ofertę, pojawi się ona tutaj oraz automatycznie otworzy się czat.
          </p>
        </div>
      ) : (
        <div className="col gap-12">
          {offers.map((o) => {
            const st = OFFER_STATUS[o.status] || OFFER_STATUS.sent;
            return (
              <article key={o.id} className="card vac-card is-click" data-cand-offer-id={o.id}
                onClick={() => openOffer(o)} role="button" tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openOffer(o); } }}>
                <div className="vac-card-head">
                  <div className="col gap-4" style={{ minWidth: 0 }}>
                    <div className="row gap-8" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                      <h3 className="vac-card-title">{o.title || 'Oferta współpracy'}</h3>
                      <span className="vac-status">
                        <span className="dot" style={{ background: st.color }}></span>{st.label}
                      </span>
                    </div>
                    <div className="vac-meta">
                      <strong>{o.company_name}</strong>
                      {o.terms && <><span>·</span><span>{o.terms}</span></>}
                      {o.created_at && <><span>·</span><span>{relTime(o.created_at)}</span></>}
                    </div>
                  </div>
                  <button type="button" className="btn btn-primary btn-sm" onClick={(e) => { e.stopPropagation(); openOffer(o); }}>
                    Zobacz ofertę
                  </button>
                </div>
                {o.text && <p className="vac-desc">{o.text}</p>}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
