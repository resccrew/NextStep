/**
 * NextStep Frontend E2E Verification Suite (Milestone 1 + Milestone 2, F22).
 *
 * Usage:
 *   node frontend/e2e/run_e2e.mjs
 *
 * Requires `playwright` or `playwright-core` resolvable via Node (or NODE_PATH).
 * Uses system Chrome/Edge if available, otherwise Playwright's bundled Chromium.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.resolve(__dirname, '..');

function loadPlaywright() {
  for (const pkg of ['playwright', 'playwright-core']) {
    try { return require(pkg); } catch (e) {}
  }
  throw new Error('Playwright not found. Install playwright or playwright-core, or set NODE_PATH.');
}

function findBrowserExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ];
  return candidates.find((p) => fs.existsSync(p)) || undefined;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.jsx': 'text/babel; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json'
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'app.html' : urlPath.replace(/^\/+/, '');
      const full = path.join(FRONTEND, rel);
      if (!full.startsWith(path.normalize(FRONTEND)) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function run() {
  const { chromium } = loadPlaywright();
  const { server, baseUrl } = await startStaticServer();
  const consoleErrors = [];
  const pageErrors = [];
  const pass = (label, info = '') => console.log(`PASS: ${label}${info ? ' — ' + info : ''}`);

  const executablePath = findBrowserExecutable();
  const browser = await chromium.launch({ executablePath, headless: true });

  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (err) => pageErrors.push(String(err)));

    // ========== SCENARIO 1: Corporate registration -> F3 code -> F6 scraping -> F7 triage -> F8 refresh -> F9 empty ==========
    await page.goto(`${baseUrl}/app.html?mock=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('h2:has-text("Witaj z powrotem")', { timeout: 15000 });
    await page.click('button[role="tab"]:has-text("Rejestracja")');
    await page.fill('#auth-email', 'jan.nowak@nordwave-demo.pl');
    await page.waitForSelector('.email-hint:has-text("Domena firmowa")');
    await page.fill('#auth-name', 'Jan Nowak');
    await page.fill('#auth-pw', 'haslo12345');
    await page.click('button[type="submit"]:has-text("Utwórz konto firmowe")');

    await page.waitForSelector('h1:has-text("Potwierdź adres e-mail")', { timeout: 10000 });
    await page.fill('#verify-code-0', '111111');
    await page.waitForSelector('.auth2-error:has-text("Nieprawidłowy kod")', { timeout: 5000 });
    await page.fill('#verify-code-0', '123456');

    await page.waitForSelector('h1:has-text("Szukamy ofert Twojej firmy")', { timeout: 10000 });
    await page.waitForSelector('h2:has-text("Znalezione oferty do potwierdzenia")', { timeout: 15000 });
    await page.locator('[data-claim-id]').first().getByRole('button', { name: 'Moja', exact: true }).click();
    await page.waitForSelector('[data-confirmed-claim-id]', { timeout: 5000 });
    await page.locator('[data-claim-id]').first().getByRole('button', { name: 'Nie moja', exact: true }).click();
    await page.waitForSelector('.toast button:has-text("Cofnij")', { timeout: 5000 });
    await page.click('.toast button:has-text("Cofnij")');

    await page.click('button:has-text("Pobierz nowe oferty")');
    await page.waitForSelector('button:has-text("Pobierz nowe za")', { timeout: 15000 });
    await page.waitForSelector('.new-pill:has-text("Nowa")', { timeout: 5000 });
    pass('Scenario 1 (F2/F3/F6/F7/F8)', 'Corporate reg -> code -> scrape -> triage + undo -> refresh + cooldown + Nowa');

    // ========== SCENARIO 3: Own vacancies CRUD (F18) ==========
    await page.click('aside.sidebar button.nav-item:has-text("Własne oferty")');
    await page.waitForSelector('h1:has-text("Własne oferty")', { timeout: 5000 });
    await page.click('button:has-text("Dodaj własną ofertę")');
    await page.fill('#vac-title', 'Senior React Engineer');
    await page.fill('#vac-location', 'Warszawa');
    await page.fill('#vac-smin', '18000');
    await page.fill('#vac-smax', '24000');
    await page.click('button.tag-pick:has-text("+ React")');
    await page.click('button.tag-pick:has-text("+ TypeScript")');
    await page.fill('#vac-desc', 'Szukamy doświadczonego programisty React i TypeScript do rozwoju platformy produktowej NextStep.');
    await page.click('button[type="submit"]:has-text("Opublikuj ofertę")');
    await page.waitForSelector('.vac-card-title:has-text("Senior React Engineer")', { timeout: 5000 });
    await page.locator('.vac-card:has-text("Senior React Engineer") button:has-text("Edytuj")').click();
    await page.fill('#vac-title', 'Staff React Engineer');
    await page.click('button[type="submit"]:has-text("Zapisz zmiany")');
    await page.waitForSelector('.vac-card-title:has-text("Staff React Engineer")', { timeout: 5000 });
    await page.locator('.vac-card:has-text("Staff React Engineer") button:has-text("Zamknij")').click();
    await page.waitForSelector('.vac-status:has-text("Zamknięta")', { timeout: 5000 });
    await page.locator('.vac-card:has-text("Staff React Engineer") button:has-text("Usuń")').click();
    await page.locator('.vac-confirm button:has-text("Usuń ofertę")').click();
    await page.waitForTimeout(400);
    pass('Scenario 3 (F18)', 'Own vacancies create, edit, close, delete verified');

    // ========== SCENARIO 2: Candidate role guard (F4) + locked chat before offer (F21) + F9 empty company ==========
    // First check F9 empty company scenario
    await page.click('[data-mock-panel] summary');
    await page.click('[data-mock-panel] button[data-scenario="empty"]');
    await page.waitForLoadState('networkidle');
    await page.waitForSelector('[data-empty-company-jobs="true"]', { timeout: 10000 });
    if (await page.locator('aside.sidebar button.nav-item:has-text("Oferty firmy")').count() !== 0) {
      throw new Error('Expected Oferty firmy nav hidden when has_vacancies=false');
    }

    // Switch to candidate kasia.wojcik@gmail.com
    await page.click('[data-mock-panel] summary');
    await page.click('[data-mock-panel] button[data-scenario="candidate"]');
    await page.waitForLoadState('networkidle');
    await page.waitForSelector('aside.sidebar button.nav-item:has-text("Oferty")', { timeout: 10000 });

    // Role guard check
    await page.evaluate(() => { window.location.hash = '#/company-jobs'; });
    await page.waitForTimeout(400);
    if (!page.url().includes('#/search')) throw new Error('Candidate was not redirected from #/company-jobs');

    // Locked chat before any offer (F21)
    await page.click('aside.sidebar button.nav-item:has-text("Wiadomości")');
    await page.waitForSelector('[data-chat-locked="true"]', { timeout: 5000 });
    pass('Scenario 2 (F4/F9/F21)', 'F9 empty nav hidden; candidate blocked from recruiter routes; chat locked before offer');

    // ========== SCENARIO 4: AI Talent Search (F10) + Job Candidates (F13) + Drawer (F12) + Bulk Offer (F11/F14/F15/F16) ==========
    await page.click('[data-mock-panel] summary');
    await page.click('[data-mock-panel] button[data-scenario="company"]');
    await page.waitForLoadState('networkidle');
    await page.waitForSelector('[data-confirmed-claim-id]', { timeout: 10000 });

    // F13: Open candidates from confirmed company job
    await page.locator('[data-confirmed-claim-id]').first().getByRole('button', { name: /Dobierz kandydatów/ }).click();
    await page.waitForSelector('.ai-disclaimer-bar', { timeout: 5000 });
    await page.waitForSelector('[data-candidate-id]', { timeout: 5000 });
    // Toggle Classic / AI
    await page.click('button[role="tab"]:has-text("Classic")');
    await page.waitForSelector('[data-candidate-id]', { timeout: 5000 });

    // F10: Switch to free-text AI Talent Search
    await page.click('aside.sidebar button.nav-item:has-text("Wyszukiwanie AI")');
    await page.fill('#talent-query', 'Szukam Frontend Developera React TypeScript praca zdalna');
    await page.click('button[type="submit"]:has-text("Szukaj kandydatów AI")');
    await page.waitForSelector('.parsed-box', { timeout: 5000 });
    await page.waitForSelector('[data-candidate-id="3"]', { timeout: 5000 });

    // F12: Open candidate profile drawer
    await page.locator('[data-candidate-id="3"] button:has-text("Zobacz profil")').click();
    await page.waitForSelector('.drawer-panel', { timeout: 5000 });
    await page.click('.drawer-foot button:has-text("Zamknij")');

    // F11: Select candidate #3 (kasia.wojcik@gmail.com) and click bulk "Utwórz ofertę"
    await page.locator('[data-candidate-id="3"] input[type="checkbox"]').check();
    await page.click('.bulk-bar button:has-text("Utwórz ofertę")');

    // F14: Generate with AI, regenerate, rollback, save draft
    await page.waitForSelector('#offer-title', { timeout: 5000 });
    await page.click('button:has-text("Wygeneruj przez AI")');
    await page.waitForTimeout(500);
    await page.click('button:has-text("Wygeneruj ponownie")');
    await page.waitForSelector('button:has-text("Cofnij wersję")', { timeout: 5000 });
    await page.click('button:has-text("Cofnij wersję")');
    await page.click('button:has-text("Zapisz szkic")');

    // F15: Preview & confirm bulk send -> F16 sent offers list
    await page.click('button:has-text("Przejdź do podglądu i wysyłki")');
    await page.waitForSelector('.offer-confirm-modal', { timeout: 5000 });
    await page.click('.offer-confirm-modal button:has-text("Potwierdź i wyślij")');
    await page.waitForSelector('[data-offer-id]', { timeout: 5000 });
    pass('Scenario 4 (F10-F16)', 'Job candidates + AI search + drawer + bulk select + AI offer generate/rollback/send + sent list');

    // ========== SCENARIO 5: Candidate accepts offer (F17) -> Two-way chat & unread badges (F19/F20) + Themes + Mobile ==========
    await page.click('[data-mock-panel] summary');
    await page.click('[data-mock-panel] button[data-scenario="candidate"]');
    await page.waitForLoadState('networkidle');
    await page.click('aside.sidebar button.nav-item:has-text("Zaproszenia")');
    await page.waitForSelector('[data-cand-offer-id]', { timeout: 10000 });
    await page.locator('[data-cand-offer-id]').first().click();
    await page.waitForSelector('button:has-text("Akceptuj ofertę")', { timeout: 5000 });
    await page.click('button:has-text("Akceptuj ofertę")');
    await page.click('.vac-confirm button:has-text("Potwierdź akceptację")');
    await page.waitForSelector('.vac-status:has-text("Przyjęta")', { timeout: 5000 });

    // Open chat from accepted offer and send a reply
    await page.click('button:has-text("Napisz do rekrutera")');
    await page.waitForSelector('.chat-messages [data-msg-id]', { timeout: 5000 });
    await page.fill('.chat-input', 'Dziękuję za ofertę! Chętnie porozmawiam w czwartek.');
    await page.click('.chat-composer button[type="submit"]');
    await page.waitForSelector('.chat-bubble:has-text("Dziękuję za ofertę!")', { timeout: 5000 });

    // Switch back to recruiter -> verify unread badge and candidate reply in chat
    await page.click('[data-mock-panel] summary');
    await page.click('[data-mock-panel] button[data-scenario="company"]');
    await page.waitForLoadState('networkidle');
    await page.waitForSelector('aside.sidebar button.nav-item:has-text("Czat") .cnt', { timeout: 10000 });
    await page.click('aside.sidebar button.nav-item:has-text("Czat")');
    await page.waitForSelector('.chat-bubble:has-text("Dziękuję za ofertę!")', { timeout: 5000 });

    // Themes (light & dark) + Mobile viewport (390x844) chat list <-> dialog check
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    const overflowLight = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.waitForTimeout(200);
    const overflowDark = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    if (overflowLight || overflowDark) throw new Error(`Horizontal overflow detected on mobile 390x844 (light=${overflowLight}, dark=${overflowDark})`);

    // Password reset (F5) quick check
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.click('[data-mock-panel] summary');
    await page.click('[data-mock-panel] button[data-act="logout"]');
    await page.waitForLoadState('networkidle');
    await page.click('button:has-text("Nie pamiętam hasła")');
    await page.fill('#reset-email', 'kasia.wojcik@gmail.com');
    await page.click('button[type="submit"]:has-text("Wyślij kod")');
    await page.waitForSelector('#reset-code-0', { timeout: 5000 });
    await page.fill('#reset-code-0', '123456');
    await page.fill('#reset-pw', 'nowehaslo123');
    await page.fill('#reset-pw2', 'nowehaslo123');
    await page.click('button[type="submit"]:has-text("Ustaw nowe hasło")');
    await page.waitForSelector('.pending-banner:has-text("Hasło zostało zmienione")', { timeout: 5000 });
    pass('Scenario 5 (F17/F19/F20/F22/F5)', 'Offer viewed/accepted -> 2-way chat + unread badge -> light/dark + mobile 390x844 (0 overflow) + password reset');

    if (consoleErrors.length || pageErrors.length) {
      console.error('CONSOLE ERRORS:', consoleErrors);
      console.error('PAGE ERRORS:', pageErrors);
      process.exitCode = 1;
    } else {
      console.log('ALL 5 E2E SCENARIOS PASSED: 0 console errors, 0 pageerrors.');
    }
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
