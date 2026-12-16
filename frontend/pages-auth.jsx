/* global React, SKILL_GROUPS, Icon, Logo, normalizeSalary, formatPln */
const { useState: useStateP, useMemo: useMemoP, useEffect: useEffectP } = React;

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

const CODE_LENGTH = 6;
const RESEND_SECONDS = 60;

const fmtCountdown = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// Ticks a "seconds left" counter down to 0 once per second.
function useCountdown(initial = 0) {
  const [left, setLeft] = useStateP(initial);
  useEffectP(() => {
    if (left <= 0) return undefined;
    const t = setTimeout(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, setLeft];
}

// ============ 6-digit code input (F3, F5): one box per digit, paste of the full code fills all ============
function CodeInput({ value, onChange, onComplete, disabled, invalid, autoFocus, idPrefix = 'code' }) {
  const refs = React.useRef([]);
  const digits = Array.from({ length: CODE_LENGTH }, (_, i) => value[i] || '');

  useEffectP(() => { if (autoFocus && refs.current[0]) refs.current[0].focus(); }, []);

  const setFrom = (index, raw) => {
    const clean = String(raw).replace(/\D/g, '');
    if (!clean) return;
    const next = (value.slice(0, index) + clean).slice(0, CODE_LENGTH);
    onChange(next);
    const focusAt = Math.min(next.length, CODE_LENGTH - 1);
    if (refs.current[focusAt]) refs.current[focusAt].focus();
    if (next.length === CODE_LENGTH && onComplete) onComplete(next);
  };

  const onKeyDown = (i, e) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (digits[i]) onChange(value.slice(0, i) + value.slice(i + 1));
      else if (i > 0) { onChange(value.slice(0, i - 1)); refs.current[i - 1].focus(); }
    } else if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1].focus();
    else if (e.key === 'ArrowRight' && i < CODE_LENGTH - 1) refs.current[i + 1].focus();
  };

  return (
    <div className={`code-input ${invalid ? 'is-invalid' : ''}`} role="group" aria-label="Kod z e-maila (6 cyfr)"
      onPaste={(e) => { e.preventDefault(); setFrom(0, e.clipboardData.getData('text')); }}>
      {digits.map((d, i) => (
        <input key={i} ref={(el) => { refs.current[i] = el; }} id={`${idPrefix}-${i}`} className="code-box"
          inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'} maxLength={CODE_LENGTH}
          aria-label={`Cyfra ${i + 1}`} value={d} disabled={disabled}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => onKeyDown(i, e)}
          onChange={(e) => {
            const raw = e.target.value;
            // A filled box gets the old digit plus the new one: keep only the new one.
            const typed = d && raw.length === 2 ? (raw[0] === d ? raw[1] : raw[0]) : raw;
            setFrom(Math.min(i, value.length), typed);
          }} />
      ))}
    </div>
  );
}

