# NextStep — Design System & Screens

AI job search for IT specialists in Poland. Interface language: **Polish**.

Files in this package:

| File | What it is |
|---|---|
| `NextStep Landing v3.dc.html` | Marketing landing page (bold "Steps" style) |
| `NextStep App v4.dc.html` | Clickable app prototype (calm product UI, light + dark) |
| `design/*.dc.html` | **App v5** screens (Dec 2026): light `X.dc.html` + dark `X-ciemny.dc.html`. Supersedes v4 where they differ — see §11 |
| `frontend/assets/logo.svg` | Logo |
| `support.js` | Runtime needed to open the `.dc.html` files in a browser |

Open the `.dc.html` files directly in a browser. Keep `support.js` and `frontend/assets/` next to them.

---

## 1. Brand

- **Idea:** "Zrób swój next step." Career progress shown as a **staircase** of 4 steps that rise left to right.
- **Brand motif:** the staircase appears in the landing hero, the "Dla kogo" section, the final CTA, the login panel, and the profile progress.
- **Tone of copy:** short, direct, second person ("Twój profil", "Zapisz"). No hype words.

## 2. Color

### Brand (landing, login, accents)
| Token | Hex | Use |
|---|---|---|
| Mint | `#96FF99` | Brand color, hero background, primary CTA on landing, "Rekomendacje" button |
| Mint soft | `#D6FFD8` | Step 1 tile, soft fills |
| Green | `#2DBE49` | Step 3 tile, live dots, progress bars, "NOWA" badge |
| Ink | `#0B1F12` | Text and borders on mint, dark sections, step 4 tile |
| Off-white | `#F7FAF5` | Landing section background |

### Product UI — light theme (v5)
| Token | Hex | Use |
|---|---|---|
| `--bg` | `#F1F1F0` | Page base, neutral grey, visible between the "islands" |
| `--panel` | `#FFFFFF` | Sidebar and main content panels |
| `--surface` | `#F7F7F6` | Cards, list panels (filled, no border) |
| `--surface2` | `#EDEDEB` | Nested fills, inputs, chips, secondary buttons, hover |
| `--ink` | `#111412` | Text |
| `--muted` | `#5C625E` | Secondary text |
| `--hair` | `rgba(17,20,18,.07)` | Dividers inside cards |
| `--accent` | `#157A2E` | Green **text** (match %, links) |
| `--accentFill` / `--onAccent` | `#96FF99` / `#0B1F12` | Mint **fills**: primary button, selected chip, badge, progress |
| `--mintSoft` / `--mintTint` / `--mintLine` | `#E3FAE4` / `#F1FBF2` / `rgba(21,122,46,.3)` | Selected status, top card tint and border |
| `--segOn` / `--onSegOn` | `#111412` / `#FFFFFF` | Active segmented item |

### Product UI — dark theme (v5, "Spotify / Raycast")
| Token | Hex |
|---|---|
| `--bg` | `#000000` |
| `--panel` | `#121413` |
| `--surface` | `#1A1D1B` |
| `--surface2` | `#262A28` |
| `--ink` / `--muted` | `#FFFFFF` / `#A7AFA9` |
| `--hair` | `rgba(255,255,255,.06)` |
| `--accent` = `--accentFill` | `#96FF99` (text on dark and fills) |
| `--mintSoft` / `--mintTint` / `--mintLine` | `rgba(150,255,153,.12)` / `.07` / `.35` |
| `--segOn` / `--onSegOn` | `#FFFFFF` / `#0B0D0C` |

The two themes differ **only in palette**: shapes, spacing and components are identical. Dark is black with graphite panels and a vivid mint accent; status dots use lighter tints on dark (`#7AA2F7`, `#F0B954`, `#F07A75`).

### Application status colors
| Status | Color |
|---|---|
| Zapisana | `#9AA59E` |
| Wysłana | `#5B8DEF` |
| Rozmowa | `#E3A93B` |
| Oferta | `#2DBE49` |
| Odrzucona | `#D9534F` |

