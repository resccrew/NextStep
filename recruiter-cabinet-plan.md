# Plan: Recruiter cabinet in NextStep

## Context
NextStep currently has only a candidate cabinet (job search via praca.pl and theprotocol.it scrapers, tag-based or LLM matching). We need a second account type, **recruiter**, in the same SPA and the same Django backend; the UI is chosen by the user's role. Two recruiter kinds:
1. **Company recruiter** (registers with a corporate email + verification code): the system finds the company's job postings on theprotocol.it and praca.pl, the recruiter confirms which ones are theirs. For each confirmed job they see the most relevant candidates, including those who applied via "Apply directly via NextStep".
2. **Independent recruiter** (regular email): describes in free text whom they are looking for and gets a list of matching candidates.

Both kinds can: create their own job postings, generate an offer with AI and send it to selected candidates. The candidate ↔ recruiter chat opens only when the recruiter sends an offer or proposal.

Decisions:
- One SPA, the user has a role.
- A recruiter sees candidates **only in two cases**: (a) the candidate applied to this job; (b) the candidate has the status **"Open to offers"** (`open_to_offers`), toggled by the candidate in their profile. No other candidates are visible.
- Sources: existing theprotocol.it and praca.pl.
- Chat: not decided yet → **recommended to start with REST + polling** (as already done for search, `app.jsx:200`). Chat models are transport-agnostic, so Django Channels can be added later without schema changes.

## Backend

### 1. User roles (`backend/src/users/`)
- `User.account_type`: `candidate` (default) | `recruiter`.
- `UserProfile.open_to_offers = BooleanField(default=False, db_index=True)` — "Open to offers" status.
- Return `account_type` (and recruiter data) in all login responses: `RegisterView`, `GoogleLoginView` (`users/views.py`), `CustomTokenObtainPairSerializer` (`users/serializers.py`).
- Permissions in `users/permissions.py`: `IsCandidate`, `IsRecruiter`, `IsCompanyRecruiter` (company recruiter with verified email).

### 2. New app `backend/src/recruiting/`
Models:
- `RecruiterProfile(user 1:1, kind: company|independent, company FK jobs.Company null, email_domain, email_verified, company_scrape_status: idle|pending|completed|failed)`
- `EmailVerificationCode(user, code_hash, expires_at, attempts)` — 6 digits, 15 min, max 5 attempts.
- `JobClaim(recruiter, job, status: pending|confirmed|rejected)`, unique (recruiter, job) — "this is my job / not mine".
- `Application(job, candidate, created_at, status: new|viewed|offer_sent|rejected)`, unique (job, candidate) — "Apply directly".
- `TalentSearch(recruiter, query_text, parsed JSON {role, skills, experience, formats}, created_at)`
- `Offer(recruiter, candidate, job null, talent_search null, text, status: sent|accepted|declined, created_at)`

Changes in `jobs.Job`: `posted_by FK User null` — for jobs created on the platform. For these, `original_url` is generated as `https://nextstep.local/jobs/<uuid>` (since `url_hash` is unique and required), and `source` is `ScrapingSource "NextStep"`.

### 3. Recruiter registration
- `POST /api/recruiting/register/` {email, password, name, company_name?}. Corporate vs free email is decided by domain: free-domain list (gmail.com, outlook.com, hotmail.com, yahoo.com, icloud.com, proton.me, wp.pl, o2.pl, onet.pl, interia.pl, op.pl …) in `recruiting/services/email_domains.py`. Corporate → `kind=company`, a code is created and emailed via Celery task `send_verification_email`.
- `POST /api/recruiting/verify-email/` {code} → `email_verified=True` and starts the company job search.
- `POST /api/recruiting/resend-code/`.
- Email: `EMAIL_BACKEND` from env in `base/settings.py`. Dev: `console.EmailBackend` (code visible in `celery` logs); prod: SMTP.

### 4. Company job search
- Celery task `scrape_company_jobs(recruiter_id)` in `recruiting/tasks.py`. Calls existing `TheProtocolScraper().scrape_single_kw(company_name)` and `PracaPlScraper().scrape_single_kw(company_name)` (`jobs/base_scraper.py`, `jobs/tasks.py`). Then takes `Job.objects.filter(company__name__icontains=<normalized name>)` and creates `JobClaim(status=pending)` for new jobs. Status stored in `RecruiterProfile.company_scrape_status`.
- Name normalization (strip "sp. z o.o.", "S.A.", case, quotes) in `recruiting/services/company.py`.
- Endpoints:
  - `POST /api/recruiting/company-jobs/refresh/` — "fetch new jobs" button
  - `GET /api/recruiting/company-jobs/status/` — for polling
  - `GET /api/recruiting/claims/?status=pending`
  - `PATCH /api/recruiting/claims/<id>/` {status}
- If no job is confirmed after scanning, the frontend hides the "My company jobs" section (only talent search, own jobs and offers remain).

### 5. Candidates for a job
- Recruiter clicks a confirmed job → `GET /api/recruiting/jobs/<job_id>/candidates/?mode=classic|ai&source=all|applied|open` — owner only (confirmed `JobClaim` or `posted_by`).
- Who is listed: **only** (a) applicants to this job (`Application`) and (b) candidates with `open_to_offers=True`. Nobody else.
- Ranking — top most relevant: `fallback_tag_match(profile, job)` (`jobs/services/tag_matcher.py` is symmetric, accepts objects or dicts). In `ai` mode, `get_ai_match` (`jobs/services/ai_matcher.py`) is added for the top 20, as in `jobs/services/matching.py`.
- Each candidate has a label: "Applied" or "Open to offers". The `source` filter shows only one group.

