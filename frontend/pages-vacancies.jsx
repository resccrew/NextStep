/* global React, Icon, Loader, ErrorState, PageHead, relTime, plural */
const { useState: useStateV, useEffect: useEffectV, useMemo: useMemoV, useCallback: useCallbackV } = React;

const VAC_LEVELS = [
  { id: 'junior', label: 'Junior' },
  { id: 'middle', label: 'Mid-level' },
  { id: 'senior', label: 'Senior' },
  { id: 'lead',   label: 'Lead / Expert' }
];
const VAC_MODES = [
  { id: 'remote', label: 'Zdalnie' },
  { id: 'hybrid', label: 'Hybrydowo' },
  { id: 'office', label: 'Biuro' }
];
const VAC_QUICK_SKILLS = ['React', 'TypeScript', 'Python', 'Java', 'Node.js', 'SQL', 'Docker', 'AWS', 'Figma', 'Playwright'];

const levelText = (id) => (VAC_LEVELS.find((l) => l.id === id) || {}).label || id || '—';
const modeText = (id) => (VAC_MODES.find((m) => m.id === id) || {}).label || id || '—';

function emptyForm() {
  return {
    title: '',
    description: '',
    tags: [],
    experience_level: 'middle',
    work_mode: 'remote',
    salary_min: '',
    salary_max: '',
    location: '',
    status: 'active'
  };
}

function formFromJob(job) {
  return {
    title: job.title || '',
    description: job.description || '',
    tags: Array.isArray(job.tags) ? job.tags.slice() : [],
    experience_level: job.experience_level || 'middle',
    work_mode: job.work_mode || 'remote',
    salary_min: job.salary_min != null ? String(job.salary_min) : '',
    salary_max: job.salary_max != null ? String(job.salary_max) : '',
    location: job.location || '',
    status: job.status === 'closed' ? 'closed' : 'active'
  };
}

function validateVacancyForm(f) {
  const err = {};
  if (String(f.title || '').trim().length < 5) err.title = 'Tytuł musi mieć co najmniej 5 znaków.';
  if (String(f.description || '').trim().length < 50) err.description = 'Opis musi mieć co najmniej 50 znaków.';
  if (!Array.isArray(f.tags) || f.tags.length === 0) err.tags = 'Dodaj co najmniej jedną umiejętność.';
  if (!['junior', 'middle', 'senior', 'lead'].includes(f.experience_level)) err.experience_level = 'Wybierz poziom doświadczenia.';
  if (!['remote', 'hybrid', 'office'].includes(f.work_mode)) err.work_mode = 'Wybierz format pracy.';
  if (f.work_mode !== 'remote' && !String(f.location || '').trim()) err.location = 'Podaj lokalizację dla pracy stacjonarnej lub hybrydowej.';
  const sMin = f.salary_min !== '' ? Number(f.salary_min) : null;
  const sMax = f.salary_max !== '' ? Number(f.salary_max) : null;
  if (sMin !== null && (!Number.isFinite(sMin) || sMin < 0)) err.salary_min = 'Podaj poprawną kwotę minimalną.';
  if (sMax !== null && (!Number.isFinite(sMax) || sMax < 0)) err.salary_max = 'Podaj poprawną kwotę maksymalną.';
  if (sMin !== null && sMax !== null && sMin > sMax) err.salary_max = 'Kwota „do” nie może być mniejsza niż „od”.';
  return err;
}

