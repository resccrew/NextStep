/* global React */
const { useState, useEffect, useMemo, useRef } = React;

// ============ Icons (inline SVG, no emoji — DESIGN.md §11) ============
const svgBase = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
const Icon = {
  Search: (p) => <svg width="16" height="16" {...svgBase} {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>,
  Home: (p) => <svg width="16" height="16" {...svgBase} {...p}><path d="M3 11.5 12 4l9 7.5" /><path d="M5 10v10h14V10" /></svg>,
  Briefcase: (p) => <svg width="16" height="16" {...svgBase} {...p}><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>,
  Profile: (p) => <svg width="16" height="16" {...svgBase} {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c.8-4.4 4.1-7 8-7s7.2 2.6 8 7" /></svg>,
  Saved: (p) => <svg width="16" height="16" {...svgBase} {...p}><path d="M6 4h12v17l-6-4-6 4z" /></svg>,
  Bookmark: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M6 4h12v17l-6-4-6 4z" /></svg>,
  Bell: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M6 8a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>,
  Arrow: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>,
  ArrowLeft: (p) => <svg width="16" height="16" {...svgBase} {...p}><path d="M19 12H5" /><path d="m11 18-6-6 6-6" /></svg>,
  Check: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M20 6 9 17l-5-5" /></svg>,
  X: (p) => <svg width="16" height="16" {...svgBase} {...p}><path d="M18 6 6 18M6 6l12 12" /></svg>,
  Plus: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M12 5v14M5 12h14" /></svg>,
  Chevron: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="m6 9 6 6 6-6" /></svg>,
  Filter: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M3 5h18" /><path d="M6 12h12" /><path d="M10 19h4" /></svg>,
  External: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M14 4h6v6" /><path d="M20 4 10 14" /><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" /></svg>,
  Play: (p) => <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}><path d="M7 4v16l13-8z" /></svg>,
  Spark: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8" /></svg>,
  AI: (p) => <svg width="16" height="16" {...svgBase} {...p}><path d="M12 2v3M12 19v3M5 12H2M22 12h-3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /><circle cx="12" cy="12" r="4" /></svg>,
  Settings: (p) => <svg width="16" height="16" {...svgBase} {...p}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1" /></svg>,
  Mail: (p) => <svg width="16" height="16" {...svgBase} {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>,
  Building: (p) => <svg width="16" height="16" {...svgBase} {...p}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M9 8h2M13 8h2M9 12h2M13 12h2M10 21v-4h4v4" /></svg>,
  Shield: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z" /></svg>,
  Bolt: (p) => <svg width="16" height="16" {...svgBase} {...p}><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>,
  Moon: (p) => <svg width="16" height="16" {...svgBase} {...p}><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>,
  Sun: (p) => <svg width="16" height="16" {...svgBase} {...p}><circle cx="12" cy="12" r="5" /><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" /></svg>,
  Chat: (p) => <svg width="16" height="16" {...svgBase} {...p}><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>,
  Send: (p) => <svg width="16" height="16" {...svgBase} {...p}><path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" /></svg>,
  Edit: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" /></svg>,
  Trash: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>,
  Refresh: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" /><path d="M16 16h5v5" /></svg>,
  ListPlus: (p) => <svg width="16" height="16" {...svgBase} {...p}><path d="M11 12H3M16 6H3M16 18H3M18 9v6M21 12h-6" /></svg>,
  Users: (p) => <svg width="16" height="16" {...svgBase} {...p}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>,
  Star: ({ filled, ...p }) => <svg width="14" height="14" {...svgBase} fill={filled ? 'currentColor' : 'none'} {...p}><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" /></svg>,
  ChevronLeft: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="m15 18-6-6 6-6" /></svg>,
  ChevronRight: (p) => <svg width="14" height="14" {...svgBase} {...p}><path d="m9 18 6-6-6-6" /></svg>,
  Camera: (p) => <svg width="15" height="15" {...svgBase} {...p}><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" /><circle cx="12" cy="13" r="3" /></svg>,
  FileText: (p) => <svg width="15" height="15" {...svgBase} {...p}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /><path d="M16 13H8M16 17H8M10 9H8" /></svg>
};

// ============ Status helpers (DESIGN.md §2 — application status colors, lighter tints on dark) ============
const STATUS = {
  saved:     { label: 'Zapisana',  color: 'var(--st-saved)' },
  sent:      { label: 'Wysłana',   color: 'var(--st-sent)' },
  interview: { label: 'Rozmowa',   color: 'var(--st-interview)' },
  offer:     { label: 'Oferta',    color: 'var(--st-offer)' },
  rejected:  { label: 'Odrzucona', color: 'var(--st-rejected)' }
};
const STATUS_ORDER = ['saved', 'sent', 'interview', 'offer', 'rejected'];

const EMPLOYER_STATUS = {
  pending:  { label: 'Oczekuje na weryfikację', color: 'var(--st-interview)' },
  verified: { label: 'Zweryfikowane',           color: 'var(--st-offer)' },
  rejected: { label: 'Odrzucone',               color: 'var(--st-rejected)' }
};

// ============ Helpers ============
// "2026-12-14T18:14:34Z" -> "2 godz. temu"; anything that is not a date is returned as is.
function relTime(value) {
  if (!value) return '';
  const ts = Date.parse(value);
  if (Number.isNaN(ts)) return String(value);
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (mins < 1) return 'przed chwilą';
  if (mins < 60) return `${mins} min temu`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} godz. temu`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'wczoraj';
  if (days < 14) return `${days} dni temu`;
  if (days < 60) return `${Math.round(days / 7)} tyg. temu`;
  return `${Math.round(days / 30)} mies. temu`;
}

// Splits job tags into the ones the user has and the missing ones (case-insensitive).
function splitSkills(job, mySkills) {
  const mine = new Set((mySkills || []).map((s) => String(s).toLowerCase()));
  const tags = job.tags || [];
  return {
    have: tags.filter((t) => mine.has(String(t).toLowerCase())),
    miss: tags.filter((t) => !mine.has(String(t).toLowerCase()))
  };
}

// Salaries older than the v5 slider were stored divided by 10 (e.g. 200 meant 2 000 zł).
function normalizeSalary(value) {
  const n = Number(value) || 0;
  return n > 0 && n < 1000 ? n * 10 : n;
}
function formatPln(value) {
  return `${Number(value).toLocaleString('pl-PL').replace(/ /g, ' ')} zł`;
}

// Same four checks as the Profil screen checklist.
function profileCompleteness(p) {
  const done = [
    !!p.role,
    !!p.experience,
    (p.skills || []).length >= 3,
    (p.formats || []).length > 0 && !!p.salary
  ].filter(Boolean).length;
  return Math.round((done / 4) * 100);
}

function plural(n, one, few, many) {
  if (n === 1) return one;
  const last = n % 10;
  const lastTwo = n % 100;
  if (last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) return few;
  return many;
}

function initialsOf(user) {
  return (user.name || user.username || user.email || '?').split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase();
}

// ============ Logo ============
function Logo({ size = 28, dark = false }) {
  // Wordmark "NextStep" with the snake as the S; the snake alone is shown where space is tight (see .logo-mark in styles.css)
  const v = dark ? '-white' : '';
  const h = Math.round(size * 0.85);
  return (
    <div className="logo-row">
      <img className="logo-word" src={`assets/logo-wordmark${v}.svg`} alt="NextStep" style={{ height: h, width: 'auto', display: 'block' }} />
      <img className="logo-mark" src={`assets/logo-mark${v}.svg`} alt="NextStep" style={{ height: size, width: 'auto' }} />
    </div>
  );
}

// ============ Avatar ============
function resolveMediaUrl(url) {
  if (!url) return '';
  if (/^https?:|^data:|^blob:/.test(url)) return url;
  return `${window.API_BASE || ''}${url.startsWith('/') ? '' : '/'}${url}`;
}

function Avatar({ name = 'AB', size = 36, avatarUrl = null }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [avatarUrl]);
  const initials = (name || '?').split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase();
  const src = resolveMediaUrl(avatarUrl);
  if (src && !broken) {
    return (
      <span className="avatar avatar-img" style={{ width: size, height: size }}>
        <img src={src} alt={name} onError={() => setBroken(true)} />
      </span>
    );
  }
  return <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.36 }}>{initials}</span>;
}

// ============ Candidate Avatar (photo / editorial SVG portrait / privacy-safe anonymous avatar) ============
const CAND_AVATAR_PALETTES = [
  { bg1: '#D6F5DC', bg2: '#A8EBB6', shirt: '#155E35', accent: '#2DBE49', anonFg: '#155E35' },
  { bg1: '#DBEAFE', bg2: '#BFDBFE', shirt: '#1E40AF', accent: '#3B82F6', anonFg: '#1E3A8A' },
  { bg1: '#EDE9FE', bg2: '#DDD6FE', shirt: '#5B21B6', accent: '#7C3AED', anonFg: '#4C1D95' },
  { bg1: '#FCE7F3', bg2: '#FBCFE8', shirt: '#9D174D', accent: '#DB2777', anonFg: '#831843' },
  { bg1: '#FEF3C7', bg2: '#FDE68A', shirt: '#92400E', accent: '#D97706', anonFg: '#78350F' },
  { bg1: '#CCFBF1', bg2: '#99F6E4', shirt: '#115E59', accent: '#0D9488', anonFg: '#134E4A' },
  { bg1: '#FFE4E6', bg2: '#FECDD3', shirt: '#9F1239', accent: '#E11D48', anonFg: '#881337' },
  { bg1: '#E0E7FF', bg2: '#C7D2FE', shirt: '#3730A3', accent: '#4F46E5', anonFg: '#312E81' }
];
const CAND_SKINS = ['#F6D2B8', '#EAB896', '#D99B72', '#F3C7A9', '#C68459'];
const CAND_HAIRS = ['#1F2421', '#4A3123', '#6E472B', '#2B303A', '#8C5A2B', '#161A1D'];

function hashSeed(input) {
  return Array.from(String(input || '0')).reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) >>> 0, 17);
}

function CandidateAvatar({ candidate, name, id, avatarUrl, isAnonymous, size = 48, showBadge = false, className = '' }) {
  const c = candidate || {};
  const anon = isAnonymous !== undefined ? !!isAnonymous : !!c.is_anonymous;
  const displayName = name || c.display_name || c.name || 'Kandydat';
  const url = resolveMediaUrl(avatarUrl !== undefined ? avatarUrl : (c.avatar_url || ''));
  const variant = c.avatar_variant || null;
  const seed = hashSeed(id || c.id || c.candidate_id || displayName);

  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => { setBroken(false); }, [url]);

  const palIdx = (variant && typeof variant.palette === 'number') ? variant.palette % CAND_AVATAR_PALETTES.length : seed % CAND_AVATAR_PALETTES.length;
  const pal = CAND_AVATAR_PALETTES[palIdx];
  const uid = `ca-${seed}-${size}`;

  const renderBadge = () => {
    if (!showBadge || size < 36) return null;
    if (anon) {
      return (
        <span className="cand-avatar-badge is-anon" title="Profil anonimowy — dane ukryte do akceptacji oferty" aria-hidden="true">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z" />
          </svg>
        </span>
      );
    }
    if (c.source === 'applied' || c.certificate_grade) {
      return (
        <span className="cand-avatar-badge is-verified" title={c.source === 'applied' ? 'Bezpośrednia aplikacja — profil otwarty' : `Certyfikat ${c.certificate_grade}`} aria-hidden="true">
          <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </span>
      );
    }
    return null;
  };

  // Real photo when revealed and URL is available
  if (!anon && url && !broken) {
    return (
      <span className={`cand-avatar ${className}`} style={{ width: size, height: size }}>
        <span className="cand-avatar-frame">
          <img src={url} alt={displayName} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        </span>
        {renderBadge()}
      </span>
    );
  }

  // Privacy-safe stylized avatar for anonymous candidates (distinct per candidate, never exposes appearance)
  if (anon) {
    const numMatch = /#(\d+)/.exec(displayName);
    const shortTag = numMatch ? `#${numMatch[1].slice(-2)}` : '';
    const ringRot = (seed % 6) * 30;
    return (
      <span className={`cand-avatar is-anon ${className}`} style={{ width: size, height: size }} aria-hidden="true">
        <span className="cand-avatar-frame">
          <svg viewBox="0 0 64 64" width="100%" height="100%" focusable="false">
            <defs>
              <linearGradient id={uid} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={pal.bg1} />
                <stop offset="100%" stopColor={pal.bg2} />
              </linearGradient>
            </defs>
            <rect width="64" height="64" fill={`url(#${uid})`} />
            <circle cx="52" cy="12" r="18" fill={pal.accent} opacity="0.14" transform={`rotate(${ringRot} 32 32)`} />
            <circle cx="12" cy="54" r="16" fill={pal.shirt} opacity="0.1" />
            {/* Minimalist frosted person silhouette */}
            <circle cx="32" cy="24" r="10.5" fill={pal.anonFg} opacity="0.82" />
            <path d="M13 58c1.8-11 9.5-17 19-17s17.2 6 19 17" fill={pal.anonFg} opacity="0.82" />
            {shortTag && size >= 40 && (
              <text x="32" y="54" textAnchor="middle" fill="#FFFFFF" opacity="0.9"
                fontFamily="var(--font-mono), monospace" fontWeight="700" fontSize="9.5">{shortTag}</text>
            )}
          </svg>
        </span>
        {renderBadge()}
      </span>
    );
  }

  // Editorial illustrated portrait for revealed candidates
  const skin = CAND_SKINS[((variant && variant.skin) ?? (seed >> 2)) % CAND_SKINS.length];
  const hair = CAND_HAIRS[((variant && variant.hairColor) ?? (seed >> 4)) % CAND_HAIRS.length];
  const hairStyle = ((variant && variant.hairStyle) ?? (seed >> 6)) % 5; // 0: short, 1: bob, 2: wavy long, 3: side-part, 4: curly/top
  const glasses = variant && typeof variant.glasses === 'boolean' ? variant.glasses : (seed % 4 === 0);

  return (
    <span className={`cand-avatar ${className}`} style={{ width: size, height: size }} aria-hidden="true">
      <span className="cand-avatar-frame">
        <svg viewBox="0 0 64 64" width="100%" height="100%" focusable="false">
          <defs>
            <linearGradient id={uid} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={pal.bg1} />
              <stop offset="100%" stopColor={pal.bg2} />
            </linearGradient>
          </defs>
          <rect width="64" height="64" fill={`url(#${uid})`} />
          <circle cx="54" cy="12" r="16" fill="#FFFFFF" opacity="0.32" />

          {/* Back hair layer for longer styles */}
          {hairStyle === 1 && (
            <path d="M17 27c0-10 6.5-16 15-16s15 6 15 16v14c0 3-2.5 5-5 5H22c-2.5 0-5-2-5-5V27z" fill={hair} />
          )}
          {hairStyle === 2 && (
            <path d="M16 27c0-10.5 7-16.5 16-16.5S48 16.5 48 27v20c0 2-2 4-4 4H20c-2 0-4-2-4-4V27z" fill={hair} />
          )}

          {/* Shoulders & sweater/shirt */}
          <path d="M10 64c2-13.5 10.5-20 22-20s20 6.5 22 20H10z" fill={pal.shirt} />
          <path d="M24 44.5c2.2 3.2 5 4.8 8 4.8s5.8-1.6 8-4.8" fill="none" stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="2.2" strokeLinecap="round" />

          {/* Neck & head */}
          <rect x="27.5" y="36" width="9" height="10" rx="4.5" fill={skin} />
          <ellipse cx="32" cy="27.5" rx="11.2" ry="12.6" fill={skin} />

          {/* Subtle ears */}
          <circle cx="20.8" cy="28.5" r="2.3" fill={skin} />
          <circle cx="43.2" cy="28.5" r="2.3" fill={skin} />

          {/* Hair front layer */}
          {hairStyle === 0 && (
            <path d="M20.5 25c.4-7.8 5.2-12.5 11.8-12.5 6.4 0 11 4.4 11.3 12.2-1.8-3.4-5.5-5.2-11.2-5.2-5.8 0-9.6 1.8-11.9 5.5z" fill={hair} />
          )}
          {hairStyle === 1 && (
            <path d="M20.2 26c.5-7.8 5.2-12.5 11.8-12.5 6.6 0 11.3 4.7 11.8 12.5-2.6-4.2-7.8-6-11.8-6-4 0-9.2 1.8-11.8 6z" fill={hair} />
          )}
          {hairStyle === 2 && (
            <path d="M20 25.5c.8-7.5 5.4-12 12-12 6.6 0 11.2 4.5 12 12-3.5-3.2-7.2-4.6-12-4.6-4.8 0-8.5 1.4-12 4.6z" fill={hair} />
          )}
          {hairStyle === 3 && (
            <path d="M20.4 25.2c.2-8.2 5.6-13.2 12.6-12.8 6 .4 10.4 4.8 10.6 12.2-2.6-4.2-6.8-4.5-10.8-5.4-4.2-.9-8.8.8-12.4 6z" fill={hair} />
          )}
          {hairStyle === 4 && (
            <g fill={hair}>
              <circle cx="23.5" cy="18.5" r="4.6" />
              <circle cx="29" cy="15.5" r="5" />
              <circle cx="35.5" cy="15.5" r="5" />
              <circle cx="40.5" cy="18.8" r="4.5" />
              <circle cx="21" cy="23" r="3.4" />
              <circle cx="43" cy="23" r="3.4" />
            </g>
          )}

          {/* Facial features (minimalist editorial) */}
          <circle cx="27.8" cy="28" r="1.45" fill="#1A1D1B" />
          <circle cx="36.2" cy="28" r="1.45" fill="#1A1D1B" />
          <path d="M28.6 33.4c1.9 1.7 4.9 1.7 6.8 0" fill="none" stroke="#1A1D1B" strokeOpacity="0.65" strokeWidth="1.5" strokeLinecap="round" />

          {/* Optional minimalist glasses */}
          {glasses && (
            <g fill="none" stroke="#1A1D1B" strokeOpacity="0.72" strokeWidth="1.4">
              <rect x="23.4" y="25.2" width="7.6" height="5.6" rx="2.4" />
              <rect x="33" y="25.2" width="7.6" height="5.6" rx="2.4" />
              <path d="M31 27.8h2" />
            </g>
          )}
        </svg>
      </span>
      {renderBadge()}
    </span>
  );
}

