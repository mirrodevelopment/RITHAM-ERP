/**
 * Ritham ERP — Utility Functions (utils.js)
 */

'use strict';

const Utils = (() => {

  // ── Date & Time ───────────────────────────────────────────────────────────

  /**
   * Format ISO date string to DD MMM YYYY
   * e.g. "2026-08-06T10:30:00" → "06 Aug 2026"
   */
  function formatDate(isoString) {
    if (!isoString) return '—';
    const date = new Date(isoString);
    if (isNaN(date)) return '—';
    return date.toLocaleDateString('en-IN', {
      day:   '2-digit',
      month: 'short',
      year:  'numeric',
    });
  }

  /**
   * Format ISO date string to DD MMM YYYY, HH:MM
   */
  function formatDateTime(isoString) {
    if (!isoString) return '—';
    const date = new Date(isoString);
    if (isNaN(date)) return '—';
    return date.toLocaleDateString('en-IN', {
      day:    '2-digit',
      month:  'short',
      year:   'numeric',
      hour:   '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  }

  /**
   * Get relative time string: "2 hours ago", "just now"
   */
  function timeAgo(isoString) {
    if (!isoString) return '—';
    const seconds = Math.floor((Date.now() - new Date(isoString)) / 1000);

    if (seconds < 60)    return 'just now';
    if (seconds < 3600)  return `${Math.floor(seconds / 60)} min ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr ago`;
    if (seconds < 604800) return `${Math.floor(seconds / 86400)} days ago`;
    return formatDate(isoString);
  }

  // ── Number / Currency ─────────────────────────────────────────────────────

  /**
   * Format number as Indian Rupee: ₹1,23,456.00
   */
  function formatCurrency(amount) {
    if (amount == null || isNaN(amount)) return '—';
    return new Intl.NumberFormat('en-IN', {
      style:    'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(amount);
  }

  /**
   * Format plain number with commas: 1,23,456
   */
  function formatNumber(n) {
    if (n == null) return '—';
    return new Intl.NumberFormat('en-IN').format(n);
  }

  // ── Code generation ───────────────────────────────────────────────────────

  /**
   * Generate order number: ORD-20260806-0001
   */
  function generateOrderNumber() {
    const date = new Date();
    const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
    const random = String(Math.floor(Math.random() * 9999)).padStart(4, '0');
    return `ORD-${dateStr}-${random}`;
  }

  // ── String utilities ──────────────────────────────────────────────────────

  function capitalize(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
  }

  function initials(fullName) {
    if (!fullName) return '?';
    return fullName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map(n => n[0].toUpperCase())
      .join('');
  }

  function truncate(str, length = 40) {
    if (!str) return '';
    return str.length > length ? str.slice(0, length) + '…' : str;
  }

  function slugify(str) {
    return str.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // ── Role label helper ─────────────────────────────────────────────────────

  function getRoleLabel(role) {
    return ROLE_LABELS[role] || role;
  }

  // ── DOM helpers ───────────────────────────────────────────────────────────

  function $(selector, context = document) {
    return context.querySelector(selector);
  }

  function $$(selector, context = document) {
    return [...context.querySelectorAll(selector)];
  }

  function el(tag, attrs = {}, ...children) {
    const element = document.createElement(tag);
    Object.entries(attrs).forEach(([key, val]) => {
      if (key === 'class') element.className = val;
      else if (key === 'html') element.innerHTML = val;
      else if (key === 'text') element.textContent = val;
      else element.setAttribute(key, val);
    });
    children.forEach(child => {
      if (typeof child === 'string') element.appendChild(document.createTextNode(child));
      else if (child instanceof Node) element.appendChild(child);
    });
    return element;
  }

  function showEl(...selectors) {
    selectors.forEach(s => {
      const el = typeof s === 'string' ? $(s) : s;
      if (el) el.classList.remove('hidden');
    });
  }

  function hideEl(...selectors) {
    selectors.forEach(s => {
      const el = typeof s === 'string' ? $(s) : s;
      if (el) el.classList.add('hidden');
    });
  }

  function setLoading(button, loading, loadingText = 'Loading...') {
    if (!button) return;
    button.disabled = loading;
    const textEl   = button.querySelector('[data-text]') || button;
    const spinner  = button.querySelector('.spinner');

    if (loading) {
      button.setAttribute('data-original', textEl.textContent);
      if (!spinner) {
        const sp = document.createElement('span');
        sp.className = 'spinner';
        button.appendChild(sp);
      } else {
        spinner.classList.remove('hidden');
      }
      if (textEl !== button) textEl.textContent = loadingText;
    } else {
      const original = button.getAttribute('data-original');
      if (original && textEl !== button) textEl.textContent = original;
      if (spinner) spinner.classList.add('hidden');
    }
  }

  // ── Debounce ──────────────────────────────────────────────────────────────

  function debounce(fn, delay = 300) {
    let timer;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), delay);
    };
  }

  function throttle(fn, limit = 300) {
    let lastCall = 0;
    return function (...args) {
      const now = Date.now();
      if (now - lastCall >= limit) {
        lastCall = now;
        return fn.apply(this, args);
      }
    };
  }

  // ── Query param helpers ───────────────────────────────────────────────────

  function getQueryParam(key) {
    return new URLSearchParams(window.location.search).get(key);
  }

  function setQueryParam(key, value) {
    const url = new URL(window.location.href);
    url.searchParams.set(key, value);
    window.history.replaceState({}, '', url);
  }

  function isReadOnlyUser() {
    const user = Storage.getUser();
    return user?.role === 'ROLE_OPERATIONS_MANAGER';
  }

  function canAdvanceProductionStage() {
    const user = Storage.getUser();
    const role = (user?.role || '').toUpperCase();
    return role.includes('PRODUCTION') && !role.includes('ADMIN') && !role.includes('MANAGER');
  }

  const _EYE_OPEN_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
  const _EYE_CLOSED_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;
  const _COPY_ICON_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`;

  function isSystemAdmin() {
    return typeof Auth !== 'undefined' && typeof ROLES !== 'undefined' && Auth.hasRole(ROLES.ADMIN);
  }

  /**
   * Renders a masked old/current password cell with eye reveal & copy buttons strictly for System Administrator.
   */
  function renderAdminPasswordCellHtml(emp) {
    if (!isSystemAdmin()) return '';
    if (!emp?.hasSavedPassword) {
      return `<span class="text-xs text-muted" title="Captured automatically on password update or login">Not saved</span>`;
    }
    const id = Number(emp.id);
    return `
      <div class="admin-pw-vault-cell" data-emp-id="${id}" data-revealed="false" style="display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px;max-width:100%;">
        <span class="admin-pw-text font-mono" style="font-size:12px;letter-spacing:0.06em;color:var(--text-secondary);">••••••••</span>
        <button type="button" class="btn btn-ghost btn-xs admin-pw-reveal-btn" data-emp-id="${id}" title="Reveal / hide password" aria-label="Reveal or hide password" style="padding:2px 5px;color:var(--text-muted);display:inline-flex;align-items:center;">
          ${_EYE_OPEN_SVG}
        </button>
        <button type="button" class="btn btn-ghost btn-xs admin-pw-copy-btn" data-emp-id="${id}" title="Copy password" aria-label="Copy password" style="display:none;padding:2px 5px;color:var(--text-muted);align-items:center;">
          ${_COPY_ICON_SVG}
        </button>
      </div>
    `;
  }

  /**
   * Attaches a delegated click handler on containerEl for System Administrator password reveals & copying.
   */
  function bindAdminPasswordVaultHandlers(containerEl) {
    if (!containerEl || containerEl.dataset.pwVaultBound === 'true') return;
    containerEl.dataset.pwVaultBound = 'true';

    containerEl.addEventListener('click', async (e) => {
      const revealBtn = e.target.closest('.admin-pw-reveal-btn');
      const copyBtn = e.target.closest('.admin-pw-copy-btn');
      if (!revealBtn && !copyBtn) return;

      e.stopPropagation();
      if (!isSystemAdmin()) return;

      const wrap = (revealBtn || copyBtn).closest('.admin-pw-vault-cell');
      const empId = wrap?.dataset?.empId;
      if (!wrap || !empId) return;

      const textEl = wrap.querySelector('.admin-pw-text');
      const toggleBtn = wrap.querySelector('.admin-pw-reveal-btn');
      const copyEl = wrap.querySelector('.admin-pw-copy-btn');

      if (copyBtn) {
        if (!wrap._revealedValue) return;
        try {
          await copyToClipboard(wrap._revealedValue);
          if (typeof Toast !== 'undefined') Toast.success('Password copied');
        } catch (_) {
          if (typeof Toast !== 'undefined') Toast.error('Could not copy password');
        }
        return;
      }

      if (wrap.dataset.revealed === 'true') {
        wrap.dataset.revealed = 'false';
        textEl.textContent = '••••••••';
        textEl.style.color = 'var(--text-secondary)';
        const prevNote = wrap.querySelector('.admin-prev-pw-note');
        if (prevNote) prevNote.style.display = 'none';
        toggleBtn.innerHTML = _EYE_OPEN_SVG;
        if (copyEl) copyEl.style.display = 'none';
        return;
      }

      if (!wrap._revealedValue) {
        toggleBtn.disabled = true;
        try {
          const data = await Api.get(`${API.EMPLOYEES}/${empId}/reveal-password`);
          const activePwd = data?.currentPassword || data?.oldPassword;
          if (!activePwd) {
            wrap.innerHTML = `<span class="text-xs text-muted">Not saved</span>`;
            if (typeof Toast !== 'undefined') Toast.info('Password not recorded yet — captured on next change or login');
            return;
          }
          wrap._revealedValue = activePwd;
          wrap._previousValue = data?.previousPassword || null;
        } catch (err) {
          if (typeof Toast !== 'undefined') Toast.error(err?.message || 'Failed to reveal password');
          toggleBtn.disabled = false;
          return;
        }
        toggleBtn.disabled = false;
      }

      wrap.dataset.revealed = 'true';
      textEl.textContent = wrap._revealedValue;
      textEl.style.color = 'var(--text-primary)';
      if (wrap._previousValue && !wrap.querySelector('.admin-prev-pw-note')) {
        const prevTag = document.createElement('span');
        prevTag.className = 'admin-prev-pw-note text-xs text-muted font-mono';
        prevTag.style.marginLeft = '4px';
        prevTag.title = 'Previous password before last change';
        prevTag.textContent = `(prev: ${wrap._previousValue})`;
        wrap.appendChild(prevTag);
      } else {
        const existingPrev = wrap.querySelector('.admin-prev-pw-note');
        if (existingPrev) existingPrev.style.display = '';
      }
      toggleBtn.innerHTML = _EYE_CLOSED_SVG;
      if (copyEl) copyEl.style.display = 'inline-flex';
    });
  }

  const BLOUSE_MEASUREMENT_KEY_ALIASES = {
    'HS': 'H.S.', 'H.S': 'H.S.',
    'HL': 'H.L.', 'H.L': 'H.L.',
    'HLO': 'H.LO', 'H.LO.': 'H.LO',
    'DP-1-1': 'DP-1', 'DP1_1': 'DP-1',
    'DP-1-2': 'DP-2', 'DP1_2': 'DP-2',
    'B1': 'B-1', 'B2': 'B-2', 'B3': 'B-3',
    'F-HOOK': 'F.HOOK', 'F_HOOK': 'F.HOOK', 'F.HOOK.': 'F.HOOK',
    'B-HOOK': 'B.HOOK', 'B_HOOK': 'B.HOOK', 'B.HOOK.': 'B.HOOK',
    'AV': 'AV.',
  };

  const CHUDI_MEASUREMENT_KEY_ALIASES = {
    'FN': 'F.N.', 'F.N': 'F.N.',
    'BN': 'B.N.', 'B.N': 'B.N.',
    'HB': 'H.B.', 'H.B': 'H.B.',
    'L_1': 'L', 'L-1': 'L',
    'FL': 'F.L', 'F.L.': 'F.L', 'FULLLENGTH': 'F.L', 'FULL LENGTH': 'F.L', 'FULL_LENGTH': 'F.L',
    'SS': 'S.S.', 'S.S': 'S.S.',
    'SL-1': 'S.L.', 'SL_1': 'S.L.',
    'SL-2': 'S.LO', 'SL_2': 'S.LO',
    'TS': 'T.S.', 'T.S': 'T.S.',
    'PL': 'P.L.', 'P.L': 'P.L.',
    'S': 'S.',
    'L-2': 'L.', 'L_2': 'L.',
    'SCUT': 'S.CUT', 'S_CUT': 'S.CUT',
    'BD': 'B.D.', 'B.D': 'B.D.',
  };

  const CHUDI_SPEC_FIELDS = [
    { key: 'F.N.',  short: 'F.N.',  title: 'Front Neck',           desc: 'Front Neck',   ph: 'e.g. 6',              shortPh: '6' },
    { key: 'B.N.',  short: 'B.N.',  title: 'Back Neck',            desc: 'Back Neck',    ph: 'e.g. 7',              shortPh: '7' },
    { key: 'H.B.',  short: 'H.B.',  title: 'High Bust',            desc: 'High Bust',    ph: 'e.g. 34',             shortPh: '34' },
    { key: 'L',     short: 'L',     title: 'Top Length',           desc: 'Length',       ph: 'e.g. 42',             shortPh: '42' },
    { key: 'F.L',   short: 'F.L',   title: 'Full Length',          desc: 'Full Length',  ph: 'e.g. 54',             shortPh: '54' },
    { key: 'S.S.',  short: 'S.S.',  title: 'Side Slit / Shoulder', desc: 'Side Slit',    ph: 'e.g. 18',             shortPh: '18' },
    { key: 'S.L.',  short: 'S.L.',  title: 'Sleeve Length',        desc: 'Sleeve Lth',   ph: 'e.g. 15',             shortPh: '15' },
    { key: 'S.LO',  short: 'S.LO',  title: 'Sleeve Loose',         desc: 'Sleeve Loose', ph: 'e.g. 10.5',           shortPh: '10.5' },
    { key: 'AM',    short: 'AM',    title: 'Arm',                  desc: 'Arm',          ph: 'e.g. 13',             shortPh: '13' },
    { key: 'B',     short: 'B',     title: 'Bust',                 desc: 'Bust',         ph: 'e.g. 36',             shortPh: '36' },
    { key: 'H',     short: 'H',     title: 'Hip',                  desc: 'Hip',          ph: 'e.g. 38',             shortPh: '38' },
    { key: 'T.S.',  short: 'T.S.',  title: 'Top Slit',             desc: 'Top Slit',     ph: 'e.g. 21',             shortPh: '21' },
    { key: 'P.L.',  short: 'P.L.',  title: 'Pant Length',          desc: 'Pant Lth',     ph: 'e.g. 38',             shortPh: '38' },
    { key: 'S.',    short: 'S.',    title: 'Seat',                 desc: 'Seat',         ph: 'e.g. 24',             shortPh: '24' },
    { key: 'L.',    short: 'L.',    title: 'Loose / Leg Opening',  desc: 'Leg Loose',    ph: 'e.g. 12',             shortPh: '12' },
    { key: 'S.CUT', short: 'S.CUT', title: 'Side Cut',             desc: 'Side Cut',     ph: 'Straight / Cut',      shortPh: 'Cut' },
    { key: 'LNG',   short: 'LNG',   title: 'Lining',               desc: 'Lining',       ph: 'Full / Half / No',    shortPh: 'Full' },
    { key: 'SHALL', short: 'SHALL', title: 'Shawl',                desc: 'Shawl',        ph: 'Provided / Matching', shortPh: 'Matching' },
    { key: 'B.D.',  short: 'B.D.',  title: 'Bottom Design',        desc: 'Bottom Dsgn',  ph: 'Palazzo / Pant',      shortPh: 'Pant' },
    { key: 'NOTES', short: 'NOTES', title: 'Extra Notes',          desc: 'Extra',        ph: '',                    shortPh: '' },
  ];

  function renderChudiFormatMeasurementFields(target, garmentAttr = 'frock', styleVariant = 'order') {
    const container = typeof target === 'string' ? document.getElementById(target) : target;
    if (!container) return;
    const attr = escapeHtml(garmentAttr);
    container.innerHTML = CHUDI_SPEC_FIELDS.map(f => {
      if (styleVariant === 'customer') {
        return `<div><label style="font-size:10px;color:var(--text-muted);display:block;font-weight:700;">${escapeHtml(f.short)}</label><input type="text" data-garment="${attr}" data-key="${escapeHtml(f.key)}" placeholder="${escapeHtml(f.shortPh)}" style="width:100%;padding:4px 8px;border-radius:4px;border:1px solid var(--border-default);background:var(--bg-surface-1);color:var(--text-primary);font-size:12px;"></div>`;
      }
      if (styleVariant === 'measurement') {
        return `<div class="m-input-box"><label style="font-size:10px;color:var(--text-muted);display:block;font-weight:700;">${escapeHtml(f.short)} (${escapeHtml(f.desc)})</label><input type="text" data-garment="${attr}" data-key="${escapeHtml(f.key)}" placeholder="${escapeHtml(f.ph)}" style="width:100%;padding:5px 8px;border-radius:4px;border:1px solid var(--border-default);background:var(--bg-surface-1);color:var(--text-primary);font-size:12px;"></div>`;
      }
      return `<div class="m-cell"><label title="${escapeHtml(f.title)}">${escapeHtml(f.short)} <span>(${escapeHtml(f.desc)})</span></label><input type="text" data-garment="${attr}" data-key="${escapeHtml(f.key)}" placeholder="${escapeHtml(f.ph)}"></div>`;
    }).join('');
  }

  const CHUDI_LAYOUT_GARMENTS = new Set(['CHUDI', 'CHURIDAR', 'FROCK', 'HALF_SAREE', 'HALF SAREE']);

  /**
   * Normalizes backend OCR/migration measurement keys to the ERP UI form's `data-key`
   * format for BLOUSE, CHUDI, FROCK, or HALF_SAREE without losing existing entries.
   */
  function normalizeMeasurementMap(garmentType, map) {
    if (!map || typeof map !== 'object') return {};
    const gUpper = String(garmentType || '').trim().toUpperCase();
    const aliases = (gUpper.includes('CHUDI') || CHUDI_LAYOUT_GARMENTS.has(gUpper))
      ? CHUDI_MEASUREMENT_KEY_ALIASES
      : BLOUSE_MEASUREMENT_KEY_ALIASES;
    const result = {};
    for (const [rawKey, val] of Object.entries(map)) {
      if (rawKey == null) continue;
      const trimmed = String(rawKey).trim();
      const canonical = aliases[trimmed] || aliases[trimmed.toUpperCase()] || trimmed;
      if (!(canonical in result) || result[canonical] === '' || result[canonical] == null) {
        result[canonical] = val;
      }
    }
    return result;
  }

  function parseGarmentTypes(garmentInput) {
    if (!garmentInput) return [];
    if (Array.isArray(garmentInput.garmentTypes) && garmentInput.garmentTypes.length > 0) {
      return [...new Set(garmentInput.garmentTypes.map(g => String(g || '').trim().toUpperCase()).filter(Boolean))];
    }
    const raw = typeof garmentInput === 'string' ? garmentInput : garmentInput.garmentType;
    if (raw) {
      return [...new Set(String(raw).split(',').map(g => g.trim().toUpperCase()).filter(Boolean))];
    }
    if (Array.isArray(garmentInput.garmentItems) && garmentInput.garmentItems.length > 0) {
      return [...new Set(garmentInput.garmentItems.map(i => String(i?.garmentType || '').trim().toUpperCase()).filter(Boolean))];
    }
    return [];
  }

  function getGarmentMeta(garmentType) {
    const key = String(garmentType || '').trim().toUpperCase();
    if (key === 'BLOUSE') {
      return {
        key, label: 'Blouse', icon: '👗',
        bg: 'rgba(236,72,153,0.15)', color: '#F472B6', border: 'rgba(236,72,153,0.3)',
        cls: 'blouse-badge',
      };
    }
    if (key === 'CHUDI') {
      return {
        key, label: 'Chudi', icon: '👘',
        bg: 'rgba(59,130,246,0.15)', color: '#60A5FA', border: 'rgba(59,130,246,0.3)',
        cls: 'chudi-badge',
      };
    }
    if (key === 'FROCK') {
      return {
        key, label: 'Frock', icon: '🎀',
        bg: 'rgba(16,185,129,0.15)', color: '#34D399', border: 'rgba(16,185,129,0.3)',
        cls: 'frock-badge',
      };
    }
    if (key === 'HALF_SAREE' || key === 'HALF SAREE') {
      return {
        key: 'HALF_SAREE', label: 'Half Saree', icon: '🥻',
        bg: 'rgba(245,158,11,0.15)', color: '#FBBF24', border: 'rgba(245,158,11,0.3)',
        cls: 'half-saree-badge',
      };
    }
    return {
      key,
      label: capitalize(key.replace(/_/g, ' ')) || 'Standard',
      icon: '🧵',
      bg: 'rgba(99,102,241,0.15)', color: '#818CF8', border: 'rgba(99,102,241,0.3)',
      cls: 'generic-garment-badge',
    };
  }

  function formatLiningLabel(lining, compact = false) {
    const raw = String(lining || '').trim();
    if (!raw) return '';
    const upper = raw.toUpperCase();
    if (upper === 'WITH_LINING') return compact ? 'Lining' : 'With Lining';
    if (upper === 'WITHOUT_LINING') return compact ? 'No Lin.' : 'Without Lining';
    return raw;
  }

  function renderLiningBadgeHtml(lining) {
    const label = formatLiningLabel(lining, false);
    if (!label) return '';
    const isWith = String(lining || '').trim().toUpperCase() === 'WITH_LINING';
    const text = isWith ? `✨ ${label}` : label;
    return `<span class="badge" style="background:var(--bg-surface-3);color:var(--text-primary);padding:3px 8px;border-radius:4px;font-size:11px;font-weight:600;border:1px solid var(--border-default);">${escapeHtml(text)}</span>`;
  }

  function formatWorkTypeLabel(workType) {
    const raw = String(workType || '').trim();
    if (!raw) return '';
    const key = raw.toUpperCase();
    if (key === 'HAND_WORK' || key === 'HAND') return 'Hand Work';
    if (key === 'MACHINE_WORK' || key === 'MACHINE') return 'Machine Work';
    if (key === 'HAND_AND_MACHINE' || key === 'HAND_MACHINE_WORK' || key === 'BOTH') return 'Hand & Machine Work';
    return raw;
  }

  function renderWorkTypeBadgeHtml(workType) {
    const label = formatWorkTypeLabel(workType);
    if (!label) return '';
    const key = String(workType || '').trim().toUpperCase();
    const icon = key.includes('MACHINE') && !key.includes('HAND') ? '⚙️' : '🪡';
    return `<span class="badge" style="background:rgba(168,85,247,0.14);color:#C084FC;padding:3px 8px;border-radius:4px;font-size:11px;font-weight:600;border:1px solid rgba(168,85,247,0.3);">${icon} ${escapeHtml(label)}</span>`;
  }

  function formatGarmentListLabel(garmentInput, fallback = 'Standard') {
    const types = parseGarmentTypes(garmentInput);
    if (types.length === 0) return fallback;
    return types.map(t => getGarmentMeta(t).label).join(', ');
  }

  function renderGarmentBadgesHtml(garmentInput, { fontSize = '10px', padding = '2px 6px', showIcon = true } = {}) {
    const types = parseGarmentTypes(garmentInput);
    if (types.length === 0) return '';
    const qtyByType = {};
    if (garmentInput && Array.isArray(garmentInput.garmentItems)) {
      garmentInput.garmentItems.forEach(item => {
        if (item && item.garmentType) {
          qtyByType[String(item.garmentType).trim().toUpperCase()] = Number(item.quantity) || 1;
        }
      });
    }
    return types.map(t => {
      const m = getGarmentMeta(t);
      const qty = qtyByType[t] || 0;
      const qtySuffix = qty > 1 ? ` <span style="opacity:0.85;font-weight:700;">&times;${qty}</span>` : '';
      const text = (showIcon ? `${m.icon} ${escapeHtml(m.label)}` : escapeHtml(m.label)) + qtySuffix;
      return `<span class="badge garment-pill" style="font-size:${fontSize};font-weight:600;padding:${padding};border-radius:4px;background:${m.bg};color:${m.color};border:1px solid ${m.border};display:inline-flex;align-items:center;gap:4px;">${text}</span>`;
    }).join('');
  }

  function extractOrderGarmentMeasurementSections(order) {
    const orderTypes = parseGarmentTypes(order);
    const fallbackType = orderTypes[0] || 'STANDARD';
    const garmentMeasMap = order?.garmentMeasurements || (
      order?.measurements && Object.keys(order.measurements).length > 0
        ? { [fallbackType]: order.measurements }
        : {}
    );
    const keys = orderTypes.length > 0 ? orderTypes : Object.keys(garmentMeasMap);
    return keys.map(gType => {
      const raw = garmentMeasMap[gType] || {};
      const entries = Object.entries(normalizeMeasurementMap(gType, raw));
      return {
        garmentType: gType,
        meta: getGarmentMeta(gType),
        entries,
      };
    });
  }

  /** Return true when the user currently has a non-empty text selection. */
  function hasTextSelection() {
    try {
      const sel = window.getSelection ? window.getSelection() : null;
      return Boolean(sel && !sel.isCollapsed && sel.toString().trim().length > 0);
    } catch {
      return false;
    }
  }

  /**
   * Copy plain text to the clipboard using Clipboard API in secure contexts,
   * falling back to an offscreen textarea selection for HTTP/LAN origins.
   */
  async function copyToClipboard(text) {
    const value = text == null ? '' : String(text);
    if (typeof window !== 'undefined' && window.isSecureContext && navigator?.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        return true;
      } catch {
        // Fall through to legacy selection copy fallback
      }
    }
    if (typeof document === 'undefined' || !document.body) {
      throw new Error('Clipboard unavailable');
    }
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);

    const selection = document.getSelection();
    const savedRanges = [];
    if (selection) {
      for (let i = 0; i < selection.rangeCount; i++) savedRanges.push(selection.getRangeAt(i));
    }

    ta.focus();
    ta.select();
    ta.setSelectionRange(0, value.length);
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    } finally {
      document.body.removeChild(ta);
      if (selection) {
        selection.removeAllRanges();
        savedRanges.forEach(r => selection.addRange(r));
      }
    }
    if (!copied) throw new Error('Clipboard copy failed');
    return true;
  }

  /** Normalize pasted mobile numbers (strips +91 / leading 0 / spaces / punctuation). */
  function normalizeMobileDigits(raw) {
    let digits = String(raw || '').replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    return digits.slice(0, 10);
  }

  /**
   * Renders the shared Orders-style pagination UI ("Showing X-Y of Z <items>",
   * Rows-per-page selector, and numbered chevron page buttons) into container.
   */
  function renderPagination(containerEl, opts = {}) {
    const container = typeof containerEl === 'string' ? document.querySelector(containerEl) : containerEl;
    if (!container) return;

    const totalItems = Number(opts.totalItems) || 0;
    const toggleDisplay = Boolean(opts.toggleDisplay);

    if (totalItems <= 0) {
      container.innerHTML = '';
      if (toggleDisplay) container.style.display = 'none';
      return;
    }

    const pageSize = Math.max(1, Number(opts.pageSize) || 10);
    const totalPages = Math.max(1, Number(opts.totalPages) || Math.ceil(totalItems / pageSize));
    const currentPage = Math.max(1, Math.min(Number(opts.currentPage) || 1, totalPages));
    const from = (currentPage - 1) * pageSize + 1;
    const to = Math.min(currentPage * pageSize, totalItems);
    const itemLabel = escapeHtml(opts.itemLabel || 'items');

    const rawSizes = Array.isArray(opts.pageSizeOptions) && opts.pageSizeOptions.length
      ? opts.pageSizeOptions
      : [5, 10, 15, 25, 50];
    const sizeOptions = Array.from(new Set([...rawSizes.map(Number).filter(n => n > 0), pageSize])).sort((a, b) => a - b);

    const start = Math.max(1, currentPage - 2);
    const end = Math.min(totalPages, currentPage + 2);
    let pagesHtml = '';

    if (start > 1) {
      pagesHtml += `<button type="button" class="erp-page-btn" data-erp-page="1">1</button>`;
      if (start > 2) pagesHtml += `<span class="erp-page-ellipsis">&hellip;</span>`;
    }

    for (let p = start; p <= end; p++) {
      pagesHtml += `<button type="button" class="erp-page-btn${p === currentPage ? ' active' : ''}" data-erp-page="${p}">${p}</button>`;
    }

    if (end < totalPages) {
      if (end < totalPages - 1) pagesHtml += `<span class="erp-page-ellipsis">&hellip;</span>`;
      pagesHtml += `<button type="button" class="erp-page-btn" data-erp-page="${totalPages}">${totalPages}</button>`;
    }

    const showSizeSelect = typeof opts.onPageSizeChange === 'function';
    const extraClass = opts.extraClass ? ` ${escapeHtml(opts.extraClass)}` : '';

    if (toggleDisplay) container.style.display = '';
    container.innerHTML = `
      <div class="erp-pagination${extraClass}">
        <div class="erp-pagination-left">
          <span class="erp-pagination-info">Showing <strong>${from}&ndash;${to}</strong> of <strong>${totalItems}</strong> ${itemLabel}</span>
          ${showSizeSelect ? `
            <div class="erp-pagination-size">
              <span>Rows:</span>
              <select class="erp-page-size-select" aria-label="Rows per page">
                ${sizeOptions.map(sz => `<option value="${sz}"${sz === pageSize ? ' selected' : ''}>${sz} / page</option>`).join('')}
              </select>
            </div>
          ` : ''}
        </div>
        ${totalPages > 1 ? `
          <div class="erp-pagination-controls">
            <button type="button" class="erp-page-btn" data-erp-page="${currentPage - 1}"${currentPage <= 1 ? ' disabled' : ''} title="Previous Page" aria-label="Previous page">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            ${pagesHtml}
            <button type="button" class="erp-page-btn" data-erp-page="${currentPage + 1}"${currentPage >= totalPages ? ' disabled' : ''} title="Next Page" aria-label="Next page">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>
        ` : ''}
      </div>
    `;

    const sizeSelect = container.querySelector('.erp-page-size-select');
    if (sizeSelect && typeof opts.onPageSizeChange === 'function') {
      sizeSelect.addEventListener('change', (e) => {
        const nextSize = parseInt(e.target.value, 10) || pageSize;
        opts.onPageSizeChange(nextSize);
      });
    }

    container.querySelectorAll('[data-erp-page]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const nextPage = Number(btn.dataset.erpPage);
        if (!Number.isFinite(nextPage) || nextPage < 1 || nextPage > totalPages || nextPage === currentPage) return;
        if (typeof opts.onPageChange === 'function') {
          opts.onPageChange(nextPage);
        }
        const scrollEl = opts.scrollTarget ? document.querySelector(opts.scrollTarget) : null;
        if (scrollEl && opts.scrollTarget !== '#content') {
          scrollEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          document.getElementById('content')?.scrollTo({ top: 0, behavior: 'smooth' });
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    });
  }

  /* ── Shared Balance Payment Widget (View Order Modals) ──────────────── */
  function buildBalancePaymentHtml(order, balAmt, prefix = 'voBal') {
    const due = Math.round(Number(balAmt || 0) * 100) / 100;
    if (!order || !order.id || due <= 0 || String(order.status || '').toUpperCase() === 'CANCELLED') {
      return '';
    }
    const curMode = String(order.paymentMode || 'CASH').toUpperCase();
    const modes = [
      { value: 'CASH', label: '💵 Cash' },
      { value: 'UPI', label: '📱 UPI / GPay / PhonePe' },
      { value: 'CARD', label: '💳 Card' },
      { value: 'BANK_TRANSFER', label: '🏦 Bank Transfer' },
    ];
    const halfAmt = due >= 2 ? Math.round((due / 2) * 100) / 100 : 0;

    return `
      <div class="vo-bal-pay-section" id="${prefix}Section">
        <div class="vo-bal-pay-trigger-row">
          <div class="vo-bal-pay-due-note">
            Pending balance: <strong>₹${due.toLocaleString('en-IN')}</strong>
          </div>
          <button type="button" class="vo-bal-pay-toggle-btn" id="${prefix}ToggleBtn" aria-expanded="false">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
            <span>Add Balance Amt</span>
          </button>
        </div>

        <form class="vo-bal-pay-form hidden" id="${prefix}Form" novalidate>
          <div class="vo-bal-pay-grid">
            <div class="vo-bal-pay-field">
              <label for="${prefix}AmountInput">Amount Received (₹)</label>
              <input
                type="number"
                id="${prefix}AmountInput"
                class="vo-bal-pay-input"
                min="0.01"
                max="${due}"
                step="any"
                value="${due}"
                placeholder="Enter amount (max ₹${due.toLocaleString('en-IN')})"
              />
            </div>
            <div class="vo-bal-pay-field">
              <label for="${prefix}ModeSelect">Payment Mode</label>
              <select id="${prefix}ModeSelect" class="vo-bal-pay-select">
                ${modes.map(m => `<option value="${m.value}" ${m.value === curMode ? 'selected' : ''}>${m.label}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="vo-bal-pay-chips">
            <button type="button" class="vo-bal-chip" data-bal-fill="${due}">Full Balance (₹${due.toLocaleString('en-IN')})</button>
            ${halfAmt > 0 ? `<button type="button" class="vo-bal-chip" data-bal-fill="${halfAmt}">50% (₹${halfAmt.toLocaleString('en-IN')})</button>` : ''}
            <button type="button" class="vo-bal-chip" data-bal-fill="">Clear</button>
          </div>

          <div class="vo-bal-pay-hint" id="${prefix}Hint">
            <span>Status after payment: <strong>Full Settlement</strong></span>
            <span>Remaining: <strong>₹0</strong></span>
          </div>

          <div class="vo-bal-pay-error hidden" id="${prefix}Error"></div>

          <div class="vo-bal-pay-actions">
            <button type="button" class="btn btn-ghost btn-sm" id="${prefix}CancelBtn">Cancel</button>
            <button type="submit" class="vo-bal-submit-btn" id="${prefix}SubmitBtn">Record Payment</button>
          </div>
        </form>
      </div>
    `;
  }

  function bindBalancePaymentForm(containerEl, order, balAmt, onSuccess, prefix = 'voBal') {
    if (!containerEl || !order || !order.id) return;
    const due = Math.round(Number(balAmt || 0) * 100) / 100;
    if (due <= 0) return;

    const toggleBtn = containerEl.querySelector(`#${prefix}ToggleBtn`);
    const form = containerEl.querySelector(`#${prefix}Form`);
    const amountInput = containerEl.querySelector(`#${prefix}AmountInput`);
    const modeSelect = containerEl.querySelector(`#${prefix}ModeSelect`);
    const hintEl = containerEl.querySelector(`#${prefix}Hint`);
    const errorEl = containerEl.querySelector(`#${prefix}Error`);
    const cancelBtn = containerEl.querySelector(`#${prefix}CancelBtn`);
    const submitBtn = containerEl.querySelector(`#${prefix}SubmitBtn`);
    if (!toggleBtn || !form || !amountInput || !modeSelect || !submitBtn) return;

    function setError(msg) {
      if (!errorEl) return;
      if (msg) {
        errorEl.textContent = msg;
        errorEl.classList.remove('hidden');
      } else {
        errorEl.textContent = '';
        errorEl.classList.add('hidden');
      }
    }

    function updateHint() {
      setError('');
      if (!hintEl) return;
      const raw = Number(amountInput.value);
      if (!Number.isFinite(raw) || raw <= 0) {
        hintEl.innerHTML = `<span>Enter an amount between ₹1 and ₹${due.toLocaleString('en-IN')}</span><span>Remaining: <strong>₹${due.toLocaleString('en-IN')}</strong></span>`;
        return;
      }
      const amt = Math.round(raw * 100) / 100;
      if (amt > due + 0.009) {
        hintEl.innerHTML = `<span style="color:var(--status-delayed,#dc2626);">Exceeds balance due</span><span>Max: <strong>₹${due.toLocaleString('en-IN')}</strong></span>`;
        return;
      }
      const rem = Math.max(0, Math.round((due - amt) * 100) / 100);
      const label = rem <= 0.009 ? 'Full Settlement' : 'Partial Payment';
      hintEl.innerHTML = `<span>Type: <strong>${label}</strong></span><span>Remaining: <strong>₹${rem.toLocaleString('en-IN')}</strong></span>`;
    }

    function openForm(show) {
      form.classList.toggle('hidden', !show);
      toggleBtn.setAttribute('aria-expanded', show ? 'true' : 'false');
      if (show) {
        if (!amountInput.value) amountInput.value = String(due);
        updateHint();
        setTimeout(() => {
          amountInput.focus();
          amountInput.select?.();
        }, 40);
      }
    }

    toggleBtn.addEventListener('click', () => {
      const isHidden = form.classList.contains('hidden');
      openForm(isHidden);
    });

    cancelBtn?.addEventListener('click', () => openForm(false));

    form.querySelectorAll('[data-bal-fill]').forEach(btn => {
      btn.addEventListener('click', () => {
        amountInput.value = btn.getAttribute('data-bal-fill') ?? '';
        updateHint();
        amountInput.focus();
      });
    });

    amountInput.addEventListener('input', updateHint);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = Number(amountInput.value);
      const amount = Math.round(raw * 100) / 100;
      if (!Number.isFinite(amount) || amount <= 0) {
        setError('Please enter a valid payment amount greater than ₹0.');
        amountInput.focus();
        return;
      }
      if (amount > due + 0.009) {
        setError(`Amount cannot exceed pending balance of ₹${due.toLocaleString('en-IN')}.`);
        amountInput.focus();
        return;
      }
      const clampedAmount = Math.min(amount, due);
      const paymentType = clampedAmount >= due - 0.009 ? 'FINAL' : 'PARTIAL';
      const paymentMethod = modeSelect.value || 'CASH';
      const collector = (typeof Auth !== 'undefined' && Auth.getUser?.()?.fullName) || undefined;

      setLoading(submitBtn, true, 'Recording...');
      setError('');
      try {
        await Api.post(API.ORDER_PAYMENTS(order.id), {
          amount: clampedAmount,
          paymentMethod,
          paymentType,
          ...(collector ? { collector } : {}),
        });
        const settled = clampedAmount >= due - 0.009;
        if (typeof Toast !== 'undefined') {
          Toast.success(
            settled
              ? `₹${clampedAmount.toLocaleString('en-IN')} recorded — Balance cleared!`
              : `₹${clampedAmount.toLocaleString('en-IN')} payment recorded`
          );
        }
        if (typeof onSuccess === 'function') {
          await onSuccess(order.id);
        }
      } catch (err) {
        const msg = err?.message || 'Could not record payment';
        setError(msg);
        if (typeof Toast !== 'undefined') Toast.error(msg);
      } finally {
        setLoading(submitBtn, false);
      }
    });
  }

  /* ── Shared Garment Unit Delivery Helpers ──────────────────────────── */
  function getNormalizedOrderGarmentItems(order) {
    if (Array.isArray(order?.garmentItems) && order.garmentItems.length > 0) {
      return order.garmentItems;
    }
    const parsedTypes = parseGarmentTypes(order || {});
    if (parsedTypes.length === 0) return [];
    const total = Math.max(0, Number(order?.totalAmount || 0));
    const perGarment = (total > 0 && parsedTypes.length > 0)
      ? Math.round((total / parsedTypes.length) * 100) / 100
      : 0;
    return parsedTypes.map(gType => ({
      garmentType: gType,
      quantity: 1,
      unitPrices: perGarment > 0 ? [perGarment] : [],
      subtotalAmount: perGarment,
      deliveredUnits: [],
    }));
  }

  function getOrderGarmentUnitSummary(order) {
    const items = getNormalizedOrderGarmentItems(order);
    const isOrderDelivered = ['DELIVERED', 'DELIVERY', 'COMPLETED'].includes(String(order?.status || '').toUpperCase());
    let totalUnits = 0;
    let deliveredCount = 0;

    items.forEach(item => {
      const qty = Math.max(1, Number(item?.quantity || 1));
      totalUnits += qty;
      if (isOrderDelivered) {
        deliveredCount += qty;
      } else {
        const deliv = Array.isArray(item?.deliveredUnits) ? item.deliveredUnits : [];
        const unique = new Set(deliv.map(d => Number(d?.unitIndex)).filter(i => Number.isInteger(i) && i >= 0 && i < qty));
        deliveredCount += unique.size;
      }
    });

    return {
      totalUnits,
      garmentCount: items.length,
      deliveredCount,
      remainingCount: Math.max(0, totalUnits - deliveredCount),
      isMultiUnit: totalUnits > 1,
      hasPartialDelivery: totalUnits > 1 && deliveredCount > 0 && deliveredCount < totalUnits,
    };
  }

  function getPartialDeliveryBadgeHtml(order) {
    const { totalUnits, deliveredCount, hasPartialDelivery } = getOrderGarmentUnitSummary(order);
    if (!hasPartialDelivery) return '';
    return `<span class="erp-partial-deliv-badge" title="${deliveredCount} of ${totalUnits} garment units delivered">${deliveredCount}/${totalUnits} Units Delivered</span>`;
  }

  function buildDeliveryUnitSelectorHtml(order, prefix = 'dlvUnit') {
    const items = getNormalizedOrderGarmentItems(order);
    const summary = getOrderGarmentUnitSummary(order);
    if (!summary.isMultiUnit || items.length === 0) return '';

    const garmentsHtml = items.map(item => {
      const gType = String(item.garmentType || 'GARMENT').toUpperCase();
      const qty = Math.max(1, Number(item.quantity || 1));
      const meta = getGarmentMeta(gType);
      const prices = Array.isArray(item.unitPrices) ? item.unitPrices.map(Number) : [];
      const fallbackUnit = qty > 0 ? (Number(item.subtotalAmount || 0) / qty) : 0;
      const deliveredMap = new Map();
      (Array.isArray(item.deliveredUnits) ? item.deliveredUnits : []).forEach(u => {
        if (u && Number.isInteger(Number(u.unitIndex))) {
          deliveredMap.set(Number(u.unitIndex), u);
        }
      });

      const pendingIndices = [];
      const unitChipsHtml = Array.from({ length: qty }, (_, idx) => {
        const price = Number.isFinite(prices[idx]) ? prices[idx] : fallbackUnit;
        const priceLabel = price > 0 ? ` · ₹${Math.round(price).toLocaleString('en-IN')}` : '';
        const baseLabel = qty === 1 ? `${meta.label}${priceLabel}` : `#${idx + 1}${priceLabel}`;
        const delivInfo = deliveredMap.get(idx);
        if (delivInfo) {
          const rec = delivInfo.receiverName ? ` to ${delivInfo.receiverName}` : '';
          const dt = delivInfo.deliveredAt ? ` on ${formatDate(delivInfo.deliveredAt)}` : '';
          return `
            <button type="button" class="erp-flow-unit-chip is-delivered" disabled
                    title="Delivered${escapeHtml(rec + dt)}">
              <span>✓ ${escapeHtml(baseLabel)}</span>
            </button>
          `;
        }
        pendingIndices.push(idx);
        return `
          <button type="button"
                  class="erp-flow-unit-chip is-selected"
                  data-unit-garment="${escapeHtml(gType)}"
                  data-unit-idx="${idx}"
                  data-unit-price="${Number.isFinite(price) ? price : 0}"
                  aria-pressed="true"
                  title="Click to select or deselect this piece for delivery">
            <span class="erp-flow-unit-check" aria-hidden="true"></span>
            <span>${escapeHtml(baseLabel)}</span>
          </button>
        `;
      }).join('');

      const itemDelivCount = deliveredMap.size;
      const countText = itemDelivCount > 0
        ? `Qty ${qty} (${itemDelivCount} delivered, ${pendingIndices.length} left)`
        : `Qty ${qty}`;

      return `
        <div class="erp-flow-garment-box" data-garment-box="${escapeHtml(gType)}">
          <div class="erp-flow-garment-head">
            <div class="erp-flow-garment-meta">
              <span class="badge" style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:5px;background:${meta.bg};color:${meta.color};border:1px solid ${meta.border};">
                ${meta.icon} ${escapeHtml(meta.label)}
              </span>
              <span class="erp-flow-garment-count">${escapeHtml(countText)}</span>
            </div>
            ${pendingIndices.length >= 1 ? `
              <button type="button" class="erp-flow-chip" data-garment-toggle="${escapeHtml(gType)}">${pendingIndices.length > 1 ? `Toggle ${pendingIndices.length} left` : 'Select / Deselect'}</button>
            ` : ''}
          </div>
          <div class="erp-flow-unit-chips">${unitChipsHtml}</div>
        </div>
      `;
    }).join('');

    return `
      <div class="erp-flow-units-toolbar">
        <div>
          <div class="erp-flow-units-meta" id="${prefix}SummaryMeta">
            Selected: <strong>${summary.remainingCount} / ${summary.remainingCount}</strong> remaining units
          </div>
          <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">Click any garment or unit below to deselect items not being handed over now.</div>
        </div>
        <div class="erp-flow-chips" style="margin-top:0;">
          <button type="button" class="erp-flow-chip" id="${prefix}SelectAllBtn">All Remaining</button>
          <button type="button" class="erp-flow-chip" id="${prefix}ClearBtn">Deselect All</button>
        </div>
      </div>
      <div class="erp-flow-garments-list" id="${prefix}GarmentsList">${garmentsHtml}</div>
    `;
  }

  function bindDeliveryUnitSelector(containerEl, order, onSelectionChange, prefix = 'dlvUnit') {
    const summary = getOrderGarmentUnitSummary(order);
    if (!containerEl || !summary.isMultiUnit) {
      return null;
    }

    function readSelection() {
      const selectedChips = Array.from(containerEl.querySelectorAll('.erp-flow-unit-chip[data-unit-idx]'));
      const byGarment = new Map();
      let selectedCount = 0;
      let selectedValue = 0;

      selectedChips.forEach(chip => {
        if (!chip.classList.contains('is-selected')) return;
        const gType = chip.getAttribute('data-unit-garment');
        const idx = Number(chip.getAttribute('data-unit-idx'));
        const price = Number(chip.getAttribute('data-unit-price') || 0);
        if (!gType || !Number.isInteger(idx)) return;
        selectedCount += 1;
        selectedValue += price;
        if (!byGarment.has(gType)) byGarment.set(gType, []);
        byGarment.get(gType).push(idx);
      });

      const deliveredItemsPayload = Array.from(byGarment.entries()).map(([garmentType, unitIndices]) => ({
        garmentType,
        unitIndices: unitIndices.sort((a, b) => a - b),
      }));

      const allRemainingSelected = summary.remainingCount > 0 && selectedCount === summary.remainingCount;
      const metaEl = containerEl.querySelector(`#${prefix}SummaryMeta`);
      if (metaEl) {
        const valText = selectedValue > 0 ? ` • <strong>₹${Math.round(selectedValue).toLocaleString('en-IN')}</strong>` : '';
        metaEl.innerHTML = `Selected: <strong>${selectedCount} / ${summary.remainingCount}</strong> remaining units${valText}`;
      }

      return {
        totalUnits: summary.totalUnits,
        alreadyDeliveredCount: summary.deliveredCount,
        remainingCount: summary.remainingCount,
        selectedCount,
        selectedValue: Math.round(selectedValue * 100) / 100,
        allRemainingSelected,
        deliveredItemsPayload,
      };
    }

    function notify() {
      const state = readSelection();
      if (typeof onSelectionChange === 'function') onSelectionChange(state);
      return state;
    }

    containerEl.querySelectorAll('.erp-flow-unit-chip[data-unit-idx]').forEach(chip => {
      chip.addEventListener('click', () => {
        const next = !chip.classList.contains('is-selected');
        chip.classList.toggle('is-selected', next);
        chip.setAttribute('aria-pressed', next ? 'true' : 'false');
        notify();
      });
    });

    containerEl.querySelectorAll('[data-garment-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const gType = btn.getAttribute('data-garment-toggle');
        const chips = Array.from(containerEl.querySelectorAll(`.erp-flow-unit-chip[data-unit-garment="${CSS.escape(gType)}"][data-unit-idx]`));
        const allChecked = chips.length > 0 && chips.every(c => c.classList.contains('is-selected'));
        chips.forEach(c => {
          c.classList.toggle('is-selected', !allChecked);
          c.setAttribute('aria-pressed', !allChecked ? 'true' : 'false');
        });
        notify();
      });
    });

    containerEl.querySelector(`#${prefix}SelectAllBtn`)?.addEventListener('click', () => {
      containerEl.querySelectorAll('.erp-flow-unit-chip[data-unit-idx]').forEach(c => {
        c.classList.add('is-selected');
        c.setAttribute('aria-pressed', 'true');
      });
      notify();
    });

    containerEl.querySelector(`#${prefix}ClearBtn`)?.addEventListener('click', () => {
      containerEl.querySelectorAll('.erp-flow-unit-chip[data-unit-idx]').forEach(c => {
        c.classList.remove('is-selected');
        c.setAttribute('aria-pressed', 'false');
      });
      notify();
    });

    return { getState: readSelection };
  }

  /* ── Shared Delivery Settlement Helper (Delivery & Orders Desks) ─────── */
  function updateDeliverySettlement(opts = {}) {
    const total = Math.max(0, Number(opts.total || 0));
    const priorDiscount = Math.max(0, Number(opts.priorDiscount || 0));
    const alreadyPaid = Math.max(0, Number(opts.alreadyPaid || 0));
    const amountRecVal = Math.max(0, parseFloat(opts.amountInput?.value || 0) || 0);
    const paymentMode = opts.modeSelect?.value || 'CASH';

    const netTotal = Math.max(0, total - priorDiscount);
    const dueBeforeDelivery = Math.max(0, netTotal - alreadyPaid);
    const totalPaid = alreadyPaid + amountRecVal;
    const remainingBalance = Math.max(0, netTotal - totalPaid);
    const extraPaid = Math.max(0, totalPaid - netTotal);

    const unitSel = opts.unitSelection || null;
    const hasUnitSel = Boolean(unitSel && unitSel.totalUnits > 1);
    let selectedSuggested = dueBeforeDelivery;
    if (hasUnitSel && dueBeforeDelivery > 0 && unitSel.selectedCount > 0 && !unitSel.allRemainingSelected) {
      const selVal = Math.round(Number(unitSel.selectedValue || 0) * 100) / 100;
      const proportional = unitSel.remainingCount > 0
        ? Math.round((dueBeforeDelivery * (unitSel.selectedCount / unitSel.remainingCount)) * 100) / 100
        : dueBeforeDelivery;
      selectedSuggested = Math.min(dueBeforeDelivery, selVal > 0 ? selVal : proportional);
    }

    if (opts.balanceEl) {
      opts.balanceEl.textContent = `₹${remainingBalance.toLocaleString('en-IN')}`;
      opts.balanceEl.classList.toggle('is-due', remainingBalance > 0);
      opts.balanceEl.classList.toggle('is-paid', remainingBalance <= 0);
      opts.balanceEl.style.color = '';
    }

    if (opts.sectionPillEl) {
      opts.sectionPillEl.textContent = dueBeforeDelivery > 0
        ? `Pending Due: ₹${dueBeforeDelivery.toLocaleString('en-IN')}`
        : 'Already Settled';
    }

    if (opts.unitSectionPillEl && hasUnitSel) {
      opts.unitSectionPillEl.textContent = `${unitSel.selectedCount} / ${unitSel.remainingCount} selected`;
    }

    if (opts.settlementPillEl) {
      if (extraPaid > 0) {
        opts.settlementPillEl.textContent = `+₹${extraPaid.toLocaleString('en-IN')} Extra`;
      } else if (remainingBalance === 0) {
        opts.settlementPillEl.textContent = 'Full Settlement';
      } else {
        opts.settlementPillEl.textContent = `₹${remainingBalance.toLocaleString('en-IN')} Left`;
      }
    }

    if (opts.chipContainer && opts.amountInput) {
      const halfDue = dueBeforeDelivery >= 2 ? Math.round((dueBeforeDelivery / 2) * 100) / 100 : 0;
      const rawStr = (opts.amountInput.value || '').trim();
      const hasVal = rawStr !== '';
      opts.chipContainer.querySelectorAll('[data-dlv-amt-mode]').forEach(btn => {
        const mode = btn.getAttribute('data-dlv-amt-mode');
        let active = false;
        if (mode === 'zero') {
          active = hasVal && Math.abs(amountRecVal) < 0.01;
        } else if (mode === 'selected') {
          const showSel = hasUnitSel && !unitSel.allRemainingSelected && selectedSuggested > 0 && selectedSuggested < dueBeforeDelivery - 0.01;
          btn.style.display = showSel ? '' : 'none';
          if (showSel) {
            btn.textContent = `Selected (₹${selectedSuggested.toLocaleString('en-IN')})`;
            active = hasVal && Math.abs(amountRecVal - selectedSuggested) < 0.01;
          }
        } else if (mode === 'half') {
          btn.style.display = halfDue > 0 ? '' : 'none';
          active = hasVal && halfDue > 0 && Math.abs(amountRecVal - halfDue) < 0.01 && Math.abs(halfDue - dueBeforeDelivery) >= 0.01;
        } else if (mode === 'full') {
          btn.style.display = dueBeforeDelivery > 0 ? '' : 'none';
          active = hasVal && dueBeforeDelivery > 0 && Math.abs(amountRecVal - dueBeforeDelivery) < 0.01;
        }
        btn.classList.toggle('active', active);
      });
    }

    if (opts.feedbackEl) {
      const fb = opts.feedbackEl;
      fb.style.display = 'block';
      const amtPrefix = `Order Total: <strong>₹${total.toLocaleString('en-IN')}</strong>`;

      if (extraPaid > 0) {
        fb.style.background = 'var(--status-inprogress-bg, rgba(99,102,241,0.12))';
        fb.style.color = 'var(--status-inprogress, #6366F1)';
        fb.style.border = '1px solid var(--status-inprogress-border, rgba(99,102,241,0.3))';
        fb.innerHTML = `${amtPrefix} &bull; 🌟 <strong>Fully Cleared (+₹${extraPaid.toLocaleString('en-IN')} Extra)</strong>`;
      } else if (remainingBalance === 0) {
        fb.style.background = 'var(--status-completed-bg, rgba(16,185,129,0.12))';
        fb.style.color = 'var(--status-completed, #10B981)';
        fb.style.border = '1px solid var(--status-completed-border, rgba(16,185,129,0.3))';
        fb.innerHTML = `${amtPrefix} &bull; ✓ <strong>Fully Settled &amp; Paid (₹0 Due)</strong>`;
      } else {
        fb.style.background = 'var(--status-pending-bg, rgba(245,158,11,0.12))';
        fb.style.color = 'var(--status-pending, #D97706)';
        fb.style.border = '1px solid var(--status-pending-border, rgba(245,158,11,0.3))';
        fb.innerHTML = `${amtPrefix} &bull; ⚠️ Partial Payment: <strong>₹${remainingBalance.toLocaleString('en-IN')}</strong> balance remaining.`;
      }
    }

    if (opts.payModeContainer) {
      opts.payModeContainer.style.display = amountRecVal > 0 ? 'flex' : 'none';
    }

    if (opts.confirmBtnLabelEl) {
      if (hasUnitSel && unitSel.selectedCount === 0) {
        opts.confirmBtnLabelEl.textContent = 'Select Units';
      } else if (hasUnitSel && !unitSel.allRemainingSelected) {
        opts.confirmBtnLabelEl.textContent = `Deliver ${unitSel.selectedCount} Unit${unitSel.selectedCount === 1 ? '' : 's'}`;
      } else {
        opts.confirmBtnLabelEl.textContent = 'Confirm Delivery';
      }
    }

    if (opts.confirmBtnEl) {
      opts.confirmBtnEl.disabled = Boolean(hasUnitSel && unitSel.selectedCount === 0);
    }

    if (opts.footerSummaryEl) {
      const modeMap = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', BANK_TRANSFER: 'Bank Transfer' };
      const modeText = modeMap[paymentMode] || paymentMode;
      const unitPrefix = (hasUnitSel && !unitSel.allRemainingSelected)
        ? `<strong>${unitSel.selectedCount}/${unitSel.remainingCount} units</strong> &bull; `
        : '';

      if (hasUnitSel && unitSel.selectedCount === 0) {
        opts.footerSummaryEl.innerHTML = '<span style="color:var(--status-delayed,#ef4444);">Select at least 1 unit to deliver</span>';
      } else if (opts.isOps) {
        opts.footerSummaryEl.innerHTML = `${unitPrefix}<span>Enter receiver name to complete handover</span>`;
      } else if (amountRecVal > 0) {
        opts.footerSummaryEl.innerHTML = `${unitPrefix}Collecting <strong>₹${amountRecVal.toLocaleString('en-IN')}</strong> via <strong>${escapeHtml(modeText)}</strong> &bull; Due: <strong>₹${remainingBalance.toLocaleString('en-IN')}</strong>`;
      } else {
        opts.footerSummaryEl.innerHTML = remainingBalance > 0
          ? `${unitPrefix}Delivering with <strong>₹${remainingBalance.toLocaleString('en-IN')}</strong> open balance`
          : `${unitPrefix}<strong>₹0 Due</strong> &bull; Ready for delivery handover`;
      }
    }

    return { netTotal, dueBeforeDelivery, selectedSuggested, totalPaid, remainingBalance, extraPaid };
  }

  /* ── Shared View Order Garments & Financials Builders ────────────────── */
  function _formatUnitPriceVal(v) {
    const n = Number(v || 0);
    if (!Number.isFinite(n)) return '0';
    return Number.isInteger(n)
      ? n.toLocaleString('en-IN')
      : n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function buildViewOrderGarmentsHtml(order, opts = {}) {
    if (!order) return '';
    const isOps = Boolean(opts.isOps);
    const normItems = getNormalizedOrderGarmentItems(order);
    const measSections = extractOrderGarmentMeasurementSections(order);
    if (parseGarmentTypes(order).length === 0 && normItems.length === 0 && !order.lining && !order.workType) {
      return '';
    }

    const statusUpper = String(order.status || '').toUpperCase();
    const isOrderDelivered = ['DELIVERED', 'DELIVERY', 'COMPLETED'].includes(statusUpper);
    const isCancelled = statusUpper === 'CANCELLED';

    const totalAmt = Number(order.totalAmount || 0);
    const discAmt = Number(order.discountAmount || 0);
    const paidAmt = Number(order.paidAmount || 0);
    const balAmt = isCancelled
      ? 0
      : (order.balanceAmount != null ? Math.max(0, Number(order.balanceAmount)) : Math.max(0, totalAmt - discAmt - paidAmt));

    const itemByType = new Map();
    normItems.forEach(item => {
      if (item?.garmentType) itemByType.set(String(item.garmentType).trim().toUpperCase(), item);
    });
    const measByType = new Map(measSections.map(s => [s.garmentType, s]));
    const orderedTypes = [...new Set([
      ...parseGarmentTypes(order),
      ...Array.from(measByType.keys()),
      ...Array.from(itemByType.keys())
    ])];

    let sumDeliveredCount = 0;
    let sumPendingCount = 0;
    let sumDeliveredVal = 0;
    let sumPendingVal = 0;

    const sectionsHtml = orderedTypes.map(gType => {
      const section = measByType.get(gType);
      const meta = section?.meta || getGarmentMeta(gType);
      const entries = section?.entries || [];
      const item = itemByType.get(gType) || null;
      const qty = item ? Math.max(1, Number(item.quantity || 1)) : 1;
      const prices = item && Array.isArray(item.unitPrices) ? item.unitPrices.map(Number) : [];
      const subtotalVal = item && item.subtotalAmount != null ? Number(item.subtotalAmount) : 0;
      const fallbackUnit = qty > 0 ? (subtotalVal / qty) : 0;
      const hasPositivePricing = Boolean(item) && (prices.some(p => p > 0) || subtotalVal > 0);

      const deliveredMap = new Map();
      (Array.isArray(item?.deliveredUnits) ? item.deliveredUnits : []).forEach(du => {
        if (du && Number.isInteger(Number(du.unitIndex))) {
          deliveredMap.set(Number(du.unitIndex), du);
        }
      });

      let gDelivered = 0;
      let gPending = 0;
      let lastReceiver = order.receiverName || '';
      let lastDate = order.updatedAt || null;

      const unitChips = Array.from({ length: qty }, (_, idx) => {
        const unitPrice = Number.isFinite(prices[idx]) ? prices[idx] : fallbackUnit;
        const unitLabel = (qty === 1 && prices.length <= 1) ? 'Price:' : `#${idx + 1}:`;
        const delivInfo = isOrderDelivered
          ? { receiverName: order.receiverName, deliveredAt: order.updatedAt }
          : deliveredMap.get(idx);

        if (delivInfo) {
          gDelivered += 1;
          sumDeliveredCount += 1;
          sumDeliveredVal += unitPrice;
          if (delivInfo.receiverName) lastReceiver = delivInfo.receiverName;
          if (delivInfo.deliveredAt) lastDate = delivInfo.deliveredAt;
          const tip = `Delivered${delivInfo.receiverName ? ` to ${delivInfo.receiverName}` : ''}${delivInfo.deliveredAt ? ` on ${formatDate(delivInfo.deliveredAt)}` : ''}`;
          return `<span class="view-unit-price-chip is-delivered" title="${escapeHtml(tip)}">${unitLabel} <strong>₹${_formatUnitPriceVal(unitPrice)}</strong> ✓</span>`;
        } else {
          gPending += 1;
          sumPendingCount += 1;
          sumPendingVal += unitPrice;
          const chipCls = isCancelled ? 'view-unit-price-chip' : 'view-unit-price-chip is-pending';
          const suffix = isCancelled ? '' : ' • Pending';
          return `<span class="${chipCls}">${unitLabel} <strong>₹${_formatUnitPriceVal(unitPrice)}</strong>${suffix}</span>`;
        }
      });

      let statusPillHtml = '';
      if (!isCancelled) {
        if (gDelivered >= qty) {
          const recNote = lastReceiver ? ` · ${escapeHtml(lastReceiver)}` : '';
          statusPillHtml = `<span class="erp-unit-status-pill is-delivered" title="Delivered${lastReceiver ? ` to ${escapeHtml(lastReceiver)}` : ''}${lastDate ? ` on ${formatDate(lastDate)}` : ''}">✓ Delivered${recNote}</span>`;
        } else if (gDelivered > 0) {
          statusPillHtml = `<span class="erp-unit-status-pill is-partial">${gDelivered}/${qty} Delivered · ${gPending} Pending</span>`;
        } else {
          statusPillHtml = `<span class="erp-unit-status-pill is-pending">⏳ Pending</span>`;
        }
      }

      const pricingHtml = (!isOps && hasPositivePricing) ? `
        <div class="view-garment-pricing">
          <div class="view-unit-prices-list">${unitChips.join('')}</div>
          <span class="view-garment-subtotal">Subtotal: ₹${_formatUnitPriceVal(subtotalVal)}</span>
        </div>
      ` : '';

      return `
        <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border-default);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="badge" style="font-size:11px;font-weight:700;padding:3px 8px;border-radius:4px;background:${meta.bg};color:${meta.color};border:1px solid ${meta.border};">
                ${meta.icon} ${escapeHtml(meta.label)}
              </span>
              <span class="view-garment-qty-pill">Qty: ${qty}</span>
              ${statusPillHtml}
            </div>
            <span style="font-size:11px;color:var(--text-muted);">${entries.length} ${entries.length === 1 ? 'spec' : 'specs'}</span>
          </div>
          ${pricingHtml}
          ${entries.length > 0 ? `
            <div class="view-measurements-table">
              ${entries.map(([k, v]) => `
                <div class="view-m-item">
                  <span class="view-m-key">${escapeHtml(k)}</span>
                  <span class="view-m-val">${escapeHtml(v)}</span>
                </div>
              `).join('')}
            </div>
          ` : `
            <div style="font-size:12px;color:var(--text-muted);font-style:italic;margin-top:4px;">No specific measurements recorded</div>
          `}
        </div>
      `;
    }).join('');

    const showHandoverBar = !isCancelled && orderedTypes.length > 0 && (sumDeliveredCount + sumPendingCount > 1 || sumDeliveredCount > 0);
    const handoverSummaryHtml = showHandoverBar ? `
      <div class="erp-handover-summary">
        <span class="erp-unit-status-pill is-delivered">✓ Delivered: ${sumDeliveredCount}${(!isOps && sumDeliveredVal > 0) ? ` (₹${_formatUnitPriceVal(sumDeliveredVal)})` : ''}</span>
        ${sumPendingCount > 0 ? `<span class="erp-unit-status-pill is-pending">⏳ Pending: ${sumPendingCount}${(!isOps && sumPendingVal > 0) ? ` (₹${_formatUnitPriceVal(sumPendingVal)})` : ''}</span>` : ''}
        ${!isOps ? (
          balAmt > 0
            ? `<span class="erp-unit-status-pill is-balance">Balance Due: ₹${balAmt.toLocaleString('en-IN')}</span>`
            : `<span class="erp-unit-status-pill is-delivered">✓ Balance Settled (₹0)</span>`
        ) : ''}
      </div>
    ` : '';

    return `
      <div class="view-measurements-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
          <div style="font-size:11px;font-weight:600;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.5px;">Garments &amp; Measurements</div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            ${renderGarmentBadgesHtml(order, { fontSize: '11px', padding: '3px 8px' })}
            ${renderLiningBadgeHtml(order.lining)}
            ${renderWorkTypeBadgeHtml(order.workType)}
          </div>
        </div>
        ${handoverSummaryHtml}
        ${sectionsHtml}
      </div>
    `;
  }

  function buildViewOrderFinancialsHtml(order, opts = {}) {
    if (!order || opts.isOps) return '';
    const totalAmt = Number(order.totalAmount || 0);
    const advAmt = Number(order.advanceAmount || 0);
    const paidAmt = Number(order.paidAmount || 0);
    const isCancelled = String(order.status || '').toUpperCase() === 'CANCELLED';
    const balAmt = isCancelled
      ? 0
      : (order.balanceAmount != null ? Math.max(0, Number(order.balanceAmount)) : Math.max(0, totalAmt - paidAmt));

    const modeMap = { CASH: '💵 Cash', UPI: '📱 UPI', CARD: '💳 Card', BANK_TRANSFER: '🏦 Bank Transfer', SPLIT: '🔀 Split' };
    const rawMode = String(order.paymentMode || 'CASH').toUpperCase();
    const modeDisplay = typeof opts.modeLabelFn === 'function'
      ? opts.modeLabelFn(order.paymentMode)
      : (modeMap[rawMode] || rawMode);

    const paymentsHtml = (Array.isArray(order.payments) && order.payments.length > 0) ? `
      <div style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border-default);">
        <div style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;">Payment &amp; Refund Ledger</div>
        <div class="view-payments-list">
          ${order.payments.map(p => {
            const amt = Number(p.amount || 0);
            const pType = String(p.paymentType || '').toUpperCase();
            const isRefundRow = pType === 'REFUND' || amt < 0;
            const sign = isRefundRow ? '-' : '+';
            return `
              <div class="view-payment-row${isRefundRow ? ' is-refund' : ''}">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <span style="font-weight:700;font-size:10.5px;color:${isRefundRow ? 'var(--status-delayed, #EF4444)' : 'var(--status-completed, #10B981)'};">${escapeHtml(pType || 'PAYMENT')}</span>
                  <span style="color:var(--text-secondary);font-size:11px;">${escapeHtml(p.paymentMethod || 'CASH')}</span>
                  <span style="color:var(--text-muted);font-size:11px;">• ${formatDate(p.paymentDate)}</span>
                </div>
                <strong style="color:${isRefundRow ? 'var(--status-delayed, #EF4444)' : 'var(--text-primary)'};">${sign}₹${Math.abs(amt).toLocaleString('en-IN')}</strong>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : '';

    return `
      <div style="background:rgba(99,102,241,0.08);padding:16px;border-radius:8px;border:1px solid rgba(99,102,241,0.2);">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
          <div style="font-size:11px;font-weight:600;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.5px;">Payment Breakdown</div>
          <div style="font-size:11px;font-weight:600;color:var(--text-primary);background:var(--bg-surface-3);padding:3px 8px;border-radius:4px;">
            ${modeDisplay}
          </div>
        </div>
        <div class="responsive-grid-3" style="text-align:center;">
          <div>
            <div style="font-size:10px;color:var(--text-muted);">Total Order</div>
            <div style="font-weight:700;font-size:15px;color:var(--text-primary);margin-top:2px;">₹${totalAmt.toLocaleString('en-IN')}</div>
          </div>
          <div>
            <div style="font-size:10px;color:var(--text-muted);">${isCancelled ? 'Net Retained' : (paidAmt > advAmt ? 'Total Paid' : 'Advance / Paid')}</div>
            <div style="font-weight:700;font-size:15px;color:var(--status-completed);margin-top:2px;">₹${paidAmt.toLocaleString('en-IN')}</div>
          </div>
          <div>
            <div style="font-size:10px;color:var(--text-muted);">${isCancelled ? 'Open Balance' : 'Balance Due'}</div>
            <div style="font-weight:700;font-size:15px;color:${balAmt > 0 ? 'var(--status-delayed)' : 'var(--status-completed)'};margin-top:2px;">₹${balAmt.toLocaleString('en-IN')}</div>
          </div>
        </div>
        ${paymentsHtml}
        ${(!isCancelled && balAmt > 0 && opts.canAddBalance) ? buildBalancePaymentHtml(order, balAmt, opts.balWidgetPrefix || 'voBal') : ''}
      </div>
    `;
  }

  function applyDeliveryQuickChip(mode, opts = {}) {
    if (!opts.amountInput) return;
    const total = Math.max(0, Number(opts.total || 0));
    const priorDiscount = Math.max(0, Number(opts.priorDiscount || 0));
    const alreadyPaid = Math.max(0, Number(opts.alreadyPaid || 0));
    const dueBeforeDelivery = Math.max(0, total - priorDiscount - alreadyPaid);
    const unitSel = opts.unitSelection || null;

    if (mode === 'zero') {
      opts.amountInput.value = '0';
    } else if (mode === 'selected') {
      const selVal = unitSel ? Math.round(Number(unitSel.selectedValue || 0) * 100) / 100 : dueBeforeDelivery;
      const proportional = (unitSel && unitSel.remainingCount > 0)
        ? Math.round((dueBeforeDelivery * (unitSel.selectedCount / unitSel.remainingCount)) * 100) / 100
        : dueBeforeDelivery;
      const amt = Math.min(dueBeforeDelivery, Math.max(0, selVal > 0 ? selVal : proportional));
      opts.amountInput.value = amt > 0 ? String(amt) : '0';
    } else if (mode === 'half') {
      opts.amountInput.value = dueBeforeDelivery > 0 ? String(Math.round((dueBeforeDelivery / 2) * 100) / 100) : '0';
    } else if (mode === 'full') {
      opts.amountInput.value = dueBeforeDelivery > 0 ? String(Math.round(dueBeforeDelivery * 100) / 100) : '0';
    }
  }

  return {
    formatDate, formatDateTime, timeAgo,
    formatCurrency, formatNumber,
    generateOrderNumber,
    capitalize, initials, truncate, slugify, escapeHtml,
    normalizeMeasurementMap, renderChudiFormatMeasurementFields, parseGarmentTypes, getGarmentMeta, formatGarmentListLabel, renderGarmentBadgesHtml, extractOrderGarmentMeasurementSections, formatLiningLabel, renderLiningBadgeHtml, formatWorkTypeLabel, renderWorkTypeBadgeHtml,
    getRoleLabel, isReadOnlyUser, canAdvanceProductionStage,
    isSystemAdmin, renderAdminPasswordCellHtml, bindAdminPasswordVaultHandlers,
    hasTextSelection, copyToClipboard, normalizeMobileDigits, renderPagination,
    buildBalancePaymentHtml, bindBalancePaymentForm,
    getNormalizedOrderGarmentItems, getOrderGarmentUnitSummary, getPartialDeliveryBadgeHtml, buildDeliveryUnitSelectorHtml, bindDeliveryUnitSelector,
    buildViewOrderGarmentsHtml, buildViewOrderFinancialsHtml,
    updateDeliverySettlement, applyDeliveryQuickChip,
    $, $$, el, showEl, hideEl, setLoading,
    debounce, throttle,
    getQueryParam, setQueryParam,
  };

})();