Statuses are always shown as **dot + text label**, never by color alone.

## 3. Typography

| Role | Font | Notes |
|---|---|---|
| Display / headings | **Bricolage Grotesque** 700 (landing up to 800) | Tight letter-spacing (−0.025 to −0.055em) |
| Body / UI | **Geist** 400–700 | 14px base in app, 16px on landing |
| Labels / meta | **Geist Mono** 400–500 | Small labels on landing (`[ 01 — JAK TO DZIAŁA ]`), keyboard hints |

Scale in the app: page title 30px · section title 16–20px · body 14px · meta 12–13px.
Landing: hero `clamp(64px, 9.4vw, 136px)`, section titles `clamp(40px, 5vw, 68px)`.

## 4. Shape & elevation

- **Landing:** 2px ink borders, square-ish tiles, radius 12–16px, hard offset shadow `10px 10px 0 #0B1F12` on featured cards, 64px grid lines on mint backgrounds.
- **App (v5):** "islands" layout — sidebar and content sit on rounded panels (radius 16, 8px gap) over `--bg`. Cards are **filled** (`--surface`), radius 16, no borders, no shadows, no highlights. Buttons, chips, filters and segmented controls are **pills** (radius 999). Hover = `--surface2`. Menus/popovers: `0 12px 32px rgba(0,0,0,.14)`.

## 5. Components (app)

- **Match pill:** 50px wide, % in bold. ≥80% → mint-soft bg + accent ink; below → surface2 + muted.
- **Job row:** match pill · title + badges (NOWA / WYSOKIE ZAROBKI / MAŁO APLIKACJI) · company · city · format · salary · skill line ("✓ React, TypeScript · brak: Figma") · posted · Zapisz / status · × hide. Compact view hides the skill line.
- **Chips (filters):** pill, 1px border; selected = mint-soft + accent-ink border. Show result count inside the chip.
- **Segmented control:** 3px padded track, active item = surface + small shadow.
- **Tabs:** text + count, active = 2px ink underline.
- **Toast:** inverted, bottom center, with optional **Cofnij** (undo) action for every destructive or status change.
- **Toggle:** 40×22, green when on.

