/* global window, document */
// NextStep mock backend (Milestone 1, F1). Active only when NSApi.isMock (?mock=1).
// Intercepts window.fetch for every request under window.API_BASE and answers from
// a small stateful DB kept in memory and in sessionStorage (survives reloads in one tab).
//
// Response shapes the backend does not define yet are ASSUMPTIONS of the frontend;
// they are listed in docs of the report (see "Kontrakt — założenia frontu").
//
// Demo accounts (password for all: nextstep123):
//   anna.kowalska@nordwave.pl   rekruter firmowy (Nordwave Software), oferty firmy znalezione
//   piotr.zielinski@gmail.com   rekruter niezależny
//   kasia.wojcik@gmail.com      kandydat
//   marek.lis@pustkowo.pl       rekruter firmowy, 0 ofert firmy (has_vacancies=false)
// E-mail / reset code: 123456 (000000 = kod wygasł).
// Company name with "pustk" or "brak" → 0 offers found; with "błąd"/"blad" → scraping fails.
(function () {
  if (!window.NSApi || !window.NSApi.isMock) return;

  const STORE_KEY = 'nextstep_mock_db_v2';
  const PASSWORD = 'nextstep123';
  const CODE = '123456';
  const EXPIRED_CODE = '000000';
  const CODE_TTL_MS = 15 * 60 * 1000;
  const MAX_ATTEMPTS = 5;
  const RESEND_COOLDOWN_S = 60;
  const REFRESH_COOLDOWN_S = 30;
  const ACCESS_TTL_MS = 30 * 60 * 1000;
  const SCRAPE_PENDING_MS = 2500;
  const SCRAPE_DONE_MS = 6000;
  const PUBLIC_DOMAINS = window.NSApi.PUBLIC_EMAIL_DOMAINS;

  const hoursAgo = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();

  const COMPANY_TEMPLATES = [
    { title: 'Senior Frontend Developer (React)', location: 'Warszawa', work_mode: 'hybrid', experience_level: 'senior', salary_min: 18000, salary_max: 24000, tags: ['React', 'TypeScript', 'Next.js', 'GraphQL'], source_name: 'theprotocol.it' },
    { title: 'Java Developer (Spring Boot)', location: 'Kraków', work_mode: 'office', experience_level: 'middle', salary_min: 14000, salary_max: 19000, tags: ['Java', 'Spring Boot', 'PostgreSQL', 'Kafka'], source_name: 'praca.pl' },
    { title: 'DevOps Engineer', location: 'Polska', work_mode: 'remote', experience_level: 'senior', salary_min: 20000, salary_max: 26000, tags: ['Kubernetes', 'AWS', 'Terraform', 'CI/CD'], source_name: 'theprotocol.it' },
    { title: 'QA Automation Engineer', location: 'Wrocław', work_mode: 'hybrid', experience_level: 'middle', salary_min: 11000, salary_max: 15000, tags: ['Playwright', 'TypeScript', 'REST API'], source_name: 'praca.pl' },
    { title: 'Data Engineer', location: 'Gdańsk', work_mode: 'remote', experience_level: 'middle', salary_min: 15000, salary_max: 21000, tags: ['Python', 'Spark', 'Airflow', 'SQL'], source_name: 'theprotocol.it' },
    { title: 'Junior PHP Developer', location: 'Poznań', work_mode: 'office', experience_level: 'junior', salary_min: 6500, salary_max: 8500, tags: ['PHP', 'Symfony', 'MySQL'], source_name: 'praca.pl' }
  ];
  const REFRESH_TEMPLATES = [
    { title: 'Product Designer (UI/UX)', location: 'Warszawa', work_mode: 'hybrid', experience_level: 'middle', salary_min: 12000, salary_max: 16000, tags: ['Figma', 'UI/UX', 'Prototyping'], source_name: 'praca.pl' },
    { title: 'Mobile Developer (Flutter)', location: 'Polska', work_mode: 'remote', experience_level: 'senior', salary_min: 17000, salary_max: 23000, tags: ['Flutter', 'Dart', 'Firebase'], source_name: 'theprotocol.it' },
    { title: 'Scrum Master', location: 'Łódź', work_mode: 'hybrid', experience_level: 'senior', salary_min: 15000, salary_max: 19000, tags: ['Scrum', 'Jira', 'Agile'], source_name: 'praca.pl' },
    { title: 'Backend Developer (Go)', location: 'Kraków', work_mode: 'remote', experience_level: 'middle', salary_min: 16000, salary_max: 22000, tags: ['Go', 'gRPC', 'PostgreSQL', 'Docker'], source_name: 'theprotocol.it' }
  ];

  const describe = (t, company) =>
    `${company} szuka osoby na stanowisko ${t.title}. Dołączysz do zespołu, który rozwija produkty dla klientów z Polski i Europy. ` +
    `Wymagamy praktycznej znajomości: ${t.tags.join(', ')}. Oferujemy umowę o pracę lub B2B, prywatną opiekę medyczną, budżet szkoleniowy i elastyczne godziny pracy.`;

  // ---------- DB ----------
  function seed() {
    const db = {
      seq: 1000,
      users: [
        { id: 1, email: 'anna.kowalska@nordwave.pl', password: PASSWORD, name: 'Anna Kowalska', account_type: 'recruiter',
          recruiter: { kind: 'company', company_name: 'Nordwave Software', email_domain: 'nordwave.pl', email_verified: true, company_scrape_status: 'completed' } },
        { id: 2, email: 'piotr.zielinski@gmail.com', password: PASSWORD, name: 'Piotr Zieliński', account_type: 'recruiter',
          recruiter: { kind: 'independent', company_name: '', email_domain: 'gmail.com', email_verified: true, company_scrape_status: 'idle' } },
        { id: 3, email: 'kasia.wojcik@gmail.com', password: PASSWORD, name: 'Katarzyna Wójcik', account_type: 'candidate',
          profile: { role: 'Frontend Developer', experience: 'middle', skills: ['React', 'TypeScript', 'CSS', 'Next.js'], formats: ['remote', 'hybrid'], salary: 14000, onboarding_done: true, open_to_offers: true, visible_to_employers: true, location: 'Warszawa', cv_text: 'Frontend Developer z 4-letnim doświadczeniem w React, TypeScript i Next.js. Budowała design systemy i aplikacje SaaS.' } },
        { id: 4, email: 'marek.lis@pustkowo.pl', password: PASSWORD, name: 'Marek Lis', account_type: 'recruiter',
          recruiter: { kind: 'company', company_name: 'Pustkowo Tech', email_domain: 'pustkowo.pl', email_verified: true, company_scrape_status: 'completed' } }
      ],
      jobs: [],
      claims: [],
      codes: {},
      resets: {},
      scrape: {},
      saved: [],
      theme: {},
      applications: [],
      talentSearches: [],
      offers: [],
      conversations: [],
      messages: [],
      extraCandidates: [
        { id: 301, name: 'Tomasz Kamiński', anon_label: 'Kandydat #301', email: 'tomasz.k@demo.pl', role: 'Senior Frontend Developer', experience: 'senior', years_exp: '6 lat', certificate_grade: 'A+', is_new: true, created_at: hoursAgo(2), skills: ['React', 'TypeScript', 'Next.js', 'GraphQL', 'Playwright', 'CSS'], formats: ['remote', 'hybrid'], location: 'Warszawa', salary: 21000, open_to_offers: true, cv_text: '6 lat w ekosystemie React/TypeScript. Prowadził migrację frontendu SaaS na Next.js, zaprojektował design system i wdrożył pełne testy E2E w Playwright.' },
        { id: 302, name: 'Michał Lewandowski', anon_label: 'Kandydat #302', email: 'michal.l@demo.pl', role: 'Senior DevOps Engineer', experience: 'senior', years_exp: '5 lat', certificate_grade: 'A', is_new: true, created_at: hoursAgo(4), skills: ['Kubernetes', 'AWS', 'Terraform', 'CI/CD', 'Docker', 'Linux'], formats: ['remote'], location: 'Kraków', salary: 23000, open_to_offers: true, cv_text: '5 lat w infrastrukturze chmurowej AWS i klastrach Kubernetes (EKS). Automatyzacja Terraform, Helm oraz pipeline GitHub Actions.' },
        { id: 303, name: 'Aleksandra Dąbrowska', anon_label: 'Kandydat #303', email: 'ola.d@demo.pl', role: 'Java Backend Developer', experience: 'middle', years_exp: '3,5 roku', certificate_grade: null, is_new: false, created_at: hoursAgo(18), skills: ['Java', 'Spring Boot', 'PostgreSQL', 'Kafka', 'Docker', 'REST API'], formats: ['hybrid', 'office'], location: 'Kraków', salary: 16500, open_to_offers: true, cv_text: '3,5 roku w mikroserwisach Java 21 / Spring Boot z kolejkami Kafka i bazą PostgreSQL. Doświadczenie w systemach płatniczych.' },
        { id: 304, name: 'Jakub Szymański', anon_label: 'Kandydat #304', email: 'jakub.s@demo.pl', role: 'QA Automation Engineer', experience: 'middle', years_exp: '4 lata', certificate_grade: 'A', is_new: false, created_at: hoursAgo(26), skills: ['Playwright', 'TypeScript', 'REST API', 'CI/CD', 'Docker'], formats: ['remote', 'hybrid'], location: 'Wrocław', salary: 13500, open_to_offers: true, cv_text: 'Specjalista automatyzacji testów E2E i API w Playwright oraz TypeScript. Zbudował stabilną bramkę jakości w CI dla 12 mikroserwisów.' },
        { id: 305, name: 'Natalia Mazur', anon_label: 'Kandydat #305', email: 'natalia.m@demo.pl', role: 'Lead Full-Stack Engineer', experience: 'lead', years_exp: '8 lat', certificate_grade: 'A+', is_new: true, created_at: hoursAgo(6), skills: ['React', 'TypeScript', 'Python', 'PostgreSQL', 'AWS', 'Docker', 'Next.js'], formats: ['remote'], location: 'Gdańsk', salary: 26000, open_to_offers: true, cv_text: '8 lat doświadczenia w budowaniu produktów SaaS end-to-end (React + Python/Django + AWS). Prowadziła 6-osobowy zespół produktowy.' },
        { id: 306, name: 'Mateusz Krawczyk', anon_label: 'Kandydat #306', email: 'mateusz.kr@demo.pl', role: 'Senior Python / ML Engineer', experience: 'senior', years_exp: '6 lat', certificate_grade: 'A', is_new: false, created_at: hoursAgo(34), skills: ['Python', 'PyTorch', 'SQL', 'Docker', 'AWS', 'FastAPI', 'Spark'], formats: ['remote', 'hybrid'], location: 'Warszawa', salary: 24000, open_to_offers: true, cv_text: '6 lat w systemach rekomendacyjnych i NLP. Wdrażanie modeli w FastAPI + Docker na AWS oraz przetwarzanie danych w Spark.' },
        { id: 307, name: 'Zofia Piotrowska', anon_label: 'Kandydat #307', email: 'zofia.p@demo.pl', role: 'Product Designer (UI/UX)', experience: 'middle', years_exp: '4 lata', certificate_grade: null, is_new: false, created_at: hoursAgo(42), skills: ['Figma', 'UI/UX', 'Design Systems', 'Prototyping', 'CSS'], formats: ['hybrid', 'remote'], location: 'Warszawa', salary: 14500, open_to_offers: true, cv_text: 'Projektantka produktów cyfrowych B2B i fintech. Tworzyła systemy komponentów w Figmie i ściśle współpracowała z zespołem frontend.' },
        { id: 308, name: 'Filip Grabowski', anon_label: 'Kandydat #308', email: 'filip.g@demo.pl', role: 'Backend Developer (Go)', experience: 'senior', years_exp: '5 lat', certificate_grade: 'B+', is_new: true, created_at: hoursAgo(9), skills: ['Go', 'PostgreSQL', 'Docker', 'Kubernetes', 'gRPC', 'Kafka'], formats: ['remote'], location: 'Poznań', salary: 21500, open_to_offers: true, cv_text: '5 lat w wysokowydajnych usługach Go i gRPC. Optymalizacja zapytań PostgreSQL i obsługa ruchu 20k RPS w środowisku Kubernetes.' },
        { id: 309, name: 'Wiktoria Jankowska', anon_label: 'Kandydat #309', email: 'wiktoria.j@demo.pl', role: 'Junior Frontend Developer', experience: 'junior', years_exp: '1,5 roku', certificate_grade: 'A', is_new: true, created_at: hoursAgo(5), skills: ['React', 'TypeScript', 'CSS', 'REST API', 'Figma'], formats: ['hybrid', 'office'], location: 'Wrocław', salary: 8500, open_to_offers: true, cv_text: '1,5 roku komercyjnego doświadczenia w React i TypeScript. Szybko uczy się nowych narzędzi, dba o dostępność i detale UI.' },
        { id: 310, name: 'Dawid Kowalczyk', anon_label: 'Kandydat #310', email: 'dawid.k@demo.pl', role: 'Data Engineer', experience: 'middle', years_exp: '4 lata', certificate_grade: null, is_new: false, created_at: hoursAgo(55), skills: ['Python', 'Spark', 'Airflow', 'SQL', 'AWS', 'PostgreSQL'], formats: ['remote', 'hybrid'], location: 'Gdańsk', salary: 18500, open_to_offers: true, cv_text: '4 lata w budowie hurtowni danych i pipeline ETL w Apache Airflow, Spark i SQL. Doświadczenie z AWS Glue i Redshift.' },
        { id: 311, name: 'Karolina Nowakowska', anon_label: 'Kandydat #311', email: 'karolina.n@demo.pl', role: 'Mobile Developer (Flutter)', experience: 'senior', years_exp: '5 lat', certificate_grade: null, is_new: false, created_at: hoursAgo(70), skills: ['Flutter', 'Dart', 'Firebase', 'REST API', 'CI/CD'], formats: ['remote'], location: 'Łódź', salary: 19500, open_to_offers: true, cv_text: '5 lat w aplikacjach mobilnych iOS/Android we Flutterze. Publikowała aplikacje z ponad 400 tys. aktywnych użytkowników.' },
        { id: 312, name: 'Paweł Wróbel', anon_label: 'Kandydat #312', email: 'pawel.w@demo.pl', role: 'Lead Cloud Architect', experience: 'lead', years_exp: '9 lat', certificate_grade: 'A+', is_new: false, created_at: hoursAgo(48), skills: ['AWS', 'Kubernetes', 'Terraform', 'CI/CD', 'Go', 'Security'], formats: ['hybrid', 'remote'], location: 'Katowice', salary: 28000, open_to_offers: true, cv_text: '9 lat projektowania architektury multi-region w AWS, FinOps i bezpieczeństwa chmury. Certyfikowany AWS Solutions Architect.' }
      ]
    };
    const nordwaveJobs = [];
    COMPANY_TEMPLATES.slice(0, 5).forEach((t, i) => {
      const job = makeJob(db, t, 'Nordwave Software', 20 + i * 9);
      nordwaveJobs.push(job);
      db.claims.push({ id: ++db.seq, recruiter_id: 1, job_id: job.id, status: i < 3 ? 'confirmed' : 'pending', is_new: false, created_at: hoursAgo(30) });
    });
    // Seed realistic direct applications so "Aplikowali" has live data out of the box
    if (nordwaveJobs[0]) db.applications.push({ id: ++db.seq, job_id: nordwaveJobs[0].id, candidate_id: 301, status: 'new', created_at: hoursAgo(3) });
    if (nordwaveJobs[1]) db.applications.push({ id: ++db.seq, job_id: nordwaveJobs[1].id, candidate_id: 303, status: 'new', created_at: hoursAgo(12) });
    if (nordwaveJobs[2]) db.applications.push({ id: ++db.seq, job_id: nordwaveJobs[2].id, candidate_id: 302, status: 'new', created_at: hoursAgo(5) });
    if (nordwaveJobs[0]) db.applications.push({ id: ++db.seq, job_id: nordwaveJobs[0].id, candidate_id: 309, status: 'new', created_at: hoursAgo(7) });
    db.scrape[1] = { status: 'completed', started_at: Date.now() - 86400000, finished_at: Date.now() - 86400000, last_refresh_at: 0, generation: 0, pending: false };
    db.scrape[4] = { status: 'completed', started_at: Date.now() - 86400000, finished_at: Date.now() - 86400000, last_refresh_at: 0, generation: 0, pending: false };
    makeJob(db, { title: 'Rekruter IT — współpraca B2B', location: 'Polska', work_mode: 'remote', experience_level: 'middle', salary_min: 9000, salary_max: 13000, tags: ['Rekrutacja IT', 'Sourcing', 'LinkedIn'], source_name: 'NextStep' }, 'Zieliński Talent', 50, 2);
    return db;
  }

  function makeJob(db, t, company, ageHours, postedBy) {
    const job = {
      id: ++db.seq,
      title: t.title,
      company,
      location: t.location,
      work_mode: t.work_mode,
      experience_level: t.experience_level,
      salary_min: t.salary_min || null,
      salary_max: t.salary_max || null,
      tags: t.tags.slice(),
      description: t.description || describe(t, company),
      source_name: postedBy ? 'NextStep' : t.source_name,
      original_url: postedBy ? '' : `https://www.${t.source_name}/oferta/${slug(t.title)}-${db.seq}`,
      published_at: hoursAgo(ageHours || 1),
      posted_by: postedBy || null,
      status: 'active'
    };
    db.jobs.push(job);
    return job;
  }

  function slug(s) {
    return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  }

  let db;
  try { db = JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null'); } catch (e) { db = null; }
  if (!db || !Array.isArray(db.users)) db = seed();
  const save = () => sessionStorage.setItem(STORE_KEY, JSON.stringify(db));
  save();

  // ---------- helpers ----------
  const fmtPln = (n) => Number(n).toLocaleString('pl-PL').replace(/\s/g, ' ');
  const salaryText = (j) => (j.salary_min && j.salary_max ? `${fmtPln(j.salary_min)} – ${fmtPln(j.salary_max)} zł brutto/mies.`
    : j.salary_min ? `od ${fmtPln(j.salary_min)} zł brutto/mies.` : j.salary_max ? `do ${fmtPln(j.salary_max)} zł brutto/mies.` : 'do negocjacji');

  function jobPayload(j) {
    return {
      id: j.id,
      title: j.title,
      company: { name: j.company, logo_letter: j.company[0] },
      location: j.location,
      work_mode: j.work_mode,
      experience_level: j.experience_level,
      salary: salaryText(j),
      salary_min: j.salary_min,
      salary_max: j.salary_max,
      tags: j.tags,
      required_skills: j.tags,
      description: j.description,
      source_name: j.source_name,
      original_url: j.original_url,
      published_at: j.published_at,
      status: j.status,
      posted_by: j.posted_by,
      can_apply_direct: !!j.posted_by
    };
  }

  const domainOf = (email) => String(email || '').split('@')[1]?.toLowerCase() || '';
  const isPublicDomain = (d) => PUBLIC_DOMAINS.includes(d);
  const claimsOf = (uid) => db.claims.filter((c) => c.recruiter_id === uid);
  const hasVacancies = (uid) => claimsOf(uid).some((c) => c.status !== 'rejected');

  function userPayload(u) {
    const p = u.profile || {};
    const base = {
      id: u.id, username: u.email.split('@')[0], email: u.email, name: u.name,
      account_type: u.account_type, theme: db.theme[u.id] || null,
      onboarding_done: u.account_type === 'candidate' ? !!p.onboarding_done : true,
      role: p.role || '', experience: p.experience || 'middle', skills: p.skills || [], formats: p.formats || ['remote'],
      salary: p.salary || 0, visible_to_employers: !!p.visible_to_employers, open_to_offers: !!p.open_to_offers,
      saved_vacancies: db.saved.filter((s) => s.user === u.id).map(({ id, job, title }) => ({ id, job, title })),
      search_preference: null
    };
    if (u.account_type === 'recruiter') {
      tickScrape(u);
      base.recruiter = { ...u.recruiter, has_vacancies: u.recruiter.kind === 'company' ? hasVacancies(u.id) : false };
    }
    return base;
  }

  function issueTokens(u) {
    return { access: `mock.${u.id}.${Date.now() + ACCESS_TTL_MS}`, refresh: `mockr.${u.id}` };
  }

  function authUser(headers) {
    const h = headers || {};
    const raw = h.Authorization || h.authorization || '';
    const m = /^Bearer mock\.(\d+)\.(\d+)$/.exec(raw);
    if (!m) return { error: 'missing' };
    if (Number(m[2]) < Date.now()) return { error: 'expired' };
    const u = db.users.find((x) => x.id === Number(m[1]));
    return u ? { user: u } : { error: 'missing' };
  }

  // Moves a running scrape forward in time: pending → in_progress → completed / failed.
  function tickScrape(u) {
    const s = db.scrape[u.id];
    if (!s || !s.pending) return s;
    const elapsed = Date.now() - s.started_at;
    if (elapsed < SCRAPE_PENDING_MS) s.status = 'pending';
    else if (elapsed < SCRAPE_DONE_MS) s.status = 'in_progress';
    else {
      const name = (u.recruiter.company_name || '').toLowerCase();
      s.pending = false;
      s.finished_at = Date.now();
      if (/b[łl][ąa]d/.test(name)) {
        s.status = 'failed';
      } else {
        s.status = 'completed';
        if (!/pustk|brak/.test(name)) {
          const known = new Set(claimsOf(u.id).map((c) => db.jobs.find((j) => j.id === c.job_id)?.title));
          const pool = s.generation === 0 ? COMPANY_TEMPLATES : REFRESH_TEMPLATES.slice((s.generation - 1) * 2, (s.generation - 1) * 2 + 2);
          pool.filter((t) => !known.has(t.title)).forEach((t, i) => {
            const job = makeJob(db, t, u.recruiter.company_name, s.generation === 0 ? 5 + i * 7 : 0.2 + i * 0.1);
            db.claims.push({ id: ++db.seq, recruiter_id: u.id, job_id: job.id, status: 'pending', is_new: s.generation > 0, created_at: new Date().toISOString() });
          });
        }
      }
      s.last_found = claimsOf(u.id).filter((c) => c.status === 'pending').length;
    }
    u.recruiter.company_scrape_status = s.status;
    save();
    return s;
  }

  function startScrape(u, isRefresh) {
    const prev = db.scrape[u.id] || { generation: -1, last_refresh_at: 0 };
    db.scrape[u.id] = { ...prev, status: 'pending', pending: true, started_at: Date.now(), generation: (prev.generation ?? -1) + 1, last_refresh_at: isRefresh ? Date.now() : prev.last_refresh_at };
    u.recruiter.company_scrape_status = 'pending';
    save();
  }

  // ---------- routing ----------
  const ok = (body, status = 200, headers) => ({ status, body, headers });
  const err = (status, body, headers) => ({ status, body, headers });
  const required = (msg) => [msg || 'To pole jest wymagane.'];

  function validateJob(b, partial) {
    const e = {};
    const has = (k) => b[k] !== undefined;
    if (!partial || has('title')) {
      const t = String(b.title || '').trim();
      if (t.length < 5) e.title = ['Tytuł musi mieć co najmniej 5 znaków.'];
    }
    if (!partial || has('description')) {
      if (String(b.description || '').trim().length < 50) e.description = ['Opis musi mieć co najmniej 50 znaków.'];
    }
    if (!partial || has('tags')) {
      if (!Array.isArray(b.tags) || b.tags.length === 0) e.tags = ['Dodaj co najmniej jedną umiejętność.'];
    }
    if (!partial || has('experience_level')) {
      if (!['junior', 'middle', 'senior', 'lead'].includes(b.experience_level)) e.experience_level = required('Wybierz poziom.');
    }
    if (!partial || has('work_mode')) {
      if (!['remote', 'hybrid', 'office'].includes(b.work_mode)) e.work_mode = required('Wybierz format pracy.');
    }
    if (b.salary_min && b.salary_max && Number(b.salary_min) > Number(b.salary_max)) e.salary_max = ['Kwota „do” nie może być mniejsza niż „od”.'];
    return e;
  }

  const KNOWN_SKILLS = ['React', 'TypeScript', 'Next.js', 'GraphQL', 'Java', 'Spring Boot', 'PostgreSQL', 'Kafka', 'Kubernetes', 'AWS', 'Terraform', 'CI/CD', 'Docker', 'Playwright', 'REST API', 'Python', 'Spark', 'Airflow', 'SQL', 'PHP', 'Figma', 'UI/UX', 'Go', 'gRPC', 'Flutter', 'Dart', 'Firebase', 'CSS', 'Node.js', 'PyTorch', 'FastAPI'];
  const AI_DISCLAIMER = 'AI tylko rekomenduje — decyzję podejmuje człowiek.';

  // Curated portrait traits per mock candidate (used when profile is revealed; anonymous candidates always render privacy-safe silhouette)
  const AVATAR_VARIANTS = {
    3:   { palette: 3, skin: 0, hairColor: 1, hairStyle: 2, glasses: false }, // Katarzyna Wójcik
    301: { palette: 0, skin: 0, hairColor: 0, hairStyle: 3, glasses: true  }, // Tomasz Kamiński
    302: { palette: 1, skin: 1, hairColor: 3, hairStyle: 0, glasses: false }, // Michał Lewandowski
    303: { palette: 2, skin: 3, hairColor: 1, hairStyle: 1, glasses: false }, // Aleksandra Dąbrowska
    304: { palette: 5, skin: 1, hairColor: 2, hairStyle: 4, glasses: true  }, // Jakub Szymański
    305: { palette: 6, skin: 0, hairColor: 4, hairStyle: 2, glasses: false }, // Natalia Mazur
    306: { palette: 7, skin: 2, hairColor: 0, hairStyle: 3, glasses: true  }, // Mateusz Krawczyk
    307: { palette: 3, skin: 0, hairColor: 2, hairStyle: 1, glasses: true  }, // Zofia Piotrowska
    308: { palette: 4, skin: 1, hairColor: 5, hairStyle: 0, glasses: false }, // Filip Grabowski
    309: { palette: 0, skin: 3, hairColor: 4, hairStyle: 2, glasses: false }, // Wiktoria Jankowska
    310: { palette: 1, skin: 2, hairColor: 1, hairStyle: 4, glasses: false }, // Dawid Kowalczyk
    311: { palette: 5, skin: 0, hairColor: 0, hairStyle: 1, glasses: false }, // Karolina Nowakowska
    312: { palette: 2, skin: 4, hairColor: 3, hairStyle: 3, glasses: true  }  // Paweł Wróbel
  };

  function allCandidates() {
    const fromUsers = db.users
      .filter((u) => u.account_type === 'candidate')
      .map((u) => {
        const p = u.profile || {};
        return {
          id: u.id,
          name: u.name,
          anon_label: `Kandydat #${u.id}`,
          email: u.email,
          avatar_url: p.avatar_url || null,
          avatar_variant: AVATAR_VARIANTS[u.id] || null,
          role: p.role || 'Frontend Developer',
          experience: p.experience || 'middle',
          years_exp: p.years_exp || '4 lata',
          certificate_grade: p.certificate_grade || 'A',
          is_new: true,
          created_at: hoursAgo(3),
          skills: p.skills || [],
          formats: p.formats || ['remote'],
          location: p.location || 'Polska',
          salary: p.salary || 14000,
          open_to_offers: p.open_to_offers !== false,
          cv_text: p.cv_text || ''
        };
      });
    const extras = (db.extraCandidates || []).map((c) => ({
      ...c,
      avatar_url: c.avatar_url || null,
      avatar_variant: c.avatar_variant || AVATAR_VARIANTS[c.id] || null
    }));
    return [...fromUsers, ...extras];
  }

  function parseTalentQuery(text, override) {
    if (override && typeof override === 'object') {
      return {
        role: String(override.role || 'Specjalista IT').trim(),
        skills: Array.isArray(override.skills) ? override.skills.filter(Boolean) : [],
        experience: override.experience || '',
        formats: Array.isArray(override.formats) ? override.formats : [],
        location: String(override.location || '').trim()
      };
    }
    const low = String(text || '').toLowerCase();
    const skills = KNOWN_SKILLS.filter((s) => low.includes(s.toLowerCase()));
    let experience = '';
    if (/lead|ekspert|architect|principal/.test(low)) experience = 'lead';
    else if (/senior|starsz/.test(low)) experience = 'senior';
    else if (/junior|młodsz/.test(low)) experience = 'junior';
    else if (/mid|regular/.test(low)) experience = 'middle';
    const formats = [];
    if (/zdaln|remote/.test(low)) formats.push('remote');
    if (/hybryd|hybrid/.test(low)) formats.push('hybrid');
    if (/biur|stacjonar|office/.test(low)) formats.push('office');
    let role = 'Software Engineer';
    if (/frontend|react|next/.test(low)) role = 'Frontend Developer';
    else if (/devops|aws|kubernetes|terraform|cloud/.test(low)) role = 'DevOps / Cloud Engineer';
    else if (/java|spring|backend|\bgo\b|golang/.test(low)) role = 'Backend Developer';
    else if (/qa|test|playwright/.test(low)) role = 'QA Automation Engineer';
    else if (/full.?stack/.test(low)) role = 'Full-Stack Developer';
    else if (/data|spark|airflow|etl/.test(low)) role = 'Data Engineer';
    else if (/python|ml|machine|ai/.test(low)) role = 'Python / ML Engineer';
    else if (/design|figma|ux|ui/.test(low)) role = 'Product Designer';
    else if (/flutter|mobile|dart/.test(low)) role = 'Mobile Developer';
    const cities = ['Warszawa', 'Kraków', 'Wrocław', 'Gdańsk', 'Poznań', 'Łódź', 'Katowice'];
    const location = cities.find((c) => low.includes(c.toLowerCase().slice(0, 5))) || '';
    return { role, skills: skills.length ? skills : ['React', 'TypeScript'], experience, formats, location };
  }

  function recruiterOfferInfo(recruiterId, candidateId) {
    const offers = (db.offers || [])
      .filter((o) => o.recruiter_id === recruiterId && o.candidate_id === candidateId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const latest = offers[0] || null;
    const conv = (db.conversations || []).find((c) => c.recruiter_id === recruiterId && c.candidate_id === candidateId) || null;
    return {
      offer_status: latest ? latest.status : null,
      hasAcceptedOffer: offers.some((o) => o.status === 'accepted'),
      conversation_id: conv ? conv.id : (latest ? latest.conversation_id : null)
    };
  }

  function scoreCandidate(cand, req, mode, applied, offerMeta) {
    const meta = typeof offerMeta === 'object' && offerMeta !== null
      ? offerMeta
      : { hasAcceptedOffer: !!offerMeta, offer_status: null, conversation_id: null };
    const reqSkills = (req.skills || []).map((s) => s.toLowerCase());
    const candSkillsLow = (cand.skills || []).map((s) => s.toLowerCase());
    let matched = (req.skills || []).filter((s) => candSkillsLow.includes(s.toLowerCase()));
    let missing = (req.skills || []).filter((s) => !candSkillsLow.includes(s.toLowerCase()));
    let score;
    if (req.isGeneralCatalog) {
      // Score each candidate against recruiter's best-fitting job or general IT demand
      const poolJobs = req.recruiterJobs || [];
      let best = null;
      poolJobs.forEach((j) => {
        const jTags = j.tags || [];
        const m = jTags.filter((t) => candSkillsLow.includes(t.toLowerCase()));
        const ms = jTags.filter((t) => !candSkillsLow.includes(t.toLowerCase()));
        let s = jTags.length ? Math.round((m.length / jTags.length) * 66) : 56;
        if (cand.role.toLowerCase().includes(j.title.toLowerCase().split(' ')[0])) s += 16;
        if (j.experience_level && cand.experience === j.experience_level) s += 10;
        if (j.work_mode && (cand.formats || []).includes(j.work_mode)) s += 6;
        if (!best || s > best.s) best = { s, m, ms, jobTitle: j.title };
      });
      if (best && best.m.length > 0) {
        matched = best.m;
        missing = best.ms;
        score = best.s;
      } else {
        matched = (cand.skills || []).slice(0, 3);
        missing = ['Kubernetes', 'GraphQL'].filter((x) => !candSkillsLow.includes(x.toLowerCase())).slice(0, 1);
        score = 62 + ((cand.id * 7) % 24);
      }
      if (cand.certificate_grade) score += 3;
      if (applied) score += 4;
      if (mode === 'ai') score += 3;
      score = Math.max(54, Math.min(97, score));
    } else {
      score = reqSkills.length ? Math.round((matched.length / reqSkills.length) * 68) : 52;
      if (req.role && cand.role.toLowerCase().includes(req.role.toLowerCase().split(' ')[0])) score += 14;
      if (req.experience && cand.experience === req.experience) score += 10;
      else if (!req.experience) score += 6;
      if (req.formats && req.formats.length && req.formats.some((f) => (cand.formats || []).includes(f))) score += 6;
      if (req.location && cand.location && cand.location.toLowerCase().includes(req.location.toLowerCase().slice(0, 4))) score += 4;
      if (mode === 'ai') score = Math.min(98, score + 4);
      score = Math.max(38, Math.min(98, score));
    }
    const revealed = !!(applied || meta.hasAcceptedOffer);
    const expLabelMap = { junior: 'Junior', middle: 'Mid-level', senior: 'Senior', lead: 'Lead' };
    const why = matched.length
      ? `Silne dopasowanie (${score}%): potwierdzone umiejętności ${matched.slice(0, 3).join(', ')} i poziom ${expLabelMap[cand.experience] || cand.experience}${missing.length ? `; do uzupełnienia: ${missing.slice(0, 2).join(', ')}.` : ' — pełne pokrycie wymagań.'}`
      : `Dopasowanie ${score}% na podstawie roli (${cand.role}) oraz preferowanego formatu pracy.`;
    return {
      id: cand.id,
      display_name: revealed ? cand.name : cand.anon_label,
      is_anonymous: !revealed,
      name: revealed ? cand.name : null,
      email: revealed ? cand.email : null,
      cv_text: revealed ? cand.cv_text : null,
      avatar_url: revealed ? (cand.avatar_url || null) : null,
      avatar_variant: cand.avatar_variant || null,
      role: cand.role,
      experience: cand.experience,
      years_exp: cand.years_exp || '',
      certificate_grade: cand.certificate_grade || null,
      is_new: !!cand.is_new,
      created_at: cand.created_at || hoursAgo(24),
      skills: cand.skills,
      matched_skills: matched,
      missing_skills: missing,
      formats: cand.formats,
      location: cand.location,
      salary: cand.salary,
      match_percent: score,
      source: applied ? 'applied' : 'open_to_offers',
      offer_status: meta.offer_status,
      conversation_id: meta.conversation_id,
      why
    };
  }

  function route(method, path, query, body, headers) {
    const me = () => authUser(headers);
    const needAuth = () => {
      const a = me();
      if (a.error) return { fail: err(401, { detail: 'Token wygasł lub jest nieprawidłowy.', code: 'token_not_valid' }) };
      return { user: a.user };
    };
    const recruiterOnly = (u) => (u.account_type !== 'recruiter' ? err(403, { detail: 'Ta funkcja jest dostępna tylko dla rekruterów.' }) : null);

    // ----- auth (users) -----
    if (method === 'POST' && path === '/api/users/login/') {
      const u = db.users.find((x) => x.email === String(body.email || '').toLowerCase());
      if (!u || u.password !== body.password) return err(401, { detail: 'Nieprawidłowy e-mail lub hasło.' });
      return ok({ ...issueTokens(u), user: userPayload(u) });
    }
    if (method === 'POST' && path === '/api/users/token/refresh/') {
      const m = /^mockr\.(\d+)$/.exec(String(body.refresh || ''));
      const u = m && db.users.find((x) => x.id === Number(m[1]));
      if (!u) return err(401, { detail: 'Token is invalid or expired', code: 'token_not_valid' });
      return ok({ access: issueTokens(u).access });
    }
    if (method === 'POST' && path === '/api/users/google/') {
      return err(400, { error: 'Logowanie przez Google nie działa w trybie demo.' });
    }
    if (method === 'POST' && path === '/api/users/register/') {
      const email = String(body.email || '').trim().toLowerCase();
      if (db.users.some((x) => x.email === email)) return err(400, { email: ['Użytkownik z tym adresem e-mail już istnieje.'] });
      if (String(body.password || '').length < 8) return err(400, { password: ['Hasło musi mieć co najmniej 8 znaków.'] });
      const u = { id: ++db.seq, email, password: body.password, name: body.name || body.username || email.split('@')[0], account_type: 'candidate', profile: { onboarding_done: false } };
      db.users.push(u); save();
      return ok({ ...issueTokens(u), user: userPayload(u) }, 201);
    }
    if (method === 'POST' && path === '/api/users/password-reset/') {
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err(400, { email: ['Podaj poprawny adres e-mail.'] });
      db.resets[email] = { expires: Date.now() + CODE_TTL_MS, attempts: 0 }; save();
      return ok({ detail: 'Jeśli konto istnieje, wysłaliśmy kod na podany adres.' });
    }
    if (method === 'POST' && path === '/api/users/password-reset/confirm/') {
      const email = String(body.email || '').trim().toLowerCase();
      const r = db.resets[email];
      if (String(body.new_password || '').length < 8) return err(400, { new_password: ['Hasło musi mieć co najmniej 8 znaków.'] });
      if (!r) return err(400, { code: 'invalid_code', detail: 'Nieprawidłowy kod.' });
      if (r.attempts >= MAX_ATTEMPTS) return err(429, { code: 'too_many_attempts', detail: 'Przekroczono limit prób. Wyślij nowy kod.' });
      if (body.code === EXPIRED_CODE || r.expires < Date.now()) return err(400, { code: 'code_expired', detail: 'Kod wygasł. Wyślij nowy kod.' });
      if (body.code !== CODE) { r.attempts += 1; save(); return err(400, { code: 'invalid_code', detail: `Nieprawidłowy kod. Pozostało prób: ${MAX_ATTEMPTS - r.attempts}.`, attempts_left: MAX_ATTEMPTS - r.attempts }); }
      const u = db.users.find((x) => x.email === email);
      if (u) u.password = body.new_password;
      delete db.resets[email]; save();
      return ok({ detail: 'Hasło zostało zmienione.' });
    }

    // ----- recruiting: registration & e-mail code -----
    if (method === 'POST' && path === '/api/recruiting/register/') {
      const email = String(body.email || '').trim().toLowerCase();
      const domain = domainOf(email);
      const e = {};
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.email = ['Podaj poprawny adres e-mail.'];
      else if (db.users.some((x) => x.email === email)) e.email = ['Konto z tym adresem e-mail już istnieje.'];
      if (String(body.password || '').length < 8) e.password = ['Hasło musi mieć co najmniej 8 znaków.'];
      if (!String(body.name || '').trim()) e.name = required();
      const corporate = domain && !isPublicDomain(domain);
      if (corporate && !String(body.company_name || '').trim()) e.company_name = ['Podaj nazwę firmy.'];
      if (Object.keys(e).length) return err(400, e);
      const u = {
        id: ++db.seq, email, password: body.password, name: body.name.trim(), account_type: 'recruiter',
        recruiter: { kind: corporate ? 'company' : 'independent', company_name: corporate ? body.company_name.trim() : '', email_domain: domain, email_verified: !corporate, company_scrape_status: 'idle' }
      };
      db.users.push(u);
      if (corporate) db.codes[u.id] = { expires: Date.now() + CODE_TTL_MS, attempts: 0, sent_at: Date.now() };
      save();
      return ok({ ...issueTokens(u), user: userPayload(u) }, 201);
    }
    if (method === 'POST' && path === '/api/recruiting/verify-email/') {
      const a = needAuth(); if (a.fail) return a.fail;
      const u = a.user; const deny = recruiterOnly(u); if (deny) return deny;
      if (u.recruiter.email_verified) return ok({ detail: 'Adres e-mail jest już potwierdzony.', user: userPayload(u) });
      const c = db.codes[u.id];
      if (!c) return err(400, { code: 'code_expired', detail: 'Kod wygasł. Wyślij nowy kod.' });
      if (c.attempts >= MAX_ATTEMPTS) return err(429, { code: 'too_many_attempts', detail: 'Przekroczono limit 5 prób. Wyślij nowy kod.' });
      if (!/^\d{6}$/.test(String(body.code || ''))) return err(400, { code: ['Kod składa się z 6 cyfr.'] });
      if (body.code === EXPIRED_CODE || c.expires < Date.now()) return err(400, { code: 'code_expired', detail: 'Kod wygasł. Wyślij nowy kod.' });
      if (body.code !== CODE) {
        c.attempts += 1; save();
        const left = MAX_ATTEMPTS - c.attempts;
        if (left <= 0) return err(429, { code: 'too_many_attempts', detail: 'Przekroczono limit 5 prób. Wyślij nowy kod.' });
        return err(400, { code: 'invalid_code', detail: `Nieprawidłowy kod. Pozostało prób: ${left}.`, attempts_left: left });
      }
      u.recruiter.email_verified = true;
      delete db.codes[u.id];
      startScrape(u, false);
      return ok({ detail: 'Adres e-mail potwierdzony.', user: userPayload(u) });
    }
    if (method === 'POST' && path === '/api/recruiting/resend-code/') {
      const a = needAuth(); if (a.fail) return a.fail;
      const u = a.user; const deny = recruiterOnly(u); if (deny) return deny;
      if (u.recruiter.email_verified) return err(400, { detail: 'Adres e-mail jest już potwierdzony.' });
      const c = db.codes[u.id];
      const wait = c ? Math.ceil((c.sent_at + RESEND_COOLDOWN_S * 1000 - Date.now()) / 1000) : 0;
      if (wait > 0) return err(429, { code: 'resend_cooldown', detail: `Nowy kod możesz wysłać za ${wait} s.`, retry_after: wait }, { 'Retry-After': String(wait) });
      db.codes[u.id] = { expires: Date.now() + CODE_TTL_MS, attempts: 0, sent_at: Date.now() };
      save();
      return ok({ detail: 'Wysłaliśmy nowy kod.', resend_available_in: RESEND_COOLDOWN_S });
    }

    // ----- recruiting: company jobs -----
    if (path === '/api/recruiting/company-jobs/status/' && method === 'GET') {
      const a = needAuth(); if (a.fail) return a.fail;
      const u = a.user; const deny = recruiterOnly(u); if (deny) return deny;
      const s = tickScrape(u) || { status: 'idle' };
      const cl = claimsOf(u.id);
      const cooldown = s.last_refresh_at ? Math.max(0, Math.ceil((s.last_refresh_at + REFRESH_COOLDOWN_S * 1000 - Date.now()) / 1000)) : 0;
      return ok({
        status: s.status, has_vacancies: hasVacancies(u.id),
        pending_claims: cl.filter((c) => c.status === 'pending').length,
        confirmed_claims: cl.filter((c) => c.status === 'confirmed').length,
        started_at: s.started_at ? new Date(s.started_at).toISOString() : null,
        finished_at: s.finished_at ? new Date(s.finished_at).toISOString() : null,
        refresh_available_in: cooldown
      });
    }
    if (path === '/api/recruiting/company-jobs/refresh/' && method === 'POST') {
      const a = needAuth(); if (a.fail) return a.fail;
      const u = a.user; const deny = recruiterOnly(u); if (deny) return deny;
      if (u.recruiter.kind !== 'company') return err(403, { detail: 'Pobieranie ofert firmy jest dostępne tylko dla kont firmowych.' });
      if (!u.recruiter.email_verified) return err(403, { code: 'email_not_verified', detail: 'Najpierw potwierdź adres e-mail.' });
      const s = tickScrape(u);
      if (s && s.pending) return ok({ status: s.status }, 202);
      const wait = s && s.last_refresh_at ? Math.ceil((s.last_refresh_at + REFRESH_COOLDOWN_S * 1000 - Date.now()) / 1000) : 0;
      if (wait > 0) return err(429, { code: 'refresh_cooldown', detail: `Nowe oferty możesz pobrać za ${wait} s.`, retry_after: wait }, { 'Retry-After': String(wait) });
      startScrape(u, true);
      return ok({ status: 'pending' }, 202);
    }
    if (path === '/api/recruiting/claims/' && method === 'GET') {
      const a = needAuth(); if (a.fail) return a.fail;
      const u = a.user; const deny = recruiterOnly(u); if (deny) return deny;
      tickScrape(u);
      const st = query.get('status');
      const list = claimsOf(u.id).filter((c) => !st || c.status === st)
        .map((c) => ({ id: c.id, status: c.status, is_new: !!c.is_new, created_at: c.created_at, job: jobPayload(db.jobs.find((j) => j.id === c.job_id)) }))
        .sort((x, y) => Date.parse(y.job.published_at) - Date.parse(x.job.published_at));
      return ok({ count: list.length, next: null, previous: null, results: list });
    }
    let m = /^\/api\/recruiting\/claims\/(\d+)\/$/.exec(path);
    if (m && method === 'PATCH') {
      const a = needAuth(); if (a.fail) return a.fail;
      const c = db.claims.find((x) => x.id === Number(m[1]) && x.recruiter_id === a.user.id);
      if (!c) return err(404, { detail: 'Nie znaleziono.' });
      if (!['pending', 'confirmed', 'rejected'].includes(body.status)) return err(400, { status: ['Nieprawidłowy status.'] });
      c.status = body.status; save();
      return ok({ id: c.id, status: c.status, is_new: !!c.is_new, created_at: c.created_at, job: jobPayload(db.jobs.find((j) => j.id === c.job_id)) });
    }

    // ----- recruiting: own jobs (F18 — all roles) -----
    if (path === '/api/recruiting/my-jobs/') {
      const a = needAuth(); if (a.fail) return a.fail;
      const u = a.user;
      if (method === 'GET') {
        const list = db.jobs.filter((j) => j.posted_by === u.id).sort((x, y) => Date.parse(y.published_at) - Date.parse(x.published_at)).map(jobPayload);
        return ok({ count: list.length, next: null, previous: null, results: list });
      }
      if (method === 'POST') {
        const e = validateJob(body, false);
        if (Object.keys(e).length) return err(400, e);
        const company = (u.recruiter && u.recruiter.company_name) || u.name;
        const job = makeJob(db, { ...body, tags: body.tags, source_name: 'NextStep', salary_min: Number(body.salary_min) || null, salary_max: Number(body.salary_max) || null }, company, 0, u.id);
        job.description = String(body.description).trim();
        job.location = String(body.location || '').trim() || (body.work_mode === 'remote' ? 'Zdalnie' : '');
        job.status = body.status === 'closed' ? 'closed' : 'active';
        save();
        return ok(jobPayload(job), 201);
      }
    }
    m = /^\/api\/recruiting\/my-jobs\/(\d+)\/$/.exec(path);
    if (m) {
      const a = needAuth(); if (a.fail) return a.fail;
      const job = db.jobs.find((j) => j.id === Number(m[1]) && j.posted_by === a.user.id);
      if (!job) return err(404, { detail: 'Nie znaleziono oferty.' });
      if (method === 'GET') return ok(jobPayload(job));
      if (method === 'PATCH' || method === 'PUT') {
        const e = validateJob(body, method === 'PATCH');
        if (Object.keys(e).length) return err(400, e);
        ['title', 'description', 'tags', 'experience_level', 'work_mode', 'location', 'status'].forEach((k) => { if (body[k] !== undefined) job[k] = body[k]; });
        ['salary_min', 'salary_max'].forEach((k) => { if (body[k] !== undefined) job[k] = Number(body[k]) || null; });
        save();
        return ok(jobPayload(job));
      }
      if (method === 'DELETE') {
        db.jobs = db.jobs.filter((j) => j !== job); save();
        return ok(null, 204);
      }
    }
    // ----- recruiting: unified candidates catalog (Kandydaci) -----
    if (path === '/api/recruiting/candidates/' && method === 'GET') {
      const a = needAuth(); if (a.fail) return a.fail;
      const deny = recruiterOnly(a.user); if (deny) return deny;
      const mode = query.get('mode') === 'classic' ? 'classic' : 'ai';
      const sourceFilter = query.get('source') || 'all';
      const jobIdParam = Number(query.get('job_id') || 0);
      const qText = (query.get('q') || '').trim();

      const myJobIds = new Set([
        ...claimsOf(a.user.id).filter((c) => c.status === 'confirmed').map((c) => c.job_id),
        ...db.jobs.filter((j) => j.posted_by === a.user.id).map((j) => j.id)
      ]);
      const recruiterJobs = db.jobs.filter((j) => myJobIds.has(j.id));
      const selectedJob = jobIdParam ? db.jobs.find((j) => j.id === jobIdParam) : null;

      const appliedIds = new Set(
        (db.applications || [])
          .filter((ap) => (selectedJob ? ap.job_id === selectedJob.id : myJobIds.has(ap.job_id)))
          .map((ap) => ap.candidate_id)
      );
      if (selectedJob && appliedIds.size === 0 && !selectedJob.posted_by) appliedIds.add(301);

      let req;
      let parsed = null;
      if (selectedJob) {
        req = { role: selectedJob.title, skills: selectedJob.tags || [], experience: selectedJob.experience_level, formats: selectedJob.work_mode ? [selectedJob.work_mode] : [] };
      } else if (qText && mode === 'ai') {
        parsed = parseTalentQuery(qText);
        req = parsed;
      } else {
        req = { isGeneralCatalog: true, recruiterJobs };
      }

      let results = allCandidates()
        .filter((c) => appliedIds.has(c.id) || c.open_to_offers)
        .map((c) => scoreCandidate(c, req, mode, appliedIds.has(c.id), recruiterOfferInfo(a.user.id, c.id)));
      if (sourceFilter === 'applied') results = results.filter((c) => c.source === 'applied');
      if (sourceFilter === 'open') results = results.filter((c) => c.source === 'open_to_offers');
      results.sort((x, y) => y.match_percent - x.match_percent);
      return ok({
        job: selectedJob ? jobPayload(selectedJob) : null,
        mode,
        source: sourceFilter,
        parsed,
        ai_disclaimer: AI_DISCLAIMER,
        count: results.length,
        results
      });
    }

    // ----- recruiting: free-text AI talent search (F10, F11, F12) -----
    if (path === '/api/recruiting/talent-search/' && method === 'POST') {
      const a = needAuth(); if (a.fail) return a.fail;
      const deny = recruiterOnly(a.user); if (deny) return deny;
      const q = String(body.query || '').trim();
      if (!q && !body.parsed) return err(400, { query: ['Opisz, kogo szukasz.'] });
      const parsed = parseTalentQuery(q, body.parsed);
      const searchObj = { id: ++db.seq, recruiter_id: a.user.id, query_text: q, parsed, created_at: new Date().toISOString() };
      db.talentSearches = db.talentSearches || [];
      db.talentSearches.push(searchObj);
      save();
      const myJobIds = new Set([
        ...claimsOf(a.user.id).filter((c) => c.status === 'confirmed').map((c) => c.job_id),
        ...db.jobs.filter((j) => j.posted_by === a.user.id).map((j) => j.id)
      ]);
      const appliedIds = new Set((db.applications || []).filter((ap) => myJobIds.has(ap.job_id)).map((ap) => ap.candidate_id));
      const results = allCandidates()
        .filter((c) => appliedIds.has(c.id) || c.open_to_offers)
        .map((c) => scoreCandidate(c, parsed, 'ai', appliedIds.has(c.id), recruiterOfferInfo(a.user.id, c.id)))
        .sort((x, y) => y.match_percent - x.match_percent);
      return ok({ id: searchObj.id, query: q, parsed, ai_disclaimer: AI_DISCLAIMER, count: results.length, results });
    }

    // ----- recruiting: candidates for a job (F13) -----
    m = /^\/api\/recruiting\/jobs\/(\d+)\/candidates\/$/.exec(path);
    if (m && method === 'GET') {
      const a = needAuth(); if (a.fail) return a.fail;
      const deny = recruiterOnly(a.user); if (deny) return deny;
      const jobId = Number(m[1]);
      const job = db.jobs.find((j) => j.id === jobId);
      if (!job) return err(404, { detail: 'Nie znaleziono oferty.' });
      const mode = query.get('mode') === 'ai' ? 'ai' : 'classic';
      const sourceFilter = query.get('source') || 'all';
      const appliedIds = new Set((db.applications || []).filter((ap) => ap.job_id === jobId).map((ap) => ap.candidate_id));
      // Seed one realistic applicant for confirmed company jobs so "Aplikował" filter works out of the box
      if (appliedIds.size === 0 && !job.posted_by) appliedIds.add(301);
      const req = { role: job.title, skills: job.tags || [], experience: job.experience_level, formats: job.work_mode ? [job.work_mode] : [] };
      let results = allCandidates()
        .filter((c) => appliedIds.has(c.id) || c.open_to_offers)
        .map((c) => scoreCandidate(c, req, mode, appliedIds.has(c.id), recruiterOfferInfo(a.user.id, c.id)));
      if (sourceFilter === 'applied') results = results.filter((c) => c.source === 'applied');
      if (sourceFilter === 'open') results = results.filter((c) => c.source === 'open_to_offers');
      results.sort((x, y) => y.match_percent - x.match_percent);
      return ok({ job: jobPayload(job), mode, source: sourceFilter, ai_disclaimer: AI_DISCLAIMER, count: results.length, results });
    }

    // ----- recruiting: direct applications (candidate) -----
    if (path === '/api/recruiting/applications/') {
      const a = needAuth(); if (a.fail) return a.fail;
      db.applications = db.applications || [];
      if (method === 'GET') {
        const list = db.applications.filter((ap) => ap.candidate_id === a.user.id);
        return ok({ count: list.length, results: list });
      }
      if (method === 'POST') {
        const jobId = Number(body.job);
        const job = db.jobs.find((j) => j.id === jobId);
        if (!job || !job.posted_by) return err(400, { detail: 'Na tę ofertę nie można aplikować bezpośrednio przez NextStep.' });
        if (db.applications.some((ap) => ap.job_id === jobId && ap.candidate_id === a.user.id)) {
          return err(409, { detail: 'Już aplikowałeś na tę ofertę.' });
        }
        const ap = { id: ++db.seq, job_id: jobId, candidate_id: a.user.id, status: 'new', created_at: new Date().toISOString() };
        db.applications.push(ap); save();
        return ok(ap, 201);
      }
    }

    // ----- recruiting: AI offers (F14, F15, F16, F17) -----
    if (path === '/api/recruiting/offers/generate/' && method === 'POST') {
      const a = needAuth(); if (a.fail) return a.fail;
      const deny = recruiterOnly(a.user); if (deny) return deny;
      const job = body.job_id ? db.jobs.find((j) => j.id === Number(body.job_id)) : null;
      const ts = body.talent_search_id ? (db.talentSearches || []).find((t) => t.id === Number(body.talent_search_id)) : null;
      const company = (a.user.recruiter && a.user.recruiter.company_name) || a.user.name;
      const roleName = (job && job.title) || (ts && ts.parsed && ts.parsed.role) || 'Software Engineer';
      const variant = Number(body.variant) || 1;
      const openings = [
        `Cześć! Zespół ${company} szuka osoby na stanowisko ${roleName} i Twój profil świetnie pasuje do naszych wymagań.`,
        `Dzień dobry! W ${company} rozwijamy nowy projekt produktowy i rozglądamy się za osobą na rolę ${roleName}. Twoje doświadczenie od razu przykuło naszą uwagę.`
      ];
      const text = `${openings[(variant - 1) % openings.length]}\n\nOferujemy pracę nad realnym produktem, bezpośredni wpływ na architekturę, elastyczne godziny i przejrzysty proces rekrutacyjny (2 krótkie rozmowy).\n\nJeśli jesteś otwarty/a na rozmowę, zaakceptuj ofertę albo odpisz tutaj na czacie — chętnie opowiem o szczegółach!`;
      const terms = job ? [job.salary || 'do negocjacji', job.location || 'Zdalnie'].join(' · ') : '18 000 – 24 000 zł B2B/UoP · Zdalnie / Hybrydowo';
      return ok({ title: `Propozycja współpracy: ${roleName}`, terms, text });
    }

    if (path === '/api/recruiting/offers/') {
      const a = needAuth(); if (a.fail) return a.fail;
      db.offers = db.offers || [];
      db.conversations = db.conversations || [];
      db.messages = db.messages || [];
      if (method === 'GET') {
        const list = a.user.account_type === 'recruiter'
          ? db.offers.filter((o) => o.recruiter_id === a.user.id)
          : db.offers.filter((o) => o.candidate_id === a.user.id);
        const enriched = list.slice().sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at)).map((o) => {
          const cand = allCandidates().find((c) => c.id === o.candidate_id);
          const rec = db.users.find((u) => u.id === o.recruiter_id);
          const job = o.job_id ? db.jobs.find((j) => j.id === o.job_id) : null;
          const isCandAnon = o.status !== 'accepted';
          return {
            ...o,
            candidate_name: cand ? (o.status === 'accepted' ? cand.name : cand.anon_label) : `Kandydat #${o.candidate_id}`,
            candidate_is_anonymous: isCandAnon,
            candidate_avatar_url: !isCandAnon && cand ? (cand.avatar_url || null) : null,
            candidate_avatar_variant: cand ? (cand.avatar_variant || null) : null,
            company_name: (rec && rec.recruiter && rec.recruiter.company_name) || (rec && rec.name) || 'Firma',
            recruiter_name: (rec && rec.name) || 'Rekruter',
            job_title: job ? job.title : ''
          };
        });
        return ok({ count: enriched.length, results: enriched });
      }
      if (method === 'POST') {
        const deny = recruiterOnly(a.user); if (deny) return deny;
        const ids = Array.isArray(body.candidate_ids) ? body.candidate_ids.map(Number).filter(Boolean) : [];
        if (!ids.length) return err(400, { candidate_ids: ['Wybierz co najmniej jednego kandydata.'] });
        if (String(body.text || '').trim().length < 10) return err(400, { text: ['Wpisz treść oferty.'] });
        const sent = [];
        const failed = [];
        const now = new Date().toISOString();
        ids.forEach((cid) => {
          let conv = db.conversations.find((cv) => cv.recruiter_id === a.user.id && cv.candidate_id === cid);
          if (!conv) {
            conv = { id: ++db.seq, recruiter_id: a.user.id, candidate_id: cid, job_id: body.job_id || null, created_at: now, last_message_at: now };
            db.conversations.push(conv);
          } else {
            conv.last_message_at = now;
          }
          const offer = {
            id: ++db.seq,
            recruiter_id: a.user.id,
            candidate_id: cid,
            job_id: body.job_id ? Number(body.job_id) : null,
            talent_search_id: body.talent_search_id ? Number(body.talent_search_id) : null,
            conversation_id: conv.id,
            title: String(body.title || 'Propozycja współpracy').trim(),
            terms: String(body.terms || '').trim(),
            text: String(body.text).trim(),
            status: 'sent',
            created_at: now
          };
          db.offers.push(offer);
          db.messages.push({
            id: ++db.seq,
            conversation_id: conv.id,
            sender_id: a.user.id,
            text: `[${offer.title}] ${offer.text}`,
            created_at: now,
            read_at: null
          });
          sent.push(offer);
        });
        save();
        return ok({ sent, failed }, 201);
      }
    }

    m = /^\/api\/recruiting\/offers\/(\d+)\/$/.exec(path);
    if (m && method === 'PATCH') {
      const a = needAuth(); if (a.fail) return a.fail;
      const offer = (db.offers || []).find((o) => o.id === Number(m[1]) && (o.candidate_id === a.user.id || o.recruiter_id === a.user.id));
      if (!offer) return err(404, { detail: 'Nie znaleziono oferty.' });
      if (!['viewed', 'accepted', 'declined'].includes(body.status)) return err(400, { status: ['Nieprawidłowy status.'] });
      if (body.status === 'viewed' && offer.status === 'sent') offer.status = 'viewed';
      else if (body.status === 'accepted' || body.status === 'declined') offer.status = body.status;
      save();
      const rec = db.users.find((u) => u.id === offer.recruiter_id);
      return ok({
        ...offer,
        company_name: (rec && rec.recruiter && rec.recruiter.company_name) || (rec && rec.name) || 'Firma',
        recruiter_name: (rec && rec.name) || 'Rekruter'
      });
    }

    // ----- chat: conversations, messages & read receipts (F19, F20, F21) -----
    if (path === '/api/chat/conversations/' && method === 'GET') {
      const a = needAuth(); if (a.fail) return a.fail;
      const u = a.user;
      db.conversations = db.conversations || [];
      db.messages = db.messages || [];
      const mine = db.conversations
        .filter((c) => c.recruiter_id === u.id || c.candidate_id === u.id)
        .sort((x, y) => Date.parse(y.last_message_at || y.created_at) - Date.parse(x.last_message_at || x.created_at));
      const results = mine.map((c) => {
        const msgs = db.messages.filter((m) => m.conversation_id === c.id).sort((x, y) => x.id - y.id);
        const last = msgs[msgs.length - 1] || null;
        const unread = msgs.filter((m) => m.sender_id !== u.id && !m.read_at).length;
        const rec = db.users.find((x) => x.id === c.recruiter_id);
        const cand = allCandidates().find((x) => x.id === c.candidate_id);
        const offer = (db.offers || []).find((o) => o.conversation_id === c.id);
        const isRecView = u.id === c.recruiter_id;
        const candRevealed = !!(offer && offer.status === 'accepted');
        const peerName = isRecView
          ? (cand ? (candRevealed ? cand.name : cand.anon_label) : `Kandydat #${c.candidate_id}`)
          : ((rec && rec.name) || 'Rekruter');
        const companyName = (rec && rec.recruiter && rec.recruiter.company_name) || (rec && rec.name) || '';
        return {
          id: c.id,
          recruiter_id: c.recruiter_id,
          candidate_id: c.candidate_id,
          peer_name: peerName,
          peer_is_anonymous: isRecView ? !candRevealed : false,
          peer_avatar_url: isRecView && candRevealed && cand ? (cand.avatar_url || null) : null,
          peer_avatar_variant: isRecView && cand ? (cand.avatar_variant || null) : null,
          company_name: companyName,
          offer_title: offer ? offer.title : '',
          last_message: last ? last.text : '',
          last_message_at: (last && last.created_at) || c.last_message_at || c.created_at,
          unread_count: unread
        };
      });
      return ok({ count: results.length, results });
    }

    m = /^\/api\/chat\/conversations\/(\d+)\/messages\/$/.exec(path);
    if (m) {
      const a = needAuth(); if (a.fail) return a.fail;
      const convId = Number(m[1]);
      const conv = (db.conversations || []).find((c) => c.id === convId && (c.recruiter_id === a.user.id || c.candidate_id === a.user.id));
      if (!conv) return err(403, { detail: 'Brak dostępu do tej rozmowy.' });
      if (method === 'GET') {
        const after = Number(query.get('after') || 0);
        const list = (db.messages || [])
          .filter((msg) => msg.conversation_id === convId && msg.id > after)
          .sort((x, y) => x.id - y.id);
        return ok({ count: list.length, results: list });
      }
      if (method === 'POST') {
        const txt = String(body.text || '').trim();
        if (!txt) return err(400, { text: ['Wiadomość nie może być pusta.'] });
        const now = new Date().toISOString();
        const msg = { id: ++db.seq, conversation_id: convId, sender_id: a.user.id, text: txt, created_at: now, read_at: null };
        db.messages = db.messages || [];
        db.messages.push(msg);
        conv.last_message_at = now;
        save();
        return ok(msg, 201);
      }
    }

    m = /^\/api\/chat\/conversations\/(\d+)\/read\/$/.exec(path);
    if (m && method === 'POST') {
      const a = needAuth(); if (a.fail) return a.fail;
      const convId = Number(m[1]);
      const conv = (db.conversations || []).find((c) => c.id === convId && (c.recruiter_id === a.user.id || c.candidate_id === a.user.id));
      if (!conv) return err(403, { detail: 'Brak dostępu do tej rozmowy.' });
      const now = new Date().toISOString();
      let marked = 0;
      (db.messages || []).forEach((msg) => {
        if (msg.conversation_id === convId && msg.sender_id !== a.user.id && !msg.read_at) {
          msg.read_at = now;
          marked += 1;
        }
      });
      if (marked > 0) save();
      return ok({ marked_read: marked });
    }

    if (/^\/api\/(recruiting|chat)\//.test(path)) return err(501, { detail: 'Etap 2 — endpoint nie jest jeszcze zamockowany.' });

    // ----- candidate side (existing screens) -----
    if (path === '/api/users/me/' && method === 'GET') {
      const a = needAuth(); if (a.fail) return a.fail;
      return ok(userPayload(a.user));
    }
    if (path === '/api/jobs/' && method === 'GET') {
      const a = needAuth(); if (a.fail) return a.fail;
      const list = candidateJobs(a.user.id); return ok({ count: list.length, next: null, previous: null, results: list });
    }
    if (path === '/api/jobs/search/' && method === 'GET') {
      const a = needAuth(); if (a.fail) return a.fail;
      const q = (query.get('q') || '').toLowerCase();
      const res = candidateJobs(a.user.id).filter((j) => !q || j.title.toLowerCase().includes(q) || j.tags.some((t) => t.toLowerCase().includes(q)));
      return ok({ status: 'completed', count: res.length, next: null, previous: null, source: 'mock', results: res });
    }
    if (path === '/api/jobs/search/status/') return ok({ status: 'completed' });
    if (path === '/api/users/saved-vacancies/') {
      const a = needAuth(); if (a.fail) return a.fail;
      if (method === 'GET') {
        const list = db.saved.filter((s) => s.user === a.user.id).map(({ id, job, title }) => ({ id, job, title }));
        return ok({ count: list.length, next: null, previous: null, results: list });
      }
      if (method === 'POST') {
        const s = { id: ++db.seq, user: a.user.id, job: body.job, title: body.title || '' };
        db.saved.push(s); save();
        return ok({ id: s.id, job: s.job, title: s.title }, 201);
      }
    }
    m = /^\/api\/users\/saved-vacancies\/(\d+)\/$/.exec(path);
    if (m && method === 'DELETE') { db.saved = db.saved.filter((s) => s.id !== Number(m[1])); save(); return ok(null, 204); }
    if (path === '/api/users/settings/' && method === 'PATCH') {
      const a = needAuth(); if (a.fail) return a.fail;
      if (body.theme) db.theme[a.user.id] = body.theme;
      if (a.user.profile && body.visible_to_employers !== undefined) a.user.profile.visible_to_employers = !!body.visible_to_employers;
      save();
      return ok({ theme: db.theme[a.user.id] || null, visible_to_employers: !!(a.user.profile && a.user.profile.visible_to_employers) });
    }
    if (path === '/api/users/onboarding/') {
      const a = needAuth(); if (a.fail) return a.fail;
      const p = a.user.profile || (a.user.profile = {});
      if (method === 'PATCH') { Object.assign(p, body); save(); }
      return ok({ ...p });
    }
    if (path === '/api/users/search-preference/' && method === 'PATCH') return ok({ ...body });
    if (path === '/api/users/invitations/' && method === 'GET') return ok([]);
    if (path === '/api/users/my-cv/') return ok({ cv_text: '' });
    if (path === '/api/users/change-password/' && method === 'POST') return ok({ message: 'Hasło zostało zmienione.' });
    if (path === '/api/employers/profile/') return err(404, { detail: 'Nie znaleziono.' });
    if (path === '/api/employers/jobs/') return ok({ count: 0, results: [] });

    return err(404, { detail: `Mock: brak handlera dla ${method} ${path}` });
  }

  function candidateJobs(uid) {
    const myApps = new Set((db.applications || []).filter((ap) => ap.candidate_id === uid).map((ap) => ap.job_id));
    const own = db.jobs.filter((j) => j.posted_by && j.status === 'active').map((j) => ({ ...jobPayload(j), match_percent: 78, applied: myApps.has(j.id) }));
    const scraped = (window.JOBS || []).slice(0, 40).map((j) => ({
      id: j.id, title: j.title, company: { name: j.company === 'Unknown' ? 'Firma z praca.pl' : j.company, logo_letter: j.logo },
      location: j.location, salary: j.salary, tags: j.tags || [], match_percent: j.match, description: j.description,
      original_url: j.url, source_name: 'praca.pl', published_at: hoursAgo((j.id % 48) + 1)
    }));
    return [...own, ...scraped];
  }

  // ---------- fetch interception ----------
  const realFetch = window.fetch.bind(window);
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  window.fetch = async function mockFetch(input, init) {
    const href = typeof input === 'string' ? input : input.url;
    const base = window.API_BASE;
    if (!href.startsWith(base)) return realFetch(input, init);
    const opts = init || {};
    const u = new URL(href.slice(base.length) || '/', 'http://mock.local');
    const method = (opts.method || 'GET').toUpperCase();
    let body = {};
    try { body = opts.body ? JSON.parse(opts.body) : {}; } catch (e) { body = {}; }
    await delay(150 + Math.random() * 250);
    let out;
    try {
      out = route(method, u.pathname, u.searchParams, body, opts.headers || {});
    } catch (e) {
      console.warn('[mock] handler error', e);
      out = err(500, { detail: 'Mock: błąd serwera.' });
    }
    const headers = { 'Content-Type': 'application/json', ...(out.headers || {}) };
    return new Response(out.status === 204 || out.body == null ? null : JSON.stringify(out.body), { status: out.status, headers });
  };

  // ---------- scenario switcher (plain DOM, theme tokens) ----------
  const SCENARIOS = [
    { id: 'company', label: 'Rekruter firmowy', email: 'anna.kowalska@nordwave.pl' },
    { id: 'independent', label: 'Rekruter niezależny', email: 'piotr.zielinski@gmail.com' },
    { id: 'candidate', label: 'Kandydat', email: 'kasia.wojcik@gmail.com' },
    { id: 'empty', label: 'Firma bez ofert (0)', email: 'marek.lis@pustkowo.pl' }
  ];

  function loginAs(email) {
    const u = db.users.find((x) => x.email === email);
    if (!u) return;
    window.NSApi.setTokens(issueTokens(u));
    localStorage.setItem('nextstep_user', JSON.stringify(userPayload(u)));
    window.location.hash = '';
    window.location.reload();
  }

  function mountPanel() {
    const style = document.createElement('style');
    style.textContent = `
      .mock-panel{position:fixed;right:12px;bottom:12px;z-index:9999;font:13px var(--font-body);color:var(--ink)}
      .mock-panel>summary{list-style:none;cursor:pointer;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:999px;background:var(--segOn);color:var(--onSegOn);font-weight:600;font-size:12px;float:right}
      .mock-panel>summary::-webkit-details-marker{display:none}
      .mock-panel[open]>summary{margin-top:8px}
      .mock-box{clear:both;width:260px;padding:14px;border-radius:16px;background:var(--panel);box-shadow:var(--shadow-pop);display:flex;flex-direction:column;gap:6px}
      .mock-box b{font-size:12px;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em}
      .mock-box button{height:32px;border-radius:999px;border:1px solid var(--ghostLine);background:transparent;color:var(--ink);font:inherit;text-align:left;padding:0 12px}
      .mock-box button:hover{background:var(--surface2)}
      .mock-box p{margin:2px 0 0;font-size:12px;color:var(--muted);line-height:1.4}`;
    document.head.appendChild(style);
    const d = document.createElement('details');
    d.className = 'mock-panel';
    d.setAttribute('data-mock-panel', '');
    d.innerHTML = `<summary aria-label="Tryb demo — scenariusze">DEMO</summary><div class="mock-box" role="group" aria-label="Scenariusze demo">
      <b>Zaloguj jako</b>
      ${SCENARIOS.map((s) => `<button type="button" data-scenario="${s.id}">${s.label}</button>`).join('')}
      <b>Narzędzia</b>
      <button type="button" data-act="logout">Wyloguj (nowa rejestracja)</button>
      <button type="button" data-act="expire">Wygaś token (test odświeżania)</button>
      <button type="button" data-act="reset">Resetuj dane demo</button>
      <p>Hasło demo: nextstep123. Kod e-mail: 123456 (000000 — kod wygasł). Nazwa firmy z „pustk” — 0 ofert, z „błąd” — błąd wyszukiwania.</p>
    </div>`;
    d.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.scenario) loginAs(SCENARIOS.find((s) => s.id === btn.dataset.scenario).email);
      if (btn.dataset.act === 'logout') { window.NSApi.clearTokens(); window.location.hash = '#/login'; window.location.reload(); }
      if (btn.dataset.act === 'expire') {
        const t = localStorage.getItem('access_token') || '';
        const mm = /^mock\.(\d+)\./.exec(t);
        if (mm) localStorage.setItem('access_token', `mock.${mm[1]}.0`);
        btn.textContent = 'Token wygasł — następne zapytanie go odświeży';
      }
      if (btn.dataset.act === 'reset') { sessionStorage.removeItem(STORE_KEY); window.NSApi.clearTokens(); window.location.hash = '#/login'; window.location.reload(); }
    });
    document.body.appendChild(d);
  }

  window.NSMock = { db: () => db, CODE, loginAs, PUBLIC_DOMAINS };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountPanel);
  else mountPanel();
})();