// ── Prevent mouse scroll from changing number / amount input values ──────────
if (typeof document !== 'undefined') {
  const MOBILE_INPUT_IDS = new Set([
    'fieldCustomerMobile',
    'fieldMobile',
    'mobileNumber',
    'modalCustomerMobile',
    'revCustomerMobile',
  ]);

  document.addEventListener('paste', (e) => {
    const target = e.target;
    if (!target || target.tagName !== 'INPUT' || target.readOnly || target.disabled) return;
    const isMobileField = MOBILE_INPUT_IDS.has(target.id)
      || (target.maxLength === 10 && (target.inputMode === 'numeric' || target.type === 'tel'));
    if (!isMobileField) return;

    const raw = (e.clipboardData || window.clipboardData)?.getData('text');
    if (raw == null) return;

    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    const replacingAll = start === 0 && end === target.value.length;
    const pastedDigits = (replacingAll || !target.value)
      ? Utils.normalizeMobileDigits(raw)
      : String(raw).replace(/\D/g, '');

    e.preventDefault();
    const prefix = target.value.slice(0, start).replace(/\D/g, '');
    const suffix = target.value.slice(end).replace(/\D/g, '');
    const merged = (prefix + pastedDigits + suffix).slice(0, 10);
    const nextCursor = Math.min(prefix.length + pastedDigits.length, merged.length);
    target.value = merged;
    if (typeof target.setSelectionRange === 'function') {
      target.setSelectionRange(nextCursor, nextCursor);
    }
    target.dispatchEvent(new Event('input', { bubbles: true }));
  });

  document.addEventListener('wheel', (e) => {
    if (
      (e.target && e.target.tagName === 'INPUT' && e.target.type === 'number') ||
      (document.activeElement && document.activeElement.tagName === 'INPUT' && document.activeElement.type === 'number')
    ) {
      if (e.target && e.target.tagName === 'INPUT' && e.target.type === 'number') {
        e.preventDefault();
      }
      if (document.activeElement && document.activeElement.tagName === 'INPUT' && document.activeElement.type === 'number' && e.target !== document.activeElement) {
        document.activeElement.blur();
      }
    }
  }, { passive: false });

  document.addEventListener('focusin', (e) => {
    if (e.target && e.target.tagName === 'INPUT' && e.target.type === 'number') {
      e.target.addEventListener('wheel', (we) => we.preventDefault(), { passive: false });
    }
  });

  // ── Global Bounded Mobile Select Popover (<= 768px) ─────────────────────
  let _activeSelectState = null;

  function isMobileSelectViewport() {
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches;
  }

  function closeMobileSelectPopover() {
    if (!_activeSelectState) return;
    _activeSelectState.backdrop?.remove();
    _activeSelectState.popover?.remove();
    _activeSelectState = null;
  }

  function appendSelectOptionButton(popover, opt, currentVal, onPick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'erp-select-option' + (opt.value === currentVal ? ' is-selected' : '');
    btn.disabled = Boolean(opt.disabled);
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', opt.value === currentVal ? 'true' : 'false');

    const labelSpan = document.createElement('span');
    labelSpan.textContent = opt.textContent || opt.label || '';
    btn.appendChild(labelSpan);

    if (opt.value === currentVal) {
      const checkSpan = document.createElement('span');
      checkSpan.className = 'erp-select-check';
      checkSpan.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
      btn.appendChild(checkSpan);
    }

    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!btn.disabled) onPick(opt.value);
    });
    popover.appendChild(btn);
  }

  function openMobileSelectPopover(sel) {
    if (!sel || sel.disabled || sel.multiple || sel.classList.contains('native-select')) return;
    if (_activeSelectState && _activeSelectState.selectEl === sel) {
      closeMobileSelectPopover();
      return;
    }
    closeMobileSelectPopover();

    const backdrop = document.createElement('div');
    backdrop.className = 'erp-select-backdrop';
    backdrop.addEventListener('click', closeMobileSelectPopover);

    const popover = document.createElement('div');
    popover.className = 'erp-select-popover';
    popover.setAttribute('role', 'listbox');

    const onPick = (nextValue) => {
      const changed = sel.value !== nextValue;
      sel.value = nextValue;
      closeMobileSelectPopover();
      if (changed) {
        sel.dispatchEvent(new Event('input', { bubbles: true }));
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };

    const currentVal = sel.value;
    Array.from(sel.children).forEach(child => {
      if (child.tagName === 'OPTGROUP') {
        const lbl = document.createElement('div');
        lbl.className = 'erp-select-group-label';
        lbl.textContent = child.label || '';
        popover.appendChild(lbl);
        Array.from(child.querySelectorAll('option')).forEach(opt =>
          appendSelectOptionButton(popover, opt, currentVal, onPick)
        );
      } else if (child.tagName === 'OPTION') {
        appendSelectOptionButton(popover, child, currentVal, onPick);
      }
    });

    if (!popover.querySelector('.erp-select-option')) return;

    document.body.appendChild(backdrop);
    document.body.appendChild(popover);
    _activeSelectState = { selectEl: sel, backdrop, popover };

    const rect = sel.getBoundingClientRect();
    const maxAllowedW = Math.max(160, window.innerWidth - 24);
    popover.style.minWidth = `${Math.min(Math.max(rect.width, 210), maxAllowedW)}px`;

    const popRect = popover.getBoundingClientRect();
    const preferRightAlign = rect.right > window.innerWidth * 0.55;
    let left = preferRightAlign ? (rect.right - popRect.width) : rect.left;
    left = Math.max(12, Math.min(left, window.innerWidth - popRect.width - 12));

    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    let top;
    if (spaceBelow >= Math.min(popRect.height, 180) || spaceBelow >= spaceAbove) {
      top = Math.min(rect.bottom + 6, window.innerHeight - 80);
      popover.style.maxHeight = `${Math.max(120, Math.min(320, spaceBelow - 6))}px`;
    } else {
      const clampedH = Math.max(120, Math.min(320, spaceAbove - 6));
      popover.style.maxHeight = `${clampedH}px`;
      const actualH = Math.min(popRect.height, clampedH);
      top = Math.max(12, rect.top - actualH - 6);
    }

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;

    popover.querySelector('.erp-select-option.is-selected')?.scrollIntoView({ block: 'nearest' });
  }

  document.addEventListener('mousedown', (e) => {
    const sel = e.target?.closest?.('select');
    if (!sel || e.button !== 0 || sel.disabled || sel.multiple || sel.classList.contains('native-select') || !isMobileSelectViewport()) return;
    e.preventDefault();
    sel._erpSkipClickOnce = true;
    setTimeout(() => { if (sel) sel._erpSkipClickOnce = false; }, 400);
    openMobileSelectPopover(sel);
  }, true);

  document.addEventListener('click', (e) => {
    const sel = e.target?.closest?.('select');
    if (!sel || sel.disabled || sel.multiple || sel.classList.contains('native-select') || !isMobileSelectViewport()) return;
    e.preventDefault();
    if (sel._erpSkipClickOnce) {
      sel._erpSkipClickOnce = false;
      return;
    }
    openMobileSelectPopover(sel);
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && _activeSelectState) {
      closeMobileSelectPopover();
      return;
    }
    const sel = e.target;
    if (sel?.tagName === 'SELECT' && isMobileSelectViewport() && [' ', 'Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      if (!sel.disabled && !sel.multiple && !sel.classList.contains('native-select')) {
        e.preventDefault();
        openMobileSelectPopover(sel);
      }
    }
  }, true);

  window.addEventListener('resize', () => {
    if (_activeSelectState) closeMobileSelectPopover();
  });

  /* Prevent browser password managers from autofilling search/filter bars */
  function clearAutofilledSearchBars() {
    document.querySelectorAll('input[type="search"][data-lpignore="true"]').forEach(inp => {
      try {
        if (inp.matches(':-webkit-autofill')) {
          inp.value = '';
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        }
      } catch (_) {}
    });
  }
  document.addEventListener('DOMContentLoaded', () => {
    clearAutofilledSearchBars();
    setTimeout(clearAutofilledSearchBars, 150);
  });
  window.addEventListener('pageshow', clearAutofilledSearchBars);
}
