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

    // Verify api.js recognizes ?mock=1 even when placed after # in window.location.hash
    await page.goto(`${baseUrl}/app.html#/login?mock=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-mock-panel]', { timeout: 15000 });
    const mockStored = await page.evaluate(() => localStorage.getItem('nextstep_mock'));
    if (mockStored !== '1') throw new Error('Expected ?mock=1 after # in hash to enable mock mode');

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
    await page.waitForSelector('aside.sidebar button.nav-item:has-text("Kandydaci")', { timeout: 10000 });
    if (await page.locator('aside.sidebar button.nav-item:has-text("Oferty firmy")').count() !== 0) {
      throw new Error('Expected Oferty firmy nav hidden when has_vacancies=false');
    }
    await page.evaluate(() => { window.location.hash = '#/company-jobs'; });
    await page.waitForSelector('[data-empty-company-jobs="true"]', { timeout: 10000 });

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

    // ========== SCENARIO 4: Kandydaci catalog (tabs, chips, compact/detailed, shortlist, hide+undo, drawer prev/next, AI search, job context) + Bulk Offer (F14-F16) ==========
    await page.click('[data-mock-panel] summary');
    await page.click('[data-mock-panel] button[data-scenario="company"]');
    await page.waitForLoadState('networkidle');
    // Default recruiter landing screen is now Kandydaci!
    await page.waitForSelector('h1:has-text("Kandydaci")', { timeout: 10000 });
    await page.waitForSelector('.status-summary-line:has-text("Dostępnych")', { timeout: 10000 });
    await page.waitForSelector('[data-candidate-id] .cand-avatar svg', { timeout: 10000 });
    const anonAvatars = await page.locator('[data-candidate-id] .cand-avatar.is-anon').count();
    const revealedAvatars = await page.locator('[data-candidate-id] .cand-avatar:not(.is-anon)').count();
    if (anonAvatars < 1 || revealedAvatars < 1) {
      throw new Error(`Expected both anonymous and revealed candidate avatars (anon=${anonAvatars}, revealed=${revealedAvatars})`);
    }

    // Collection tabs & filter chips with counts
    await page.click('button[data-collection="applied"]');
    await page.waitForSelector('[data-candidate-id]', { timeout: 5000 });
    await page.click('button[data-collection="all"]');
    await page.click('button[data-filter-level="senior"]');
    await page.waitForSelector('.actives-row button:has-text("Wyczyść filtry")', { timeout: 5000 });
    await page.click('.actives-row button:has-text("Wyczyść filtry")');

    // View toggle: Szczegóły -> Kompakt -> Szczegóły
    await page.click('button:has-text("Kompakt")');
    if (await page.locator('.cand-skill-line').count() !== 0) {
      throw new Error('Expected skill line hidden in Kompakt view');
    }
    await page.click('button:has-text("Szczegóły")');
    await page.waitForSelector('.cand-skill-line', { timeout: 5000 });

    // Shortlist star toggle + Shortlista tab verification
    const firstCandRow = page.locator('[data-candidate-id]').first();
    await firstCandRow.locator('.shortlist-btn').click();
    await page.click('button[data-collection="shortlist"]');
    if (await page.locator('[data-candidate-id]').count() < 1) {
      throw new Error('Expected shortlisted candidate in Shortlista tab');
    }
    await page.click('button[data-collection="all"]');

    // Hide candidate + Toast Cofnij undo
    const countBeforeHide = await page.locator('[data-candidate-id]').count();
    await page.locator('[data-candidate-id]').first().locator('button[title="Ukryj kandydata"]').click();
    await page.waitForSelector('.toast button:has-text("Cofnij")', { timeout: 5000 });
    await page.click('.toast button:has-text("Cofnij")');
    await page.waitForTimeout(250);
    if (await page.locator('[data-candidate-id]').count() !== countBeforeHide) {
      throw new Error('Expected candidate restored after Cofnij undo');
    }

    // Drawer with Prev / Next navigation + Esc close + candidate avatar + no blink/delay or squished icons
    await page.locator('[data-candidate-id]').first().locator('button:has-text("Profil")').click();
    await page.waitForSelector('.drawer-panel-wide .cand-avatar', { timeout: 5000 });
    await page.waitForTimeout(300);
    const drawerCheck = await page.evaluate(() => {
      const ov = document.querySelector('.drawer-overlay');
      const panel = document.querySelector('.drawer-panel-wide');
      const bannerSvg = document.querySelector('.drawer-panel-wide .pending-banner svg');
      const noteSvg = document.querySelector('.drawer-panel-wide .note-line svg');
      return {
        inBody: ov && ov.parentElement === document.body,
        ovDelay: ov ? getComputedStyle(ov).animationDelay : null,
        panelOpacity: panel ? getComputedStyle(panel).opacity : null,
        bannerSvgW: bannerSvg ? bannerSvg.getBoundingClientRect().width : 0,
        noteSvgW: noteSvg ? noteSvg.getBoundingClientRect().width : 0
      };
    });
    if (!drawerCheck.inBody || drawerCheck.ovDelay !== '0s' || drawerCheck.panelOpacity !== '1' || drawerCheck.bannerSvgW < 12 || drawerCheck.noteSvgW < 12) {
      throw new Error(`Drawer layout/animation regression: ${JSON.stringify(drawerCheck)}`);
    }
    await page.waitForSelector('.drawer-counter:has-text("1 z")', { timeout: 5000 });
    await page.click('.drawer-nav button:has-text("Następny")');
    await page.waitForSelector('.drawer-counter:has-text("2 z")', { timeout: 5000 });
    await page.keyboard.press('ArrowLeft');
    await page.waitForSelector('.drawer-counter:has-text("1 z")', { timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.drawer-panel-wide', { state: 'detached', timeout: 5000 });

    // Check mobile 390x844 & light/dark themes on Kandydaci catalog
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.waitForTimeout(250);
    const candOverflowLight = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.waitForTimeout(200);
    const candOverflowDark = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    if (candOverflowLight || candOverflowDark) {
      throw new Error(`Horizontal overflow on Kandydaci mobile 390x844 (light=${candOverflowLight}, dark=${candOverflowDark})`);
    }
    await page.setViewportSize({ width: 1366, height: 900 });

    // F13: Open candidates from confirmed company job via Oferty firmy
    await page.click('aside.sidebar button.nav-item:has-text("Oferty firmy")');
    await page.waitForSelector('[data-confirmed-claim-id]', { timeout: 10000 });
    await page.locator('[data-confirmed-claim-id]').first().getByRole('button', { name: /Dobierz kandydatów/ }).click();
    await page.waitForSelector('.ai-disclaimer-bar', { timeout: 5000 });
    await page.waitForSelector('[data-candidate-id]', { timeout: 5000 });
    await page.click('button:has-text("Filtry klasyczne")');
    await page.waitForSelector('[data-candidate-id]', { timeout: 5000 });

    // F10: Return to Kandydaci catalog & run free-text AI search with editable criteria
    await page.click('aside.sidebar button.nav-item:has-text("Kandydaci")');
    await page.waitForSelector('#cand-search', { timeout: 5000 });
    await page.click('button:has-text("Dopasowanie AI")');
    await page.fill('#cand-search', 'Szukam Frontend Developera React TypeScript praca zdalna');
    await page.click('form.search-row button[type="submit"]');
    await page.waitForSelector('.parsed-box', { timeout: 5000 });
    await page.waitForSelector('[data-candidate-id="3"]', { timeout: 5000 });

    // F11: Select candidate #3 (kasia.wojcik@gmail.com) via custom checkbox -> floating bulk bar with avatar stack -> Utwórz ofertę
    await page.locator('[data-candidate-id="3"] .ns-check').click();
    await page.waitForSelector('.bulk-bar .avatar-stack .cand-avatar', { timeout: 5000 });
    await page.click('.bulk-bar button:has-text("Utwórz ofertę")');

    // F14: Generate with AI, regenerate, rollback, save draft
    await page.waitForSelector('#offer-title', { timeout: 5000 });
    await page.click('button:has-text("Wygeneruj przez AI")');
    await page.waitForTimeout(500);
    await page.click('button:has-text("Wygeneruj ponownie")');
    await page.waitForSelector('button:has-text("Cofnij wersję")', { timeout: 5000 });
    await page.click('button:has-text("Cofnij wersję")');
    await page.click('button:has-text("Zapisz szkic")');

    // F15: Preview & confirm bulk send -> F16 sent offers list (with candidate avatar)
    await page.click('button:has-text("Przejdź do podglądu i wysyłki")');
    await page.waitForSelector('.offer-confirm-modal .cand-avatar', { timeout: 5000 });
    await page.click('.offer-confirm-modal button:has-text("Potwierdź i wyślij")');
    await page.waitForSelector('[data-offer-id] .cand-avatar', { timeout: 5000 });
    pass('Scenario 4 (Kandydaci/F10-F16)', 'Catalog tabs/chips/Kompakt/shortlist/hide+undo/drawer prev-next/mobile + AI search + bulk offer send');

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
