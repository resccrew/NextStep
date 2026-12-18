# NextStep: done and left to do

Keep this file current: tick an item when it is merged, add new ones as they come up.
Details of how things work live in `CLAUDE.md`; the original cabinet plan is `recruiter-cabinet-plan.md`.

## Done

### Recruiter cabinet backend (one branch and PR per phase)
- [x] **Phase 1: roles and sign-up** (PR #37)
  - New `recruiter` role and `RecruiterProfile`; company vs independent recruiter is decided by the e-mail domain.
  - 6-digit e-mail codes (15 min, 5 attempts, 60 s resend cooldown); password reset by code.
  - `open_to_offers` for candidates; permissions `IsCandidate`, `IsRecruiter`, `IsCompanyRecruiter`.
  - Login by e-mail is case-insensitive.
- [x] **Phase 2: own jobs and direct apply** (PR #38)
  - `my-jobs` CRUD: recruiters publish, edit and close jobs on NextStep.
  - `Application` and "Apply directly"; repeat applications are refused.
  - Candidates for a job, classic or AI ranking, limited to applicants and open-to-offers candidates; anonymous cards.
- [x] **Phase 3: company jobs** (PR #39)
  - Background search for the company's jobs after e-mail confirmation; manual refresh with a cooldown.
  - Claims: the recruiter confirms or rejects each found job.
  - Admin approval of the company: the name is self-declared, so confirmed claims count only after approval.
- [x] **Phase 4: talent search** (PR #40)
  - Free-text query parsed by the LLM, with keyword parsing as fallback; criteria editable in the UI.
  - Catalog search by text (`q`); throttle on LLM-backed searches.
  - LLM breaker: one failed call skips the rest, and AI scoring has a 20 s budget.
  - Fixed the Anthropic client sending role `"User"` instead of `"user"`.
- [x] **Phase 5: offers and REST chat** (PRs #41, #42)
  - AI offer drafts with a template fallback; sending to up to 50 candidates; candidates accept or decline.
  - One identity rule: a candidate's name, e-mail and CV are shown only after an application or an accepted offer.
  - `chat` app: conversations, polling with `?after=`, read receipts, 403 for outsiders.
  - Throttles on offers and messages; a demo offer in `seed_demo`.
- [x] **User profiles** (PR #45, friend)
  - Public profiles: avatar, cover, bio, CV and a posts feed.
  - Real avatar URLs via `users.serializers.resolve_avatar_url` in candidate cards, offers (`candidate_avatar_url`) and chat (`peer_avatar_url`); shown only for revealed candidates.
- [x] **Fixes along the way**
  - `seed_demo` no longer crashes when an `admin` username already exists.
  - `CLAUDE.md` brought up to date (PR #43).
- [x] **Checks**
  - 337 automated tests passing (incl. WebSocket tests).
  - Every phase smoke-tested live against `runserver`.
  - The cabinet tested by hand with the frontend.

## Left to do

### Recruiter cabinet: phase 6, chat over WebSocket
- [x] Backend: Django Channels + daphne (`runserver` serves WS), Redis channel layer in docker (`CHANNELS_REDIS_URL`), in-memory on the dev stand.
- [x] `ws/chat/<id>/?token=` pushes `{type: "message.new", message}`; JWT at the handshake, participants only, origin = CORS list.
- [x] `ws/chat/?token=` per-user stream: `{type: "conversation.updated", conversation: {id, last_message, last_message_at, unread_count}}` so the conversation list stays fresh in WS mode.
- [x] Frontend: `CHAT_WS_URL` derived from `API_BASE` in `frontend/config.js`; `pages-chat.jsx` keeps both sockets (open conversation + user stream), opens them after a REST call (fresh JWT), polls only the part whose socket is down and reconnects every 15 s.
- [x] Checked in the browser (Playwright, `indie-recruiter@` + `candidate@`): live indicator on both, delivery in ~0.1 s, list previews update, a new offer adds the conversation without reload, backend restart -> polling -> live again in ~9 s. Mock mode still polls. Also checked by hand in the browser.
- [x] Long conversations scroll inside the message pane; the composer stays visible; "Nowe wiadomości ↓" / "Na dół ↓" pills (checked at 1280×720 and 390×844).
- [ ] Check under `docker-compose up` with the Redis channel layer.
  - Why: the tests and the dev stand use the in-memory layer; the Redis layer (`CHANNELS_REDIS_URL=redis://redis:6379/1` in `docker-compose.yml`) has never run. With several processes a wrong layer doesn't fail loudly: the chat just drops to 4 s polling.
  - Run: stop local `runserver` / `http.server` (ports 8000 and 5500), then `docker-compose up --build -d db redis api frontend` (`--build`: new packages channels, channels-redis, daphne), `docker-compose exec api python manage.py migrate` and `docker-compose exec api python manage.py seed_demo` (docker uses Postgres, so its own demo data).
  - Pass: in another window `docker-compose exec redis redis-cli monitor`; chat as `indie-recruiter@` and `candidate@` (second one in an incognito window) on http://localhost:5500/app.html. Expect "Połączono na żywo", instant delivery and `asgi:` commands on db 1 in the monitor at each message. Nothing in the monitor + a ~4 s delay = polling: look at `docker-compose logs api`.

### Not verified yet
- [ ] AI features with a real LLM (Gemini). So far only the fallback paths were tested live.
  - talent-search parsing
  - AI candidate scoring
  - offer generation
- [ ] Company job search with Celery + Redis and the real scrapers via `docker-compose up`. Without a broker the dev stand only matches jobs already in the database.
- [ ] Real e-mail delivery: SMTP settings in `.env` for production (codes are printed to the console now).

### Frontend gaps (friend)
- [ ] Toggle for `open_to_offers` in the candidate settings. Backend ready: `PATCH /api/users/settings/`. Without it recruiters see only candidates who applied.
- [ ] Clearer role choice at sign-up. The landing already has a "Dla rekruterów" page, but every button there ("Załóż konto rekrutera" too) goes to `app.html#/register` without a role (e.g. add `?signup=recruiter`).

### Backlog: needs a decision
- [ ] Admin action to change an account's role, to fix wrong sign-ups (today one e-mail = one role).
- [ ] Recruiter withdraws an offer.
- [ ] Untrack the committed `__pycache__/*.pyc` files (e.g. `backend/src/base/__pycache__/urls.cpython-311.pyc`) and add `__pycache__/` to `.gitignore`; every run rewrites them.

### Backlog: legacy employers cabinet (also listed in `CLAUDE.md`)
- [ ] Endpoint for the employer to withdraw an invitation (`withdrawn`).
- [ ] Expiry of the candidate's consent.
- [ ] UUID instead of sequential `candidate_id`.
- [ ] Invitation limit / throttle.
- [ ] Consent text about AI and GDPR.
- [ ] Review of too-short skill aliases (go, next, rest, torch, elastic).
- [ ] Automatic check of the employer's e-mail domain (now manual verification in admin).

### SkillProof
- [ ] Verified skills are not implemented. Hook: `backend/src/employers/services/verified_skills.py` (`get_verified_skills` returns `{}`; the score component and `certificate_grade` are ready on top of it).