// ============ Match column (big % + coverage bar) ============
function MatchCol({ value }) {
  return (
    <div className="mcol">
      <span className={`pct ${value >= 80 ? 'hi' : 'lo'}`}>{value}%</span>
      <span className="bar"><span className="bar-in" style={{ width: `${value}%` }}></span></span>
    </div>
  );
}

// ============ Sidebar ============
function SidebarShell({ children }) {
  return (
    <aside className="sidebar" aria-label="Menu główne">
      <div className="brand-row"><Logo size={24} /></div>
      {children}
    </aside>
  );
}

function UserRow({ user }) {
  return (
    <div className="sidebar-user">
      <Avatar name={initialsOf(user)} size={32} avatarUrl={user.avatar_url} />
      <div className="who">
        <span className="name">{user.name || user.username || 'Użytkownik'}</span>
        <span className="email">{user.email}</span>
      </div>
    </div>
  );
}

function Sidebar({ page, onNav, user, completeness = 0, onOpenRecs, pendingInvitations = 0, unreadMessages = 0 }) {
  const items = [
    { id: 'home', label: 'Home', icon: <Icon.Home /> },
    { id: 'search', label: 'Oferty', icon: <Icon.Briefcase /> },
    { id: 'saved', label: 'Aplikacje', icon: <Icon.Saved /> },
    { id: 'invitations', label: 'Zaproszenia', icon: <Icon.Mail />, badge: pendingInvitations },
    { id: 'my-jobs', label: 'Własne oferty', icon: <Icon.ListPlus /> },
    { id: 'chat', label: 'Wiadomości', icon: <Icon.Chat />, badge: unreadMessages },
    { id: 'profile', label: 'Profil', icon: <Icon.Profile /> },
    { id: 'settings', label: 'Ustawienia', icon: <Icon.Settings /> }
  ];

  return (
    <SidebarShell>
      <nav className="nav-list">
        {items.map((it) =>
          <button key={it.id} type="button"
            className={`nav-item ${page === it.id ? 'is-active' : ''}`}
            aria-current={page === it.id ? 'page' : undefined}
            onClick={() => onNav(it.id)}>
            {it.icon}{it.label}
            {it.badge > 0 && <span className="cnt" aria-label={`${it.badge} oczekujących`}>{it.badge}</span>}
            {it.tag && !it.badge && <span className="nav-stage-tag">{it.tag}</span>}
          </button>
        )}
        <button type="button" className="recs-btn" onClick={onOpenRecs}><Icon.Play />Rekomendacje</button>
      </nav>
      <div className="sidebar-spacer"></div>
      <button type="button" className="completeness-card" onClick={() => onNav('profile')}>
        <span className="completeness-row">
          <span style={{ fontWeight: 600 }}>Profil uzupełniony</span>
          <span className="muted">{completeness}%</span>
        </span>
        <span className="bar"><span className="bar-in" style={{ width: `${completeness}%` }}></span></span>
      </button>
      <UserRow user={user} />
    </SidebarShell>);
}

