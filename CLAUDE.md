# NextStep

AI job search for IT specialists in Poland. Django REST API (`backend/`) + static React frontend without a build step (`frontend/`, React UMD + Babel standalone).

## Design
- `DESIGN.md` is the single source of truth for the design: colors, fonts, components, screens, interaction rules. Read it before any UI change and keep it updated when the design changes.
- Interface language: Polish.
- Reference screens (app v5, unified style): `design/*.dc.html` — light `X.dc.html`, dark `X-ciemny.dc.html`. Themes differ only in palette (tokens in DESIGN.md §2, decisions in §11). `frontend/` has been migrated to v5 (tokens in `styles.css`, both themes via `data-theme`); employer screens have no design and reuse the v5 tokens/components.

## Frontend
- `frontend/index.html`: landing page (dc runtime `support.js`).
- `frontend/app.html`: the app (`components.jsx`, `pages-auth.jsx`, `pages-app.jsx`, `app.jsx`, `styles.css`).
- API: `http://localhost:8000/api/...`.

## Rules
- Branches: `feat/...`, `fix/...`.
- Never commit `.env` or secrets.

## Dev stand (demo data)
Backend (no Postgres, Celery or Redis needed; signals fail safely without a broker):
```
cd backend/src; $env:DB_ENGINE='sqlite'; python manage.py migrate; python manage.py seed_demo; python manage.py runserver 8000
```
Frontend: `cd frontend; python -m http.server 5500` (CORS allows localhost:5500), then open http://localhost:5500/app.html.
`seed_demo` is idempotent and refuses to run when `DEBUG=False`. Logins: `admin@nextstep.local` (Django admin), `employer@nextstep.local` (verified, Acme Software), `pending@nextstep.local` (unverified), `recruiter@nextstep.local` (company recruiter, Acme Software), `indie-recruiter@nextstep.local` (independent recruiter; the company recruiter is admin-approved and also owns one platform job with an application from `candidate@`), `candidate@nextstep.local` (visible candidate with a pending invitation), `cand01..cand11@nextstep.local`. The shared demo password is the `DEMO_PASSWORD` constant in `backend/src/employers/management/commands/seed_demo.py`. Demo users are found by e-mail; if a username is already taken by a real account (e.g. your own superuser `admin`), the demo user gets a numeric suffix and the existing account is left untouched.

Dev stand pitfalls:
- Set `$env:DB_ENGINE='sqlite'` in the same PowerShell window that runs `runserver` / `seed_demo`; without it Django uses Postgres from `backend/src/.env` (where demo logins then fail). On Postgres run `migrate`, then `seed_demo` after switching to a branch with new migrations.
- To test without spending the LLM quota (`.env` uses gemini), point the LLM at nothing: `$env:LLM_PROVIDER='ollama'; $env:OLLAMA_BASE_URL='http://127.0.0.1:9'`. Every AI feature then takes its fallback path.
- After pulling, install `backend/requirements.txt` into `backend/.venv` again: without `daphne`/`channels` the app does not start; check that `runserver` prints "Starting ASGI/Daphne ... development server" (it then serves the chat WebSocket).
- Checking the chat with two users needs two separate `localStorage`s: a normal and an incognito window, or `http://localhost:5500` and `http://127.0.0.1:5500` (both allowed by CORS and the WS origin check).
- `backend/src/base/__pycache__/urls.cpython-311.pyc` is tracked in git and every run rewrites it: discard that change (`git checkout -- <file>`), never commit it.
- On Windows the Postgres service can crash when the PC goes to sleep (log: "nie można otworzyć segmentu pamięci współdzielonej"); `runserver` then hangs at start. Fix: `Start-Service postgresql-x64-18` (admin PowerShell).

