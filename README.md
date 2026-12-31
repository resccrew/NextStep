# NextStep

🇵🇱 [Polski](#-wersja-polska) · 🇬🇧 [English](#-english-version)

---

## 🇵🇱 Wersja polska

Aplikacja webowa do wyszukiwania ofert pracy IT z personalizowanymi rekomendacjami. System automatycznie scrapuje polskie portale z ofertami pracy, dopasowuje oferty do profilu użytkownika i wyświetla najbardziej pasujące propozycje.

#### Spis treści

- [Uruchomienie projektu](#uruchomienie-projektu)
  - [Wymagania](#wymagania)
  - [Krok 0 — Skonfiguruj zmienne środowiskowe](#krok-0--skonfiguruj-zmienne-środowiskowe)
  - [Krok 1 — Uruchom Docker Desktop](#krok-1--uruchom-docker-desktop)
  - [Krok 2 — Uruchom kontenery](#krok-2--uruchom-kontenery)
  - [Krok 3 — Wykonaj migracje](#krok-3--wykonaj-migracje)
  - [Krok 4 — Utwórz superużytkownika (opcjonalnie)](#krok-4--utwórz-superużytkownika-opcjonalnie)
  - [Krok 5 — Uruchom testy (opcjonalnie)](#krok-5--uruchom-testy-opcjonalnie)
  - [Krok 6 — Załaduj dane demo (opcjonalnie)](#krok-6--załaduj-dane-demo-opcjonalnie)
  - [Gotowe](#gotowe)
  - [Uruchomienie bez Dockera (dev stand)](#uruchomienie-bez-dockera-dev-stand)
- [Zrzuty ekranu / Screenshots](#zrzuty-ekranu--screenshots)
- [Opis projektu](#opis-projektu)
  - [Czym jest NextStep](#czym-jest-nextstep)
  - [Dlaczego React](#dlaczego-react)
  - [Dlaczego Django](#dlaczego-django)
  - [Jak działają scrapery](#jak-działają-scrapery)
  - [Integracja AI i LLM](#integracja-ai-i-llm)
  - [Jak działa autoryzacja przez Google](#jak-działa-autoryzacja-przez-google)
  - [Kabinet rekrutera](#kabinet-rekrutera)
  - [Czat w czasie rzeczywistym](#czat-w-czasie-rzeczywistym)
  - [Prywatność i AI Act](#prywatność-i-ai-act)
  - [Stos technologiczny](#stos-technologiczny)
  - [Struktura projektu](#struktura-projektu)

---

### Uruchomienie projektu

#### Wymagania

- [Docker Desktop](https://www.docker.com/products/docker-desktop/)

#### Krok 0 — Skonfiguruj zmienne środowiskowe

Ten krok jest **opcjonalny** — projekt uruchamia się bez pliku `.env` (z wartościami domyślnymi, funkcje AI przechodzą wtedy na ścieżki zapasowe). Aby podać klucze LLM, Google lub SMTP, w katalogu `backend/src/` utwórz plik `.env`; `docker-compose.yml` wczyta go automatycznie:

```env
# Baza danych (wartości domyślne z docker-compose.yml)
DB_NAME=nextstep_db
DB_USER=postgres
DB_PASSWORD=postgres
DB_HOST=db
DB_PORT=5432

# Integracja AI (LLM) — patrz sekcja "Integracja AI i LLM"
LLM_PROVIDER=ollama          # ollama | anthropic | gemini
OLLAMA_BASE_URL=http://ollama:11434
OLLAMA_MODEL=llama3.2:3b
GEMINI_API_KEY=
GEMINI_MODEL=gemini-flash-latest
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=claude-haiku-5-5

# Logowanie przez Google OAuth — patrz sekcja "Jak działa autoryzacja przez Google"
CLIENT_ID=

# E-mail przez SMTP (opcjonalnie). Bez tych zmiennych kody e-mail są wypisywane w konsoli serwera.
EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST=
EMAIL_PORT=587
EMAIL_HOST_USER=
EMAIL_HOST_PASSWORD=
EMAIL_USE_TLS=true
DEFAULT_FROM_EMAIL=

# Limity (opcjonalnie, podane są wartości domyślne)
# rejestracja, reset hasła, kody e-mail
EMAIL_CODES_THROTTLE=30/hour
# wyszukiwanie kandydatów z AI
TALENT_SEARCH_THROTTLE=60/hour
# wysyłka ofert przez rekruterów
OFFERS_THROTTLE=30/hour
# wysyłanie wiadomości w czacie
CHAT_MESSAGES_THROTTLE=120/minute
# sekundy między ręcznymi odświeżeniami ofert firmy
RECRUITER_REFRESH_COOLDOWN=300
```

> Jeśli `LLM_PROVIDER` nie zostanie ustawiony, domyślnie używany jest `ollama`. Do korzystania z Anthropic/Gemini wymagany jest odpowiedni klucz API dostawcy.

> `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND` i `CHANNELS_REDIS_URL` (warstwa kanałów WebSocket) ustawia już `docker-compose.yml`. Bez `CHANNELS_REDIS_URL` używana jest warstwa w pamięci (wystarcza dla jednego procesu, np. `runserver`).

> **Skąd wziąć Client ID Google:** wejdź na [Google Cloud Console](https://console.cloud.google.com/apis/credentials), utwórz (lub wybierz) projekt, następnie **Create Credentials → OAuth client ID** typu *Web application*. Jako *Authorized JavaScript origins* dodaj `http://localhost:5500`. Skopiowany Client ID wklej zarówno do `.env` backendu (zmienna `CLIENT_ID`), jak i do frontendu (stała `GOOGLE_CLIENT_ID` w `frontend/pages-auth.jsx`), ponieważ ten sam identyfikator jest używany po obu stronach — patrz [Jak działa autoryzacja przez Google](#jak-działa-autoryzacja-przez-google).

#### Krok 1 — Uruchom Docker Desktop

Upewnij się, że Docker Desktop jest uruchomiony (ikona wieloryba na pasku menu).

#### Krok 2 — Uruchom kontenery

```bash
docker-compose up --build
```

To jedyna komenda potrzebna do uruchomienia całego projektu. Poczekaj, aż wszystkie serwisy się uruchomią — zobaczysz logi od `db`, `redis`, `migrate`, `api`, `celery`, `celery-beat`, `frontend`. Jednorazowy serwis `migrate` sam wykonuje migracje i ładuje dane demo, a dopiero po nim startują `api`, `celery` i `celery-beat`.

> Lokalny model LLM (Ollama) jest opcjonalny: `docker-compose --profile ollama up --build` uruchamia dodatkowo serwis `ollama` i przy pierwszym starcie pobiera model `llama3.2:3b` (kilka GB). W `.env` ustaw wtedy `LLM_PROVIDER=ollama`.

> Aby uruchomić bez danych demo: `SEED_DEMO=0 docker-compose up --build`.

#### Krok 3 — Wykonaj migracje

Migracje wykonują się **automatycznie** przy każdym `docker-compose up` (serwis `migrate`). Ręcznie, jeśli potrzeba — w nowym terminalu, gdy kontenery działają:

```bash
docker-compose exec api python manage.py migrate
```

#### Krok 4 — Utwórz superużytkownika (opcjonalnie)

Aby uzyskać dostęp do panelu Django Admin:

```bash
docker-compose exec api python manage.py createsuperuser
```

Panel dostępny jest pod adresem `http://localhost:8000/admin/`.

#### Krok 5 — Uruchom testy (opcjonalnie)

```bash
docker-compose exec api pytest
```

Testy (`test_auth.py`, `test_google_oauth.py` i inne) korzystają z fabryk danych (`factories.py`) i konfiguracji z `pytest.ini`.

Testy można też uruchomić lokalnie, bez Dockera i Postgresa (SQLite), z katalogu `backend/src`:

```bash
DB_ENGINE=sqlite python -m pytest -c ../pytest.ini
```

Testy obejmują m.in. autoryzację, kody e-mail, kabinet rekrutera, prywatność danych kandydatów, czat REST i WebSocket.

#### Krok 6 — Załaduj dane demo (opcjonalnie)

Dane demo ładują się **automatycznie** przy `docker-compose up` (chyba że ustawiono `SEED_DEMO=0`). Ręcznie:

```bash
docker-compose exec api python manage.py seed_demo
```

Komenda jest idempotentna (można ją uruchamiać wielokrotnie) i odmawia działania przy `DEBUG=False`. Tworzy konta demo (wspólne hasło to stała `DEMO_PASSWORD` w `backend/src/employers/management/commands/seed_demo.py`):

| E-mail | Rola |
|--------|------|
| `admin@nextstep.local` | administrator (Django Admin) |
| `candidate@nextstep.local` | kandydat z zaproszeniem i ofertą od rekrutera (otwarty czat) |
| `cand01..cand11@nextstep.local` | dodatkowi kandydaci |
| `recruiter@nextstep.local` | rekruter firmy (Acme Software, firma zatwierdzona) |
| `indie-recruiter@nextstep.local` | niezależny rekruter |
| `employer@nextstep.local` | pracodawca zweryfikowany (Acme Software, stary kabinet) |
| `pending@nextstep.local` | pracodawca niezweryfikowany |

#### Gotowe

| Serwis | Adres |
|--------|-------|
| Frontend (landing) | http://localhost:5500 |
| Aplikacja | http://localhost:5500/app.html |
| Backend API | http://localhost:8000 |
| Django Admin | http://localhost:8000/admin/ |
| WebSocket czatu | ws://localhost:8000/ws/chat/ |
| Baza danych | localhost:5432 |
| Redis | localhost:6380 |
| Ollama (`--profile ollama`) | localhost:11434 |

> Przy kolejnych uruchomieniach wystarczy `docker-compose up` — nowe migracje zostaną zastosowane automatycznie. `docker-compose down -v` usuwa także bazę danych.

#### Uruchomienie bez Dockera (dev stand)

Do szybkiej pracy lokalnej nie są potrzebne Postgres, Celery ani Redis: backend działa na SQLite, zadania w tle wykonują się bez brokera (lub są pomijane), a czat używa warstwy kanałów w pamięci.

```bash
# Backend
cd backend
python -m venv .venv && source .venv/bin/activate    # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cd src
export DB_ENGINE=sqlite                              # PowerShell: $env:DB_ENGINE='sqlite'
python manage.py migrate
python manage.py seed_demo
python manage.py runserver 8000                      # HTTP + WebSocket (daphne)

# Frontend (w drugim terminalu, z katalogu głównego projektu)
cd frontend
python -m http.server 5500
```

Następnie otwórz http://localhost:5500/app.html.

- `DB_ENGINE=sqlite` musi być ustawione w tym samym terminalu, w którym działa `runserver`/`seed_demo` — inaczej Django użyje Postgresa z `backend/src/.env`.
- Kody e-mail (weryfikacja rekrutera, reset hasła) są wypisywane w konsoli `runserver`.
- Aby testować bez zużywania limitu LLM, wskaż nieistniejący serwer: `export LLM_PROVIDER=ollama OLLAMA_BASE_URL=http://127.0.0.1:9` — wszystkie funkcje AI przejdą na ścieżki zapasowe.
- Adres API frontendu jest ustawiany wyłącznie w `frontend/config.js` (`window.API_BASE`).

---

### Zrzuty ekranu / Screenshots

**Landing page** — strona startowa z nowym logo i opisem produktu
<img src="docs/screenshots/01-landing.png" alt="Landing page" width="100%" />

**LoginPage** — logowanie / rejestracja przez email lub Google OAuth
<img src="docs/screenshots/02-login.png" alt="LoginPage" width="100%" />

**OnboardingPage — krok 1** — stanowisko i poziom doświadczenia
<img src="docs/screenshots/03-onboarding.png" alt="OnboardingPage — krok 1" width="100%" />

**OnboardingPage — krok 3** — format pracy i oczekiwane wynagrodzenie
<img src="docs/screenshots/04-onboarding-format.png" alt="OnboardingPage — krok 3" width="100%" />

**HomePage** — dashboard: statystyki, lista zadań, najlepsze nowe oferty, profil
<img src="docs/screenshots/05-home.png" alt="HomePage" width="100%" />

**SearchPage** — wyszukiwanie (AI / słowa kluczowe), filtry, `MatchMeter`
<img src="docs/screenshots/06-search.png" alt="SearchPage" width="100%" />

**Otwarta oferta** — dopasowanie z uzasadnieniem, wynagrodzenie, umiejętności, status aplikacji
<img src="docs/screenshots/08-job.png" alt="Otwarta oferta" width="100%" />

**Rekomendacje** — pełnoekranowy przegląd ofert jedna po drugiej ze skrótami klawiszowymi
<img src="docs/screenshots/13-recommendations.png" alt="Rekomendacje" width="100%" />

**Aplikacje (SavedPage)** — zapisane oferty i statusy aplikacji
<img src="docs/screenshots/09-saved.png" alt="Aplikacje (SavedPage)" width="100%" />

**ProfilePage** — kompletność profilu i dane do dopasowania
<img src="docs/screenshots/10-profile.png" alt="ProfilePage" width="100%" />

**SettingsPage — jasny motyw** — zapisane wyszukiwania, powiadomienia, konto
<img src="docs/screenshots/11-settings-light.png" alt="SettingsPage — jasny motyw" width="100%" />

**SettingsPage — ciemny motyw**
<img src="docs/screenshots/12-settings-dark.png" alt="SettingsPage — ciemny motyw" width="100%" />

**Główny przepływ aplikacji (demo, poprzedni design)** — logowanie → onboarding → wyszukiwanie → wyniki → zapis oferty + przełączanie motywu

https://github.com/user-attachments/assets/6d276c6a-6bd5-4d2f-b229-92320141d58d

---

### Opis projektu

#### Czym jest NextStep

NextStep to SPA z Django REST API po stronie backendu. Użytkownik rejestruje się, wypełnia profil (rola, umiejętności, doświadczenie, format pracy, oczekiwane wynagrodzenie), a następnie system wyszukuje pasujące oferty pracy na polskich portalach IT i wyświetla je z procentem dopasowania.

Platforma jest dwustronna — oprócz kandydatów obsługuje rekruterów:

| Rola | Co może |
|------|---------|
| **Kandydat** | Wyszukiwanie i rekomendacje ofert, zapisane oferty i statusy aplikacji, „Aplikuj bezpośrednio” na oferty opublikowane w NextStep, publiczny profil (avatar, okładka, bio, CV, posty), przełącznik „otwarty na oferty”, odpowiadanie na oferty i zaproszenia, czat z rekruterem |
| **Rekruter firmy** | Rejestracja z firmowym adresem e-mail i kodem weryfikacyjnym, własne oferty, automatyczne wyszukiwanie ofert firmy na portalach, kandydaci do ofert, wyszukiwanie talentów, oferty dla kandydatów, czat |
| **Niezależny rekruter** | To samo co rekruter firmy, ale bez ofert firmy (rejestracja z publicznym adresem e-mail) |
| **Pracodawca** (starszy kabinet) | Powiązywanie ofert firmy, anonimowe karty kandydatów z dopasowaniem, zaproszenia na test lub rozmowę |
| **Administrator** | Django Admin: weryfikacja pracodawców, zatwierdzanie firm rekruterów |

Rolę wybiera się przy rejestracji i nie można jej później zmienić (jeden e-mail = jedna rola). To, czy rekruter jest rekruterem firmy, czy niezależnym, decyduje domena adresu e-mail.

Interfejs jest w języku polskim i ma motyw jasny oraz ciemny.

---

#### Dlaczego React

React został wybrany do budowy SPA — użytkownik widzi jedną stronę, która dynamicznie się aktualizuje bez przeładowania.

- Interfejs składa się z wielu stanów: wyszukiwanie z filtrami, lista ofert, otwarta karta, zapisane, profil — React przez `useState`/`useEffect` zarządza tym wszystkim bez zbędnej złożoności
- Komponenty są wielokrotnie używane: `JobCard`, `MatchMeter`, `Chip`, `Toast` napisane raz i wykorzystywane na różnych stronach
- Asynchroniczna praca z API — wyszukiwanie wysyła zapytanie, React pokazuje loader, następnie podmienia wyniki bez przeładowania strony

React podłączony przez CDN bez bundlera (Webpack/Vite). JSX transpilowany bezpośrednio w przeglądarce przez Babel Standalone.

- `index.html` — strona startowa (landing, w tym strona „Dla rekruterów”), `app.html` — aplikacja.
- `config.js` — jedyne miejsce z adresem API (`window.API_BASE`) i adresem WebSocket czatu (`window.CHAT_WS_URL`).
- `api.js` — klient API (JWT, odświeżanie tokenu); `mocks.js` — tryb mock i jednocześnie kontrakt API kabinetu rekrutera (kształty odpowiedzi, kody błędów).
- Wygląd opisuje `DESIGN.md` (kolory, czcionki, komponenty, ekrany); ekrany referencyjne v5 leżą w `design/` (jasny `X.dc.html`, ciemny `X-ciemny.dc.html`).

**Strony aplikacji:**

| Strona | Opis |
|--------|------|
| LoginPage | Logowanie / rejestracja przez email lub Google OAuth |
| OnboardingPage | Wypełnienie profilu: rola, umiejętności, doświadczenie, format, wynagrodzenie |
| HomePage | Dashboard — statystyki, top oferta, rekomendacje |
| SearchPage | Wyszukiwanie z filtrami (format, typ zatrudnienia, wynagrodzenie, doświadczenie) |
| SavedPage | Zapisane oferty pracy |
| ProfilePage | Podgląd profilu i wgrywanie CV |
| SettingsPage | Motyw (ciemny/jasny), wylogowanie |
| RecommendationsFeed | Pełnoekranowy przegląd rekomendacji jedna po drugiej |
| JobPage | Otwarta oferta: dopasowanie, wynagrodzenie, umiejętności, „Aplikuj bezpośrednio” |
| PublicProfilePage | Publiczny profil: avatar, okładka, bio, CV, posty |
| InvitationsPage | Zaproszenia od pracodawców (kandydat) |
| CandidateOffersPage | Oferty od rekruterów: akceptacja lub odrzucenie (kandydat) |
| ChatPage | Czat kandydata z rekruterem (WebSocket z zapasowym odpytywaniem) |
| MyJobsPage | Własne oferty rekrutera: tworzenie, edycja, zamykanie |
| RecruiterCompanyJobsPage | Oferty firmy znalezione na portalach do potwierdzenia |
| JobCandidatesPage | Kandydaci do oferty (ranking klasyczny lub AI) |
| CandidatesCatalogPage | Katalog kandydatów rekrutera |
| TalentSearchPage | Wyszukiwanie talentów zapytaniem w języku naturalnym |
| RecruiterOffersPage | Generowanie i wysyłanie ofert, ich statusy |
| CompanyProfilePage, CompanyJobsPage, CandidatesPage | Starszy kabinet pracodawcy |

---

#### Dlaczego Django

Django zostało wybrane jako framework backendowy dla REST API. W połączeniu z Django REST Framework pokrywa większość potrzeb:

- **ORM** — modele (`User`, `Job`, `Company`, `SavedVacancy`) opisane w klasach Python, Django sam tworzy tabele w PostgreSQL i zarządza migracjami
- **Autentykacja** — JWT przez Simple JWT + Google OAuth bez pisania od zera
- **Serializatory DRF** — walidacja JSON i serializacja danych napisana deklaratywnie
- **Integracja z Celery** — projekt Django stanowi podstawę dla workerów Celery, które uruchamiają scrapery w tle
- **Django Admin** — gotowy panel do zarządzania danymi bez pisania UI
- **Django Channels + daphne** — WebSocket dla czatu; `runserver` obsługuje HTTP i WebSocket jednocześnie

**Aplikacje Django:**

| Aplikacja | Odpowiada za |
|-----------|--------------|
| `users` | Konta, JWT i Google OAuth, profil i onboarding, CV, publiczne profile, kody e-mail, reset hasła, ustawienia |
| `jobs` | Oferty pracy, scrapery, wyszukiwanie, dopasowanie, integracja LLM, słownik umiejętności, parsowanie wynagrodzeń |
| `recruiting` | Kabinet rekrutera: własne oferty, aplikacje, oferty firmy, wyszukiwanie talentów, oferty dla kandydatów |
| `chat` | Rozmowy i wiadomości (REST + WebSocket) |
| `employers` | Starszy kabinet pracodawcy: matching kandydatów, zaproszenia, komenda `seed_demo` |
| `base` | Ustawienia Django, Celery, ASGI (HTTP + WebSocket) |

**Endpointy API:**

```
POST   /api/users/register/               Rejestracja
POST   /api/users/login/                  Logowanie, otrzymanie JWT
POST   /api/users/token/refresh/          Odświeżenie tokenu
POST   /api/users/google/                 Logowanie OAuth przez Google
POST   /api/users/change-password/        Zmiana hasła

GET/PUT  /api/users/onboarding/           Profil użytkownika
GET/PUT  /api/users/my-cv/                Tekst CV
PUT      /api/users/settings/             Ustawienia motywu
GET/POST /api/users/saved-vacancies/      Zapisane oferty
DELETE   /api/users/saved-vacancies/<id>/ Usuń zapisaną ofertę

GET  /api/jobs/                           Lista ofert
GET  /api/jobs/<id>/                      Szczegóły oferty
GET  /api/jobs/search/?q=&work_mode=      Wyszukiwanie (uruchamia scraper jeśli brak cache)
GET  /api/jobs/search/status/?q=          Status scrapowania
```

Pozostałe endpointy użytkownika:

```
GET        /api/users/me/                          Aktualne dane użytkownika (używane przy odświeżeniu strony)
PATCH      /api/users/settings/                    Także widoczność i „otwarty na oferty”
GET/PUT    /api/users/search-preference/           Preferowany tryb wyszukiwania
POST/DEL   /api/users/avatar/, /api/users/cover/   Avatar i okładka profilu
GET/POST   /api/users/posts/                       Posty w profilu (+ /posts/<id>/)
GET        /api/users/profiles/<user_id>/          Publiczny profil
POST       /api/users/password-reset/              Kod resetu hasła na e-mail
POST       /api/users/password-reset/confirm/      Nowe hasło z kodem
GET        /api/users/invitations/                 Zaproszenia od pracodawców
POST       /api/users/invitations/<id>/respond/    Odpowiedź na zaproszenie
```

Kabinet rekrutera (`/api/recruiting/`):

```
POST       register/, verify-email/, resend-code/   Rejestracja rekrutera i kod weryfikacyjny
GET/POST   my-jobs/        (+ my-jobs/<id>/)        Własne oferty (edycja PATCH, usunięcie DELETE)
GET/POST   applications/                            Aplikacje („Aplikuj bezpośrednio” — kandydat)
GET        jobs/<id>/candidates/?mode=classic|ai    Kandydaci do oferty
GET        candidates/?job_id=&source=&mode=&q=     Katalog kandydatów
GET        company-jobs/status/                     Status wyszukiwania ofert firmy
POST       company-jobs/refresh/                    Ponowne wyszukiwanie (z cooldownem)
GET        claims/?status=  (PATCH claims/<id>/)     Potwierdzanie znalezionych ofert firmy
POST       talent-search/                           Wyszukiwanie talentów
POST       offers/generate/                         Szkic oferty od AI
GET/POST   offers/         (+ offers/<id>/)         Wysyłka ofert; kandydat zmienia status
```

Czat (`/api/chat/`) i starszy kabinet pracodawcy (`/api/employers/`):

```
GET        /api/chat/conversations/                       Lista rozmów
GET/POST   /api/chat/conversations/<id>/messages/?after=  Wiadomości (odpytywanie) i wysyłka
POST       /api/chat/conversations/<id>/read/             Oznacz jako przeczytane
WS         /ws/chat/?token=<access>                       Strumień użytkownika (lista rozmów)
WS         /ws/chat/<id>/?token=<access>                  Nowe wiadomości w rozmowie

GET/POST   /api/employers/profile/                        Profil pracodawcy
GET        /api/employers/jobs/                           Oferty firmy (POST jobs/<id>/link/, unlink/)
GET        /api/employers/jobs/<id>/candidates/           Anonimowe karty kandydatów
POST       /api/employers/jobs/<id>/candidates/<id>/invite/   Zaproszenie
GET        /api/employers/jobs/<id>/candidates/<id>/profile/  Pełny profil (po akceptacji)
```

---

#### Jak działają scrapery

Projekt zawiera dwa niezależne scrapery dla polskich portali IT, które opierają się na wspólnej klasie i wykorzystują wielowątkowość w celu przyspieszenia działania.

##### Podstawowa architektura (`jobs/base_scraper.py` i `jobs/scraper_utils.py`)

Cała wspólna logika została przeniesiona do klasy bazowej `BaseScraper` oraz narzędzi pomocniczych (utils):

- **Wielowątkowość:** Do pobierania stron ze szczegółami ofert pracy wykorzystywany jest `ThreadPoolExecutor` (do 5 jednoczesnych wątków), co znacznie przyspiesza proces zbierania danych.
- **Odporność na błędy:** Zapytania sieciowe są wykonywane przez `get_robust_session()`, która automatycznie ponawia zapytanie (Retry) w przypadku otrzymania błędów (429, 500, 502, 503, 504).
- **Cache i statusy:** Proces wyszukiwania jest rejestrowany w `SearchQueryCache`. Każde zapytanie przechodzi przez statusy `pending`, `completed` lub `failed`.
- **Uniwersalny parsing:** Funkcje z `scraper_utils.py` odpowiadają za wyciąganie tagów (wyszukiwanie spośród ~40 technologii IT), określanie poziomu doświadczenia z tekstu (lata pracy i słowa kluczowe takie jak "senior" czy "junior"), parsowanie dat oraz standaryzację formatu pracy (Remote, Hybrid, On-site).
- **Zapis i deduplikacja:** Wszystkie zapisy do bazy danych przechodzą przez `save_to_db()` z wygenerowaniem hasha SHA256 z URL, aby uniknąć duplikatów. System automatycznie tworzy również wpisy dla nowych firm.

##### Scraper 1 — praca.pl (`jobs/scraper.py`)

**Docelowa strona:** `https://www.praca.pl`

**Algorytm:**

1. Tworzy URL wyszukiwania dla danego słowa kluczowego (np. `https://www.praca.pl/s-python.html?p=python`).
2. Przy pomocy `BeautifulSoup` parsuje stronę i za pomocą wyrażenia regularnego `^https://www\.praca\.pl/[^,]+_\d+\.html` wyciąga unikalne linki do ofert pracy.
3. Wielowątkowo otwiera każdą ofertę i pobiera dane za pomocą selektorów CSS (tytuł, firma, lokalizacja, wynagrodzenie, typ zatrudnienia).
4. Jeśli oferta zawiera pełny opis, przepuszcza go przez narzędzia (utils) w celu wyciągnięcia tagów i określenia `experience_level`.

##### Scraper 2 — theprotocol.it (`jobs/theprotocol_scraper.py`)

**Docelowa strona:** `https://theprotocol.it`

**Algorytm:**

1. Tworzy URL wyszukiwania (np. `https://theprotocol.it/praca?kw=python`).
2. Znajduje wszystkie linki zawierające `/szczegoly/praca/` i formuje pełne adresy URL.
3. Parsuje stronę oferty. Format pracy (Remote, Hybrid, On-site) jest określany bezpośrednio z tekstu opisu, jeśli zawiera on słowa takie jak "praca zdalna", "100% remote" itp.
4. Dane są przetwarzane przez podstawowe narzędzia; tagi i lata doświadczenia są wyciągane z ogólnego bloku tekstu oferty.

---

##### Uruchamianie scraperów przez Celery

Scrapery są zarządzane przez Celery i uruchamiane asynchronicznie. W nowej architekturze system wykorzystuje przetwarzanie równoległe (Celery `group`) oraz automatyczne rozszerzanie zapytań (np. wyszukiwanie "frontend" pod maską szuka również "react", "vue" itd.):

```
Użytkownik wyszukuje "frontend"
        ↓
Django rozszerza zapytanie (np. frontend, react, vue...) i sprawdza cache (SearchQueryCache)
        ↓
Jeśli cache jest nieaktualny lub go brakuje → status 'pending', Celery uruchamia scrape_all_sources_parallel_task
        ↓
Zadania (tasks) uruchamiają się RÓWNOLEGLE dla każdego słowa kluczowego i każdego źródła:
├── theprotocol_scraper("frontend")
├── praca_pl_scraper("frontend")
├── theprotocol_scraper("react")
└── ...
        ↓
Wyniki są zapisywane do bazy danych → cache zmienia status na 'completed' → frontend otrzymuje dane przez endpoint /search/status/
```

**Automatyczne uruchamianie** — Celery Beat uruchamia pełny cykl co 12 godzin dla bazowych słów kluczowych:

```
python, react, java, javascript, devops,
frontend, backend, fullstack, php, data
```

---

#### Integracja AI i LLM

Projekt wykorzystuje duże modele językowe (LLM) do inteligentnej analizy dopasowania między profilem użytkownika a ofertami pracy, a także do semantycznego rozszerzania zapytań wyszukiwania.

##### Architektura wielodostawcowa (Multi-provider)

Moduł sztucznej inteligencji został zaprojektowany przy użyciu wzorca Factory (`jobs/llm/factory.py`), co pozwala na dynamiczne przełączanie się między różnymi dostawcami bez zmiany głównej logiki biznesowej. Dostępne integracje:

- **Ollama** — do uruchamiania lokalnych modeli open-source (wysyła zapytania z wymuszonym `format: "json"`). Domyślny model: `llama3.2:3b`.
- **Anthropic** — integracja z modelami z rodziny Claude.
- **Gemini** — integracja z Google Gemini (używa `response_mime_type: "application/json"` dla ścisłego formatowania). Domyślny model: `gemini-flash-latest`.

Aktywny dostawca wybierany jest zmienną środowiskową `LLM_PROVIDER` (domyślnie `ollama`, patrz Krok 0 powyżej) — zmiana nie wymaga edycji kodu, tylko `.env`.

##### Inteligentne dopasowanie (AI Matching)

Jeśli użytkownik wyszukuje z parametrem `mode=ai`, system podłącza sztuczną inteligencję do głębokiej analizy dopasowania kandydata i oferty pracy (`jobs/services/ai_matcher.py`):

- **Analiza kontekstu:** LLM otrzymuje kompleksowy prompt, łączący profil użytkownika (rola, umiejętności, doświadczenie, format pracy, wynagrodzenie) i dane oferty (opis, wymagania, warunki).
- **Ustrukturyzowana odpowiedź:** Model zwraca wyłącznie obiekt JSON, zawierający dokładny procent dopasowania (`match_percent`), listy znalezionych i brakujących umiejętności, a także uzasadnienie oceny w 1-2 zdaniach (`reasoning`).
- **Wykonywanie równoległe:** Ocena ofert pracy odbywa się asynchronicznie przez `ThreadPoolExecutor` (w 5 wątkach), co zapobiega blokowaniu aplikacji przy masowej analizie wyników.
- **Niezawodność (mechanizm Fallback):** W przypadku błędu API lub nieprawidłowej odpowiedzi modelu (JSONDecodeError), system płynnie przełącza się na klasyczny algorytm dopasowywania tagów, aby użytkownik w każdym przypadku otrzymał wynik.

##### Rozszerzanie zapytań (Query Expansion)

W celu maksymalizacji zasięgu podczas scrapingu wykorzystywany jest serwis `jobs/services/query_expander.py`.

- AI analizuje rolę i umiejętności użytkownika, generując 3–5 krótkich, trafnych synonimów (po 1-2 słowa).
- Przykład: Zapytanie "data" może zostać rozszerzone do "data analyst", "BI specialist", "business analyst". Pozwala to scraperom zbierać oferty, które mogłyby zostać pominięte przy bezpośrednim wyszukiwaniu.
- Wbudowana walidacja odrzuca zbyt długie (powyżej 2 słów) lub zależne od lokalizacji frazy.

##### Klasyczne dopasowanie (Tag Matcher)

Bazowy algorytm (`jobs/services/tag_matcher.py`), który działa domyślnie w trybie `mode=classic` lub służy jako zabezpieczenie (fallback) dla AI:

- Oblicza bazowy scoring na podstawie części wspólnej (Set Intersection) umiejętności użytkownika i wyciągniętych tagów z oferty pracy.
- Przyznaje +10 punktów bonusowych, jeśli format pracy oferty pokrywa się z preferencjami kandydata.
- Koryguje ocenę na podstawie poziomu doświadczenia: +10 punktów za dokładne dopasowanie (np. middle == middle) lub -5 punktów za brak dopasowania.

##### AI po stronie rekrutera

- **Wyszukiwanie talentów** (`recruiting/services/query_parser.py`): LLM zamienia zapytanie rekrutera w języku naturalnym („senior Python, zdalnie, Django i AWS”) na kryteria — poziomy, formaty pracy, do 20 znormalizowanych umiejętności. Odpowiedź jest oczyszczana; przy błędzie lub braku umiejętności działa parsowanie słowami kluczowymi. Rekruter może poprawić kryteria w interfejsie.
- **Ranking kandydatów** (`recruiting/services/candidates.py`): bazowy wynik liczy formuła dopasowania tagów, a w trybie AI LLM ponownie ocenia 20 najlepszych. Pierwsze wywołanie jest próbą — jeśli się nie powiedzie, pozostałe są pomijane; cała ocena AI ma budżet 20 s. Każdy błąd zostawia wynik z formuły.
- **Szkice ofert** (`recruiting/services/offer_writer.py`): LLM pisze tytuł, warunki i treść oferty na podstawie oferty pracy lub kryteriów wyszukiwania; przy błędzie używany jest szablon (osobne sformułowania dla niezależnych rekruterów).
- **Matching pracodawcy** (`employers/services/`): filtr twardy (poziom, format, wynagrodzenie, wspólne umiejętności) → wynik 0–100 z wag (wymagane umiejętności 45, mile widziane 15, poziom 15, wynagrodzenie 10, format 5, zweryfikowane umiejętności 10) → korekta AI dla top 20 (±5 punktów) z krótkim podsumowaniem po polsku.
- **Słownik umiejętności i wynagrodzenia** (`jobs/services/skills.py`, `jobs/services/salary.py`): umiejętności z ofert i profili są normalizowane przy każdym zapisie, a widełki płacowe parsowane do `salary_min/max/currency`.

---

#### Jak działa autoryzacja przez Google

NextStep obsługuje logowanie przez Google OAuth 2.0. Użytkownik nie musi tworzyć hasła — wystarczy konto Google.

##### Krok 1 — Google Identity Services na frontendzie

Na stronie logowania ładowana jest biblioteka Google Identity Services (`accounts.google.id`). Przy wejściu na stronę inicjalizuje się przycisk "Sign in with Google":

```js
window.google.accounts.id.initialize({
  client_id: GOOGLE_CLIENT_ID,
  callback: handleGoogleResponse
});
window.google.accounts.id.renderButton(
  document.getElementById("google-btn-div"),
  { theme: "outline", size: "large", width: 400 }
);
```

Użytkownik klika przycisk → Google otwiera popup z wyborem konta → po wybraniu konta Google zwraca **JWT credential token** (id_token) podpisany przez Google.

##### Krok 2 — Weryfikacja tokenu na backendzie

Frontend wysyła id_token do backendu:

```
POST /api/users/google/
{ "token": "<id_token od Google>" }
```

Backend weryfikuje token biblioteką `google-auth`:

```python
idinfo = id_token.verify_oauth2_token(token, google_requests.Request(), CLIENT_ID)
email = idinfo['email']
first_name = idinfo.get('given_name', '')
last_name = idinfo.get('family_name', '')
```

`verify_oauth2_token` sprawdza podpis kryptograficzny Google, datę wygaśnięcia i `CLIENT_ID` — jeśli cokolwiek się nie zgadza, rzuca `ValueError` i zwracamy `400 Bad Request`.

##### Krok 3 — Tworzenie lub wyszukiwanie użytkownika

```
Token ważny → backend sprawdza, czy user z tym emailem już istnieje
       ↓
Istnieje → używamy go
       ↓
Nie istnieje → tworzymy nowe konto (username z prefixu email, set_unusable_password)
       ↓
Generujemy JWT (access + refresh) i zwracamy dane użytkownika
```

Nowy użytkownik stworzony przez Google **nie ma hasła** — `set_unusable_password()` blokuje logowanie przez klasyczny formularz email/hasło. Konto można obsługiwać wyłącznie przez Google.

Przy kolejnym logowaniu przez Google token znowu trafia do `verify_oauth2_token` — jeśli email już jest w bazie, użytkownik po prostu dostaje nowe tokeny JWT.

##### Krok 4 — Frontend przechowuje tokeny

Po odpowiedzi `200 OK`:

```js
localStorage.setItem('access_token', data.access);
localStorage.setItem('refresh_token', data.refresh);
```

Od tej chwili wszystkie zapytania do API lecą z nagłówkiem `Authorization: Bearer <access_token>` — tak samo jak przy logowaniu przez email.

> Po odświeżeniu strony frontend pobiera świeże dane użytkownika z `GET /api/users/me/` (motyw, preferencje wyszukiwania, zapisane oferty), a nie z kopii w `localStorage`.

---

#### Kabinet rekrutera

Aplikacja `recruiting` obsługuje rekruterów — od rejestracji po rozmowę z kandydatem.

1. **Rejestracja i role.** Rekruter rejestruje się przez `POST /api/recruiting/register/`. Domena e-mail decyduje o rodzaju konta: firmowa → rekruter firmy (musi potwierdzić 6-cyfrowy kod: ważny 15 min, 5 prób, ponowne wysłanie co 60 s), publiczna (gmail.com itp.) → niezależny rekruter. Kody są przechowywane wyłącznie jako HMAC.
2. **Własne oferty i „Aplikuj bezpośrednio”.** Rekruter publikuje oferty w NextStep; kandydat aplikuje jednym kliknięciem (ponowna aplikacja jest odrzucana). Rekruter widzi listę kandydatów do oferty w rankingu klasycznym lub AI.
3. **Oferty firmy.** Po weryfikacji e-maila zadanie Celery uruchamia oba scrapery z nazwą firmy i dopasowuje znalezione oferty (z normalizacją nazw, form prawnych i cudzysłowów). Rekruter potwierdza lub odrzuca każdą z nich. Ponieważ nazwa firmy jest deklarowana samodzielnie, potwierdzone oferty liczą się dopiero po zatwierdzeniu firmy przez administratora w Django Admin.
4. **Wyszukiwanie talentów.** Zapytanie w języku naturalnym → kryteria (LLM lub słowa kluczowe) → ranking kandydatów. Pula kandydatów to osoby, które aplikowały na oferty rekrutera, oraz kandydaci z włączoną opcją „otwarty na oferty”.
5. **Oferty dla kandydatów.** Szkic od AI (lub z szablonu), wysyłka do maks. 50 kandydatów naraz, jedna aktywna oferta na parę kandydat + oferta pracy. Wysłanie oferty otwiera rozmowę w czacie. Kandydat akceptuje lub odrzuca ofertę.

Wywołania korzystające z LLM, kody e-mail, oferty i wiadomości mają osobne limity (DRF throttling, patrz Krok 0).

#### Czat w czasie rzeczywistym

Rozmowę otwiera wyłącznie oferta od rekrutera. Wiadomości wysyła się zawsze przez REST (`POST .../messages/`), a WebSocket (Django Channels) służy tylko do natychmiastowego dostarczania:

- `ws/chat/<id>/?token=<access>` — nowe wiadomości w otwartej rozmowie (`message.new`), tylko dla uczestników;
- `ws/chat/?token=<access>` — strumień użytkownika (`conversation.updated`): podgląd ostatniej wiadomości i liczba nieprzeczytanych na liście rozmów.

Token JWT jest sprawdzany przy handshake, a origin musi być na liście `CORS_ALLOWED_ORIGINS`. Frontend otwiera gniazda dopiero po udanym zapytaniu REST (świeży token). Gdy gniazdo nie działa, odpytuje serwer co 4 s i próbuje połączyć się ponownie co 15 s. W Dockerze warstwą kanałów jest Redis (`CHANNELS_REDIS_URL`), lokalnie — pamięć procesu. Na produkcji: `daphne -b 0.0.0.0 -p 8000 base.asgi:application`.

#### Prywatność i AI Act

- Rekruter i pracodawca widzą tylko anonimowe karty kandydatów (`Kandydat #<id>`, poziom, umiejętności, dopasowanie). Imię, e-mail, CV i oczekiwania płacowe są widoczne dopiero, gdy kandydat zaaplikował na ofertę rekrutera lub zaakceptował jego ofertę (odrzucenie oferty ponownie je ukrywa). W starszym kabinecie pracodawcy — po akceptacji zaproszenia i tylko dopóki kandydat jest widoczny dla pracodawców.
- Do LLM nigdy nie trafiają imię, e-mail, tekst CV ani identyfikatory użytkowników — tylko umiejętności, poziom, formaty i wynagrodzenie.
- Każda odpowiedź AI zawiera `ai_disclaimer`: „AI tylko rekomenduje — decyzję podejmuje człowiek.” (EU AI Act).
- Osoby spoza rozmowy dostają 403, a zapytanie o kandydatów do cudzej oferty — 404.

---

#### Stos technologiczny

| Warstwa | Technologia | Po co |
|---------|------------|-------|
| Frontend | React 18 | SPA z dynamicznym UI |
| Style | CSS (custom) | Własny system designu |
| Backend | Django 5 + DRF | REST API + ORM + Auth |
| Baza danych | PostgreSQL 14 | Przechowywanie ofert i użytkowników |
| Kolejka zadań | Celery + Redis | Scrapery działające w tle |
| Scrapery | BeautifulSoup4 + requests | Pobieranie ofert ze stron |
| Autentykacja | JWT + Google OAuth | Logowanie przez email i Google |
| Infrastruktura | Docker Compose + Nginx | Lokalny deployment całego stosu |
| WebSocket | Django Channels + daphne (+ Redis) | Czat w czasie rzeczywistym |
| AI | Ollama / Anthropic / Gemini | Dopasowanie, wyszukiwanie talentów, szkice ofert |
| Testy | pytest + factory_boy, Playwright | Testy backendu i scenariusze e2e (`frontend/e2e/`) |
| Dev stand | SQLite | Praca lokalna bez Postgresa, Celery i Redisa |

#### Struktura projektu

```
NextStep/
├── .vscode/
│   └── settings.json
├── backend/
│   ├── Dockerfile
│   ├── pytest.ini
│   ├── requirements.txt
│   └── src/
│       ├── manage.py
│       ├── conftest.py          # Wspólne fixtury pytest
│       ├── .env
│       ├── celerybeat-schedule
│       ├── celerybeat-schedule.bak
│       ├── celerybeat-schedule.dir
│       ├── api/              # Dodatkowe endpointy API
│       │   ├── migrations/
│       │   ├── admin.py
│       │   ├── apps.py
│       │   ├── models.py
│       │   ├── serializers.py
│       │   ├── tests.py
│       │   ├── urls.py
│       │   └── views.py
│       ├── base/              # Ustawienia Django, Celery
│       │   ├── asgi.py
│       │   ├── celery.py
│       │   ├── settings.py
│       │   ├── urls.py
│       │   └── wsgi.py
│       ├── chat/               # Czat: rozmowy, wiadomości, WebSocket
│       │   ├── tests/
│       │   ├── consumers.py     # Konsumenci WebSocket
│       │   ├── models.py
│       │   ├── routing.py       # ws/chat/, ws/chat/<id>/
│       │   ├── services.py      # Zapis wiadomości + push
│       │   ├── urls.py
│       │   ├── views.py
│       │   └── ws_auth.py       # JWT przy handshake
│       ├── employers/          # Starszy kabinet pracodawcy: matching, zaproszenia
│       │   ├── management/commands/seed_demo.py   # Dane demo
│       │   ├── services/
│       │   │   ├── dispatch.py
│       │   │   ├── matching.py
│       │   │   ├── rerank.py          # Korekta AI top 20
│       │   │   └── verified_skills.py # SkillProof (punkt podłączenia)
│       │   ├── tests/
│       │   ├── models.py
│       │   ├── permissions.py
│       │   ├── signals.py
│       │   ├── tasks.py
│       │   ├── urls.py
│       │   └── views.py
│       ├── jobs/               # Oferty pracy, scrapery, zadania Celery
│       │   ├── migrations/
│       │   ├── tests/
│       │   ├── llm/            # Integracja AI — wzorzec Factory, dostawcy LLM
│       │   │   ├── base.py
│       │   │   ├── factory.py
│       │   │   └── providers.py
│       │   ├── services/       # AI matching, tag matcher, query expander
│       │   │   ├── ai_matcher.py
│       │   │   ├── matching.py
│       │   │   ├── query_expander.py
│       │   │   ├── salary.py      # Parsowanie wynagrodzeń
│       │   │   ├── skills.py      # Słownik umiejętności
│       │   │   └── tag_matcher.py
│       │   ├── management/commands/backfill_company_logos.py
│       │   ├── admin.py
│       │   ├── apps.py
│       │   ├── base_scraper.py
│       │   ├── models.py
│       │   ├── pagination.py
│       │   ├── scraper.py
│       │   ├── scraper_utils.py
│       │   ├── serializers.py
│       │   ├── tasks.py
│       │   ├── theprotocol_scraper.py
│       │   ├── urls.py
│       │   └── views.py
│       ├── recruiting/         # Kabinet rekrutera
│       │   ├── services/       # Kandydaci, oferty firmy, wyszukiwanie talentów, oferty
│       │   │   ├── candidates.py
│       │   │   ├── company.py
│       │   │   ├── company_search.py
│       │   │   ├── email_domains.py
│       │   │   ├── jobs.py
│       │   │   ├── offer_writer.py
│       │   │   ├── offers.py
│       │   │   └── query_parser.py
│       │   ├── tests/
│       │   ├── models.py
│       │   ├── serializers.py
│       │   ├── tasks.py
│       │   ├── urls.py
│       │   └── views.py
│       └── users/              # Autentykacja, profile, zapisane oferty
│           ├── migrations/
│           ├── tests/
│           │   ├── factories.py
│           │   ├── test_auth.py
│           │   └── test_google_oauth.py
│           ├── admin.py
│           ├── apps.py
│           ├── backends.py
│           ├── code_responses.py
│           ├── models.py
│           ├── pagination.py
│           ├── permissions.py   # IsCandidate, IsRecruiter, IsCompanyRecruiter
│           ├── services/        # Konta, kody e-mail
│           ├── serializers.py
│           ├── tasks.py
│           ├── urls.py
│           └── views.py
├── design/                    # Ekrany referencyjne v5 (jasne i ciemne)
├── docs/screenshots/          # Zrzuty ekranu do README
├── frontend/
│   ├── assets/
│   │   ├── logo.png
│   │   └── logo.svg
│   ├── e2e/run_e2e.mjs      # Testy e2e (Playwright)
│   ├── uploads/
│   ├── api.js               # Klient API (JWT)
│   ├── app.html             # Aplikacja
│   ├── app.jsx              # Główny komponent
│   ├── config.js            # API_BASE i CHAT_WS_URL
│   ├── components.jsx       # Wielokrotnie używane komponenty
│   ├── data.js
│   ├── index.html           # Strona startowa
│   ├── landing.css, landing.js, support.js
│   ├── mocks.js             # Tryb mock = kontrakt API
│   ├── NextStep.html        # Punkt wejścia
│   ├── pages-app.jsx        # Strony aplikacji
│   ├── pages-chat.jsx       # Czat
│   ├── pages-employer.jsx   # Kabinet pracodawcy
│   ├── pages-offers.jsx     # Oferty (kandydat i rekruter)
│   ├── pages-vacancies.jsx  # Oferty rekrutera
│   ├── pages-auth.jsx       # Strony autoryzacji
│   └── styles.css           # Globalne style
├── CLAUDE.md                  # Wskazówki dla agentów AI
├── DESIGN.md                  # System designu
├── TODO.md                    # Zrobione i do zrobienia
├── recruiter-cabinet-plan.md  # Plan kabinetu rekrutera
├── docker-compose.yml
├── package.json
└── README.md
```

---

## 🇬🇧 English version

A web application for searching IT job offers with personalized recommendations. The system automatically scrapes Polish job boards, matches job offers to the user's profile, and displays the best-matching proposals.

#### Table of contents

- [Running the project](#running-the-project)
  - [Requirements](#requirements)
  - [Step 0 — Configure environment variables](#step-0--configure-environment-variables)
  - [Step 1 — Start Docker Desktop](#step-1--start-docker-desktop)
  - [Step 2 — Start the containers](#step-2--start-the-containers)
  - [Step 3 — Run migrations](#step-3--run-migrations)
  - [Step 4 — Create a superuser (optional)](#step-4--create-a-superuser-optional)
  - [Step 5 — Run the tests (optional)](#step-5--run-the-tests-optional)
  - [Step 6 — Load demo data (optional)](#step-6--load-demo-data-optional)
  - [Done](#done)
  - [Running without Docker (dev stand)](#running-without-docker-dev-stand)
- [Screenshots](#screenshots)
- [Project overview](#project-overview)
  - [What is NextStep](#what-is-nextstep)
  - [Why React](#why-react)
  - [Why Django](#why-django)
  - [How the scrapers work](#how-the-scrapers-work)
  - [AI & LLM Integration](#ai--llm-integration)
  - [How Google authorization works](#how-google-authorization-works)
  - [Recruiter cabinet](#recruiter-cabinet)
  - [Real-time chat](#real-time-chat)
  - [Privacy and the AI Act](#privacy-and-the-ai-act)
  - [Tech stack](#tech-stack)
  - [Project structure](#project-structure)

---

### Running the project

#### Requirements

- [Docker Desktop](https://www.docker.com/products/docker-desktop/)

#### Step 0 — Configure environment variables

This step is **optional** — the project starts without a `.env` file (with defaults; AI features then take their fallback paths). To provide LLM, Google or SMTP keys, create a `.env` file in `backend/src/`; `docker-compose.yml` loads it automatically:

```env
# Database (defaults from docker-compose.yml)
DB_NAME=nextstep_db
DB_USER=postgres
DB_PASSWORD=postgres
DB_HOST=db
DB_PORT=5432

# AI (LLM) integration — see the "AI & LLM Integration" section
LLM_PROVIDER=ollama          # ollama | anthropic | gemini
OLLAMA_BASE_URL=http://ollama:11434
OLLAMA_MODEL=llama3.2:3b
GEMINI_API_KEY=
GEMINI_MODEL=gemini-flash-latest
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=claude-haiku-5-5

# Google OAuth login — see the "How Google authorization works" section
CLIENT_ID=

# E-mail over SMTP (optional). Without these variables e-mail codes are printed to the server console.
EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST=
EMAIL_PORT=587
EMAIL_HOST_USER=
EMAIL_HOST_PASSWORD=
EMAIL_USE_TLS=true
DEFAULT_FROM_EMAIL=

# Limits (optional, defaults shown)
# sign-up, password reset, e-mail codes
EMAIL_CODES_THROTTLE=30/hour
# AI candidate search
TALENT_SEARCH_THROTTLE=60/hour
# offers sent by recruiters
OFFERS_THROTTLE=30/hour
# chat messages sent
CHAT_MESSAGES_THROTTLE=120/minute
# seconds between manual refreshes of company jobs
RECRUITER_REFRESH_COOLDOWN=300
```

> If `LLM_PROVIDER` is not set, `ollama` is used by default. Using Anthropic/Gemini requires the corresponding provider's API key.

> `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND` and `CHANNELS_REDIS_URL` (the WebSocket channel layer) are already set by `docker-compose.yml`. Without `CHANNELS_REDIS_URL` an in-memory layer is used (enough for a single process such as `runserver`).

> **Where to get the Google Client ID:** go to the [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create (or select) a project, then **Create Credentials → OAuth client ID** of type *Web application*. Add `http://localhost:5500` as an *Authorized JavaScript origin*. Paste the resulting Client ID into both the backend `.env` (the `CLIENT_ID` variable) and the frontend (the `GOOGLE_CLIENT_ID` constant in `frontend/pages-auth.jsx`), since the same identifier is used on both sides — see [How Google authorization works](#how-google-authorization-works).

#### Step 1 — Start Docker Desktop

Make sure Docker Desktop is running (the whale icon in the menu bar).

#### Step 2 — Start the containers

```bash
docker-compose up --build
```

This is the only command needed to run the whole project. Wait until all services have started — you'll see logs from `db`, `redis`, `migrate`, `api`, `celery`, `celery-beat`, and `frontend`. The one-shot `migrate` service runs the migrations and loads the demo data itself; `api`, `celery` and `celery-beat` start only after it.

> A local LLM (Ollama) is optional: `docker-compose --profile ollama up --build` also starts the `ollama` service and pulls the `llama3.2:3b` model on the first start (several GB). Then set `LLM_PROVIDER=ollama` in `.env`.

> To start without demo data: `SEED_DEMO=0 docker-compose up --build`.

#### Step 3 — Run migrations

Migrations run **automatically** on every `docker-compose up` (the `migrate` service). To run them by hand if needed — in a new terminal, while the containers are running:

```bash
docker-compose exec api python manage.py migrate
```

#### Step 4 — Create a superuser (optional)

To get access to the Django Admin panel:

```bash
docker-compose exec api python manage.py createsuperuser
```

The panel is available at `http://localhost:8000/admin/`.

#### Step 5 — Run the tests (optional)

```bash
docker-compose exec api pytest
```

The tests (`test_auth.py`, `test_google_oauth.py`, and others) use data factories (`factories.py`) and the configuration from `pytest.ini`.

The tests can also run locally, without Docker or Postgres (SQLite), from `backend/src`:

```bash
DB_ENGINE=sqlite python -m pytest -c ../pytest.ini
```

They cover, among others, authentication, e-mail codes, the recruiter cabinet, candidate data privacy, and the REST and WebSocket chat.

#### Step 6 — Load demo data (optional)

Demo data is loaded **automatically** on `docker-compose up` (unless `SEED_DEMO=0` is set). By hand:

```bash
docker-compose exec api python manage.py seed_demo
```

The command is idempotent (safe to run repeatedly) and refuses to run when `DEBUG=False`. It creates demo accounts (the shared password is the `DEMO_PASSWORD` constant in `backend/src/employers/management/commands/seed_demo.py`):

| E-mail | Role |
|--------|------|
| `admin@nextstep.local` | administrator (Django Admin) |
| `candidate@nextstep.local` | candidate with an invitation and an offer from a recruiter (open chat) |
| `cand01..cand11@nextstep.local` | additional candidates |
| `recruiter@nextstep.local` | company recruiter (Acme Software, company approved) |
| `indie-recruiter@nextstep.local` | independent recruiter |
| `employer@nextstep.local` | verified employer (Acme Software, legacy cabinet) |
| `pending@nextstep.local` | unverified employer |

#### Done

| Service | Address |
|---------|---------|
| Frontend (landing) | http://localhost:5500 |
| App | http://localhost:5500/app.html |
| Backend API | http://localhost:8000 |
| Django Admin | http://localhost:8000/admin/ |
| Chat WebSocket | ws://localhost:8000/ws/chat/ |
| Database | localhost:5432 |
| Redis | localhost:6380 |
| Ollama (`--profile ollama`) | localhost:11434 |

> On subsequent runs `docker-compose up` is enough — new migrations are applied automatically. `docker-compose down -v` also deletes the database.

#### Running without Docker (dev stand)

Local work does not need Postgres, Celery or Redis: the backend runs on SQLite, background tasks run without a broker (or are skipped), and the chat uses an in-memory channel layer.

```bash
# Backend
cd backend
python -m venv .venv && source .venv/bin/activate    # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cd src
export DB_ENGINE=sqlite                              # PowerShell: $env:DB_ENGINE='sqlite'
python manage.py migrate
python manage.py seed_demo
python manage.py runserver 8000                      # HTTP + WebSocket (daphne)

# Frontend (in a second terminal, from the project root)
cd frontend
python -m http.server 5500
```

Then open http://localhost:5500/app.html.

- `DB_ENGINE=sqlite` must be set in the same terminal that runs `runserver`/`seed_demo` — otherwise Django uses Postgres from `backend/src/.env`.
- E-mail codes (recruiter verification, password reset) are printed in the `runserver` console.
- To test without spending the LLM quota, point it at a server that doesn't exist: `export LLM_PROVIDER=ollama OLLAMA_BASE_URL=http://127.0.0.1:9` — every AI feature then takes its fallback path.
- The frontend's API address is set only in `frontend/config.js` (`window.API_BASE`).

---

### Screenshots

**Landing page** — start page with the new logo and product pitch
<img src="docs/screenshots/01-landing.png" alt="Landing page" width="100%" />

**LoginPage** — login / sign-up via email or Google OAuth
<img src="docs/screenshots/02-login.png" alt="LoginPage" width="100%" />

**OnboardingPage — step 1** — role and experience level
<img src="docs/screenshots/03-onboarding.png" alt="OnboardingPage — step 1" width="100%" />

**OnboardingPage — step 3** — work format and expected salary
<img src="docs/screenshots/04-onboarding-format.png" alt="OnboardingPage — step 3" width="100%" />

**HomePage** — dashboard: stats, to-do list, best new offers, profile
<img src="docs/screenshots/05-home.png" alt="HomePage" width="100%" />

**SearchPage** — search (AI / keywords), filters, `MatchMeter`
<img src="docs/screenshots/06-search.png" alt="SearchPage" width="100%" />

**Opened offer** — match with rationale, salary, skills, application status
<img src="docs/screenshots/08-job.png" alt="Opened offer" width="100%" />

**Recommendations** — full-screen one-by-one offer review with keyboard shortcuts
<img src="docs/screenshots/13-recommendations.png" alt="Recommendations" width="100%" />

**Applications (SavedPage)** — saved offers and application statuses
<img src="docs/screenshots/09-saved.png" alt="Applications (SavedPage)" width="100%" />

**ProfilePage** — profile completeness and matching data
<img src="docs/screenshots/10-profile.png" alt="ProfilePage" width="100%" />

**SettingsPage — light theme** — saved searches, notifications, account
<img src="docs/screenshots/11-settings-light.png" alt="SettingsPage — light theme" width="100%" />

**SettingsPage — dark theme**
<img src="docs/screenshots/12-settings-dark.png" alt="SettingsPage — dark theme" width="100%" />

**Main application flow (demo, previous design)** — login → onboarding → search → results → save an offer + theme switching

https://github.com/user-attachments/assets/6d276c6a-6bd5-4d2f-b229-92320141d58d

---

### Project overview

#### What is NextStep

NextStep is an SPA with a Django REST API backend. The user registers, fills out a profile (role, skills, experience, work format, expected salary), and the system then searches for matching IT job offers on Polish job boards and displays them with a match percentage.

The platform is two-sided — besides candidates it serves recruiters:

| Role | What they can do |
|------|------------------|
| **Candidate** | Job search and recommendations, saved jobs and application statuses, "Apply directly" to jobs published on NextStep, a public profile (avatar, cover, bio, CV, posts), an "open to offers" toggle, replying to offers and invitations, chat with a recruiter |
| **Company recruiter** | Sign-up with a company e-mail and a verification code, own jobs, automatic search for the company's jobs on job boards, candidates for a job, talent search, offers to candidates, chat |
| **Independent recruiter** | Same as a company recruiter, but without company jobs (signs up with a public e-mail address) |
| **Employer** (legacy cabinet) | Linking company jobs, anonymous candidate cards with a match score, invitations to a test or an interview |
| **Administrator** | Django Admin: employer verification, approving recruiters' companies |

The role is chosen at sign-up and cannot be changed later (one e-mail = one role). Whether a recruiter is a company or an independent recruiter is decided by the e-mail domain.

The interface is in Polish and has light and dark themes.

---

#### Why React

React was chosen to build the SPA — the user sees a single page that updates dynamically without reloading.

- The interface consists of many states: search with filters, job listing, opened card, saved offers, profile — React handles all of this without unnecessary complexity via `useState`/`useEffect`
- Components are reusable: `JobCard`, `MatchMeter`, `Chip`, `Toast` are written once and used across different pages
- Asynchronous work with the API — a search sends a request, React shows a loader, then swaps in the results without reloading the page

React is loaded via CDN with no bundler (Webpack/Vite). JSX is transpiled directly in the browser by Babel Standalone.

- `index.html` — the landing page (including the "Dla rekruterów" page for recruiters), `app.html` — the app.
- `config.js` — the only place with the API address (`window.API_BASE`) and the chat WebSocket address (`window.CHAT_WS_URL`).
- `api.js` — the API client (JWT, token refresh); `mocks.js` — mock mode and, at the same time, the recruiter cabinet API contract (response shapes, error codes).
- The look is described in `DESIGN.md` (colors, fonts, components, screens); the v5 reference screens live in `design/` (light `X.dc.html`, dark `X-ciemny.dc.html`).

**Application pages:**

| Page | Description |
|------|-------------|
| LoginPage | Login / registration via email or Google OAuth |
| OnboardingPage | Filling out the profile: role, skills, experience, format, salary |
| HomePage | Dashboard — statistics, top offer, recommendations |
| SearchPage | Search with filters (format, employment type, salary, experience) |
| SavedPage | Saved job offers |
| ProfilePage | Profile overview and CV upload |
| SettingsPage | Theme (dark/light), logout |
| RecommendationsFeed | Full-screen, one-by-one review of recommendations |
| JobPage | Opened job: match, salary, skills, "Apply directly" |
| PublicProfilePage | Public profile: avatar, cover, bio, CV, posts |
| InvitationsPage | Invitations from employers (candidate) |
| CandidateOffersPage | Offers from recruiters: accept or decline (candidate) |
| ChatPage | Candidate–recruiter chat (WebSocket with polling fallback) |
| MyJobsPage | The recruiter's own jobs: create, edit, close |
| RecruiterCompanyJobsPage | Company jobs found on job boards, to confirm |
| JobCandidatesPage | Candidates for a job (classic or AI ranking) |
| CandidatesCatalogPage | The recruiter's candidate catalog |
| TalentSearchPage | Talent search with a natural-language query |
| RecruiterOffersPage | Generating and sending offers, their statuses |
| CompanyProfilePage, CompanyJobsPage, CandidatesPage | Legacy employer cabinet |

---

#### Why Django

Django was chosen as the backend framework for the REST API. Combined with Django REST Framework, it covers most of the needs:

- **ORM** — models (`User`, `Job`, `Company`, `SavedVacancy`) are described as Python classes; Django creates the PostgreSQL tables itself and manages migrations
- **Authentication** — JWT via Simple JWT + Google OAuth without writing it from scratch
- **DRF serializers** — JSON validation and data serialization written declaratively
- **Celery integration** — the Django project is the foundation for Celery workers that run the scrapers in the background
- **Django Admin** — a ready-made panel for managing data without writing a UI
- **Django Channels + daphne** — WebSocket for the chat; `runserver` serves HTTP and WebSocket at the same time

**Django apps:**

| App | Responsible for |
|-----|-----------------|
| `users` | Accounts, JWT and Google OAuth, profile and onboarding, CV, public profiles, e-mail codes, password reset, settings |
| `jobs` | Job offers, scrapers, search, matching, LLM integration, skill dictionary, salary parsing |
| `recruiting` | Recruiter cabinet: own jobs, applications, company jobs, talent search, offers to candidates |
| `chat` | Conversations and messages (REST + WebSocket) |
| `employers` | Legacy employer cabinet: candidate matching, invitations, the `seed_demo` command |
| `base` | Django settings, Celery, ASGI (HTTP + WebSocket) |

**API endpoints:**

```
POST   /api/users/register/               Registration
POST   /api/users/login/                  Login, obtain JWT
POST   /api/users/token/refresh/          Refresh token
POST   /api/users/google/                 Google OAuth login
POST   /api/users/change-password/        Change password

GET/PUT  /api/users/onboarding/           User profile
GET/PUT  /api/users/my-cv/                CV text
PUT      /api/users/settings/             Theme settings
GET/POST /api/users/saved-vacancies/      Saved offers
DELETE   /api/users/saved-vacancies/<id>/ Delete a saved offer

GET  /api/jobs/                           List of offers
GET  /api/jobs/<id>/                      Offer details
GET  /api/jobs/search/?q=&work_mode=      Search (triggers a scraper if no cache)
GET  /api/jobs/search/status/?q=          Scraping status
```

Other user endpoints:

```
GET        /api/users/me/                          Current user data (used on page reload)
PATCH      /api/users/settings/                    Also visibility and "open to offers"
GET/PUT    /api/users/search-preference/           Preferred search mode
POST/DEL   /api/users/avatar/, /api/users/cover/   Profile avatar and cover
GET/POST   /api/users/posts/                       Profile posts (+ /posts/<id>/)
GET        /api/users/profiles/<user_id>/          Public profile
POST       /api/users/password-reset/              Password reset code by e-mail
POST       /api/users/password-reset/confirm/      New password with the code
GET        /api/users/invitations/                 Invitations from employers
POST       /api/users/invitations/<id>/respond/    Reply to an invitation
```

Recruiter cabinet (`/api/recruiting/`):

```
POST       register/, verify-email/, resend-code/   Recruiter sign-up and verification code
GET/POST   my-jobs/        (+ my-jobs/<id>/)        Own jobs (edit with PATCH, delete with DELETE)
GET/POST   applications/                            Applications ("Apply directly" — candidate)
GET        jobs/<id>/candidates/?mode=classic|ai    Candidates for a job
GET        candidates/?job_id=&source=&mode=&q=     Candidate catalog
GET        company-jobs/status/                     Status of the company job search
POST       company-jobs/refresh/                    Search again (with a cooldown)
GET        claims/?status=  (PATCH claims/<id>/)     Confirming the company jobs found
POST       talent-search/                           Talent search
POST       offers/generate/                         AI offer draft
GET/POST   offers/         (+ offers/<id>/)         Sending offers; the candidate changes the status
```

Chat (`/api/chat/`) and the legacy employer cabinet (`/api/employers/`):

```
GET        /api/chat/conversations/                       List of conversations
GET/POST   /api/chat/conversations/<id>/messages/?after=  Messages (polling) and sending
POST       /api/chat/conversations/<id>/read/             Mark as read
WS         /ws/chat/?token=<access>                       User stream (conversation list)
WS         /ws/chat/<id>/?token=<access>                  New messages in a conversation

GET/POST   /api/employers/profile/                        Employer profile
GET        /api/employers/jobs/                           Company jobs (POST jobs/<id>/link/, unlink/)
GET        /api/employers/jobs/<id>/candidates/           Anonymous candidate cards
POST       /api/employers/jobs/<id>/candidates/<id>/invite/   Invitation
GET        /api/employers/jobs/<id>/candidates/<id>/profile/  Full profile (after acceptance)
```

---

#### How the scrapers work

The project contains two independent scrapers for Polish IT job boards, built on a shared base class and using multithreading to speed up execution.

##### Base architecture (`jobs/base_scraper.py` and `jobs/scraper_utils.py`)

All shared logic has been moved into the `BaseScraper` base class and helper utilities:

- **Multithreading:** Fetching job-offer detail pages uses a `ThreadPoolExecutor` (up to 5 concurrent threads), significantly speeding up data collection.
- **Fault tolerance:** Network requests go through `get_robust_session()`, which automatically retries requests on errors (429, 500, 502, 503, 504).
- **Cache and statuses:** The search process is tracked in `SearchQueryCache`. Each query goes through the statuses `pending`, `completed`, or `failed`.
- **Universal parsing:** Functions in `scraper_utils.py` handle tag extraction (searching among ~40 IT technologies), determining the experience level from text (years of experience and keywords like "senior" or "junior"), date parsing, and standardizing the work format (Remote, Hybrid, On-site).
- **Saving and deduplication:** All database writes go through `save_to_db()`, which generates a SHA256 hash of the URL to avoid duplicates. The system also automatically creates entries for new companies.

##### Scraper 1 — praca.pl (`jobs/scraper.py`)

**Target site:** `https://www.praca.pl`

**Algorithm:**

1. Builds a search URL for the given keyword (e.g. `https://www.praca.pl/s-python.html?p=python`).
2. Parses the page with `BeautifulSoup` and extracts unique job-offer links using the regular expression `^https://www\.praca\.pl/[^,]+_\d+\.html`.
3. Opens each offer using multiple threads and extracts data via CSS selectors (title, company, location, salary, employment type).
4. If the offer contains a full description, it is passed through the utilities to extract tags and determine `experience_level`.

##### Scraper 2 — theprotocol.it (`jobs/theprotocol_scraper.py`)

**Target site:** `https://theprotocol.it`

**Algorithm:**

1. Builds a search URL (e.g. `https://theprotocol.it/praca?kw=python`).
2. Finds all links containing `/szczegoly/praca/` and builds the full URLs.
3. Parses the offer page. The work format (Remote, Hybrid, On-site) is determined directly from the description text if it contains words such as "praca zdalna" ("remote work"), "100% remote", etc.
4. The data is processed through the base utilities; tags and years of experience are extracted from the general text block of the offer.

---

##### Running the scrapers via Celery

The scrapers are managed by Celery and run asynchronously. In the new architecture, the system uses parallel processing (Celery `group`) and automatic query expansion (e.g. a search for "frontend" also searches under the hood for "react", "vue", etc.):

```
User searches for "frontend"
        ↓
Django expands the query (e.g. frontend, react, vue...) and checks the cache (SearchQueryCache)
        ↓
If the cache is stale or missing → status 'pending', Celery runs scrape_all_sources_parallel_task
        ↓
Tasks run IN PARALLEL for each keyword and each source:
├── theprotocol_scraper("frontend")
├── praca_pl_scraper("frontend")
├── theprotocol_scraper("react")
└── ...
        ↓
Results are saved to the database → cache status changes to 'completed' → the frontend receives data via the /search/status/ endpoint
```

**Automatic runs** — Celery Beat runs a full cycle every 12 hours for the base keywords:

```
python, react, java, javascript, devops,
frontend, backend, fullstack, php, data
```

---

#### AI & LLM Integration

The project uses large language models (LLMs) for intelligent match analysis between the user's profile and job offers, as well as for semantic search-query expansion.

##### Multi-provider architecture

The AI module is designed using the Factory pattern (`jobs/llm/factory.py`), which allows dynamically switching between different providers without changing the core business logic. Available integrations:

- **Ollama** — for running local open-source models (sends requests with `format: "json"` enforced). Default model: `llama3.2:3b`.
- **Anthropic** — integration with models from the Claude family.
- **Gemini** — integration with Google Gemini (uses `response_mime_type: "application/json"` for strict formatting). Default model: `gemini-flash-latest`.

The active provider is selected via the `LLM_PROVIDER` environment variable (defaults to `ollama`, see Step 0 above) — switching it requires no code changes, only editing `.env`.

##### AI Matching

If the user searches with the `mode=ai` parameter, the system engages AI for an in-depth analysis of the match between the candidate and a job offer (`jobs/services/ai_matcher.py`):

- **Context analysis:** The LLM receives a comprehensive prompt combining the user's profile (role, skills, experience, work format, salary) and offer data (description, requirements, conditions).
- **Structured response:** The model returns only a JSON object containing the exact match percentage (`match_percent`), lists of found and missing skills, and a 1–2 sentence rationale (`reasoning`).
- **Parallel execution:** Job-offer scoring is done asynchronously via a `ThreadPoolExecutor` (5 threads), which prevents the application from blocking during bulk analysis of results.
- **Reliability (fallback mechanism):** If there is an API error or an invalid model response (JSONDecodeError), the system seamlessly falls back to the classic tag-matching algorithm, so the user always gets a result.

##### Query Expansion

To maximize scraping coverage, the `jobs/services/query_expander.py` service is used.

- AI analyzes the user's role and skills, generating 3–5 short, relevant synonyms (1–2 words each).
- Example: the query "data" can be expanded to "data analyst", "BI specialist", "business analyst". This lets the scrapers pick up offers that might otherwise be missed with a direct search.
- Built-in validation rejects phrases that are too long (more than 2 words) or location-dependent.

##### Classic matching (Tag Matcher)

The base algorithm (`jobs/services/tag_matcher.py`), which runs by default in `mode=classic` mode or serves as a fallback for AI:

- Computes a base score from the set intersection of the user's skills and the tags extracted from the job offer.
- Awards +10 bonus points if the offer's work format matches the candidate's preferences.
- Adjusts the score based on experience level: +10 points for an exact match (e.g. middle == middle), or -5 points for a mismatch.

##### AI on the recruiter side

- **Talent search** (`recruiting/services/query_parser.py`): the LLM turns the recruiter's natural-language query ("senior Python, remote, Django and AWS") into criteria — levels, work formats, up to 20 normalized skills. The answer is sanitized; on an error or with no skills, keyword parsing takes over. The recruiter can edit the criteria in the UI.
- **Candidate ranking** (`recruiting/services/candidates.py`): the base score comes from the tag-matching formula, and in AI mode the LLM re-scores the top 20. The first call is a probe — if it fails, the rest are skipped; the whole AI scoring has a 20 s budget. Any error keeps the formula score.
- **Offer drafts** (`recruiting/services/offer_writer.py`): the LLM writes the offer title, terms and text from the job or the search criteria; on an error a template is used (with separate wording for independent recruiters).
- **Employer matching** (`employers/services/`): a hard filter (level, format, salary, shared skills) → a 0–100 weighted score (required skills 45, nice-to-have 15, level 15, salary 10, format 5, verified skills 10) → an AI adjustment for the top 20 (±5 points) with a short summary in Polish.
- **Skill dictionary and salaries** (`jobs/services/skills.py`, `jobs/services/salary.py`): skills from jobs and profiles are normalized on every save, and salary ranges are parsed into `salary_min/max/currency`.

---

#### How Google authorization works

NextStep supports login via Google OAuth 2.0. The user doesn't need to create a password — a Google account is enough.

##### Step 1 — Google Identity Services on the frontend

The login page loads the Google Identity Services library (`accounts.google.id`). On page load, a "Sign in with Google" button is initialized:

```js
window.google.accounts.id.initialize({
  client_id: GOOGLE_CLIENT_ID,
  callback: handleGoogleResponse
});
window.google.accounts.id.renderButton(
  document.getElementById("google-btn-div"),
  { theme: "outline", size: "large", width: 400 }
);
```

The user clicks the button → Google opens a popup with an account picker → after choosing an account, Google returns a **JWT credential token** (id_token) signed by Google.

##### Step 2 — Token verification on the backend

The frontend sends the id_token to the backend:

```
POST /api/users/google/
{ "token": "<id_token from Google>" }
```

The backend verifies the token using the `google-auth` library:

```python
idinfo = id_token.verify_oauth2_token(token, google_requests.Request(), CLIENT_ID)
email = idinfo['email']
first_name = idinfo.get('given_name', '')
last_name = idinfo.get('family_name', '')
```

`verify_oauth2_token` checks Google's cryptographic signature, the expiration date, and the `CLIENT_ID` — if anything doesn't match, it raises a `ValueError` and the API returns `400 Bad Request`.

##### Step 3 — Creating or looking up the user

```
Token valid → backend checks whether a user with this email already exists
       ↓
Exists → use that user
       ↓
Doesn't exist → create a new account (username derived from the email prefix, set_unusable_password)
       ↓
Generate JWT (access + refresh) and return the user data
```

A new user created via Google **has no password** — `set_unusable_password()` blocks logging in through the classic email/password form. The account can only be used via Google.

On subsequent Google logins, the token again goes through `verify_oauth2_token` — if the email already exists in the database, the user simply gets new JWT tokens.

##### Step 4 — Frontend stores the tokens

After a `200 OK` response:

```js
localStorage.setItem('access_token', data.access);
localStorage.setItem('refresh_token', data.refresh);
```

From this point on, all API requests go out with the `Authorization: Bearer <access_token>` header — just like with email login.

> On a page reload the frontend fetches fresh user data from `GET /api/users/me/` (theme, search preference, saved jobs), not from the copy in `localStorage`.

---

#### Recruiter cabinet

The `recruiting` app serves recruiters — from sign-up to a conversation with a candidate.

1. **Sign-up and roles.** A recruiter signs up via `POST /api/recruiting/register/`. The e-mail domain decides the account kind: a company domain → company recruiter (must confirm a 6-digit code: valid 15 min, 5 attempts, resend every 60 s), a public one (gmail.com etc.) → independent recruiter. Codes are stored only as an HMAC.
2. **Own jobs and "Apply directly".** The recruiter publishes jobs on NextStep; a candidate applies with one click (a repeat application is refused). The recruiter sees the candidates for a job in a classic or AI ranking.
3. **Company jobs.** After e-mail verification a Celery task runs both scrapers with the company name and matches the jobs found (normalizing names, legal suffixes and quotes). The recruiter confirms or rejects each of them. Because the company name is self-declared, confirmed jobs count only after an administrator approves the company in Django Admin.
4. **Talent search.** A natural-language query → criteria (LLM or keywords) → a candidate ranking. The candidate pool is the people who applied to the recruiter's jobs plus candidates with "open to offers" turned on.
5. **Offers to candidates.** An AI (or template) draft, sending to up to 50 candidates at once, one active offer per candidate + job pair. Sending an offer opens a chat conversation. The candidate accepts or declines the offer.

LLM-backed calls, e-mail codes, offers and messages have separate limits (DRF throttling, see Step 0).

#### Real-time chat

A conversation is opened only by an offer from a recruiter. Messages are always sent via REST (`POST .../messages/`); the WebSocket (Django Channels) is used only for instant delivery:

- `ws/chat/<id>/?token=<access>` — new messages in the open conversation (`message.new`), participants only;
- `ws/chat/?token=<access>` — the user stream (`conversation.updated`): last-message preview and unread count in the conversation list.

The JWT is checked at the handshake, and the origin must be in `CORS_ALLOWED_ORIGINS`. The frontend opens the sockets only after a successful REST call (fresh token). While a socket is down, it polls the server every 4 s and tries to reconnect every 15 s. In Docker the channel layer is Redis (`CHANNELS_REDIS_URL`), locally the process memory. In production: `daphne -b 0.0.0.0 -p 8000 base.asgi:application`.

#### Privacy and the AI Act

- Recruiters and employers see only anonymous candidate cards (`Kandydat #<id>`, level, skills, match). Name, e-mail, CV and salary expectations become visible only once the candidate has applied to the recruiter's job or accepted their offer (declining the offer hides them again). In the legacy employer cabinet — after the candidate accepts an invitation, and only while they stay visible to employers.
- The LLM never receives the name, e-mail, CV text or user ids — only skills, level, formats and salary.
- Every AI answer carries `ai_disclaimer`: "AI tylko rekomenduje — decyzję podejmuje człowiek." ("AI only recommends — a human makes the decision", EU AI Act).
- People outside a conversation get 403, and a request for the candidates of someone else's job gets 404.

---

#### Tech stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Frontend | React 18 | SPA with a dynamic UI |
| Styling | CSS (custom) | Custom design system |
| Backend | Django 5 + DRF | REST API + ORM + Auth |
| Database | PostgreSQL 14 | Storing offers and users |
| Task queue | Celery + Redis | Scrapers running in the background |
| Scrapers | BeautifulSoup4 + requests | Fetching offers from websites |
| Authentication | JWT + Google OAuth | Login via email and Google |
| Infrastructure | Docker Compose + Nginx | Local deployment of the whole stack |
| WebSocket | Django Channels + daphne (+ Redis) | Real-time chat |
| AI | Ollama / Anthropic / Gemini | Matching, talent search, offer drafts |
| Tests | pytest + factory_boy, Playwright | Backend tests and e2e scenarios (`frontend/e2e/`) |
| Dev stand | SQLite | Local work without Postgres, Celery and Redis |

#### Project structure

```
NextStep/
├── .vscode/
│   └── settings.json
├── backend/
│   ├── Dockerfile
│   ├── pytest.ini
│   ├── requirements.txt
│   └── src/
│       ├── manage.py
│       ├── conftest.py          # Shared pytest fixtures
│       ├── .env
│       ├── celerybeat-schedule
│       ├── celerybeat-schedule.bak
│       ├── celerybeat-schedule.dir
│       ├── api/              # Additional API endpoints
│       │   ├── migrations/
│       │   ├── admin.py
│       │   ├── apps.py
│       │   ├── models.py
│       │   ├── serializers.py
│       │   ├── tests.py
│       │   ├── urls.py
│       │   └── views.py
│       ├── base/              # Django settings, Celery
│       │   ├── asgi.py
│       │   ├── celery.py
│       │   ├── settings.py
│       │   ├── urls.py
│       │   └── wsgi.py
│       ├── chat/               # Chat: conversations, messages, WebSocket
│       │   ├── tests/
│       │   ├── consumers.py     # WebSocket consumers
│       │   ├── models.py
│       │   ├── routing.py       # ws/chat/, ws/chat/<id>/
│       │   ├── services.py      # Message writes + push
│       │   ├── urls.py
│       │   ├── views.py
│       │   └── ws_auth.py       # JWT at the handshake
│       ├── employers/          # Legacy employer cabinet: matching, invitations
│       │   ├── management/commands/seed_demo.py   # Demo data
│       │   ├── services/
│       │   │   ├── dispatch.py
│       │   │   ├── matching.py
│       │   │   ├── rerank.py          # AI re-rank of the top 20
│       │   │   └── verified_skills.py # SkillProof (hook)
│       │   ├── tests/
│       │   ├── models.py
│       │   ├── permissions.py
│       │   ├── signals.py
│       │   ├── tasks.py
│       │   ├── urls.py
│       │   └── views.py
│       ├── jobs/               # Job offers, scrapers, Celery tasks
│       │   ├── migrations/
│       │   ├── tests/
│       │   ├── llm/            # AI integration — Factory pattern, LLM providers
│       │   │   ├── base.py
│       │   │   ├── factory.py
│       │   │   └── providers.py
│       │   ├── services/       # AI matching, tag matcher, query expander
│       │   │   ├── ai_matcher.py
│       │   │   ├── matching.py
│       │   │   ├── query_expander.py
│       │   │   ├── salary.py      # Salary parsing
│       │   │   ├── skills.py      # Skill dictionary
│       │   │   └── tag_matcher.py
│       │   ├── management/commands/backfill_company_logos.py
│       │   ├── admin.py
│       │   ├── apps.py
│       │   ├── base_scraper.py
│       │   ├── models.py
│       │   ├── pagination.py
│       │   ├── scraper.py
│       │   ├── scraper_utils.py
│       │   ├── serializers.py
│       │   ├── tasks.py
│       │   ├── theprotocol_scraper.py
│       │   ├── urls.py
│       │   └── views.py
│       ├── recruiting/         # Recruiter cabinet
│       │   ├── services/       # Candidates, company jobs, talent search, offers
│       │   │   ├── candidates.py
│       │   │   ├── company.py
│       │   │   ├── company_search.py
│       │   │   ├── email_domains.py
│       │   │   ├── jobs.py
│       │   │   ├── offer_writer.py
│       │   │   ├── offers.py
│       │   │   └── query_parser.py
│       │   ├── tests/
│       │   ├── models.py
│       │   ├── serializers.py
│       │   ├── tasks.py
│       │   ├── urls.py
│       │   └── views.py
│       └── users/              # Authentication, profiles, saved offers
│           ├── migrations/
│           ├── tests/
│           │   ├── factories.py
│           │   ├── test_auth.py
│           │   └── test_google_oauth.py
│           ├── admin.py
│           ├── apps.py
│           ├── backends.py
│           ├── code_responses.py
│           ├── models.py
│           ├── pagination.py
│           ├── permissions.py   # IsCandidate, IsRecruiter, IsCompanyRecruiter
│           ├── services/        # Accounts, e-mail codes
│           ├── serializers.py
│           ├── tasks.py
│           ├── urls.py
│           └── views.py
├── design/                    # v5 reference screens (light and dark)
├── docs/screenshots/          # Screenshots for the README
├── frontend/
│   ├── assets/
│   │   ├── logo.png
│   │   └── logo.svg
│   ├── e2e/run_e2e.mjs      # E2E tests (Playwright)
│   ├── uploads/
│   ├── api.js               # API client (JWT)
│   ├── app.html             # The app
│   ├── app.jsx              # Main component
│   ├── config.js            # API_BASE and CHAT_WS_URL
│   ├── components.jsx       # Reusable components
│   ├── data.js
│   ├── index.html           # Landing page
│   ├── landing.css, landing.js, support.js
│   ├── mocks.js             # Mock mode = API contract
│   ├── NextStep.html        # Entry point
│   ├── pages-app.jsx        # Application pages
│   ├── pages-chat.jsx       # Chat
│   ├── pages-employer.jsx   # Employer cabinet
│   ├── pages-offers.jsx     # Offers (candidate and recruiter)
│   ├── pages-vacancies.jsx  # Recruiter jobs
│   ├── pages-auth.jsx       # Authentication pages
│   └── styles.css           # Global styles
├── CLAUDE.md                  # Notes for AI agents
├── DESIGN.md                  # Design system
├── TODO.md                    # Done and left to do
├── recruiter-cabinet-plan.md  # Recruiter cabinet plan
├── docker-compose.yml
├── package.json
└── README.md
```