// ============ Employer / Recruiter Sidebar (F4, F9, DESIGN.md §10) ============
function EmployerSidebar({ page, onNav, user, company, hasCompanyVacancies = true, pendingClaims = 0, unreadMessages = 0 }) {
  const isLegacy = user && user.account_type === 'employer';
  const rec = (user && user.recruiter) || null;
  const isCompany = !isLegacy && !!rec && rec.kind === 'company';
  const items = [];
  if (isLegacy) {
    items.push({ id: 'jobs', label: 'Oferty firmy', icon: <Icon.Briefcase /> });
    items.push({ id: 'company', label: 'Profil firmy', icon: <Icon.Building /> });
  } else {
    items.push({ id: 'candidates', label: 'Kandydaci', icon: <Icon.Users /> });
    if (isCompany && hasCompanyVacancies) {
      items.push({ id: 'company-jobs', label: 'Oferty firmy', icon: <Icon.Briefcase />, badge: pendingClaims });
    }
  }
  items.push({ id: 'my-jobs', label: 'Własne oferty', icon: <Icon.ListPlus /> });
  if (!isLegacy) {
    items.push({ id: 'offers', label: 'Oferty wysłane', icon: <Icon.Send /> });
    items.push({ id: 'chat', label: 'Czat', icon: <Icon.Chat />, badge: unreadMessages });
  }
  items.push({ id: 'settings', label: 'Ustawienia', icon: <Icon.Settings /> });

  const st = company ? EMPLOYER_STATUS[company.status] : null;
  const isActive = (id) => page === id || (id === 'candidates' && page === 'talent-search');

  return (
    <SidebarShell>
      <nav className="nav-list" aria-label="Nawigacja rekrutera">
        {items.map((it) =>
          <button key={it.id} type="button"
            className={`nav-item ${isActive(it.id) ? 'is-active' : ''}`}
            aria-current={isActive(it.id) ? 'page' : undefined}
            onClick={() => onNav(it.id)}>
            {it.icon}{it.label}
            {it.badge > 0 && <span className="cnt" aria-label={`${it.badge} oczekujących`}>{it.badge}</span>}
            {it.tag && !it.badge && <span className="nav-stage-tag">{it.tag}</span>}
          </button>
        )}
      </nav>
      <div className="sidebar-spacer"></div>
      <div className="company-card">
        {isLegacy ? (
          <>
            <span className="company-card-name">{company ? company.company : 'Brak profilu firmy'}</span>
            {st && <span className="st" style={{ fontSize: 12, color: 'var(--muted)' }}><span className="dot" style={{ background: st.color }}></span>{st.label}</span>}
          </>
        ) : isCompany ? (
          <>
            <span className="company-card-name">{rec.company_name || rec.email_domain || 'Konto firmowe'}</span>
            <span className="st" style={{ fontSize: 12, color: 'var(--muted)' }}>
              <span className="dot" style={{ background: 'var(--st-offer)' }}></span>Konto firmowe
            </span>
          </>
        ) : (
          <>
            <span className="company-card-name">Rekruter niezależny</span>
            <span className="st" style={{ fontSize: 12, color: 'var(--muted)' }}>
              <span className="dot" style={{ background: 'var(--indic)' }}></span>Panel rekrutera
            </span>
          </>
        )}
      </div>
      <UserRow user={user} />
    </SidebarShell>);
}