## Frontend notes
- API base URL lives only in `frontend/config.js` (`window.API_BASE`); never hardcode hosts in components.
- Employer screens: `frontend/pages-employer.jsx`; candidate invitations and the visibility toggle: `frontend/pages-app.jsx`. UI rules: DESIGN.md section 10.
- Session restore (page reload) calls `GET /api/users/me/`, not a cached `localStorage` snapshot — theme, search_preference and saved_vacancies must always come from there, otherwise a reload silently reverts them to whatever was true at the last login. `handleUserPatch` keeps the `nextstep_user` localStorage copy in sync as a convenience for other reads, but it is never the source of truth on reload.
- Chat transport (`frontend/pages-chat.jsx`, helper `liveSocket`): `window.CHAT_WS_URL` is derived from `API_BASE` in `config.js` (empty = polling only; mock mode never opens sockets). Two sockets: the open conversation (`/chat/<id>/`) and the user stream (`/chat/`, list previews and unread badges). Each opens only after a REST call on the page succeeded, because the handshake can't refresh an expired JWT; while a socket is down its part polls every 4 s, and it reconnects every 15 s. Scrolling: only the conversation list and the message pane scroll, the composer is always visible; new messages are followed only when the reader is near the end (else the pill `Nowe wiadomości ↓`), `Na dół ↓` when scrolled up (DESIGN.md §8).

## Backend (users)
- `GET /api/users/me/`: fresh user snapshot (same shape `/login/` returns): profile fields, theme, search_preference, saved_vacancies. Built by `users.serializers.build_user_payload(user)`, shared with `CustomTokenObtainPairSerializer` so login and reload never drift apart.

