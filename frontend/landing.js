/* ==========================================================================
   NextStep Landing — Interactive UX Engine
   Router, Mega-Menu, Parallax Figures, Live AI Simulators, Plans, FAQ, Prompt
   ========================================================================== */
(function () {
  'use strict';

  var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------------------------------
     1. Theme Switcher (Light default / Dark graphite)
     ------------------------------------------------------------------------ */
  function toggleTheme() {
    var isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (isDark) {
      document.documentElement.removeAttribute('data-theme');
      try { localStorage.setItem('ns_landing_theme', 'light'); } catch (e) {}
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
      try { localStorage.setItem('ns_landing_theme', 'dark'); } catch (e) {}
    }
  }

  var themeBtn = document.getElementById('themeToggle');
  var footerThemeBtn = document.getElementById('footerThemeBtn');
  if (themeBtn) themeBtn.addEventListener('click', toggleTheme);
  if (footerThemeBtn) footerThemeBtn.addEventListener('click', toggleTheme);

  /* ------------------------------------------------------------------------
     2. Sticky Header Scroll State & Claude.com-Style Mega-Menus
     ------------------------------------------------------------------------ */
  var header = document.getElementById('nsHeader');
  function syncHeaderScroll() {
    if (!header) return;
    header.classList.toggle('is-scrolled', window.scrollY > 18);
  }
  window.addEventListener('scroll', syncHeaderScroll, { passive: true });
  syncHeaderScroll();

  var megaItems = Array.from(document.querySelectorAll('.ns-nav-item[data-mega]'));
  function closeAllMegas() {
    megaItems.forEach(function (item) {
      item.classList.remove('is-open');
      var btn = item.querySelector('.ns-nav-trigger');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    });
  }

  megaItems.forEach(function (item) {
    var btn = item.querySelector('.ns-nav-trigger');
    if (!btn) return;
    var leaveTimer = null;

    item.addEventListener('mouseenter', function () {
      clearTimeout(leaveTimer);
      closeAllMegas();
      item.classList.add('is-open');
      btn.setAttribute('aria-expanded', 'true');
    });

    item.addEventListener('mouseleave', function () {
      leaveTimer = setTimeout(function () {
        item.classList.remove('is-open');
        btn.setAttribute('aria-expanded', 'false');
      }, 140);
    });

    btn.addEventListener('click', function (e) {
      e.preventDefault();
      var wasOpen = item.classList.contains('is-open');
      closeAllMegas();
      if (!wasOpen) {
        item.classList.add('is-open');
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  });

  document.addEventListener('click', function (e) {
    if (!e.target.closest('.ns-nav-item[data-mega]')) closeAllMegas();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      closeAllMegas();
      closeMobileDrawer();
    }
  });

  /* Mobile Drawer */
  var burgerBtn = document.getElementById('burgerBtn');
  var mobileDrawer = document.getElementById('mobileDrawer');
  function closeMobileDrawer() {
    if (!mobileDrawer || !burgerBtn) return;
    mobileDrawer.classList.remove('is-open');
    mobileDrawer.setAttribute('aria-hidden', 'true');
    burgerBtn.setAttribute('aria-expanded', 'false');
  }
  if (burgerBtn && mobileDrawer) {
    burgerBtn.addEventListener('click', function () {
      var open = mobileDrawer.classList.toggle('is-open');
      mobileDrawer.setAttribute('aria-hidden', String(!open));
      burgerBtn.setAttribute('aria-expanded', String(open));
    });
  }

  /* ------------------------------------------------------------------------
     3. Multi-Page Hash Router
     ------------------------------------------------------------------------ */
  var ROUTE_TITLES = {
    'home': 'NextStep — Zrób swój next step. Dopasowanie AI dla IT w Polsce',
    'dopasowanie-ai': 'Dopasowanie AI — NextStep',
    'rekruterzy': 'Dla rekruterów — NextStep',
    'plany': 'Plany i cennik — NextStep',
    'prywatnosc': 'Prywatność i źródła ofert — NextStep'
  };

  var ROUTE_BREADCRUMBS = {
    'home': 'Strona główna',
    'dopasowanie-ai': 'Dopasowanie AI',
    'rekruterzy': 'Dla rekruterów',
    'plany': 'Plany i cennik',
    'prywatnosc': 'Prywatność i źródła'
  };

  function getRouteFromHash() {
    var raw = (window.location.hash || '').replace(/^#\/?/, '').split('?')[0].replace(/\/+$/, '');
    return ROUTE_TITLES[raw] ? raw : 'home';
  }

  function activatePage(route, scrollTarget, planTab) {
    var target = ROUTE_TITLES[route] ? route : 'home';
    document.querySelectorAll('.ns-page').forEach(function (pg) {
      pg.classList.toggle('is-active', pg.getAttribute('data-page') === target);
    });
    document.querySelectorAll('.ns-nav-trigger[data-route]').forEach(function (link) {
      link.classList.toggle('is-active', link.getAttribute('data-route') === target);
    });
    document.title = ROUTE_TITLES[target];
    var subnav = document.getElementById('nsSubnav');
    var bc = document.getElementById('nsBreadcrumbCurrent');
    if (subnav) subnav.style.display = target === 'home' ? 'none' : 'block';
    if (bc) bc.textContent = ROUTE_BREADCRUMBS[target] || 'NextStep';
    closeAllMegas();
    closeMobileDrawer();

    if (planTab) {
      var switcherKey = target === 'plany' ? 'page' : 'home';
      switchPlanTab(switcherKey, planTab);
    }

    if (scrollTarget) {
      setTimeout(function () {
        var el = document.getElementById(scrollTarget);
        if (el) el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
      }, 40);
    } else {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      requestAnimationFrame(function () { window.scrollTo(0, 0); });
    }

    observeReveals();
  }

  document.addEventListener('click', function (e) {
    var link = e.target.closest('[data-route]');
    if (!link) return;
    var route = link.getAttribute('data-route');
    var scrollId = link.getAttribute('data-scroll') || '';
    var planTab = link.getAttribute('data-plan-tab') || '';
    e.preventDefault();
    var newHash = route === 'home' ? '#/' : '#/' + route;
    if (window.location.hash !== newHash) {
      window.history.pushState(null, '', newHash);
    }
    activatePage(route, scrollId, planTab);
  });

  window.addEventListener('hashchange', function () {
    activatePage(getRouteFromHash());
  });

  /* ------------------------------------------------------------------------
     4. Hero Zero-Scroll Auth Card & Stage Tabs
     ------------------------------------------------------------------------ */
  var heroRoleBtns = document.querySelectorAll('[data-hero-role]');
  var heroEmailInput = document.getElementById('heroEmailInput');
  var heroEmailSubmit = document.getElementById('heroEmailSubmit');
  var heroGoogleBtn = document.getElementById('heroGoogleBtn');
  var activeHeroRole = 'candidate';

  heroRoleBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activeHeroRole = btn.getAttribute('data-hero-role');
      heroRoleBtns.forEach(function (b) {
        var on = b === btn;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', String(on));
      });
      if (activeHeroRole === 'recruiter') {
        if (heroEmailInput) heroEmailInput.placeholder = 'Wpisz firmowy lub prywatny e-mail';
        if (heroEmailSubmit) heroEmailSubmit.textContent = 'Załóż konto rekrutera →';
        if (heroGoogleBtn) heroGoogleBtn.href = 'app.html#/register';
      } else {
        if (heroEmailInput) heroEmailInput.placeholder = 'Wpisz swój adres e-mail';
        if (heroEmailSubmit) heroEmailSubmit.textContent = 'Kontynuuj przez e-mail →';
        if (heroGoogleBtn) heroGoogleBtn.href = 'app.html#/register';
      }
    });
  });

  var heroEmailForm = document.getElementById('heroEmailForm');
  if (heroEmailForm) {
    heroEmailForm.addEventListener('submit', function (e) {
      e.preventDefault();
      window.location.href = 'app.html#/register';
    });
  }

  /* Hero Editorial Stage Tabs (4 kroki / Wynik AI / Rekruter) */
  var stageTabs = document.querySelectorAll('[data-stage-tab]');
  var stageViews = document.querySelectorAll('[data-stage-view]');
  stageTabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      var target = tab.getAttribute('data-stage-tab');
      stageTabs.forEach(function (t) {
        var on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', String(on));
      });
      stageViews.forEach(function (v) {
        v.classList.toggle('is-active', v.getAttribute('data-stage-view') === target);
      });
    });
  });

  /* ------------------------------------------------------------------------
     5. Homepage Interactive Live AI Match Simulator + 3D Tilt Card
     ------------------------------------------------------------------------ */
  var REQUIRED_SKILLS = ['React', 'TypeScript', 'Next.js', 'GraphQL', 'Testing'];
  var BONUS_SKILLS = ['Node.js', 'Tailwind'];
  var simSelected = new Set(['React', 'TypeScript', 'Next.js']);
  var simRingArc = document.getElementById('simRingArc');
  var simScoreVal = document.getElementById('simScoreVal');
  var simReasonText = document.getElementById('simReasonText');

  function updateHomeSimulator() {
    if (!simRingArc || !simScoreVal || !simReasonText) return;
    var reqMatched = REQUIRED_SKILLS.filter(function (s) { return simSelected.has(s); });
    var reqMissing = REQUIRED_SKILLS.filter(function (s) { return !simSelected.has(s); });
    var bonusMatched = BONUS_SKILLS.filter(function (s) { return simSelected.has(s); });

    var base = 24; // level + format + salary baseline
    var score = Math.min(99, Math.round(base + (reqMatched.length / REQUIRED_SKILLS.length) * 66 + bonusMatched.length * 4));
    var C = 201.06;
    simRingArc.style.strokeDashoffset = String((C * (1 - score / 100)).toFixed(1));
    simScoreVal.textContent = score + '%';

    var matchedLabels = reqMatched.concat(bonusMatched).map(function (s) { return s === 'Testing' ? 'Playwright' : s; });
    var missingLabels = reqMissing.map(function (s) { return s === 'Testing' ? 'Playwright' : s; });
    if (matchedLabels.length === 0) {
      simReasonText.textContent = 'Zaznacz przynajmniej jedną umiejętność po lewej, aby zobaczyć uzasadnienie dopasowania AI.';
    } else if (missingLabels.length === 0) {
      simReasonText.textContent = 'Świetne dopasowanie! Pokrywasz wszystkie wymagane technologie (' + matchedLabels.join(', ') + ').';
    } else {
      simReasonText.textContent = 'Pokrywa się: ' + matchedLabels.join(', ') + '. Brakuje: ' + missingLabels.join(', ') + ' — warto podkreślić pokrewne doświadczenie.';
    }
  }

  document.querySelectorAll('#simSkillGrid [data-skill]').forEach(function (pill) {
    pill.addEventListener('click', function () {
      var skill = pill.getAttribute('data-skill');
      var label = skill === 'Testing' ? 'Playwright' : skill;
      if (simSelected.has(skill)) {
        simSelected.delete(skill);
        pill.classList.remove('is-selected');
        pill.textContent = '+ ' + label;
      } else {
        simSelected.add(skill);
        pill.classList.add('is-selected');
        pill.textContent = '✓ ' + label;
      }
      updateHomeSimulator();
    });
  });
  updateHomeSimulator();

  /* 3D Tilt + Sheen on Featured AI Card */
  var tiltCard = document.getElementById('simTiltCard');
  if (tiltCard && !reducedMotion) {
    tiltCard.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var r = tiltCard.getBoundingClientRect();
      var px = (e.clientX - r.left) / r.width;
      var py = (e.clientY - r.top) / r.height;
      tiltCard.style.setProperty('--rx', ((0.5 - py) * 9).toFixed(2) + 'deg');
      tiltCard.style.setProperty('--ry', ((px - 0.5) * 11).toFixed(2) + 'deg');
      tiltCard.style.setProperty('--ty', '-6px');
      tiltCard.style.setProperty('--sx', (px * 100).toFixed(1) + '%');
      tiltCard.style.setProperty('--sy', (py * 100).toFixed(1) + '%');
      tiltCard.style.setProperty('--so', '1');
    }, { passive: true });

    tiltCard.addEventListener('pointerleave', function () {
      tiltCard.style.setProperty('--rx', '0deg');
      tiltCard.style.setProperty('--ry', '0deg');
      tiltCard.style.setProperty('--ty', '0px');
      tiltCard.style.setProperty('--so', '0');
    }, { passive: true });
  }

  /* ------------------------------------------------------------------------
     6. Claude.com-Style Explore Plans Tab Switcher
     ------------------------------------------------------------------------ */
  function switchPlanTab(group, target) {
    var switcher = document.querySelector('[data-plan-switcher="' + group + '"]');
    if (!switcher) return;
    switcher.querySelectorAll('[data-plan-target]').forEach(function (btn) {
      var on = btn.getAttribute('data-plan-target') === target;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    ['candidates', 'recruiters'].forEach(function (name) {
      var panel = document.querySelector('[data-plan-panel="' + group + '-' + name + '"]');
      if (panel) panel.style.display = name === target ? '' : 'none';
    });
  }

  document.querySelectorAll('[data-plan-switcher]').forEach(function (sw) {
    var group = sw.getAttribute('data-plan-switcher');
    sw.querySelectorAll('[data-plan-target]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchPlanTab(group, btn.getAttribute('data-plan-target'));
      });
    });
  });

  /* ------------------------------------------------------------------------
     7. Claude.com-Style Single-Open FAQ Accordion
     ------------------------------------------------------------------------ */
  document.querySelectorAll('.ns-faq-list').forEach(function (list) {
    var items = Array.from(list.querySelectorAll('.ns-faq-item'));
    items.forEach(function (item) {
      var btn = item.querySelector('.ns-faq-trigger');
      var plus = item.querySelector('.ns-faq-plus');
      if (!btn) return;
      btn.addEventListener('click', function () {
        var wasOpen = item.classList.contains('is-open');
        items.forEach(function (sib) {
          sib.classList.remove('is-open');
          var sb = sib.querySelector('.ns-faq-trigger');
          var sp = sib.querySelector('.ns-faq-plus');
          if (sb) sb.setAttribute('aria-expanded', 'false');
          if (sp) sp.textContent = '+';
        });
        if (!wasOpen) {
          item.classList.add('is-open');
          btn.setAttribute('aria-expanded', 'true');
          if (plus) plus.textContent = '−';
        }
      });
    });
  });

  /* ------------------------------------------------------------------------
     8. Sub-Page: Dopasowanie AI Formula Playground
     ------------------------------------------------------------------------ */
  var pgState = { level: 'senior', format: 'remote', salary: 20000, skills: new Set(['React', 'TypeScript', 'Next.js']) };

  function updateFormulaPlayground() {
    var totalEl = document.getElementById('pgTotalScore');
    if (!totalEl) return;

    var skillPts = Math.round((pgState.skills.size / 5) * 60);
    var levelPts = pgState.level === 'senior' ? 15 : (pgState.level === 'middle' || pgState.level === 'lead' ? 8 : 2);
    var salaryPts = pgState.salary <= 23000 ? 10 : (pgState.salary <= 27000 ? 5 : 0);
    var formatPts = pgState.format === 'remote' ? 5 : (pgState.format === 'hybrid' ? 3 : 0);
    var total = Math.min(99, skillPts + levelPts + salaryPts + formatPts + 3);

    totalEl.textContent = total + '%';
    var setBar = function (id, txtId, val, max) {
      var bar = document.getElementById(id);
      var txt = document.getElementById(txtId);
      if (bar) bar.style.width = Math.round((val / max) * 100) + '%';
      if (txt) txt.textContent = val + ' / ' + max;
    };
    setBar('pgBarSkills', 'pgBarSkillsTxt', skillPts, 60);
    setBar('pgBarLevel', 'pgBarLevelTxt', levelPts, 15);
    setBar('pgBarSalary', 'pgBarSalaryTxt', salaryPts, 10);
    setBar('pgBarFormat', 'pgBarFormatTxt', formatPts, 5);
  }

  document.querySelectorAll('[data-pg-level]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      pgState.level = btn.getAttribute('data-pg-level');
      document.querySelectorAll('[data-pg-level]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
      updateFormulaPlayground();
    });
  });

  document.querySelectorAll('[data-pg-format]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      pgState.format = btn.getAttribute('data-pg-format');
      document.querySelectorAll('[data-pg-format]').forEach(function (b) { b.classList.toggle('is-selected', b === btn); });
      updateFormulaPlayground();
    });
  });

  var pgSalaryRange = document.getElementById('pgSalaryRange');
  var pgSalaryVal = document.getElementById('pgSalaryVal');
  if (pgSalaryRange) {
    pgSalaryRange.addEventListener('input', function () {
      pgState.salary = Number(pgSalaryRange.value);
      if (pgSalaryVal) pgSalaryVal.textContent = pgState.salary.toLocaleString('pl-PL') + ' zł';
      updateFormulaPlayground();
    });
  }

  document.querySelectorAll('[data-pg-skill]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var sk = btn.getAttribute('data-pg-skill');
      if (pgState.skills.has(sk)) {
        pgState.skills.delete(sk);
        btn.classList.remove('is-selected');
        btn.textContent = '+ ' + sk;
      } else {
        pgState.skills.add(sk);
        btn.classList.add('is-selected');
        btn.textContent = '✓ ' + sk;
      }
      updateFormulaPlayground();
    });
  });
  updateFormulaPlayground();

  /* ------------------------------------------------------------------------
     9. Sub-Page: Dla Rekruterów (Talent Search Presets & Anonymity Toggle)
     ------------------------------------------------------------------------ */
  var REC_PRESETS = {
    frontend: {
      q: '„Szukam Senior Frontend Developera z React, TypeScript i Next.js do pracy zdalnej.”',
      chips: ['Poziom: Senior', 'Format: Zdalnie', 'React', 'TypeScript', 'Next.js']
    },
    backend: {
      q: '„Mid Backend Developer — Python, Django, PostgreSQL, hybrydowo w Krakowie.”',
      chips: ['Poziom: Mid', 'Format: Hybrydowo', 'Kraków', 'Python', 'Django', 'PostgreSQL']
    },
    data: {
      q: '„Data Analyst ze znajomością SQL, Python i języka niemieckiego (C1).”',
      chips: ['Rola: Data Analyst', 'SQL', 'Python', 'Niemiecki C1']
    }
  };

  document.querySelectorAll('[data-rec-preset]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var p = REC_PRESETS[btn.getAttribute('data-rec-preset')];
      if (!p) return;
      var qEl = document.getElementById('recQueryDisplay');
      var cEl = document.getElementById('recParsedChips');
      if (qEl) qEl.textContent = p.q;
      if (cEl) {
        cEl.innerHTML = p.chips.map(function (c, i) {
          return '<span class="ns-badge ' + (i < 2 ? 'ns-badge--mint' : 'ns-badge--soft') + '">' + c + '</span>';
        }).join('');
      }
    });
  });

  document.querySelectorAll('[data-anon-mode]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var mode = btn.getAttribute('data-anon-mode');
      document.querySelectorAll('[data-anon-mode]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
      var avatar = document.getElementById('anonAvatar');
      var name = document.getElementById('anonName');
      var meta = document.getElementById('anonMeta');
      var contact = document.getElementById('anonContact');
      if (mode === 'revealed') {
        if (avatar) { avatar.textContent = 'KN'; avatar.style.background = '#2DBE49'; avatar.style.color = '#0B1F12'; }
        if (name) name.textContent = 'Kamil Nowak';
        if (meta) meta.textContent = 'Senior Frontend · Zdalnie · Zgoda udzielona';
        if (contact) contact.textContent = 'kamil.nowak@example.pl · CV_Kamil_Nowak.pdf · Bezpośredni czat aktywny';
      } else {
        if (avatar) { avatar.textContent = '#42'; avatar.style.background = '#0B1F12'; avatar.style.color = '#96FF99'; }
        if (name) name.textContent = 'Kandydat #42';
        if (meta) meta.textContent = 'Senior · Zdalnie · Dane chronione';
        if (contact) contact.textContent = 'Imię, e-mail i CV ukryte do czasu akceptacji oferty przez kandydata.';
      }
    });
  });

  /* ------------------------------------------------------------------------
     10. Sub-Page: Prywatność Toggle Simulator
     ------------------------------------------------------------------------ */
  var privBtn = document.getElementById('privToggleBtn');
  var privLbl = document.getElementById('privStatusLabel');
  var privDesc = document.getElementById('privStatusDesc');
  if (privBtn) {
    privBtn.addEventListener('click', function () {
      var next = privBtn.getAttribute('aria-checked') !== 'true';
      privBtn.setAttribute('aria-checked', String(next));
      if (privLbl) privLbl.textContent = next ? 'WŁĄCZONE (ANONIMOWY)' : 'WYŁĄCZONE (DOMYŚLNIE)';
      if (privDesc) {
        privDesc.textContent = next
          ? 'Zweryfikowani pracodawcy i rekruterzy widzą wyłącznie Twoją anonimową kartę (poziom, umiejętności, dopasowanie %). Twoje imię, e-mail i CV pozostają ukryte, dopóki nie zaakceptujesz zaproszenia.'
          : 'Twój profil jest całkowicie ukryty przed rekruterami i firmami. Możesz swobodnie przeglądać dopasowane oferty i aplikować bezpośrednio.';
      }
    });
  }

  /* ------------------------------------------------------------------------
     11. Claude.com-Style Embedded Footer AI Prompt Box
     ------------------------------------------------------------------------ */
  var footerForm = document.getElementById('footerPromptForm');
  var footerInput = document.getElementById('footerPromptInput');
  var footerResult = document.getElementById('footerPromptResult');

  function runFooterPrompt(query) {
    var q = (query || '').trim();
    if (!q || !footerResult) return;
    footerResult.innerHTML =
      '<span style="font-family:var(--font-mono);font-size:11px;color:#96FF99">NEXTSTEP AI · PODGLĄD DLA: „' +
      q.replace(/[<>&"]/g, '') + '”</span>' +
      '<span>Znaleziono <strong>14 pasujących ofert</strong> (w tym 5 z wynikiem 85%+). Zaloguj się, aby zobaczyć pełną listę z uzasadnieniem AI.</span>' +
      '<div><a href="app.html#/search" class="ns-btn ns-btn--mint ns-btn--sm" style="padding:7px 12px;font-size:12.5px">Otwórz wyniki w aplikacji →</a></div>';
    footerResult.classList.add('is-visible');
  }

  if (footerForm && footerInput) {
    footerForm.addEventListener('submit', function (e) {
      e.preventDefault();
      runFooterPrompt(footerInput.value);
    });
    footerInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        runFooterPrompt(footerInput.value);
      }
    });
  }

  document.querySelectorAll('[data-footer-chip]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      var val = chip.getAttribute('data-footer-chip');
      if (footerInput) footerInput.value = val;
      runFooterPrompt(val);
    });
  });

  /* ------------------------------------------------------------------------
     12. Floating "Nowość" Toast Dismissal
     ------------------------------------------------------------------------ */
  var newsCard = document.getElementById('floatingNews');
  var closeNewsBtn = document.getElementById('closeNewsBtn');
  if (closeNewsBtn && newsCard) {
    closeNewsBtn.addEventListener('click', function () {
      newsCard.classList.add('is-hidden');
    });
  }

  /* ------------------------------------------------------------------------
     13. Mouse Parallax on All Bauhaus Figure Stages & Scroll Reveal
     ------------------------------------------------------------------------ */
  if (!reducedMotion) {
    document.querySelectorAll('.ns-geo-stage').forEach(function (stage) {
      var wrap = stage.querySelector(':scope > .ns-geo-wrap');
      if (!wrap) return;
      stage.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse') return;
        var r = stage.getBoundingClientRect();
        var x = ((e.clientX - r.left) / r.width - 0.5) * -18;
        var y = ((e.clientY - r.top) / r.height - 0.5) * -12;
        wrap.style.setProperty('--mx', (x * 0.7).toFixed(1) + 'px');
        wrap.style.setProperty('--my', (y * 0.7).toFixed(1) + 'px');
        wrap.style.setProperty('--mx2', (x * 1.45).toFixed(1) + 'px');
        wrap.style.setProperty('--my2', (y * 1.45).toFixed(1) + 'px');
      }, { passive: true });

      stage.addEventListener('pointerleave', function () {
        wrap.style.setProperty('--mx', '0px');
        wrap.style.setProperty('--my', '0px');
        wrap.style.setProperty('--mx2', '0px');
        wrap.style.setProperty('--my2', '0px');
      }, { passive: true });
    });
  }

  var revealObserver = (!reducedMotion && 'IntersectionObserver' in window)
    ? new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            en.target.classList.add('is-visible');
            revealObserver.unobserve(en.target);
          }
        });
      }, { threshold: 0.12 })
    : null;

  function observeReveals() {
    document.querySelectorAll('.ns-reveal').forEach(function (el) {
      if (reducedMotion || !revealObserver) {
        el.classList.add('is-visible');
      } else if (!el.classList.contains('is-visible')) {
        revealObserver.observe(el);
      }
    });
  }

  // Initial route boot
  activatePage(getRouteFromHash());

  /* ------------------------------------------------------------------------
     14. V4.1 Interactive Engines (Sub-Nav Utility, 4-Tab Showcase, Feed, Pipeline, Agent Loop, Carousel)
     ------------------------------------------------------------------------ */
  var toastEl = document.getElementById('nsToast');
  var toastMsgEl = document.getElementById('nsToastMsg');
  var toastUndoBtn = document.getElementById('nsToastUndo');
  var toastTimer = null;
  var toastUndoCb = null;

  function showToast(msg, onUndo) {
    if (!toastEl || !toastMsgEl) return;
    toastMsgEl.textContent = msg;
    toastUndoCb = typeof onUndo === 'function' ? onUndo : null;
    if (toastUndoBtn) toastUndoBtn.style.display = toastUndoCb ? 'inline' : 'none';
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('is-visible'); }, 4200);
  }

  if (toastUndoBtn) {
    toastUndoBtn.addEventListener('click', function () {
      if (toastUndoCb) toastUndoCb();
      toastEl.classList.remove('is-visible');
    });
  }

  /* Sub-Nav Utility Dropdown ("Odkryj tutaj") */
  var utilMenu = document.getElementById('nsUtilMenu');
  var utilTrigger = document.getElementById('nsUtilTrigger');
  if (utilMenu && utilTrigger) {
    utilTrigger.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = utilMenu.classList.toggle('is-open');
      utilTrigger.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', function () {
      utilMenu.classList.remove('is-open');
      utilTrigger.setAttribute('aria-expanded', 'false');
    });
  }

  var utilAskAi = document.getElementById('utilAskAi');
  if (utilAskAi && footerInput) {
    utilAskAi.addEventListener('click', function () {
      var pageName = ROUTE_BREADCRUMBS[getRouteFromHash()] || 'NextStep';
      footerInput.value = 'Opowiedz więcej o: ' + pageName;
      footerInput.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
      setTimeout(function () { footerInput.focus(); runFooterPrompt(footerInput.value); }, 350);
    });
  }

  var utilCopyMd = document.getElementById('utilCopyMd');
  if (utilCopyMd) {
    utilCopyMd.addEventListener('click', function () {
      var md = '# NextStep — ' + (ROUTE_BREADCRUMBS[getRouteFromHash()] || 'Strona główna') +
        '\nAI job search dla IT w Polsce: dopasowanie 0–100%, uzasadnienie maszynowe, anonimowe karty i zgodność z EU AI Act.';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(md).catch(function () {});
      }
      showToast('Skopiowano podsumowanie strony (Markdown)');
    });
  }

  /* Crown-Jewel 4-Tab Showcase Switcher (Alternating Plate + Side Flip) */
  var showcasePlate = document.getElementById('showcasePlate');
  var plateClasses = ['ns-plate--mint', 'ns-plate--sage', 'ns-plate--cream', 'ns-plate--ink'];
  document.querySelectorAll('#showcaseTabs [data-sc-tab]').forEach(function (tab) {
    tab.addEventListener('click', function () {
      var target = tab.getAttribute('data-sc-tab');
      var plateCls = tab.getAttribute('data-sc-plate');
      document.querySelectorAll('#showcaseTabs [data-sc-tab]').forEach(function (t) {
        t.classList.toggle('is-active', t === tab);
      });
      if (showcasePlate && plateCls) {
        plateClasses.forEach(function (c) { showcasePlate.classList.remove(c); });
        showcasePlate.classList.add(plateCls);
      }
      document.querySelectorAll('[data-sc-panel]').forEach(function (p) {
        p.classList.toggle('is-active', p.getAttribute('data-sc-panel') === target);
      });
    });
  });

  /* Interactive Kanał Rekomendacje Demo Card */
  var FEED_ITEMS = [
    { badge: 'NOWA · 89% DOPASOWANIA', title: 'Fullstack Engineer (React + Node)', meta: 'FinPulse · Warszawa / Zdalnie · 19–24 tys. zł', why: '✓ React, TypeScript, Node.js · brak: Docker. Zespół produktowy z bezpośrednim wpływem na architekturę.' },
    { badge: 'WYSOKIE ZAROBKI · 93% DOPASOWANIA', title: 'Senior Frontend Developer', meta: 'NordWave Tech · Zdalnie · 21–26 tys. zł', why: '✓ React, TypeScript, Next.js · brak: GraphQL. Pełna praca zdalna i nowoczesny design system.' },
    { badge: 'MAŁO APLIKACJI · 86% DOPASOWANIA', title: 'Design Systems Engineer', meta: 'VeloData · Kraków / Hybrydowo · 17–21 tys. zł', why: '✓ TypeScript, React, CSS · brak: Storybook. Bliska współpraca z zespołem UX/UI.' }
  ];
  var feedIdx = 0;
  function renderFeedDemo() {
    var item = FEED_ITEMS[feedIdx];
    var b = document.getElementById('feedDemoBadge');
    var c = document.getElementById('feedDemoCounter');
    var t = document.getElementById('feedDemoTitle');
    var m = document.getElementById('feedDemoMeta');
    var w = document.getElementById('feedDemoWhy');
    if (b) b.textContent = item.badge;
    if (c) c.textContent = (feedIdx + 1) + ' z ' + FEED_ITEMS.length;
    if (t) t.textContent = item.title;
    if (m) m.textContent = item.meta;
    if (w) w.textContent = item.why;
  }
  document.querySelectorAll('[data-feed-act]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var act = btn.getAttribute('data-feed-act');
      var prevIdx = feedIdx;
      var curTitle = FEED_ITEMS[feedIdx].title;
      feedIdx = (feedIdx + 1) % FEED_ITEMS.length;
      renderFeedDemo();
      if (act === 'save') showToast('Zapisano ofertę: ' + curTitle, function () { feedIdx = prevIdx; renderFeedDemo(); });
      else if (act === 'skip') showToast('Ukryto ofertę: ' + curTitle, function () { feedIdx = prevIdx; renderFeedDemo(); });
    });
  });

  /* Interactive Tablica Aplikacji Status Cycler + Undo Toast */
  var STATUSES = [
    { label: 'Zapisana', color: '#9AA59E' },
    { label: 'Wysłana', color: '#5B8DEF' },
    { label: 'Rozmowa', color: '#E3A93B' },
    { label: 'Oferta', color: '#2DBE49' }
  ];
  document.querySelectorAll('[data-cycle-status]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var prev = Number(btn.getAttribute('data-cycle-status')) || 0;
      var next = (prev + 1) % STATUSES.length;
      function applyStatus(idx) {
        btn.setAttribute('data-cycle-status', String(idx));
        var dot = btn.querySelector('.ns-status-dot');
        var lbl = btn.querySelector('span:last-child');
        if (dot) dot.style.background = STATUSES[idx].color;
        if (lbl) lbl.textContent = STATUSES[idx].label;
      }
      applyStatus(next);
      showToast('Zmieniono status na: ' + STATUSES[next].label, function () { applyStatus(prev); });
    });
  });

  /* Auto-Cycling Split-Pane Live Agent Spotlight */
  var agentSteps = Array.from(document.querySelectorAll('[data-agent-step]'));
  var agentRows = Array.from(document.querySelectorAll('[data-agent-row]'));
  if (agentSteps.length && !reducedMotion) {
    var activeAgentStep = 1;
    setInterval(function () {
      activeAgentStep = (activeAgentStep + 1) % agentSteps.length;
      agentSteps.forEach(function (el, i) {
        el.classList.toggle('is-done', i < activeAgentStep);
        el.classList.toggle('is-running', i === activeAgentStep);
      });
      agentRows.forEach(function (row, i) {
        row.classList.toggle('is-highlighted', i === (activeAgentStep % agentRows.length));
      });
    }, 2200);
  }

  /* Borderless 3-Column Testimonial Carousel (Cowork Block 9) */
  var TESTIMONIALS = [
    [
      { quote: '„Pierwszy raz widzę dokładnie, dlaczego oferta do mnie pasuje. Oszczędza mi to godziny przeglądania ogłoszeń.”', author: 'Marta K.', role: 'FRONTEND DEVELOPER · KRAKÓW' },
      { quote: '„Ustawiłem profil w dwie minuty. Następnego dnia miałem listę pięciu ofert powyżej 88%, które naprawdę miały sens.”', author: 'Piotr W.', role: 'BACKEND ENGINEER · WROCŁAW' },
      { quote: '„Jako junior nie wiedziałam, gdzie zacząć. NextStep pokazał mi oferty na moim poziomie i podpowiedział brakujące skille.”', author: 'Anna N.', role: 'DATA ANALYST · WARSZAWA' }
    ],
    [
      { quote: '„Wyszukiwanie AI po opisie w panelu rekrutera skróciło nam wstępny screening z dwóch dni do piętnastu minut.”', author: 'Tomasz R.', role: 'TECH RECRUITER · GDAŃSK' },
      { quote: '„Anonimowe karty kandydatów sprawiają, że skupiamy się wyłącznie na umiejętnościach i dopasowaniu do zespołu.”', author: 'Karolina M.', role: 'HEAD OF TALENT · WARSZAWA' },
      { quote: '„Kanał Rekomendacje i przełącznik widoczności to najlepszy UX wśród polskich portali z pracą IT.”', author: 'Jakub S.', role: 'FULLSTACK LEAD · POZNAŃ' }
    ]
  ];
  var testSlide = 0;
  var testTrack = document.getElementById('testimonialTrack');
  var testDots = document.getElementById('testimonialDots');
  function renderTestimonials() {
    if (!testTrack || !testDots) return;
    testTrack.innerHTML = TESTIMONIALS[testSlide].map(function (t) {
      return '<article class="ns-quote-col">' +
        '<blockquote class="ns-quote-text">' + t.quote + '</blockquote>' +
        '<div><strong style="display:block;font-size:14.5px">' + t.author + '</strong>' +
        '<span style="font-family:var(--font-mono);font-size:11.5px;color:var(--muted)">' + t.role + '</span></div>' +
        '</article>';
    }).join('');
    testDots.innerHTML = TESTIMONIALS.map(function (_, i) {
      return '<button type="button" class="ns-carousel-dot' + (i === testSlide ? ' is-active' : '') + '" data-test-dot="' + i + '" aria-label="Slajd ' + (i + 1) + '"></button>';
    }).join('');
    testDots.querySelectorAll('[data-test-dot]').forEach(function (d) {
      d.addEventListener('click', function () {
        testSlide = Number(d.getAttribute('data-test-dot'));
        renderTestimonials();
      });
    });
  }
  var testPrev = document.getElementById('testPrev');
  var testNext = document.getElementById('testNext');
  if (testPrev) testPrev.addEventListener('click', function () { testSlide = (testSlide - 1 + TESTIMONIALS.length) % TESTIMONIALS.length; renderTestimonials(); });
  if (testNext) testNext.addEventListener('click', function () { testSlide = (testSlide + 1) % TESTIMONIALS.length; renderTestimonials(); });
  renderTestimonials();
})();
