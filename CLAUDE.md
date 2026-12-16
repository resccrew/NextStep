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
`seed_demo` is idempotent and refuses to run when `DEBUG=False`. Logins: `admin@nextstep.local` (Django admin), `employer@nextstep.local` (verified, Acme Software), `pending@nextstep.local` (unverified), `candidate@nextstep.local` (visible candidate with a pending invitation), `cand01..cand11@nextstep.local`. The shared demo password is the `DEMO_PASSWORD` constant in `backend/src/employers/management/commands/seed_demo.py`.

## Frontend notes
- API base URL lives only in `frontend/config.js` (`window.API_BASE`); never hardcode hosts in components.
- Employer screens: `frontend/pages-employer.jsx`; candidate invitations and the visibility toggle: `frontend/pages-app.jsx`. UI rules: DESIGN.md section 10.
- Session restore (page reload) calls `GET /api/users/me/`, not a cached `localStorage` snapshot — theme, search_preference and saved_vacancies must always come from there, otherwise a reload silently reverts them to whatever was true at the last login. `handleUserPatch` keeps the `nextstep_user` localStorage copy in sync as a convenience for other reads, but it is never the source of truth on reload.

## Backend (users)
- `GET /api/users/me/`: fresh user snapshot (same shape `/login/` returns): profile fields, theme, search_preference, saved_vacancies. Built by `users.serializers.build_user_payload(user)`, shared with `CustomTokenObtainPairSerializer` so login and reload never drift apart.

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
- Tests: `DB_ENGINE=sqlite python -m pytest -c ../pytest.ini` from `backend/src` (sqlite switch for machines without Postgres).
- Frontend for employers and candidate invitations: done (no build step; syntax checked with Babel, not browser-tested by the implementer).
- Not done: SkillProof itself.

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