// ============ F18: Own vacancies CRUD (available for all roles) ============
function MyJobsPage({ user, onToast, onOpenCandidates }) {
  const [items, setItems] = useStateV([]);
  const [loading, setLoading] = useStateV(true);
  const [loadError, setLoadError] = useStateV('');
  const [query, setQuery] = useStateV('');
  const [statusFilter, setStatusFilter] = useStateV('all'); // all | active | closed
  const [editing, setEditing] = useStateV(null); // null | 'new' | job object
  const [form, setForm] = useStateV(emptyForm);
  const [skillInput, setSkillInput] = useStateV('');
  const [fieldErrors, setFieldErrors] = useStateV({});
  const [formError, setFormError] = useStateV('');
  const [saving, setSaving] = useStateV(false);
  const [busyId, setBusyId] = useStateV(null);
  const [confirmDelete, setConfirmDelete] = useStateV(null);

  const load = useCallbackV(async () => {
    setLoading(true);
    setLoadError('');
    const res = await window.NSApi.get('/api/recruiting/my-jobs/');
    setLoading(false);
    if (!res.ok) {
      setLoadError(res.error.message || 'Nie udało się wczytać Twoich ofert.');
      return;
    }
    setItems(window.NSApi.listOf(res.data));
  }, []);

  useEffectV(() => { load(); }, [load]);

  const filtered = useMemoV(() => {
    const q = query.trim().toLowerCase();
    return items.filter((j) => {
      if (statusFilter !== 'all' && (j.status || 'active') !== statusFilter) return false;
      if (!q) return true;
      return (j.title || '').toLowerCase().includes(q)
        || (j.location || '').toLowerCase().includes(q)
        || (j.tags || []).some((t) => String(t).toLowerCase().includes(q));
    });
  }, [items, query, statusFilter]);

  const openCreate = () => {
    setEditing('new');
    setForm(emptyForm());
    setSkillInput('');
    setFieldErrors({});
    setFormError('');
    window.scrollTo(0, 0);
  };

  const openEdit = (job) => {
    setEditing(job);
    setForm(formFromJob(job));
    setSkillInput('');
    setFieldErrors({});
    setFormError('');
    window.scrollTo(0, 0);
  };

  const closeForm = () => {
    setEditing(null);
    setFieldErrors({});
    setFormError('');
  };

  const addSkill = (raw) => {
    const val = String(raw !== undefined ? raw : skillInput).trim();
    if (!val) return;
    if (!form.tags.some((t) => t.toLowerCase() === val.toLowerCase())) {
      setForm((prev) => ({ ...prev, tags: [...prev.tags, val] }));
      setFieldErrors((prev) => ({ ...prev, tags: undefined }));
    }
    if (raw === undefined) setSkillInput('');
  };

  const removeSkill = (skill) => {
    setForm((prev) => ({ ...prev, tags: prev.tags.filter((t) => t !== skill) }));
  };

  const submitForm = async (e) => {
    e.preventDefault();
    if (saving) return;
    setFormError('');
    const errs = validateVacancyForm(form);
    setFieldErrors(errs);
    if (Object.keys(errs).length) {
      setFormError(Object.values(errs)[0]);
      return;
    }

    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      tags: form.tags,
      experience_level: form.experience_level,
      work_mode: form.work_mode,
      location: form.location.trim() || (form.work_mode === 'remote' ? 'Zdalnie' : ''),
      salary_min: form.salary_min !== '' ? Number(form.salary_min) : null,
      salary_max: form.salary_max !== '' ? Number(form.salary_max) : null,
      status: form.status
    };

    setSaving(true);
    const isNew = editing === 'new';
    const res = isNew
      ? await window.NSApi.post('/api/recruiting/my-jobs/', payload)
      : await window.NSApi.patch(`/api/recruiting/my-jobs/${editing.id}/`, payload);
    setSaving(false);

    if (!res.ok) {
      setFieldErrors(res.error.fields || {});
      setFormError(res.error.message || 'Nie udało się zapisać oferty.');
      return;
    }

    const saved = res.data;
    if (isNew) {
      setItems((prev) => [saved, ...prev]);
      onToast && onToast('Oferta została dodana i opublikowana.');
    } else {
      setItems((prev) => prev.map((x) => (x.id === saved.id ? saved : x)));
      onToast && onToast('Zmiany w ofercie zostały zapisane.');
    }
    closeForm();
  };

  const toggleStatus = async (job) => {
    if (busyId) return;
    const nextStatus = job.status === 'closed' ? 'active' : 'closed';
    setBusyId(job.id);
    const res = await window.NSApi.patch(`/api/recruiting/my-jobs/${job.id}/`, { status: nextStatus });
    setBusyId(null);
    if (!res.ok) {
      onToast && onToast(res.error.message || 'Nie udało się zmienić statusu.');
      return;
    }
    setItems((prev) => prev.map((x) => (x.id === job.id ? res.data : x)));
    onToast && onToast(nextStatus === 'closed' ? 'Oferta została zamknięta.' : 'Oferta została wznowiona.');
  };

  const doDelete = async (job) => {
    if (busyId) return;
    setBusyId(job.id);
    const res = await window.NSApi.del(`/api/recruiting/my-jobs/${job.id}/`);
    setBusyId(null);
    setConfirmDelete(null);
    if (!res.ok) {
      onToast && onToast(res.error.message || 'Nie udało się usunąć oferty.');
      return;
    }
    setItems((prev) => prev.filter((x) => x.id !== job.id));
    onToast && onToast('Oferta została usunięta.');
  };

  const fieldErr = (k) => (fieldErrors[k] ? <span className="field-error">{fieldErrors[k]}</span> : null);

  // ----- Form view (create / edit) -----
  if (editing) {
    const isNew = editing === 'new';
    const descLen = form.description.trim().length;
    return (
      <>
        <button type="button" className="back-link" onClick={closeForm}>
          <Icon.ArrowLeft />Wróć do własnych ofert
        </button>
        <PageHead title={isNew ? 'Dodaj własną ofertę' : 'Edytuj ofertę'}>
          <span className="muted">Oferta pojawi się w wyszukiwarce NextStep z możliwością bezpośredniej aplikacji.</span>
        </PageHead>

        <form className="card card-lg vac-form" onSubmit={submitForm} noValidate>
          <div className="field">
            <label htmlFor="vac-title" className="field-label">Nazwa stanowiska</label>
            <input id="vac-title" className="input" placeholder="np. Senior Frontend Developer (React)"
              value={form.title} aria-invalid={!!fieldErrors.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
            {fieldErr('title')}
          </div>

          <div className="vac-grid-2">
            <div className="field">
              <label htmlFor="vac-level" className="field-label">Poziom doświadczenia</label>
              <select id="vac-level" className="input" value={form.experience_level}
                aria-invalid={!!fieldErrors.experience_level}
                onChange={(e) => setForm((p) => ({ ...p, experience_level: e.target.value }))}>
                {VAC_LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
              {fieldErr('experience_level')}
            </div>

            <div className="field">
              <span className="field-label">Format pracy</span>
              <div className="seg seg-full" role="radiogroup" aria-label="Format pracy">
                {VAC_MODES.map((m) => (
                  <button key={m.id} type="button" role="radio" aria-checked={form.work_mode === m.id}
                    className={form.work_mode === m.id ? 'on' : ''}
                    onClick={() => setForm((p) => ({ ...p, work_mode: m.id }))}>
                    {m.label}
                  </button>
                ))}
              </div>
              {fieldErr('work_mode')}
            </div>
          </div>

          <div className="vac-grid-3">
            <div className="field">
              <label htmlFor="vac-location" className="field-label">Lokalizacja</label>
              <input id="vac-location" className="input"
                placeholder={form.work_mode === 'remote' ? 'np. Polska / Zdalnie' : 'np. Warszawa'}
                value={form.location} aria-invalid={!!fieldErrors.location}
                onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))} />
              {fieldErr('location')}
            </div>
            <div className="field">
              <label htmlFor="vac-smin" className="field-label">Widełki od (PLN)</label>
              <input id="vac-smin" className="input" type="number" min="0" step="500" placeholder="np. 14000"
                value={form.salary_min} aria-invalid={!!fieldErrors.salary_min}
                onChange={(e) => setForm((p) => ({ ...p, salary_min: e.target.value }))} />
              {fieldErr('salary_min')}
            </div>
            <div className="field">
              <label htmlFor="vac-smax" className="field-label">Widełki do (PLN)</label>
              <input id="vac-smax" className="input" type="number" min="0" step="500" placeholder="np. 20000"
                value={form.salary_max} aria-invalid={!!fieldErrors.salary_max}
                onChange={(e) => setForm((p) => ({ ...p, salary_max: e.target.value }))} />
              {fieldErr('salary_max')}
            </div>
          </div>

          <div className="field">
            <label htmlFor="vac-skill" className="field-label">Wymagane umiejętności</label>
            <div className="row gap-8">
              <input id="vac-skill" className="input" style={{ flex: 1 }} placeholder="Wpisz umiejętność i naciśnij Enter"
                value={skillInput} aria-invalid={!!fieldErrors.tags}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }} />
              <button type="button" className="btn btn-ghost" onClick={() => addSkill()}>
                <Icon.Plus />Dodaj
              </button>
            </div>
            {form.tags.length > 0 && (
              <div className="tags" style={{ marginTop: 6 }}>
                {form.tags.map((t) => (
                  <span key={t} className="tag tag-hi">
                    {t}
                    <button type="button" className="tagx" aria-label={`Usuń ${t}`} onClick={() => removeSkill(t)}>×</button>
                  </span>
                ))}
              </div>
            )}
            <div className="tags" style={{ marginTop: 4 }}>
              {VAC_QUICK_SKILLS.filter((s) => !form.tags.some((t) => t.toLowerCase() === s.toLowerCase())).slice(0, 7).map((s) => (
                <button key={s} type="button" className="tag tag-pick" onClick={() => addSkill(s)}>+ {s}</button>
              ))}
            </div>
            {fieldErr('tags')}
          </div>

          <div className="field">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <label htmlFor="vac-desc" className="field-label">Opis stanowiska</label>
              <span className="muted" style={{ fontSize: 12 }}>{descLen} / min. 50 znaków</span>
            </div>
            <textarea id="vac-desc" className="textarea" rows="5"
              placeholder="Opisz zakres obowiązków, projekt, wymagania oraz to, co oferujesz…"
              value={form.description} aria-invalid={!!fieldErrors.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
            {fieldErr('description')}
          </div>

          {!isNew && (
            <div className="field">
              <span className="field-label">Status publikacji</span>
              <div className="seg" role="radiogroup" aria-label="Status publikacji">
                <button type="button" role="radio" aria-checked={form.status === 'active'}
                  className={form.status === 'active' ? 'on' : ''}
                  onClick={() => setForm((p) => ({ ...p, status: 'active' }))}>Aktywna</button>
                <button type="button" role="radio" aria-checked={form.status === 'closed'}
                  className={form.status === 'closed' ? 'on' : ''}
                  onClick={() => setForm((p) => ({ ...p, status: 'closed' }))}>Zamknięta</button>
              </div>
            </div>
          )}

          {formError && <div className="auth2-error" role="alert">{formError}</div>}

          <div className="row gap-8" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-ghost" onClick={closeForm} disabled={saving}>Anuluj</button>
            <button type="submit" className={`btn btn-primary ${saving ? 'is-busy' : ''}`} disabled={saving}>
              {saving ? 'Zapisywanie…' : isNew ? 'Opublikuj ofertę' : 'Zapisz zmiany'}
            </button>
          </div>
        </form>
      </>
    );
  }

  // ----- List view -----
  return (
    <>
      <PageHead title="Własne oferty" right={
        <button type="button" className="btn btn-primary" onClick={openCreate}>
          <Icon.Plus />Dodaj własną ofertę
        </button>
      }>
        <span className="muted">
          {items.length > 0
            ? `${items.length} ${plural(items.length, 'oferta', 'oferty', 'ofert')} utworzonych w NextStep`
            : 'Twórz własne ogłoszenia o pracę — widoczne dla kandydatów w wyszukiwarce.'}
        </span>
      </PageHead>

      {items.length > 0 && (
        <div className="vac-toolbar">
          <div className="vac-search">
            <Icon.Search />
            <input className="input" placeholder="Szukaj po nazwie, umiejętności lub mieście…"
              aria-label="Szukaj własnych ofert" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="seg" role="tablist" aria-label="Filtr statusu">
            {[
              { id: 'all', label: 'Wszystkie' },
              { id: 'active', label: 'Aktywne' },
              { id: 'closed', label: 'Zamknięte' }
            ].map((tab) => (
              <button key={tab.id} type="button" role="tab" aria-selected={statusFilter === tab.id}
                className={statusFilter === tab.id ? 'on' : ''}
                onClick={() => setStatusFilter(tab.id)}>
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <Loader text="Wczytywanie własnych ofert…" />
      ) : loadError ? (
        <ErrorState title="Nie udało się wczytać ofert" text={loadError} onRetry={load} />
      ) : items.length === 0 ? (
        <div className="card card-lg stub-card">
          <div className="stub-icon" aria-hidden="true"><Icon.ListPlus width="22" height="22" /></div>
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Nie masz jeszcze własnych ofert</h2>
          <p className="muted" style={{ maxWidth: 480, margin: 0, lineHeight: 1.5 }}>
            Dodaj ogłoszenie bezpośrednio w NextStep. Kandydaci zobaczą je w wyszukiwarce i będą mogli aplikować jednym kliknięciem.
          </p>
          <button type="button" className="btn btn-primary" style={{ marginTop: 6 }} onClick={openCreate}>
            <Icon.Plus />Dodaj pierwszą ofertę
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card card-lg" style={{ alignItems: 'center', textAlign: 'center', gap: 10 }}>
          <p className="muted" style={{ margin: 0 }}>Brak ofert pasujących do filtra.</p>
          <button type="button" className="btn btn-ghost" onClick={() => { setQuery(''); setStatusFilter('all'); }}>
            Wyczyść filtry
          </button>
        </div>
      ) : (
        <div className="col gap-12">
          {filtered.map((job) => {
            const isClosed = job.status === 'closed';
            const busy = busyId === job.id;
            return (
              <article key={job.id} className={`card vac-card ${isClosed ? 'is-closed' : ''}`}>
                <div className="vac-card-head">
                  <div className="col gap-4" style={{ minWidth: 0 }}>
                    <div className="row gap-8" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                      <h3 className="vac-card-title">{job.title}</h3>
                      <span className={`vac-status ${isClosed ? 'is-closed' : 'is-active'}`}>
                        <span className="dot" style={{ background: isClosed ? 'var(--st-saved)' : 'var(--st-offer)' }}></span>
                        {isClosed ? 'Zamknięta' : 'Aktywna'}
                      </span>
                    </div>
                    <div className="vac-meta">
                      <span>{levelText(job.experience_level)}</span>
                      <span>·</span>
                      <span>{modeText(job.work_mode)}</span>
                      {job.location && <><span>·</span><span>{job.location}</span></>}
                      {job.salary && <><span>·</span><strong>{job.salary}</strong></>}
                      {job.published_at && <><span>·</span><span>{relTime(job.published_at)}</span></>}
                    </div>
                  </div>
                  <div className="row gap-8 vac-actions">
                    {onOpenCandidates && !isClosed && (
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => onOpenCandidates(job)}>
                        <Icon.AI />Dobierz kandydatów
                      </button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => openEdit(job)}>
                      <Icon.Edit />Edytuj
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => toggleStatus(job)}>
                      {isClosed ? 'Wznów' : 'Zamknij'}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm vac-del-btn" disabled={busy}
                      onClick={() => setConfirmDelete(job)}>
                      <Icon.Trash />Usuń
                    </button>
                  </div>
                </div>

                {job.description && <p className="vac-desc">{job.description}</p>}

                {Array.isArray(job.tags) && job.tags.length > 0 && (
                  <div className="tags">
                    {job.tags.map((t) => <span key={t} className="tag">{t}</span>)}
                  </div>
                )}

                {confirmDelete && confirmDelete.id === job.id && (
                  <div className="vac-confirm" role="alertdialog" aria-label="Potwierdź usunięcie oferty">
                    <span>Usunąć ofertę <strong>{job.title}</strong>? Tej operacji nie można cofnąć.</span>
                    <div className="row gap-8">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(null)}>Anuluj</button>
                      <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => doDelete(job)}>
                        {busy ? 'Usuwanie…' : 'Usuń ofertę'}
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