// ============ Login / registration / password reset (DESIGN.md §6 — split screen) ============
// route: 'login' | 'register' | 'reset-password' (kept in the URL hash by App).
function LoginPage({ onLogin, notice, onNoticeSeen, route = 'login', onRoute }) {
  const mode = route === 'register' ? 'signup' : route === 'reset-password' ? 'reset' : 'signin';
  const [email, setEmail] = useStateP('');
  const [name, setName] = useStateP('');
  const [companyName, setCompanyName] = useStateP('');
  const [companyTouched, setCompanyTouched] = useStateP(false);
  const [password, setPassword] = useStateP('');
  const [password2, setPassword2] = useStateP('');
  const [error, setError] = useStateP('');
  const [fieldErrors, setFieldErrors] = useStateP({});
  const [info, setInfo] = useStateP('');
  const [flying, setFlying] = useStateP(false);
  const [busy, setBusy] = useStateP(false);
  const [publicRole, setPublicRole] = useStateP('candidate'); // public e-mail: candidate | independent
  const [companyAsCandidate, setCompanyAsCandidate] = useStateP(false);
  const [resetStep, setResetStep] = useStateP('email'); // email | code
  const [code, setCode] = useStateP('');
  const [codeExpired, setCodeExpired] = useStateP(false);
  const [resendLeft, setResendLeft] = useCountdown(0);

  const API_BASE_URL = `${window.API_BASE}/api/users`;
  const GOOGLE_CLIENT_ID = "80208761057-im8lepibi8b7doe94q4t02hat5kbkr0p.apps.googleusercontent.com";
  const googleOff = window.NSApi && window.NSApi.isMock;

  // F2: account type follows the e-mail domain.
  const detected = window.NSApi.emailKind(email);
  const accountRole = detected.kind === 'company'
    ? (companyAsCandidate ? 'candidate' : 'company')
    : publicRole === 'independent' ? 'independent' : 'candidate';

  // Suggest the company name from the domain until the user edits it.
  useEffectP(() => {
    if (detected.kind !== 'company' || companyTouched) return;
    const label = detected.domain.split('.')[0].replace(/[-_]+/g, ' ');
    setCompanyName(label ? label.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : '');
  }, [detected.domain, detected.kind]);

  useEffectP(() => {
    if (!window.google || googleOff || mode === 'reset') return;
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: handleGoogleResponse
    });

    const holder = document.getElementById("google-btn-div");
    if (!holder) return;
    window.google.accounts.id.renderButton(
      holder,
      { theme: "outline", size: "large", width: Math.min(400, holder.parentElement.clientWidth || 380), shape: "rectangular" }
    );
  }, [mode]);

  const finishLogin = (data) => {
    window.NSApi.setTokens(data);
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

  const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

  const validate = () => {
    const f = {};
    if (!email.trim()) f.email = 'Podaj adres e-mail.';
    else if (!validEmail(email)) f.email = 'Podaj poprawny adres e-mail.';
    if (mode === 'signup' && !name.trim()) f.name = 'Podaj swoje imię.';
    if (mode === 'signup' && accountRole === 'company' && !companyName.trim()) f.company_name = 'Podaj nazwę firmy.';
    if (!password) f.password = 'Podaj hasło.';
    else if (mode === 'signup' && password.length < MIN_PASSWORD) f.password = `Hasło musi mieć co najmniej ${MIN_PASSWORD} znaków.`;
    return f;
  };

  const showApiError = (err) => {
    setFieldErrors(err.fields || {});
    const first = Object.values(err.fields || {})[0];
    setError(err.kind === 'validation' && first ? first : err.message);
  };

  const submit = async (e) => {
    if (e) e.preventDefault();
    if (flying || busy) return;
    setError(''); setInfo('');
    onNoticeSeen && onNoticeSeen();

    const problems = validate();
    setFieldErrors(problems);
    if (Object.keys(problems).length) { setError(Object.values(problems)[0]); return; }

    setBusy(true);
    try {
      if (mode === 'signin') {
        const { response, data } = await post('/login/', { email: email.trim(), password });
        if (!response.ok) { setError(response.status >= 500 ? SERVER_ERROR : authErrorMessage(data)); return; }
        finishLogin(data);
        return;
      }

      if (accountRole !== 'candidate') {
        const payload = { email: email.trim(), password, name: name.trim() };
        if (accountRole === 'company') payload.company_name = companyName.trim();
        const res = await window.NSApi.post('/api/recruiting/register/', payload, { auth: false });
        if (!res.ok) { showApiError(res.error); return; }
        finishLogin(res.data);
        return;
      }

      const baseName = (name || email.split('@')[0]).trim().replace(/[^\p{L}\p{N}_.@+-]+/gu, '_');
      let result = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const username = attempt === 0 ? baseName : `${baseName}_${Math.floor(1000 + Math.random() * 9000)}`;
        result = await post('/register/', { username, email: email.trim(), password, account_type: 'candidate', name: name.trim() });
        const taken = result.data && result.data.username && !result.data.email;
        if (result.response.ok || !taken) break;
      }
      if (!result.response.ok) { setError(result.response.status >= 500 ? SERVER_ERROR : authErrorMessage(result.data)); return; }
      finishLogin(result.data);
    } catch (err) {
      setError(NETWORK_ERROR);
    } finally {
      setBusy(false);
    }
  };

  // ----- F5: password reset (e-mail → code + new password → back to login) -----
  const requestResetCode = async (e) => {
    if (e) e.preventDefault();
    if (busy) return;
    setError(''); setFieldErrors({});
    if (!validEmail(email)) { setFieldErrors({ email: 'Podaj poprawny adres e-mail.' }); setError('Podaj poprawny adres e-mail.'); return; }
    setBusy(true);
    const res = await window.NSApi.post('/api/users/password-reset/', { email: email.trim() }, { auth: false });
    setBusy(false);
    if (!res.ok) {
      if (res.error.kind === 'rate_limit') setResendLeft(res.error.retryAfter || RESEND_SECONDS);
      showApiError(res.error);
      return;
    }
    setResetStep('code');
    setCode('');
    setCodeExpired(false);
    setResendLeft(RESEND_SECONDS);
    setInfo(`Jeśli konto ${email.trim()} istnieje, wysłaliśmy na nie 6-cyfrowy kod.`);
  };

  const confirmReset = async (e) => {
    if (e) e.preventDefault();
    if (busy) return;
    setError(''); setFieldErrors({});
    const f = {};
    if (code.length !== CODE_LENGTH) f.code = 'Wpisz 6-cyfrowy kod z e-maila.';
    if (password.length < MIN_PASSWORD) f.new_password = `Hasło musi mieć co najmniej ${MIN_PASSWORD} znaków.`;
    else if (password !== password2) f.password2 = 'Hasła nie są takie same.';
    if (Object.keys(f).length) { setFieldErrors(f); setError(Object.values(f)[0]); return; }
    setBusy(true);
    const res = await window.NSApi.post('/api/users/password-reset/confirm/', { email: email.trim(), code, new_password: password }, { auth: false });
    setBusy(false);
    if (!res.ok) {
      const c = res.error.code;
      if (c === 'code_expired' || c === 'too_many_attempts') setCodeExpired(true);
      if (c === 'invalid_code') setCode('');
      showApiError(res.error);
      return;
    }
    setPassword(''); setPassword2(''); setCode('');
    setResetStep('email');
    setInfo('Hasło zostało zmienione. Zaloguj się nowym hasłem.');
    onRoute && onRoute('login');
  };

  const switchMode = (next) => {
    onRoute && onRoute(next === 'signup' ? 'register' : next === 'reset' ? 'reset-password' : 'login');
    setError('');
    setFieldErrors({});
    if (next !== 'signin') setInfo('');
    if (next === 'reset') { setResetStep('email'); setPassword(''); setPassword2(''); }
  };

  const stairs = [
    { h: 60, bg: '#D6FFD8', n: '01', label: 'Profil' },
    { h: 100, bg: '#96FF99', n: '02', label: 'Dopasowanie' },
    { h: 145, bg: '#2DBE49', n: '03', label: 'Aplikacje' },
    { h: 190, bg: '#0B1F12', n: '04', label: 'Oferta', color: '#96FF99' }
  ];

  const fieldErr = (key) => fieldErrors[key] ? <span className="field-error" id={`err-${key}`}>{fieldErrors[key]}</span> : null;

  const emailHint = () => {
    if (mode !== 'signup' || !detected.kind) {
      return mode === 'signup' ? <span className="field-hint">Typ konta dobierzemy po domenie adresu e-mail.</span> : null;
    }
    if (detected.kind === 'public') {
      return (
        <span className="email-hint" role="status" aria-live="polite">
          <span className="dot" style={{ background: 'var(--indic)' }}></span>
          Prywatny adres ({detected.domain}) — konto kandydata albo niezależnego rekrutera.
        </span>
      );
    }
    return (
      <span className="email-hint" role="status" aria-live="polite">
        <span className="dot" style={{ background: companyAsCandidate ? 'var(--muted)' : 'var(--indic)' }}></span>
        {companyAsCandidate
          ? <>Zakładasz konto kandydata z adresem {detected.domain}.</>
          : <>Domena firmowa {detected.domain} — założysz konto rekrutera firmy. Potwierdzimy je kodem z e-maila.</>}
      </span>
    );
  };

  const title = mode === 'signin' ? 'Witaj z powrotem' : mode === 'signup' ? 'Stwórz konto' : 'Nie pamiętasz hasła?';
  const subtitle = mode === 'signin' ? 'Zaloguj się, żeby zobaczyć nowe dopasowania.'
    : mode === 'signup' ? 'Podaj e-mail — rodzaj konta dobierzemy sami.'
    : resetStep === 'email' ? 'Podaj e-mail konta. Wyślemy na niego 6-cyfrowy kod.' : 'Wpisz kod z e-maila i ustaw nowe hasło.';

  return (
    <div className={`auth-split ${flying ? 'is-leaving' : ''}`}>
      <section className="auth-brand-panel">
        <Logo size={26} />
        <div className="auth-brand-headline">
          <span className="mono" style={{ fontSize: 12 }}>[ AI · PRACA W IT · POLSKA ]</span>
          <h1>Zrób swój next step.</h1>
          <p>Oferty z praca.pl i theprotocol.it dopasowane do Twoich umiejętności. Rekruterzy widzą tylko kandydatów, którzy sami tego chcą.</p>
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
          {mode !== 'reset' ? (
            <div className="seg seg-full" role="tablist" aria-label="Tryb">
              <button type="button" role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'on' : ''}
                onClick={() => switchMode('signin')}>Logowanie</button>
              <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'on' : ''}
                onClick={() => switchMode('signup')}>Rejestracja</button>
            </div>
          ) : (
            <button type="button" className="back-link" style={{ alignSelf: 'flex-start' }} onClick={() => switchMode('signin')}>
              <Icon.ArrowLeft />Wróć do logowania
            </button>
          )}

          <div className="col gap-4">
            <h2>{title}</h2>
            <p className="muted">{subtitle}</p>
          </div>

          {mode !== 'reset' && (
            <>
              <div className="google-wrap">
                <span className="btn btn-ghost" aria-hidden="true">
                  <span className="g-dot">G</span>Kontynuuj z Google
                </span>
                {googleOff
                  ? <button type="button" className="google-off" aria-label="Kontynuuj z Google"
                      onClick={() => setError('Logowanie przez Google nie działa w trybie demo.')}></button>
                  : <div id="google-btn-div" aria-label="Kontynuuj z Google"></div>}
              </div>
              <div className="auth-divider"><span className="line"></span>albo e-mailem<span className="line"></span></div>
            </>
          )}

          {mode === 'reset' ? (
            resetStep === 'email' ? (
              <form key="reset-email" className="col gap-14 auth-switch-anim" onSubmit={requestResetCode} noValidate>
                <div className="field">
                  <label htmlFor="reset-email" className="field-label">E-mail</label>
                  <input id="reset-email" className="input" type="email" placeholder="ty@example.com" value={email}
                    autoComplete="email" aria-invalid={!!fieldErrors.email} onChange={e => setEmail(e.target.value)} />
                  {fieldErr('email')}
                </div>
                {error && <div key={error} className="auth2-error" role="alert">{error}</div>}
                <button type="submit" className={`btn btn-primary ${busy ? 'is-busy' : ''}`} style={{ height: 48 }} disabled={busy}>
                  {busy ? 'Wysyłanie…' : 'Wyślij kod'}
                </button>
              </form>
            ) : (
              <form key="reset-code" className="col gap-14 auth-switch-anim" onSubmit={confirmReset} noValidate>
                {info && <div className="pending-banner" role="status">{info}</div>}
                <div className="field">
                  <span className="field-label">Kod z e-maila</span>
                  <CodeInput value={code} onChange={(v) => { setCode(v); setError(''); }} invalid={!!fieldErrors.code || /kod/i.test(error)}
                    disabled={busy || codeExpired} autoFocus idPrefix="reset-code" />
                  {window.NSApi.isMock && <span className="field-hint">Tryb demo: kod 123456 (000000 — kod wygasł).</span>}
                </div>
                <div className="field">
                  <label htmlFor="reset-pw" className="field-label">Nowe hasło</label>
                  <input id="reset-pw" className="input" type="password" placeholder="Min. 8 znaków" value={password}
                    autoComplete="new-password" aria-invalid={!!fieldErrors.new_password} onChange={e => setPassword(e.target.value)} />
                  {fieldErr('new_password')}
                </div>
                <div className="field">
                  <label htmlFor="reset-pw2" className="field-label">Powtórz nowe hasło</label>
                  <input id="reset-pw2" className="input" type="password" placeholder="Powtórz hasło" value={password2}
                    autoComplete="new-password" aria-invalid={!!fieldErrors.password2} onChange={e => setPassword2(e.target.value)} />
                  {fieldErr('password2')}
                </div>
                {error && <div key={error} className="auth2-error" role="alert">{error}</div>}
                <button type="submit" className={`btn btn-primary ${busy ? 'is-busy' : ''}`} style={{ height: 48 }} disabled={busy || codeExpired}>
                  {busy ? 'Zapisywanie…' : 'Ustaw nowe hasło'}
                </button>
                <p className="auth-foot">
                  {resendLeft > 0
                    ? <span className="muted">Nowy kod możesz wysłać za {fmtCountdown(resendLeft)}</span>
                    : <button type="button" className="link-btn" onClick={requestResetCode}>Wyślij kod ponownie</button>}
                </p>
              </form>
            )
          ) : (
            <form key={mode} className="col gap-14 auth-switch-anim" onSubmit={submit} noValidate>
              <div className="field">
                <label htmlFor="auth-email" className="field-label">E-mail</label>
                <input id="auth-email" className="input" type="email" placeholder={mode === 'signup' ? 'ty@firma.pl albo ty@gmail.com' : 'ty@example.com'} value={email}
                  autoComplete="email" aria-invalid={!!fieldErrors.email} aria-describedby="auth-email-hint"
                  onChange={e => { setEmail(e.target.value); setCompanyAsCandidate(false); }} required />
                <div id="auth-email-hint">{emailHint()}</div>
                {fieldErr('email')}
              </div>

              {mode === 'signup' && detected.kind === 'public' && (
                <div className="seg seg-full" role="radiogroup" aria-label="Typ konta">
                  <button type="button" role="radio" aria-checked={publicRole === 'candidate'}
                    className={publicRole === 'candidate' ? 'on' : ''}
                    onClick={() => setPublicRole('candidate')}>Szukam pracy</button>
                  <button type="button" role="radio" aria-checked={publicRole === 'independent'}
                    className={publicRole === 'independent' ? 'on' : ''}
                    onClick={() => setPublicRole('independent')}>Rekrutuję niezależnie</button>
                </div>
              )}

              {mode === 'signup' && (
                <div className="field">
                  <label htmlFor="auth-name" className="field-label">{accountRole === 'candidate' ? 'Twoje imię' : 'Imię i nazwisko'}</label>
                  <input id="auth-name" className="input" placeholder={accountRole === 'candidate' ? 'Twoje imię' : 'Imię i nazwisko'} value={name}
                    autoComplete="name" aria-invalid={!!fieldErrors.name} onChange={e => setName(e.target.value)} required />
                  {fieldErr('name')}
                </div>
              )}

              {mode === 'signup' && accountRole === 'company' && (
                <div className="field">
                  <label htmlFor="auth-company" className="field-label">Nazwa firmy</label>
                  <input id="auth-company" className="input" placeholder="np. Nordwave Software" value={companyName} maxLength={255}
                    aria-invalid={!!fieldErrors.company_name}
                    onChange={e => { setCompanyName(e.target.value); setCompanyTouched(true); }} required />
                  <span className="field-hint">Po potwierdzeniu e-maila znajdziemy oferty tej firmy na theprotocol.it i praca.pl.</span>
                  {fieldErr('company_name')}
                </div>
              )}

              <div className="field">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <label htmlFor="auth-pw" className="field-label">Hasło</label>
                  {mode === 'signin' && (
                    <button type="button" className="link-btn" style={{ fontSize: 13 }} onClick={() => switchMode('reset')}>Nie pamiętam hasła</button>
                  )}
                </div>
                <input id="auth-pw" className="input" type="password" placeholder={mode === 'signup' ? 'Min. 8 znaków' : 'Hasło'} value={password}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} aria-invalid={!!fieldErrors.password}
                  onChange={e => setPassword(e.target.value)} required />
                {fieldErr('password')}
              </div>

              {mode === 'signup' && detected.kind === 'company' && (
                <button type="button" className="link-btn" style={{ fontSize: 13, alignSelf: 'flex-start' }}
                  onClick={() => setCompanyAsCandidate(v => !v)}>
                  {companyAsCandidate ? 'Jednak rekrutuję dla tej firmy' : 'Szukam pracy — załóż konto kandydata'}
                </button>
              )}

              {(info || notice) && !error && mode === 'signin' && <div className="pending-banner" role="status">{info || notice}</div>}
              {error && <div key={error} className="auth2-error" role="alert">{error}</div>}

              <button type="submit" className={`btn btn-primary ${busy || flying ? 'is-busy' : ''}`} style={{ height: 48 }} disabled={busy || flying}>
                {busy ? (mode === 'signin' ? 'Logowanie…' : 'Tworzenie konta…')
                  : mode === 'signin' ? 'Zaloguj się'
                  : accountRole === 'company' ? 'Utwórz konto firmowe'
                  : accountRole === 'independent' ? 'Utwórz konto rekrutera' : 'Utwórz konto'}
              </button>
            </form>
          )}

          {mode !== 'reset' && (
            <p className="auth-foot">
              {mode === 'signin' ? 'Nie masz konta? ' : 'Masz już konto? '}
              <button type="button" className="link-btn" onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}>
                {mode === 'signin' ? 'Załóż za darmo' : 'Zaloguj się'}
              </button>
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

// ============ F3: e-mail confirmation for company recruiters ============
function VerifyEmailStep({ user, onVerified, onLogout }) {
  const [code, setCode] = useStateP('');
  const [busy, setBusy] = useStateP(false);
  const [error, setError] = useStateP('');
  const [info, setInfo] = useStateP('');
  const [locked, setLocked] = useStateP(false); // expired or attempt limit: only a new code helps
  const [resendLeft, setResendLeft] = useCountdown(RESEND_SECONDS);
  const [resending, setResending] = useStateP(false);

  const submit = async (value) => {
    const c = value || code;
    if (busy || locked) return;
    if (c.length !== CODE_LENGTH) { setError('Wpisz wszystkie 6 cyfr kodu.'); return; }
    setBusy(true); setError(''); setInfo('');
    const res = await window.NSApi.post('/api/recruiting/verify-email/', { code: c });
    setBusy(false);
    if (res.ok) { onVerified(res.data && res.data.user); return; }
    const err = res.error;
    if (err.code === 'code_expired') { setLocked(true); setError('Kod wygasł. Wyślij nowy kod.'); }
    else if (err.code === 'too_many_attempts' || err.kind === 'rate_limit') { setLocked(true); setError('Przekroczono limit prób. Wyślij nowy kod.'); }
    else if (err.code === 'invalid_code') { setCode(''); setError(err.message || 'Nieprawidłowy kod.'); }
    else setError(err.message);
  };

  const resend = async () => {
    if (resending || resendLeft > 0) return;
    setResending(true); setError(''); setInfo('');
    const res = await window.NSApi.post('/api/recruiting/resend-code/', {});
    setResending(false);
    if (res.ok) {
      setLocked(false); setCode('');
      setResendLeft((res.data && res.data.resend_available_in) || RESEND_SECONDS);
      setInfo(`Wysłaliśmy nowy kod na ${user.email}.`);
      return;
    }
    if (res.error.kind === 'rate_limit') setResendLeft(res.error.retryAfter || RESEND_SECONDS);
    setError(res.error.message);
  };

  return (
    <div className="ob-page">
      <header className="ob-head">
        <Logo size={24} />
        <button type="button" className="link-btn" style={{ color: 'var(--muted)', fontWeight: 500 }} onClick={onLogout}>Wyloguj</button>
      </header>
      <div className="ob-shell verify-shell">
        <div className="col gap-8">
          <span className="mono ob-step">Konto firmowe · krok 2 z 3</span>
          <h1 style={{ fontSize: 36, fontWeight: 700, lineHeight: 1.1 }}>Potwierdź adres e-mail</h1>
          <p className="muted" style={{ fontSize: 16 }}>
            Wysłaliśmy 6-cyfrowy kod na <strong style={{ color: 'var(--ink)' }}>{user.email}</strong>. Kod jest ważny 15 minut.
          </p>
        </div>
        <form className="card card-lg" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
          <div className="field">
            <span className="field-label">Kod z e-maila</span>
            <CodeInput value={code} onChange={(v) => { setCode(v); if (!locked) setError(''); }} onComplete={submit}
              invalid={!!error && !locked} disabled={busy || locked} autoFocus idPrefix="verify-code" />
            {window.NSApi.isMock && <span className="field-hint">Tryb demo: kod 123456 (000000 — kod wygasł).</span>}
          </div>
          {info && !error && <div className="pending-banner" role="status">{info}</div>}
          {error && <div key={error} className="auth2-error" role="alert">{error}</div>}
          <button type="submit" className={`btn btn-primary ${busy ? 'is-busy' : ''}`} style={{ height: 48 }} disabled={busy || locked || code.length !== CODE_LENGTH}>
            {busy ? 'Sprawdzanie…' : 'Potwierdź'}
          </button>
          <div className="row gap-8" style={{ justifyContent: 'center', fontSize: 13 }}>
            <span className="muted">Nie dostałeś kodu?</span>
            {resendLeft > 0
              ? <span className="muted" aria-live="polite">Wyślij ponownie za {fmtCountdown(resendLeft)}</span>
              : <button type="button" className="link-btn" style={{ fontSize: 13 }} disabled={resending} onClick={resend}>
                  {resending ? 'Wysyłanie…' : 'Wyślij nowy kod'}
                </button>}
          </div>
        </form>
        <p className="hint">Sprawdź też folder spam. Po potwierdzeniu poszukamy ofert {user.recruiter && user.recruiter.company_name ? `firmy ${user.recruiter.company_name}` : 'Twojej firmy'}.</p>
      </div>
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

Object.assign(window, { LoginPage, VerifyEmailStep, CodeInput, OnboardingPage, EXP_LEVELS, FORMAT_OPTS, SKILL_CATALOG });