## Backend (recruiter cabinet, `recruiting` app)
- Plan: `recruiter-cabinet-plan.md`. API contract = `frontend/mocks.js` (shapes, error `code`s, `retry_after`); the backend follows it.
- `User.account_type` has a third value `recruiter` (the legacy `employer` role and the `employers` app stay). `/api/users/register/` refuses `recruiter`; recruiters register via `POST /api/recruiting/register/` {email, password, name, company_name?}.
- `recruiting.RecruiterProfile` (kind company|independent, company_name, email_domain, email_verified, company_scrape_status). Kind is decided by the domain: `recruiting/services/email_domains.py` (keep in step with `PUBLIC_EMAIL_DOMAINS` in `frontend/api.js`). Company recruiters must confirm a 6-digit code: `verify-email/`, `resend-code/`.
- E-mail codes (recruiter verification + `/api/users/password-reset/` and `/confirm/`): `users.EmailCode` + `users/services/email_codes.py` — HMAC only, 15 min, 5 attempts, resend cooldown 60 s; error bodies in `users/code_responses.py`. Mail goes through Celery `users.tasks.send_code_email` after commit and is sent inline when the broker is down, so on the dev stand the code is printed by `runserver` (console `EMAIL_BACKEND`, SMTP via env in prod).
- Registration, reset and code endpoints use the DRF scoped throttle `email_codes` (`EMAIL_CODES_THROTTLE`, default 30/hour).
- User payload (`build_user_payload`, also used by register and Google login now) has `name`, `open_to_offers` and `recruiter` (null for non-recruiters). `UserProfile.open_to_offers` is toggled via `PATCH /api/users/settings/`.
- Login by e-mail is case-insensitive (`users/backends.py`: exact match first, then `iexact` only if it is unambiguous).
- Choosing the role at sign-up (`frontend/pages-auth.jsx`) goes by the e-mail domain: public domain -> "Szukam pracy" (candidate) or "Rekrutuję niezależnie" (independent recruiter); company domain -> company recruiter, or candidate via the "Szukam pracy" link. The backend decides company vs independent by the domain itself. A role cannot be changed after sign-up (one e-mail = one role).
- Permissions: `users/permissions.py` — `IsCandidate`, `IsRecruiter`, `IsCompanyRecruiter` (company + verified e-mail).
- Own jobs (`/api/recruiting/my-jobs/`, any role): `Job.posted_by`, source `ScrapingSource "NextStep"`, `original_url=https://nextstep.local/jobs/<uuid>` (not shown to the frontend), `status` active|closed maps to `Job.is_active`. Helpers and the cabinet job shape (`job_payload`) in `recruiting/services/jobs.py`; `owned_jobs(user)` is the single ownership rule: posted by the user, or a confirmed claim while `company_approved` is on.
- "Apply directly": `recruiting.Application` (new|viewed|offer_sent|rejected, unique job+candidate), `POST /api/recruiting/applications/` (candidates only; 400 not direct, 409 repeat). `JobSerializer` has `can_apply_direct`, `applied`, `posted_by`, `published_at`.
- Candidates: `GET /api/recruiting/jobs/<id>/candidates/?mode=classic|ai&source=all|applied|open` (owner only, else 404) and the catalog `GET /api/recruiting/candidates/?job_id=&source=&mode=` (no job: each candidate scored against the recruiter's best own job). Logic in `recruiting/services/candidates.py`: pool = applicants of the recruiter's jobs + `open_to_offers` candidates; score = `fallback_tag_match`; `ai` re-scores the top 20 via `apply_ai` (profile sent: skills, level, formats, salary only; any failure keeps the formula score; breaker and budget below). Name, e-mail, CV and salary only for revealed candidates (see the identity rule below); otherwise `Kandydat #<id>`. Catalog `q` in AI mode is parsed like talent search (see below).
- Company jobs: `recruiting.JobClaim` (pending|confirmed|rejected, `is_new` = found by a manual refresh). Search lifecycle in `recruiting/services/company_search.py` (idle -> pending -> in_progress -> completed|failed; a run older than 30 min reports `failed`), started after e-mail verification and by `POST company-jobs/refresh/` (cooldown `RECRUITER_REFRESH_COOLDOWN`, default 300 s). Celery task `recruiting.tasks.scrape_company_jobs` runs both scrapers with the company name, then `recruiting/services/company.py` matches stored jobs by normalized company name (legal suffixes, quotes, case). Without a broker only stored jobs are matched, inline. Endpoints: `company-jobs/status/`, `company-jobs/refresh/`, `claims/?status=`, `PATCH claims/<id>/`.
- Company approval (privacy): the company name is self-declared, so a confirmed claim counts (owned job, applicants, direct apply) only while `RecruiterProfile.company_approved` is on. Admin actions "Approve company" / "Revoke company approval" in `RecruiterProfile` admin; revoking takes access away at once. `company_approved` is in the user payload and the status endpoint.
- Talent search: `POST /api/recruiting/talent-search/` {query, parsed?} stores a `recruiting.TalentSearch` and returns {id, query, parsed, ai_disclaimer, count, results}; the catalog with `mode=ai&q=` uses the same parsing without storing. `recruiting/services/query_parser.py`: the LLM reads only the recruiter's text, its JSON is sanitized (levels, formats, ≤20 normalized skills); any failure or empty skills fall back to keyword parsing (`extract_tags`, `infer_level`, regexes for formats/cities/roles). Edited `parsed` from the frontend skips the LLM parse. Ranking `rank_for_query` in `candidates.py` (same pool and privacy rules).
- LLM scoring in `candidates.apply_ai` calls the client directly (not `get_ai_match`, which hides provider errors): the first call is a probe — if it fails, the other 19 are skipped; the rest share `AI_BUDGET_SECONDS` (20 s). A failed query parse also skips AI scoring for that request. Throttle scope `talent_search` (`TALENT_SEARCH_THROTTLE`, default 60/hour) on talent search, catalog with `q`/`job_id` in AI mode and job candidates with `mode=ai`.
- Offers: `recruiting.Offer` (sent|viewed|accepted|declined; title, terms, text; optional job / talent_search). `POST offers/generate/` {candidate_id?, job_id?, talent_search_id?, variant} -> {title, terms, text, ai_disclaimer} via `recruiting/services/offer_writer.py` (LLM gets job/search criteria, company and only the candidate's skills + level; template fallback, separate wording for independent recruiters). `POST offers/` {candidate_ids ≤50, title, terms, text, job_id?, talent_search_id?} -> 201 {sent, failed:[{candidate_id, reason: not_available|already_sent}]}: only candidates from the recruiter's pool (applicants + open_to_offers), one active offer per candidate+job; sending opens/reuses the pair's conversation, posts `[title] text` and sets the application to `offer_sent`. `GET offers/` for both roles, `PATCH offers/<id>/` {status} by the candidate only (`viewed` never undoes a decision). Throttle scope `offers` (`OFFERS_THROTTLE`, default 30/hour).
- Identity rule (single place): `candidates.revealed_candidate_ids(recruiter, ids)` = applied to any of the recruiter's jobs OR accepted their offer (declining later hides it again). Used by candidate cards, offers and chat.
- Chat app `chat` (`/api/chat/`): `Conversation` (unique recruiter+candidate, opened only by an offer), `Message` (≤5000 chars, `read_at`). `GET conversations/` (peer_name, company_name, offer_title, last_message, unread_count), `GET/POST conversations/<id>/messages/?after=<id>` (polling, newest 500), `POST conversations/<id>/read/` -> {marked_read}; non-participants get 403. Throttle scope `chat_messages` (`CHAT_MESSAGES_THROTTLE`, default 120/minute) on sending. `chat/services.py` (`post_message`, `mark_read`) is the single place that writes messages and triggers the push below.
- `seed_demo` also sends one offer from `indie-recruiter@` to `candidate@` (once; opens a chat).
- Chat WebSocket (phase 6, Django Channels; push only, sending stays `POST .../messages/`): `ws/chat/<id>/?token=<access>` -> `{type: "message.new", message}` (shape of `message_payload`), participants only; `ws/chat/?token=` -> per-user `{type: "conversation.updated", conversation: {id, last_message, last_message_at, unread_count}}` (unread for that user; an unknown id = new conversation, reload the list via REST; also sent to the reader after `read/`). Auth `chat/ws_auth.py` (JWT checked at the handshake only), origin must be in `CORS_ALLOWED_ORIGINS`; a refused socket fails the handshake with HTTP 403 (consumer close codes 4401 no/invalid token or inactive user, 4403 not a participant). Push runs `on_commit` from `chat/services.py` and is best effort (errors logged; clients fall back to polling). Channel layer: Redis if `CHANNELS_REDIS_URL` is set (docker: `redis://redis:6379/1`), else in-memory (single process: dev stand). `daphne` is first in `INSTALLED_APPS`, so `runserver` serves WebSockets; production: `daphne -b 0.0.0.0 -p 8000 base.asgi:application` with `CHANNELS_REDIS_URL`. Frontend: see the chat note under "Frontend notes".
- Phases (one branch/PR each): 1 roles+auth, 2 own jobs + direct apply + job candidates, 3 company job search + claims, 4 talent search, 5 offers + REST chat, 6 chat WebSocket (all done).

## Backend (employers)
- Django app `employers` (`/api/employers/`): `EmployerProfile` (pending/verified/rejected, verified via admin actions), `CandidateMatch` (cached score per job+candidate; its `id` is the opaque candidate id), `Invitation` (test/interview, pending/accepted/declined/withdrawn).
- `User.account_type` (candidate/employer); `UserProfile.visible_to_employers` (default False, exposed via `/api/users/settings/` and login responses).
- `Job` got `required_skills`, `nice_skills`, `salary_min/max/currency` (parsed by `jobs/services/salary.py`), `employer` FK (`linked_jobs`), `updated_at`. Skills are normalized through `jobs/services/skills.py` on every save (Job.tags, UserProfile.skills).
- Task `jobs.tasks.split_job_requirements` splits required/nice via LLM, falls back to tags.
- Employer endpoints require `IsVerifiedEmployer`: link/unlink own-company jobs, anonymous candidate cards, invite, full profile. Candidate side: `/api/users/invitations/` and `/respond/`.
- Celery dispatch from signals goes through `employers/services/dispatch.py` (after commit, broker errors are logged, never raised).

## Матчинг работодателя (3 шага, веса)
1. Hard filter (`filter_candidates`): visible profiles; level within +-1 of job level (skipped for any/empty); work format intersects job.work_mode; salary dropped only if above salary_max * 1.2; candidate must share at least one required skill with the vacancy (tags are used when required skills are empty; if both are empty the rule is skipped).
2. Formula score 0-100 (`score_candidate`): required skills 45, nice-to-have 15, level 15 (exact full, +-1 half), salary 10, format 5 (city is not stored on profiles yet), verified skills 10. No required skills -> tags are used.
3. AI re-rank of the top 20 (`rerank_top20`): one LLM call over anonymized profiles, adjustment clamped to -5..5, Polish one-line summary. Any LLM failure keeps the formula order with a template summary. Order = score + ai_adjustment. Cache by `ai_computed_at` vs job/profile `updated_at`.

## Приватность
- Employers only get anonymous cards (opaque candidate_id, level, skills, summary); never name, email, CV, user id, salary.
- Full profile only after the candidate accepted an invitation for that job AND while `visible_to_employers` is still on (privacy beats old consent -> 403).
- The LLM prompt never contains name, email, CV text or ids of users.
- Every AI answer carries `ai_disclaimer`: "AI tylko rekomenduje — decyzję podejmuje człowiek." (EU AI Act).

## SkillProof: точка подключения — employers/services/verified_skills.py, не реализован
`get_verified_skills(profile) -> {skill: {'grade', 'score'}}` returns `{}` for now; the verified-skills score component (10) and `certificate_grade` are ready on top of it.

## Статус
- Done (branch feat/employer-foundation): skill dictionary, salary parsing, employers app, matching, rerank, invitations, privacy tests, migrations; company logos; new snake logo, snake loading animation (`Loader`, see DESIGN.md) and animated snake on the landing hero.
- Tests: `DB_ENGINE=sqlite python -m pytest -c ../pytest.ini` from `backend/src` (sqlite switch for machines without Postgres). Local virtualenv: `backend/.venv` (install `backend/requirements.txt` into it).
- Frontend for employers and candidate invitations: done (no build step; syntax checked with Babel, not browser-tested by the implementer).
- Recruiter cabinet backend: phases 1–5 done (roles/auth, own jobs + direct apply, company jobs + claims, talent search, offers + REST chat), tested by hand with the frontend against the real backend; phase 6 (chat WebSocket, backend + frontend) done and checked in a real browser with two accounts (instant delivery, list updates, new conversation from an offer, fallback to polling and reconnect after a backend restart); not yet under docker with Redis.
- Not done: SkillProof itself.
- Open work and backlog: `TODO.md` (keep it updated when an item is done or added).

## Бэклог (employers, осознанно отложено)
- Эндпоинт отзыва приглашения работодателем (`withdrawn`).
- Срок действия согласия кандидата.
- UUID вместо последовательного `candidate_id`.
- Лимит приглашений / throttle.
- Текст согласия про ИИ и GDPR.
- Ревизия слишком коротких алиасов навыков (go, next, rest, torch, elastic).
- Автоматическая проверка домена e-mail работодателя (сейчас только ручная верификация в admin, домены видны в списке).

## Решения по ревью (итерация 2)
- Зарплата сравнивается только для вакансий в PLN или без валюты; для EUR/USD фильтр пропускается, баллы нейтральные.
- `GET /api/employers/jobs/<id>/candidates/` ничего не считает синхронно: пока `Job.matches_computed_at` пуст, возвращает `status: computing` и ставит задачу (не чаще раза в 60 с). Пагинация: `limit` (по умолчанию 50, максимум 100) и `offset`.
- Кэш AI инвалидируется по `UserProfile.matching_updated_at` (меняется только при смене skills/formats/salary/experience/role/visible_to_employers), смена темы пересчёт не запускает.
- Повторное приглашение после отказа возможно через 30 дней.
- Не-verified работодатель автоматически теряет привязанные вакансии и кэш матчей.
- Роль кандидата в LLM не отправляется; навыки до 30 штук по 40 символов; summary с URL/e-mail/длинными числами заменяется шаблоном.