### 6. "Apply directly via NextStep"
- `JobSerializer` (`jobs/serializers.py`) gets `can_apply_direct`: true if the job has a confirmed `JobClaim` or `posted_by`; plus `applied` for the current user.
- `POST /api/recruiting/applications/` {job} — `IsCandidate` only. `GET` — the recruiter's applications with candidate data: name, role, skills, experience, CV (`UserProfile.cv_text`).

### 7. Free-text talent search (independent recruiter, but available to all recruiters)
- `POST /api/recruiting/talent-search/` {query}. New service `recruiting/services/query_parser.py`: LLM via `get_llm_client()` (`jobs/llm/factory.py`) parses text into JSON {role, skills, experience, formats}. Fallback: `extract_tags` from `jobs/scraper_utils.py` + `infer_level`. The parsed query is passed as a dict "job" into `fallback_tag_match` for each profile with `open_to_offers=True`. Saved to `TalentSearch`, returns top-N candidates.

### 8. AI offer and sending
- `POST /api/recruiting/offers/generate/` {candidate_id, job_id? | talent_search_id?} → LLM text draft (new prompt in `recruiting/services/offer_writer.py`; fallback — template).
- `POST /api/recruiting/offers/` {candidate_ids[], text, job_id?, talent_search_id?} → one `Offer` per candidate. For each: get or create a `Conversation` and add the first message with the offer text; `Application.status=offer_sent` if an application exists.
- `PATCH /api/recruiting/offers/<id>/` {status: accepted|declined} — candidate action.

### 9. Own job postings
- `POST/GET/PATCH/DELETE /api/recruiting/my-jobs/` — creates `Job` with `posted_by=request.user`. These jobs appear in the general candidate search and immediately have `can_apply_direct=true`.

### 10. Chat (new app `backend/src/chat/`)
- `Conversation(recruiter, candidate, created_at, last_message_at)`, unique (recruiter, candidate). `Message(conversation, sender, text, created_at, read_at)`.
- Created **only** from step 8 (offer or proposal). A candidate cannot start a conversation.
- `GET /api/chat/conversations/` (with unread count), `GET /api/chat/conversations/<id>/messages/?after=<msg_id>`, `POST .../messages/`, `POST .../read/`. Participants only.

Register `recruiting`, `chat` in `INSTALLED_APPS` and `base/urls.py`.

## Frontend (`frontend/`)
- `pages-auth.jsx` → `LoginPage`: "I'm a candidate / I'm a recruiter" toggle. Recruiter form has a company field; after corporate registration — code entry step (`VerifyEmailStep`).
- `app.jsx`: branch on `user.account_type` — different `page` set and `Sidebar` (`components.jsx:72` gets menu items by role). Reuse `fetchWithAuth` as is.
- New `pages-recruiter.jsx`:
  - `RecruiterHome`
  - `CompanyJobsReview` (confirm / reject + "Fetch new" button, status polling)
  - `RecruiterJobs` → `JobCandidates` (list with `MatchMeter`, "Applied" / "Open to offers" labels)
  - `TalentSearchPage`
  - `OfferComposer` (AI generate → edit → pick candidates → send)
  - `MyJobsPage` (create job)
- New `pages-chat.jsx`: `ChatPage` for both roles (conversation list + window; polling every 4 s, only while the page is open).
- `components.jsx` → `JobDetail`: "Apply directly via NextStep" button if `job.can_apply_direct`. `formatJob` in `app.jsx:243` must pass through `can_apply_direct` and `applied`.
- Candidate: "Messages" menu item; in `ProfilePage` / `SettingsPage` — "Open to offers" toggle (`open_to_offers`) with a profile badge; accept / decline buttons on the offer card.
- Include new `.jsx` files via `<script type="text/babel">` in `index.html` / `NextStep.html` (check which one is the real entry point).

## Implementation order (phases, one PR each)
1. Roles + recruiter registration + email code (backend + LoginPage).
2. Own jobs + "Apply directly" + candidate list for a job.
3. Company job search + confirmation + refresh button.
4. Free-text talent search (over `open_to_offers`).
5. AI offers + chat.

## Verification
- `cd backend && pytest` — new tests in `recruiting/tests/` and `chat/tests/` following `users/tests/factories.py` / `jobs/tests/factories.py`:
  - corporate / free domain
  - code (expiry, attempt limit)
  - candidate list accessible only to the job owner
  - job candidate list contains only applicants and `open_to_offers` candidates; a candidate with neither is excluded
  - candidate cannot create a conversation
  - `scrape_company_jobs` with mocked scrapers (`responses` + HTML fixtures from `jobs/tests/fixtures/`)
  - LLM mocked
- Manual: `docker-compose up --build`, `docker-compose exec api python manage.py migrate`, then on http://localhost:5500:
  1. Register a recruiter with a corporate email → code from celery logs → jobs fetched → confirm.
  2. As a candidate, open the job → "Apply directly".
  3. As the recruiter, see the candidate → generate an offer → send.
  4. Exchange chat messages from both sides.

## Small nearby bugs noticed (out of scope, worth knowing)
- `jobs/views.py:93` — `tags_icontains` / `description_icontains` (single underscore) → the broad fallback search fails with FieldError.
- `users/views.py` — `SearchPreferenceView` is defined twice.
- `base/settings.py` does not define `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL`, although `jobs/llm/factory.py` reads them.