### Loading screen
`Loader({ text, fullscreen })` in `frontend/components.jsx` is the loading state for whole screens and sections; button labels keep plain text. The landing hero shows the same snake (142px) standing on the first step: revealed once from bottom to top, tongue flicks every 4s.
- Centered column: snake mark `assets/logo-mark.svg` (92px high; white in dark theme via `filter`), 20px gap, three 8px dots 6px apart, 22px gap, muted 14px line (e.g. "Szukamy ofert dla Ciebie…").
- Motion: the active dot (mint `--accentFill` in dark, `--indic` in light) travels across the three (others `--toggleOff`) in a 1.2s loop; the snake never moves as a whole: a faint silhouette is visible at once, the full colour fills it from bottom to top, the forked red tongue (#F2545B) flicks twice, the fill fades (2.8s loop). Animate only `transform` and `opacity` on HTML elements, so it keeps running while Babel blocks the main thread. With reduced motion: full static snake without tongue, first dot active.
- `fullscreen` fills the viewport on `--panel`. `frontend/app.html` holds a static copy inside `#root` shown while React and Babel load; the saved theme is applied in `<head>` before first paint. Keep both markups in sync.

## 6. Information architecture (app v4)

Sidebar: **Home · Oferty · Aplikacje · Profil · Ustawienia** + mint **▶ Rekomendacje** button + profile completeness + user/theme.
After login the user lands on **Oferty**.

### Home
Greeting and date; 4 clickable stats (Nowe dopasowania, Wysłane, Rozmowy, Oferty); **Do zrobienia** (auto-generated next actions); top 3 new offers; profile card (role, level, format, salary, skills, completeness); saved searches.

### Oferty (main screen)
1. Live status line + **"Dziś N nowych ofert · M z dopasowaniem 80%+"**.
2. Buttons **Przeglądaj nowe (N)** and **▶ Rekomendacje**.
3. Search with suggestions (roles, skills, cities, saved and popular queries) + mode switch **Dopasowanie AI / Słowa kluczowe** with a one-line explanation of the difference.
4. Collections tabs with counts: Dla Ciebie · Nowe · Remote · Wysokie zarobki · Bez doświadczenia.
5. Filter chips with counts (format, min. match), view toggle (Szczegóły / Kompakt), sort (Dopasowanie / Najnowsze).
6. Active filters as removable chips + **Zapisz jako alert**.
7. Sticky banner **"↑ N nowe oferty — pokaż"** when new jobs arrive.
8. Grouped feed: "Nowe — ostatnie 3 godziny" first; with sort Najnowsze: Dziś / Wczoraj / Ten tydzień / Wcześniej. Infinite scroll, viewed jobs dimmed, × hides with undo, end-of-list state with alert CTA.

### Rekomendacje (full-screen feed)
TikTok-style vertical feed, one job per screen, scroll-snap, practically infinite (loads more as you scroll). Learns from saved/applied jobs.
Card: reason chip, big match %, title, company/city/format/posted, salary, skills you have / missing, why text, badges.
Actions rail: **Zapisz · Nie dla mnie · Szczegóły · Aplikuj**. Keys: ↑/↓, S, H, Enter, Esc.
Tab **Nowe (N)** = finite triage of new jobs ending with "Wszystkie nowe przejrzane".

### Oferta (job page)
Back link to source list, "N z M" counter and **‹ / Następna ›** to step through the same list. Main: header with chips, "Dlaczego X% dopasowania" with skill coverage bar and per-skill rows, description, similar offers. Sticky side card: match %, **Aplikuj na praca.pl** (mint primary), status picker.

### Aplikacje
One pipeline: tabs Wszystkie · Zapisane · Wysłane · Rozmowa · Oferta · Odrzucone (with counts). Table: Oferta · Dopas. · Status (inline dropdown) · Zmiana.

### Profil
Completeness checklist (single source of truth), inline editing: Stanowisko, Poziom (segmented), Umiejętności (remove ×, suggestions "Często w Twoich ofertach"), Format pracy, Wynagrodzenie (slider). Changes save instantly and recompute match.

### Ustawienia
Saved searches with per-search notification toggle, notification threshold, theme, e-mail digest, account, logout.

### Logowanie / Onboarding
Split screen: mint brand panel with staircase + form (Google / e-mail). Onboarding: 3 steps (stanowisko+poziom → umiejętności, min. 3 → format+wynagrodzenie), progress bar, Skip.

## 7. Landing (v4 — Claude.com conversion logic × NextStep Swiss-Bauhaus)

Standalone multi-page landing in `frontend/index.html` + `frontend/landing.css` + `frontend/landing.js` (native HTML/CSS/JS, no dc runtime). Keeps the brand palette (`#96FF99`, `#D6FFD8`, `#2DBE49`, `#0B1F12`, `#F7FAF5`) with optional dark graphite toggle and recurring animated 2D Swiss-Bauhaus geometric figures with mouse parallax across every page and section.

1. **Sticky Header + Mega-Menus:** `Produkt`, `Dla rekruterów` multi-column dropdowns + direct links (`Dopasowanie AI`, `Plany`, `Prywatność`) + `Zaloguj się`, `Dla rekruterów`, `Zacznij za darmo →`, theme toggle, mobile drawer.
2. **Strona główna (`#/`):**
   - **Split 2-Column Hero:** Left = headline + bordered zero-scroll Auth Card (role switch `Szukam pracy / Jestem rekruterem`, Google, e-mail). Right = interactive Editorial Stage (`4 kroki` animated staircase + animated snake with flicking tongue, `Wynik AI`, `Rekruter`).
   - **Facts strip** (ink): `3 kroki` · `0–100%` · `4 poziomy` · `1 klik`.
   - **Interactive AI Match Simulator:** clickable skill pills dynamically recalculating the 0–100% SVG ring and Polish explanation on a 3D-tilt hard-shadow card.
   - **Dla kogo:** Junior → Mid-level → Senior → Lead / Expert staircase.
   - **Poznaj plany:** segmented switcher (`Kandydaci` / `Rekruterzy i Firmy`) with geometric Bauhaus tier icons.
   - **FAQ:** centered narrow single-column hairline accordion (mutually exclusive single-open).
   - **Final CTA** (mint) with Bauhaus figures and 4-step labeled staircase.
3. **Sub-pages (hash-routed):**
   - `#/dopasowanie-ai` — Live Formula Playground (level, format, salary slider, skills → live breakdown bars) + Before/After comparison.
   - `#/rekruterzy` — Interactive AI Talent Search presets + Anonymity Shield Toggle (`Przed akceptacją` vs `Po zgodzie`).
   - `#/plany` — Full candidate and recruiter plans matrix.
   - `#/prywatnosc` — Interactive `Widoczny dla pracodawców` simulator + live sources (`praca.pl`, `NextStep Direct`).
4. **Mega-Footer + Floating "Nowość" card:** asymmetric 4-column directory with embedded interactive "Zapytaj NextStep AI" prompt launcher and dismissible bottom-right news card.

## 8. Interaction rules

- Every status change / hide → toast with **Cofnij**.
- Never show an empty filter result: counts are visible before clicking.
- Match % always comes with a reason ("Pokrywa się: …, Brakuje: …").
- Primary action per screen is unique (mint or inverted button).
- Minimum text contrast 4.5:1 in both themes.
- Chat (`pages-chat.jsx`): the chat box has a fixed height (window minus the page header); only the conversation list and the message pane scroll, the conversation header and the composer always stay visible. A conversation opens at its latest message. A new message scrolls the pane only if the reader is already near the end (or sent it); otherwise the view stays and a pill **Nowe wiadomości ↓** appears at the bottom of the pane. Scrolled up more than one screen → pill **Na dół ↓**.

## 9. Mapping to the repo

The app lives in `frontend/app.html`; the landing is the site root `frontend/index.html`.


| Screen | Repo source |
|---|---|
| Landing | `frontend/index.html`, `frontend/landing.css`, `frontend/landing.js` |
| Logowanie, Onboarding | `frontend/pages-auth.jsx` |
| Home, Oferty, Aplikacje (Saved), Profil, Ustawienia | `frontend/pages-app.jsx`, `frontend/app.jsx` |
| Job page (`JobPage`, a page with prev/next, not a modal), Sidebar, EmployerSidebar, JobRow, Toast | `frontend/components.jsx` |
| Zaproszenia (candidate), Ustawienia | `frontend/pages-app.jsx` |
| Employer screens | `frontend/pages-employer.jsx` |
| API base URL | `frontend/config.js` (`window.API_BASE`) |
| Tokens | `frontend/styles.css` `:root` (light) / `[data-theme="dark"]`, section 2 (v5, done) |


## 10. Employer screens

Employer mode is chosen at registration (segmented control **Szukam pracy / Jestem pracodawcą**, `account_type`). Employers skip the candidate onboarding and get their own sidebar: **Oferty firmy · Profil firmy · Ustawienia** (company name + verification status as dot + text at the bottom).

### Profil firmy
- No profile yet: single form (nazwa firmy) -> `POST /api/employers/profile/`.
- Status is always dot + text: Oczekuje na weryfikację (amber), Zweryfikowane (green), Odrzucone (red).
- `pending`: banner "Konto czeka na weryfikację. Zwykle potwierdzamy ręcznie w ciągu 1 dnia roboczego."; offers and candidates are locked. `rejected`: red-dot banner.

### Oferty firmy
Panel of the company's jobs. Row: title, linked badge, meta line, required skills. Actions: **Powiąż / Odepnij** (toast with **Cofnij**) and, for linked jobs, mint **Kandydaci dla Ciebie**.

### Kandydaci dla Ciebie
- Anonymous cards only: match pill (%, mint-soft at 80%+), level badge, skill line "✓ React, TypeScript · brak: GraphQL", one-line `ai_summary`, invitation status (dot + text). `certificate_grade` is shown only when not null (SkillProof is not live yet).
- Actions: **Zaproś na rozmowę** (small modal with an optional message, disabled while an invitation is pending/accepted), **Zaproś do testu** (disabled, title "Wkrótce — testy SkillProof"), **Zobacz pełny profil** (only after the candidate accepted).
- States: `computing` -> "Szukamy kandydatów…", auto-retry every 3 s, at most 10 times, then **Odśwież**; empty -> "Brak kandydatów spełniających kryteria — poziom ±1, format pracy, widełki +20%"; **Załaduj więcej** pages by 50.
- Full profile modal: imię, e-mail, stanowisko, poziom, formaty, oczekiwania, umiejętności, CV. A 403 shows "Kandydat wycofał zgodę lub ukrył profil."

### Privacy and AI rules
- A fixed line under every candidate list and in the full profile: "AI tylko rekomenduje — decyzję podejmuje człowiek." (text comes from the API `ai_disclaimer`).
- Never show name, e-mail, CV, user id or salary on a card. Identity appears only in the full profile after explicit acceptance and while the candidate stays visible.
- No emoji; icons are inline SVG. The match is explained by the formula (skill line), AI only adjusts the order.

### Candidate side
- **Ustawienia:** toggle **Widoczny dla pracodawców** (40x22) with the privacy explanation and the AI sentence.
- **Zaproszenia** (sidebar item with a green count badge for pending): list with company, job, kind (Rozmowa / Test), message, status; **Przyjmij** opens a confirmation modal listing exactly what the employer will see; **Odrzuć** answers at once. Responses are final on the backend, so these toasts have no **Cofnij**.
- Job rows and the job modal show the badge **Pracodawca na SkillProof** when `employer_on_skillproof` is true (mint-soft badge, accent-ink border).

## 11. App v5 (December 2026) — decisions

Screens: `design/` (light + `-ciemny` dark). Open them next to `frontend/support.js` (copied into `design/`).

- **Oferty = "Dla Ciebie first" (variant C):** header with today's counts → "Najlepsze dla Ciebie dziś" (3 big cards: match %, title, company/city/format, salary, "Masz / Brakuje", Zapisz + Zobacz ofertę) → "Wszystkie oferty": search with AI/Słowa kluczowe inside the field + Filtry button with count, collection pills with counts, sort, then the list.
- **Job row (Option 2):** big match % in display font + small coverage bar; title + NOWA; meta `company · city · format · posted`; skill line `✓ React, TypeScript · brak: GraphQL`; right column: salary, × hide, Zapisz pill.
- **One bright action per screen** (mint pill). Repeated card CTAs use the secondary fill button.
- **Colour roles (one green per job):** mint `#96FF99` fill = only the one primary button per screen; selected filters/chips/segments = ink pill (`--segOn`, white text; inverted in dark); indicators (progress, toggles, check marks) = `--indic` `#2DBE49` (dark `#5BD66A`); green text = `--accent` `#157A2E` (dark `#96FF99`). "Rekomendacje" in the sidebar is an outlined pill with a green play icon. Read-only skill lists use neutral `--surface2` pills.
- **Alignment:** content column is left-aligned in the panel (max 1200px, 40px padding). Job rows centre everything vertically; the right side is one line: salary · × · Zapisz.
- **Home:** "Twój następny krok" (concrete actions with a button each) replaces the generic to-do list.
- **Oferta page:** per-skill rows with "Mam to — dodaj do profilu" for missing skills; sticky side card with match, Aplikuj, Zapisz, status list.
- **Aplikacje:** table (Oferta · Dopas. · Status · Następny krok · Zmiana) + banner when an offer arrives.
- **Zaproszenia:** each card says what the company sees after acceptance; side card with the visibility toggle and the AI sentence.
- No emoji anywhere (replace `🔔` / `▶` glyphs in the current code with inline SVG).
- **Light background = neutral grey** (no green tint), so the mint accent never fights the base. Mint lives only in accents.

## 12. Ekran „Kandydaci” (panel rekrutera — lustro ekranu „Oferty”)

Główny ekran rekrutera (`#/candidates`, górny punkt w `EmployerSidebar`, otwierany od razu po zalogowaniu — analogicznie do `Oferty` u kandydata). Łączy katalog kandydatów, wyszukiwanie AI po opisie (F10) oraz filtrowanie pod konkretną ofertę firmy lub własną (F13):

1. **Żywy nagłówek statusu:** pulsująca zielona kropka (`live-dot`), podsumowanie „Dostępnych N kandydatów · M z dopasowaniem 80%+ · K aplikowało bezpośrednio” oraz szybki przełącznik kontekstu (Wszyscy kandydaci / wybrana oferta rekrutera).
2. **Inteligentna wyszukiwarka + tryb:** pole wyszukiwania z podpowiedziami popularnych ról/technologii, przyciskiem czyszczenia i segmented control **Dopasowanie AI / Filtry klasyczne** z 1-liniowym objaśnieniem. W trybie AI rozpoznane kryteria (rola, poziom, lokalizacja, format, umiejętności) pokazują się jako edytowalne chipy pod polem.
3. **Zakładki-kolekcje z licznikami:** `Wszyscy` · `Najlepsze 80%+` · `Aplikowali` · `Otwarci na oferty` · `Remote` · `Shortlista` (aktywna zakładka z dolną linią `--ink`).
4. **Pasek filtrów z licznikami wewnątrz chipa:** poziom (`Junior / Mid / Senior / Lead`), format (`Zdalnie / Hybrydowo / Biuro`), min. `%` (`60%+ / 75%+ / 85%+`), przełącznik widoku **Szczegóły / Kompakt** (ukrywa linię umiejętności i podsumowanie AI), sortowanie (`Dopasowanie / Najnowsze / Poziom`) oraz rząd aktywnych filtrów z `Wyczyść filtry`.
5. **Wiersz kandydata (lustro `JobRow`):** animowany niestandardowy checkbox, `CandidateAvatar` (48px okrągły awatar — zdjęcie `avatar_url` lub wektorowy portret dla ujawnionych profili oraz stylizowana sylwetka z tarczą prywatności dla profili anonimowych), `MatchCol` (% + pasek pokrycia), nazwa lub etykieta anonimowa + odznaki (`APLIKOWAŁ` / `OTWARTY NA OFERTY`, `CERTYFIKAT`, `NOWY`), meta-linia, umiejętności (`✓ ... · brak: ...`) i 1-liniowe `why` (w widoku `Szczegóły`), akcje **Shortlista** (gwiazdka), **Oferta**, **Profil** oraz `×` **Ukryj** z Toastem **Cofnij**.
6. **Pływający pasek zaznaczenia masowego (`bulk-bar`):** wysuwa się sprężyście od dołu po zaznaczeniu 1+ kandydatów (stos awatarów `.avatar-stack`, `Wybrano N`, `Zaznacz wszystkich`, `Wyczyść`, główny przycisk miętowy `Utwórz ofertę (N)`).
7. **Rozszerzony panel profilu (slide-over drawer — lustro `JobPage`):** nawigacja `N z M` · `‹ Poprzedni / Następny ›` oraz skróty `← / → / Esc`, sekcja „Dlaczego X% dopasowania” z paskiem pokrycia i listą wymagań, kontakt/CV z poszanowaniem anonimowości oraz przyklejona prawa kolumna akcji (`Wyślij ofertę AI`, `Otwórz czat`, `Shortlista`, status oferty, informacja o prywatności i `ai_disclaimer`).