// ============ Milestone 2 placeholder card (F4) ============
function Stage2Stub({ title, badge = 'W budowie (Etap 2)', description, actions = [] }) {
  return (
    <>
      <PageHead title={title}>
        <span className="stage-badge">{badge}</span>
      </PageHead>
      <div className="card card-lg stub-card" role="region" aria-label={title}>
        <div className="stub-icon" aria-hidden="true"><Icon.AI width="22" height="22" /></div>
        <h2 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>{title}</h2>
        <p className="muted" style={{ maxWidth: 520, lineHeight: 1.55, margin: 0 }}>{description}</p>
        {actions.length > 0 && (
          <div className="row gap-8" style={{ flexWrap: 'wrap', marginTop: 8 }}>
            {actions.map((a, i) => (
              <button key={i} type="button" className={`btn ${a.primary ? 'btn-primary' : 'btn-ghost'}`} onClick={a.onClick}>
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

// ============ Company logo tile (rounded square, colour derived from the company name) ============
const LOGO_TILES = [
  { bg: '#1F4D3A', fg: '#FFFFFF' }, { bg: '#D92D20', fg: '#FFFFFF' }, { bg: '#1B4F8F', fg: '#FFFFFF' },
  { bg: '#0B1F12', fg: '#96FF99' }, { bg: '#6941C6', fg: '#FFFFFF' }, { bg: '#B54708', fg: '#FFFFFF' },
  { bg: '#0E7090', fg: '#FFFFFF' }, { bg: '#C11574', fg: '#FFFFFF' }, { bg: '#344054', fg: '#FFFFFF' }
];

function CompanyLogo({ name, letter, url, size = 64 }) {
  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => { setBroken(false); }, [url]);
  if (url && !broken) {
    return (
      <span className="co-logo co-logo-img" style={{ width: size, height: size }}>
        <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      </span>
    );
  }

  const label = (letter || name || '?').trim();
  const glyph = (label[0] || '?').toUpperCase();
  const hash = Array.from(name || label).reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const tile = LOGO_TILES[hash % LOGO_TILES.length];
  return (
    <span className="co-logo" aria-hidden="true"
      style={{ width: size, height: size, background: tile.bg, color: tile.fg, fontSize: Math.round(size * 0.5) }}>{glyph}</span>
  );
}

// ============ Job Row (DESIGN.md §11 option 2) ============
function JobRow({ job, mySkills, saved, status, onSave, onOpen, onHide, detailed = true, seen = false }) {
  const st = status ? STATUS[status] : null;
  const { have, miss } = splitSkills(job, mySkills);
  return (
    <div className={`job is-click ${seen ? 'is-seen' : ''}`} onClick={onOpen} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }}>
      <CompanyLogo name={job.company} letter={job.logo} url={job.logoUrl} />
      <MatchCol value={job.match} />
      <div className="jm">
        <div className="jt-line">
          <span className="jt">{job.title}</span>
          {job.featured && <span className="badge">NOWA</span>}
          {job.employerOnSkillproof && <span className="badge badge-outline">Pracodawca na SkillProof</span>}
        </div>
        <div className="meta">{[job.company, job.location, job.type, job.posted].filter(Boolean).join(' · ')}</div>
        {detailed && (have.length > 0 || miss.length > 0) && (
          <div className="sk">
            {have.length > 0 && <span className="have">✓ {have.slice(0, 3).join(', ')}</span>}
            {miss.length > 0 && <span className="miss">{have.length > 0 ? ' · ' : ''}brak: {miss.slice(0, 3).join(', ')}</span>}
          </div>
        )}
      </div>
      <div className="rcol">
        <span className="sal">{job.salary}</span>
        <div className="rcol-actions">
          {onHide && (
            <button type="button" className="ico plain" aria-label="Nie interesuje mnie"
              onClick={(e) => { e.stopPropagation(); onHide(); }}><Icon.X /></button>
          )}
          {st ? (
            <span className="st" style={{ padding: '0 8px' }}><span className="dot" style={{ background: st.color }}></span>{st.label}</span>
          ) : (
            <button type="button" className="dd" style={{ height: 36 }}
              onClick={(e) => { e.stopPropagation(); onSave && onSave(); }}>
              <Icon.Bookmark />{saved ? 'Zapisano' : 'Zapisz'}
            </button>
          )}
        </div>
      </div>
    </div>);
}

// ============ Job page (DESIGN.md §6 Oferta, §11) ============
function JobPage({ job, list = [], jobs = [], backLabel, onBack, onOpen, mySkills, saved, onSave, status, onStatusChange, onAddSkill, onDirectApply, applying }) {
  const getDomainName = (url) => {
    try { return new URL(url).hostname.replace('www.', ''); }
    catch (e) { return 'praca.pl'; }
  };
  const domain = getDomainName(job.url);
  const { have, miss } = splitSkills(job, mySkills);
  const total = have.length + miss.length;
  const idx = list.findIndex((j) => j.id === job.id);
  const prev = idx > 0 ? list[idx - 1] : null;
  const next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;

  const similar = useMemo(() => {
    const tags = new Set((job.tags || []).map((t) => String(t).toLowerCase()));
    return jobs
      .filter((j) => j.id !== job.id)
      .map((j) => ({ j, shared: (j.tags || []).filter((t) => tags.has(String(t).toLowerCase())).length }))
      .filter((x) => x.shared > 0)
      .sort((a, b) => b.shared - a.shared || b.j.match - a.j.match)
      .slice(0, 3)
      .map((x) => x.j);
  }, [job.id, jobs]);

  const missLine = miss.length === 0
    ? 'Masz wszystkie wymagane umiejętności.'
    : miss.length === 1 ? `Brakuje tylko ${miss[0]}. Reszta się zgadza.` : `Brakuje: ${miss.join(', ')}.`;

  return (
    <>
      <div className="job-page-top">
        <button type="button" className="back-link" onClick={onBack}><Icon.ArrowLeft />{backLabel}</button>
        {idx >= 0 && (
          <div className="job-page-nav">
            <span>{idx + 1} z {list.length}</span>
            <button type="button" className="btn btn-ghost" disabled={!prev} onClick={() => prev && onOpen(prev)}>‹ Poprzednia</button>
            <button type="button" className="btn btn-ghost" disabled={!next} onClick={() => next && onOpen(next)}>Następna ›</button>
          </div>
        )}
      </div>

      <div className="job-page-layout">
        <div className="job-page-main">
          <section className="card card-lg">
            <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
              {job.featured && <span className="badge">NOWA</span>}
              {job.employerOnSkillproof && <span className="badge badge-outline">Pracodawca na SkillProof</span>}
              <span className="hint">Dodano {job.posted || 'niedawno'} · źródło: {job.sourceName || domain}</span>
            </div>
            <div className="job-page-headline">
              <CompanyLogo name={job.company} letter={job.logo} url={job.logoUrl} size={72} />
              <div className="col gap-6" style={{ minWidth: 0 }}>
                <h1 className="job-page-title">{job.title}</h1>
                <p className="muted" style={{ fontSize: 15 }}>{[job.company, job.location, job.type].filter(Boolean).join(' · ')}</p>
              </div>
            </div>
            <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
              <span className="tagx" style={{ fontWeight: 600 }}>{job.salary || 'do negocjacji'}</span>
              {job.type && <span className="tagx">{job.type}</span>}
              {job.level && <span className="tagx">{job.level}</span>}
            </div>
          </section>

          <section className="card card-lg" aria-labelledby="h-why">
            <h2 id="h-why" className="h2-lg">Dlaczego {job.match}% dopasowania</h2>
            {total > 0 ? (
              <>
                <div className="col gap-6">
                  <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
                    <span>Wymagane umiejętności</span><strong>{have.length} z {total}</strong>
                  </div>
                  <span className="bar bar-full" style={{ height: 6 }}><span className="bar-in" style={{ width: `${(have.length / total) * 100}%` }}></span></span>
                </div>
                <div className="srows">
                  {have.map((s) => (
                    <div key={s} className="srow">
                      <span className="row gap-10"><span className="okm"><Icon.Check width={12} height={12} strokeWidth={3} /></span>{s}</span>
                      <span className="hint">Masz · w profilu</span>
                    </div>
                  ))}
                  {miss.map((s) => (
                    <div key={s} className="srow">
                      <span className="row gap-10"><span className="nom"></span>{s}</span>
                      {onAddSkill && <button type="button" className="dd" style={{ height: 30 }} onClick={() => onAddSkill(s)}>Mam to — dodaj do profilu</button>}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="muted">Oferta nie wymienia konkretnych technologii.</p>
            )}
          </section>

          <section className="card card-lg" aria-labelledby="h-about">
            <h2 id="h-about" className="h2-lg">O ofercie</h2>
            {job.description && <div className="job-desc">{job.description}</div>}
            {job.url && (
              <a href={job.url} target="_blank" rel="noopener noreferrer" className="row gap-6" style={{ fontSize: 14, fontWeight: 600, alignSelf: 'flex-start' }}>
                Pełny opis na {domain}<Icon.External />
              </a>
            )}
          </section>

          {similar.length > 0 && (
            <section className="panel" aria-labelledby="h-sim">
              <div className="ph"><h2 id="h-sim" className="h2-md">Podobne oferty</h2></div>
              {similar.map((j) => (
                <div key={j.id} className="job is-click" style={{ padding: '12px 18px' }} onClick={() => onOpen(j)}>
                  <span className={`mp ${j.match >= 80 ? 'hi' : 'lo'}`}>{j.match}%</span>
                  <span className="jm jm-tight"><span className="jt" style={{ fontSize: 15 }}>{j.title}</span><span className="meta">{j.company} · {j.location}</span></span>
                  <span className="sal" style={{ fontSize: 14 }}>{j.salary}</span>
                </div>
              ))}
            </section>
          )}
        </div>

        <aside className="job-page-side" aria-label="Podsumowanie oferty">
          <div className="row gap-8" style={{ alignItems: 'baseline' }}>
            <span className="big" style={{ fontSize: 52 }}>{job.match}%</span>
            <span className="muted" style={{ fontSize: 14 }}>dopasowania</span>
          </div>
          <p className="hint" style={{ fontSize: 13 }}>{missLine}</p>
          {job.can_apply_direct ? (
            <button type="button" className="btn btn-primary" style={{ width: '100%' }}
              disabled={job.applied || applying}
              onClick={() => onDirectApply && onDirectApply(job)}>
              {job.applied ? <><Icon.Check />Aplikowano przez NextStep</> : applying ? 'Wysyłanie aplikacji…' : <><Icon.Send />Aplikuj bezpośrednio przez NextStep</>}
            </button>
          ) : (
            <a href={job.url || '#'} target="_blank" rel="noopener noreferrer" className="btn btn-primary" style={{ width: '100%' }}>
              Aplikuj na {domain}<Icon.External />
            </a>
          )}
          <button type="button" className="btn btn-ghost" style={{ width: '100%' }} onClick={onSave}>
            <Icon.Bookmark />{saved ? 'Zapisano' : 'Zapisz'}
          </button>
          {onStatusChange && (
            <div className="side-sep">
              <span style={{ fontSize: 13, fontWeight: 600 }}>Status aplikacji</span>
              {STATUS_ORDER.map((key) => (
                <button key={key} type="button" className={`stage ${status === key ? 'on' : ''}`}
                  aria-pressed={status === key} onClick={() => onStatusChange(key)}>
                  <span className="dot" style={{ background: STATUS[key].color }}></span>
                  <span style={{ flex: 1 }}>{STATUS[key].label}</span>
                  {status === key && <Icon.Check />}
                </button>
              ))}
              <span className="hint">Zmień status, gdy coś się wydarzy — wszystko zobaczysz w Aplikacjach.</span>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

// ============ Shared UI states ============
// Closes a modal / overlay on Escape.
function useEscape(onClose) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}

// Friendly error block with an optional retry button (network / server failures).
function ErrorState({ title = 'Coś poszło nie tak', text = 'Sprawdź połączenie z internetem i spróbuj ponownie.', onRetry, retryLabel = 'Spróbuj ponownie' }) {
  return (
    <div className="empty-state" role="alert">
      <span className="empty-state-title">{title}</span>
      <span className="muted">{text}</span>
      {onRetry && <button type="button" className="btn btn-ghost" style={{ marginTop: 8 }} onClick={onRetry}>{retryLabel}</button>}
    </div>
  );
}

// Last line of defence: an exception while rendering must never leave a white screen.
class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error('UI error:', error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: 'var(--bg)', color: 'var(--ink)' }}>
        <ErrorState title="Coś poszło nie tak" text="Aplikacja napotkała nieoczekiwany błąd. Odśwież stronę, aby wrócić do pracy."
          onRetry={() => window.location.reload()} retryLabel="Odśwież stronę" />
      </div>
    );
  }
}

// ============ Toast ============
function Toast({ message, actionLabel, onAction, onDone }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => onDone(), 3200);
    return () => clearTimeout(t);
  }, [message]);
  if (!message) return null;
  return (
    <div className="toast" role="status">
      <Icon.Check /> {message}
      {actionLabel && onAction && (
        <button className="undo-btn" onClick={() => { onAction(); onDone(); }}>{actionLabel}</button>
      )}
    </div>
  );
}

// ============ Loader ============
// The static copy of the fullscreen variant lives in app.html; keep the markup in sync.
function Loader({ text, fullscreen }) {
  return (
    <div className={fullscreen ? 'loader loader-full' : 'loader'} role="status">
      <div className="loader-snake" aria-hidden="true">
        <span className="loader-tongue"><svg viewBox="-1 -4 17 11"><path d="M0 0Q4.5 1.8 9 1L14 -2.2M9 1L13.5 5.5" fill="none" stroke="#F2545B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
        <img className="loader-ghost" src="assets/logo-mark.svg" alt="" />
        <div className="loader-reveal"><div><img src="assets/logo-mark.svg" alt="" /></div></div>
      </div>
      <div className="loader-dots" aria-hidden="true"><span></span><span></span><span></span></div>
      {text && <span className="loader-text">{text}</span>}
    </div>
  );
}

Object.assign(window, { Loader, CompanyLogo, CandidateAvatar, useEscape, ErrorState, ErrorBoundary, Icon, Logo, Avatar, MatchCol, Sidebar, EmployerSidebar, EMPLOYER_STATUS, JobRow, JobPage, Toast, STATUS, STATUS_ORDER, relTime, splitSkills, normalizeSalary, formatPln, initialsOf, plural, profileCompleteness });
