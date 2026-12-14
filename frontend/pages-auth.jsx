/* global React, SKILL_GROUPS, Icon, Logo, normalizeSalary, formatPln */
const { useState: useStateP, useMemo: useMemoP, useEffect: useEffectP } = React;

// ============ Login Page (DESIGN.md §6 — split screen, mint brand panel + staircase) ============
const NETWORK_ERROR = 'Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.';
const SERVER_ERROR = 'Serwer nie odpowiedział poprawnie. Spróbuj ponownie za chwilę.';
const MIN_PASSWORD = 8;

// Turns a DRF error body ({detail} or {field: [messages]}) into one short Polish sentence.
function authErrorMessage(data) {
  if (!data || typeof data !== 'object') return SERVER_ERROR;
  if (typeof data.detail === 'string') return data.detail;
  if (typeof data.error === 'string') return data.error;
  const taken = /już|exists/i;
  if (data.email && taken.test(String(data.email[0]))) return 'Konto z tym adresem e-mail już istnieje. Zaloguj się.';
  if (data.username && taken.test(String(data.username[0]))) return 'Ta nazwa użytkownika jest już zajęta.';
  const first = Object.values(data).flat().find(v => typeof v === 'string');
  return first || 'Nie udało się wykonać operacji.';
}

function LoginPage({ onLogin, notice, onNoticeSeen }) {
  const [mode, setMode] = useStateP('signin');
  const [email, setEmail] = useStateP('');
  const [name, setName] = useStateP('');
  const [password, setPassword] = useStateP('');
  const [error, setError] = useStateP('');
  const [flying, setFlying] = useStateP(false);
  const [busy, setBusy] = useStateP(false);
  const [accountType, setAccountType] = useStateP('candidate');

  const API_BASE_URL = `${window.API_BASE}/api/users`;
  const GOOGLE_CLIENT_ID = "80208761057-im8lepibi8b7doe94q4t02hat5kbkr0p.apps.googleusercontent.com";

  useEffectP(() => {
    if (!window.google) return;
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: handleGoogleResponse
    });

    const holder = document.getElementById("google-btn-div");
    window.google.accounts.id.renderButton(
      holder,
      { theme: "outline", size: "large", width: Math.min(400, holder.parentElement.clientWidth || 380), shape: "rectangular" }
    );
  }, []);

  const finishLogin = (data) => {
    localStorage.setItem('access_token', data.access);
    localStorage.setItem('refresh_token', data.refresh);
    setFlying(true);
    setTimeout(() => { onLogin(data.user); }, 650);
  };

  const handleGoogleResponse = async (response) => {
    if (flying || busy) return;
    setError('');
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/google/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: response.credential }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(authErrorMessage(data) || 'Nie udało się zalogować przez Google.');
        return;
      }
      finishLogin(data);
    } catch (err) {
      setError(NETWORK_ERROR);
    } finally {
      setBusy(false);
    }
  };

  const post = async (endpoint, payload) => {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => null);
    return { response, data };
  };

  const validate = () => {
    if (!email.trim()) return 'Podaj adres e-mail.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Podaj poprawny adres e-mail.';
    if (!password) return 'Podaj hasło.';
    if (mode === 'signup' && password.length < MIN_PASSWORD) return `Hasło musi mieć co najmniej ${MIN_PASSWORD} znaków.`;
    if (mode === 'signup' && !name.trim()) return 'Podaj swoje imię.';
    return '';
  };

  const submit = async (e) => {
    if (e) e.preventDefault();
    if (flying || busy) return;
    setError('');
    onNoticeSeen && onNoticeSeen();

    const problem = validate();
    if (problem) { setError(problem); return; }

    setBusy(true);
    try {
      if (mode === 'signin') {
        const { response, data } = await post('/login/', { email: email.trim(), password });
        if (!response.ok) { setError(authErrorMessage(data)); return; }
        finishLogin(data);
        return;
      }

      const baseName = (name || email.split('@')[0]).trim().replace(/[^\p{L}\p{N}_.@+-]+/gu, '_');
      let result = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const username = attempt === 0 ? baseName : `${baseName}_${Math.floor(1000 + Math.random() * 9000)}`;
        result = await post('/register/', { username, email: email.trim(), password, account_type: accountType });
        const taken = result.data && result.data.username && !result.data.email;
        if (result.response.ok || !taken) break;
      }
      if (!result.response.ok) { setError(authErrorMessage(result.data)); return; }
      finishLogin(result.data);
    } catch (err) {
      setError(NETWORK_ERROR);
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next) => {
    setMode(next);
    setError('');
  };

  const stairs = [
    { h: 60, bg: '#D6FFD8', n: '01', label: 'Profil' },
    { h: 100, bg: '#96FF99', n: '02', label: 'Dopasowanie' },
    { h: 145, bg: '#2DBE49', n: '03', label: 'Aplikacje' },
    { h: 190, bg: '#0B1F12', n: '04', label: 'Oferta', color: '#96FF99' }
  ];

  return (
    <div className={`auth-split ${flying ? 'is-leaving' : ''}`}>
      <section className="auth-brand-panel">
        <Logo size={26} />
        <div className="auth-brand-headline">
          <span className="mono" style={{ fontSize: 12 }}>[ AI · PRACA W IT · POLSKA ]</span>
          <h1>Zrób swój next step.</h1>
          <p>Oferty z praca.pl dopasowane do Twoich umiejętności. Widzisz, co pasuje i czego brakuje — zanim zaaplikujesz.</p>
        </div>
        <div className="auth-stairs" aria-hidden="true">
          {stairs.map((s) => (
            <div key={s.n} style={{ height: s.h, background: s.bg, color: s.color }}>
              <span className="mono">{s.n}</span><span className="nm">{s.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="auth-form-panel">
        <div className="inner">
          <div className="seg seg-full" role="tablist" aria-label="Tryb">
            <button type="button" role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'on' : ''}
              onClick={() => switchMode('signin')}>Logowanie</button>
            <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'on' : ''}
              onClick={() => switchMode('signup')}>Rejestracja</button>
          </div>

          <div className="col gap-4">
            <h2>{mode === 'signin' ? 'Witaj z powrotem' : 'Stwórz konto'}</h2>
            <p className="muted">{mode === 'signin' ? 'Zaloguj się, żeby zobaczyć nowe dopasowania.' : 'Wybierz rodzaj konta i zacznij za darmo.'}</p>
          </div>

          <div className="google-wrap">
            <span className="btn btn-ghost" aria-hidden="true">
              <span className="g-dot">G</span>Kontynuuj z Google
            </span>
            <div id="google-btn-div" aria-label="Kontynuuj z Google"></div>
          </div>

          <div className="auth-divider"><span className="line"></span>albo e-mailem<span className="line"></span></div>

          <form key={mode} className="col gap-14 auth-switch-anim" onSubmit={submit} noValidate>
            {mode === 'signup' && (
              <div className="seg seg-full" role="radiogroup" aria-label="Typ konta">
                <button type="button" role="radio" aria-checked={accountType === 'candidate'}
                  className={accountType === 'candidate' ? 'on' : ''}
                  onClick={() => setAccountType('candidate')}>Szukam pracy</button>
                <button type="button" role="radio" aria-checked={accountType === 'employer'}
                  className={accountType === 'employer' ? 'on' : ''}
                  onClick={() => setAccountType('employer')}>Jestem pracodawcą</button>
              </div>
            )}
            {mode === 'signup' && (
              <div className="field">
                <label htmlFor="auth-name" className="field-label">{accountType === 'employer' ? 'Imię i nazwisko' : 'Twoje imię'}</label>
                <input id="auth-name" className="input" placeholder={accountType === 'employer' ? 'Imię i nazwisko' : 'Twoje imię'} value={name}
                  onChange={e => setName(e.target.value)} required />
              </div>
            )}
            <div className="field">
              <label htmlFor="auth-email" className="field-label">E-mail</label>
              <input id="auth-email" className="input" type="email" placeholder="ty@example.com" value={email}
                autoComplete="email" onChange={e => setEmail(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="auth-pw" className="field-label">Hasło</label>
              <input id="auth-pw" className="input" type="password" placeholder={mode === 'signup' ? 'Min. 8 znaków' : 'Hasło'} value={password}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} onChange={e => setPassword(e.target.value)} required />
            </div>

            {notice && !error && <div className="pending-banner" role="status">{notice}</div>}
            {error && <div key={error} className="auth2-error" role="alert">{error}</div>}

            <button type="submit" className={`btn btn-primary ${busy || flying ? 'is-busy' : ''}`} style={{ height: 48 }} disabled={busy || flying}>
              {busy ? (mode === 'signin' ? 'Logowanie…' : 'Tworzenie konta…') : (mode === 'signin' ? 'Zaloguj się' : 'Utwórz konto')}
            </button>
          </form>

          <p className="auth-foot">
            {mode === 'signin' ? 'Nie masz konta? ' : 'Masz już konto? '}
            <button type="button" className="link-btn" onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}>
              {mode === 'signin' ? 'Załóż za darmo' : 'Zaloguj się'}
            </button>
          </p>
        </div>
      </section>
    </div>
  );
}

// ============ Onboarding Page (3 steps: stanowisko+poziom → umiejętności → format+wynagrodzenie) ============
const EXP_LEVELS = [
  { id: 'junior',   label: 'Junior',        years: '0 – 1 rok',    pct: 15 },
  { id: 'middle',   label: 'Mid-level',     years: '1 – 3 lata',   pct: 40 },
  { id: 'senior',   label: 'Senior',        years: '3 – 6 lat',    pct: 70 },
  { id: 'lead',     label: 'Lead / Expert', years: '6+ lat',       pct: 95 }
];

const FORMAT_OPTS = [
  { id: 'remote', label: 'Zdalnie' },
  { id: 'hybrid', label: 'Hybrydowo' },
  { id: 'office', label: 'Biuro' },
  { id: 'relocation', label: 'Otwarty na relokację' }
];

const SKILL_CATALOG = SKILL_GROUPS.flatMap((g) => g.skills);

function OnboardingPage({ profile, onSave, onSkip }) {
  const [step, setStep] = useStateP(1);
  const [skills, setSkills] = useStateP(profile.skills || []);
  const [skillQuery, setSkillQuery] = useStateP('');
  const [exp, setExp] = useStateP(profile.experience || 'middle');
  const [formats, setFormats] = useStateP(profile.formats || ['remote']);
  const [salary, setSalary] = useStateP(normalizeSalary(profile.salary) || 15000);
  const [role, setRole] = useStateP(profile.role || '');

  const [isSaving, setIsSaving] = useStateP(false);

  const toggleSkill = (s) => setSkills(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]);
  const toggleFormat = (f) => setFormats(prev => prev.includes(f) ? prev.filter(x => x !== f) : [...prev, f]);

  const canNext1 = !!role.trim();
  const canNext2 = skills.length >= 3;

  const addTypedSkill = () => {
    const typed = skillQuery.trim();
    if (!typed) return;
    const known = SKILL_CATALOG.find(s => s.toLowerCase() === typed.toLowerCase());
    const value = known || typed;
    if (!skills.some(s => s.toLowerCase() === value.toLowerCase())) setSkills(prev => [...prev, value]);
    setSkillQuery('');
  };

  const popular = useMemoP(() => {
    const q = skillQuery.trim().toLowerCase();
    return SKILL_CATALOG
      .filter(s => !skills.includes(s) && (!q || s.toLowerCase().includes(q)))
      .slice(0, 14);
  }, [skills, skillQuery]);

  const handleSaveData = async () => {
    setIsSaving(true);

    const dataToSave = {
      role: role,
      experience: exp,
      skills: skills,
      formats: formats,
      salary: salary,
      onboarding_done: true
    };

    try {
      const token = localStorage.getItem('access_token');
      const response = await fetch(`${window.API_BASE}/api/users/onboarding/`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(dataToSave)
      });

      if (!response.ok) {
        throw new Error('Nie udało się zapisać danych na serwerze');
      }

      onSave(dataToSave);

    } catch (error) {
      console.error('Error:', error);
      alert('Nie udało się zapisać danych. Sprawdź połączenie z serwerem.');
    } finally {
      setIsSaving(false);
    }
  };

  const saveStepToServer = async (data) => {
    try {
      const token = localStorage.getItem('access_token');
      if (!token) return;
      await fetch(`${window.API_BASE}/api/users/onboarding/`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(data)
      });
    } catch (err) {
      console.error('Failed to save step:', err);
    }
  };

  const titles = {
    1: { name: 'Stanowisko i poziom', title: 'Zacznijmy od podstaw.', sub: 'Powiedz nam, czego szukasz. Im więcej szczegółów, tym lepsze dopasowania.' },
    2: { name: 'Umiejętności', title: 'Co już umiesz?', sub: 'Wybierz co najmniej 3 umiejętności. Na ich podstawie liczymy dopasowanie każdej oferty.' },
    3: { name: 'Format i wynagrodzenie', title: 'Jak lubisz pracować?', sub: 'To pomaga odfiltrować oferty, które się nie liczą.' }
  };

  return (
    <div className="ob-page">
      <header className="ob-head">
        <Logo size={24} />
        <button type="button" className="link-btn" style={{ color: 'var(--muted)', fontWeight: 500 }} onClick={onSkip}>Pomiń na razie</button>
      </header>
      <div className="ob-shell">
        <div className="col gap-10">
          <div className="ob-bars" aria-hidden="true">
            <span className={step >= 1 ? 'is-on' : ''}></span>
            <span className={step >= 2 ? 'is-on' : ''}></span>
            <span className={step >= 3 ? 'is-on' : ''}></span>
          </div>
          <span className="mono ob-step">Krok {step} z 3 · {titles[step].name}</span>
        </div>

        <div className="col gap-8">
          <h1 style={{ fontSize: 36, fontWeight: 700, lineHeight: 1.1 }}>{titles[step].title}</h1>
          <p className="muted" style={{ fontSize: 16 }}>{titles[step].sub}</p>
        </div>

        <section className="card card-lg" style={{ gap: 16 }}>
          {step === 1 && (
            <>
              <div className="field">
                <label htmlFor="ob-role" className="field-label">Stanowisko</label>
                <input id="ob-role" className="input" placeholder="np. Frontend Developer"
                  value={role} onChange={e => setRole(e.target.value)} />
                <div className="field-hint">Podobne tytuły (Front-end Engineer, UI Engineer) uwzględnimy automatycznie.</div>
              </div>
              <div className="field">
                <span className="field-label">Poziom</span>
                <div className="level-grid">
                  {EXP_LEVELS.map(l => (
                    <button key={l.id} type="button" className={`level-opt ${exp === l.id ? 'is-on' : ''}`} aria-pressed={exp === l.id} onClick={() => setExp(l.id)}>
                      <div className="lbl">{l.label}</div>
                      <div className="yrs">{l.years}</div>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="skill-add" style={{ maxWidth: 'none', height: 48, borderRadius: 10, padding: '0 14px' }}>
                <Icon.Search width={18} height={18} style={{ color: 'var(--muted)' }} />
                <label htmlFor="ob-skill" className="sr">Dodaj umiejętność</label>
                <input id="ob-skill" placeholder="Wpisz, np. Docker, i naciśnij Enter" style={{ fontSize: 15 }}
                  value={skillQuery} onChange={e => setSkillQuery(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTypedSkill(); } }} />
              </div>
              <div className="col gap-8">
                <span className="field-label" style={{ fontSize: 13 }}>Wybrane · {skills.length}</span>
                <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
                  {skills.length === 0 && <span className="hint">Jeszcze nic nie wybrano.</span>}
                  {skills.map(s => (
                    <button key={s} type="button" className="chip-on" aria-label={`Usuń ${s}`} onClick={() => toggleSkill(s)}>
                      {s}<Icon.X width={12} height={12} />
                    </button>
                  ))}
                </div>
              </div>
              <div className="col gap-8">
                <span className="field-label" style={{ fontSize: 13 }}>{skillQuery.trim() ? 'Pasujące umiejętności' : 'Popularne umiejętności'}</span>
                <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
                  {popular.map(s => (
                    <button key={s} type="button" className="chip-off" onClick={() => toggleSkill(s)}><Icon.Plus width={12} height={12} />{s}</button>
                  ))}
                  {skillQuery.trim() && !popular.some(s => s.toLowerCase() === skillQuery.trim().toLowerCase()) && (
                    <button type="button" className="chip-off" onClick={addTypedSkill}><Icon.Plus width={12} height={12} />Dodaj „{skillQuery.trim()}”</button>
                  )}
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className="field">
                <span className="field-label">Format pracy</span>
                <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
                  {FORMAT_OPTS.map(f => (
                    <button key={f.id} type="button" className={`dd ${formats.includes(f.id) ? 'on' : ''}`} aria-pressed={formats.includes(f.id)}
                      onClick={() => toggleFormat(f.id)}>
                      {formats.includes(f.id) && <Icon.Check />}{f.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <label htmlFor="ob-salary" className="field-label">Oczekiwane wynagrodzenie (min. brutto / mies.)</label>
                  <strong style={{ fontSize: 16, whiteSpace: 'nowrap' }}>od {formatPln(salary)}</strong>
                </div>
                <input id="ob-salary" type="range" min={5000} max={40000} step={1000} value={salary}
                  onChange={e => setSalary(+e.target.value)} />
              </div>
              <div className="ob-match-box" role="status">
                <Icon.AI style={{ color: 'var(--accent)' }} />
                <span><strong>Gotowi do dopasowania</strong><br />
                  <span className="accent">Znajdziemy oferty z dopasowaniem ponad 70%. Aktualizujemy je codziennie.</span></span>
              </div>
            </>
          )}
        </section>

        <div className="ob-nav">
          {step === 1 ? <span></span> : (
            <button type="button" className="btn btn-ghost" onClick={() => setStep(step - 1)}><Icon.ArrowLeft width={14} height={14} />Wstecz</button>
          )}
          {step === 1 && (
            <button type="button" className="btn btn-primary" style={{ padding: '0 28px' }} disabled={!canNext1} onClick={async () => {
              await saveStepToServer({ role, experience: exp });
              setStep(2);
            }}>Dalej<Icon.Arrow /></button>
          )}
          {step === 2 && (
            <button type="button" className="btn btn-primary" style={{ padding: '0 28px' }} disabled={!canNext2} onClick={async () => {
              await saveStepToServer({ role, experience: exp, skills });
              setStep(3);
            }}>Dalej<Icon.Arrow /></button>
          )}
          {step === 3 && (
            <button type="button" className="btn btn-primary" style={{ padding: '0 28px' }} onClick={handleSaveData} disabled={isSaving}>
              {isSaving ? 'Zapisywanie...' : 'Pokaż oferty'}<Icon.Arrow />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { LoginPage, OnboardingPage, EXP_LEVELS, FORMAT_OPTS, SKILL_CATALOG });
