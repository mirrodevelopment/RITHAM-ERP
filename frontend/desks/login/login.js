/**
 * Ritham ERP — Login Page Controller (login.js)
 *
 * Shared by both /index.html and /desks/login/login.html.
 * Handles:
 *  - Form validation and API authentication
 *  - Password visibility toggle
 *  - DB-backed 1-click Quick Login (dev profile only; accounts loaded from user_credentials table)
 *  - Saved Staff User quick username picker (non-sensitive local profiles)
 *  - Role-based redirect after login
 */

'use strict';

document.addEventListener('DOMContentLoaded', async () => {

  // ── Elements ───────────────────────────────────────────────────────────

  const form = document.getElementById('loginForm');
  const usernameEl = document.getElementById('username');
  const passwordEl = document.getElementById('password');
  const usernameErr = document.getElementById('usernameError');
  const passwordErr = document.getElementById('passwordError');
  const loginError = document.getElementById('loginError');
  const loginBtn = document.getElementById('loginBtn');
  const loginBtnText = document.getElementById('loginBtnText');
  const loginBtnArrow = document.getElementById('loginBtnArrow');
  const loginSpinner = document.getElementById('loginSpinner');
  const togglePwd = document.getElementById('togglePassword');
  const eyeIcon = document.getElementById('eyeIcon');
  const quickLoginMount = document.getElementById('quickLoginMount');

  let isSubmitting = false;
  let dbQuickAccounts = [];

  // ── Password visibility toggle ─────────────────────────────────────────

  const EYE_OPEN = `
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
    <circle cx="12" cy="12" r="3"></circle>
  `;

  const EYE_CLOSED = `
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
    <line x1="1" y1="1" x2="23" y2="23"></line>
  `;

  const QUICK_ARROW_SVG = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polyline points="9 18 15 12 9 6"></polyline>
    </svg>
  `;

  togglePwd?.addEventListener('click', () => {
    const isPassword = passwordEl.type === 'password';
    passwordEl.type = isPassword ? 'text' : 'password';
    eyeIcon.innerHTML = isPassword ? EYE_CLOSED : EYE_OPEN;
  });

  // ── Validation & error helpers ─────────────────────────────────────────

  function clearErrors() {
    usernameErr.textContent = '';
    passwordErr.textContent = '';
    loginError.style.display = 'none';
    usernameEl.classList.remove('error');
    passwordEl.classList.remove('error');
  }

  function showFieldError(input, errorEl, message) {
    input.classList.add('error');
    errorEl.textContent = message;
  }

  function showServerError(message) {
    loginError.textContent = message;
    loginError.style.display = 'block';
  }

  function validateInputs() {
    let valid = true;

    if (!usernameEl.value.trim()) {
      showFieldError(usernameEl, usernameErr, 'Username is required');
      valid = false;
    }

    if (!passwordEl.value) {
      showFieldError(passwordEl, passwordErr, 'Password is required');
      valid = false;
    } else if (passwordEl.value.length < 6) {
      showFieldError(passwordEl, passwordErr, 'Password must be at least 6 characters');
      valid = false;
    }

    return valid;
  }

  // ── Loading state ──────────────────────────────────────────────────────

  function setLoading(loading, activeQuickUsername = null) {
    isSubmitting = loading;
    loginBtn.disabled = loading;
    loginSpinner.classList.toggle('hidden', !loading);
    loginBtnText.textContent = loading ? 'Signing in...' : 'Sign In';
    if (loginBtnArrow) {
      loginBtnArrow.style.display = loading ? 'none' : 'block';
    }

    if (!quickLoginMount) return;

    quickLoginMount.querySelectorAll('.quick-user-card').forEach(btn => {
      btn.disabled = loading;
      const isActive = loading && activeQuickUsername && btn.dataset.username === activeQuickUsername;
      btn.classList.toggle('is-loading', !!isActive);
      const actionSlot = btn.querySelector('.quick-user-action');
      if (actionSlot) {
        actionSlot.innerHTML = isActive
          ? '<div class="quick-card-spinner" aria-hidden="true"></div>'
          : QUICK_ARROW_SVG;
      }
    });

    quickLoginMount.querySelectorAll('.saved-user-pick, .saved-user-remove').forEach(btn => {
      btn.disabled = loading;
    });
  }

  // ── Authentication handlers ────────────────────────────────────────────

  async function handleAuthError(err, quickAccount = null) {
    setLoading(false);

    if (err?.status === 401) {
      if (quickAccount) {
        usernameEl.value = quickAccount.username || '';
        passwordEl.value = '';
        showServerError(
          `Saved quick-login password is not synced for "${quickAccount.username}". Enter your password and click Sign In.`
        );
      } else {
        showServerError('Incorrect username or password. Please try again.');
        passwordEl.value = '';
      }
      syncSavedChipSelection();
      passwordEl.focus();
    } else if (err?.status === 429) {
      showServerError(err?.message || 'Too many login attempts. Please wait a moment and try again.');
    } else if (err?.status === 403) {
      showServerError(err?.message || 'Quick login is disabled in this environment.');
    } else if (err?.status === 0) {
      showServerError('Cannot connect to the server. Please ensure the application is running.');
    } else {
      showServerError(err?.message || 'Login failed. Please try again.');
    }
  }

  async function performManualLogin(username, password) {
    if (isSubmitting) return;
    setLoading(true, null);

    try {
      await Auth.login(username, password);
      Auth.redirectToDashboard();
    } catch (err) {
      await handleAuthError(err, null);
    }
  }

  async function performQuickLogin(account) {
    if (isSubmitting) return;
    setLoading(true, account.username);

    try {
      await Auth.quickLogin({ employeeId: account.employeeId, username: account.username });
      Auth.redirectToDashboard();
    } catch (err) {
      await handleAuthError(err, account);
    }
  }

  // ── Quick Login helpers & rendering ────────────────────────────────────

  function getInitials(fullName, username) {
    const source = (fullName || username || '?').trim();
    const parts = source.split(/[\s._-]+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }

  function getRoleShortLabel(role) {
    if (!role) return '';
    if (typeof ROLE_LABELS !== 'undefined' && ROLE_LABELS[role]) return ROLE_LABELS[role];
    return String(role).replace(/^ROLE_/, '').replace(/_/g, ' ');
  }

  function getCustomSavedUsers() {
    if (typeof Storage === 'undefined' || typeof Storage.getSavedLoginUsers !== 'function') {
      return [];
    }
    const quickSet = new Set(dbQuickAccounts.map(a => String(a.username || '').toLowerCase()).filter(Boolean));
    return Storage.getSavedLoginUsers().filter(
      u => u.username && !quickSet.has(u.username.toLowerCase())
    );
  }

  function syncSavedChipSelection() {
    if (!quickLoginMount) return;
    const typed = usernameEl.value.trim().toLowerCase();
    quickLoginMount.querySelectorAll('.saved-user-chip').forEach(chip => {
      const matches = !!typed && chip.dataset.username?.toLowerCase() === typed;
      chip.classList.toggle('is-selected', matches);
      const pickBtn = chip.querySelector('.saved-user-pick');
      if (pickBtn) {
        pickBtn.setAttribute('aria-pressed', matches ? 'true' : 'false');
      }
    });
  }

  function buildQuickCard(account) {
    const label = account.displayLabel || account.fullName || account.username;
    const subtitle = `@${account.username}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quick-user-card';
    btn.dataset.username = account.username;
    btn.dataset.roleTone = account.roleTone || 'staff';
    btn.title = `Sign in immediately as ${label} (${subtitle})`;
    btn.setAttribute('aria-label', `Quick sign in as ${label}`);

    const avatar = document.createElement('span');
    avatar.className = 'quick-user-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = account.initials || getInitials(label, account.username);

    const meta = document.createElement('span');
    meta.className = 'quick-user-meta';

    const title = document.createElement('span');
    title.className = 'quick-user-title';
    title.textContent = label;

    const sub = document.createElement('span');
    sub.className = 'quick-user-sub';
    sub.textContent = subtitle;

    meta.appendChild(title);
    meta.appendChild(sub);

    const action = document.createElement('span');
    action.className = 'quick-user-action';
    action.innerHTML = QUICK_ARROW_SVG;

    btn.appendChild(avatar);
    btn.appendChild(meta);
    btn.appendChild(action);

    btn.addEventListener('click', () => {
      if (isSubmitting) return;
      clearErrors();
      usernameEl.value = account.username;
      passwordEl.value = '';
      syncSavedChipSelection();
      performQuickLogin(account);
    });

    return btn;
  }

  function buildSavedUserChip(user, onRemove) {
    const chip = document.createElement('div');
    chip.className = 'saved-user-chip';
    chip.dataset.username = user.username;

    const pickBtn = document.createElement('button');
    pickBtn.type = 'button';
    pickBtn.className = 'saved-user-pick';
    const roleLabel = getRoleShortLabel(user.role);
    const displayName = user.fullName || user.username;
    pickBtn.title = `Select ${displayName} (@${user.username}) and enter password`;
    pickBtn.setAttribute('aria-pressed', 'false');

    const avatar = document.createElement('span');
    avatar.className = 'saved-user-mini-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = getInitials(user.fullName, user.username);

    const textWrap = document.createElement('span');
    textWrap.className = 'saved-user-text';

    const nameEl = document.createElement('span');
    nameEl.className = 'saved-user-name';
    nameEl.textContent = displayName;

    textWrap.appendChild(nameEl);

    if (roleLabel) {
      const roleEl = document.createElement('span');
      roleEl.className = 'saved-user-role';
      roleEl.textContent = roleLabel;
      textWrap.appendChild(roleEl);
    }

    pickBtn.appendChild(avatar);
    pickBtn.appendChild(textWrap);

    pickBtn.addEventListener('click', () => {
      if (isSubmitting) return;
      clearErrors();
      usernameEl.value = user.username;
      passwordEl.value = '';
      syncSavedChipSelection();
      passwordEl.focus();
    });

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'saved-user-remove';
    removeBtn.title = `Remove ${displayName} from Quick Login`;
    removeBtn.setAttribute('aria-label', `Remove ${displayName} from saved users`);
    removeBtn.textContent = '×';

    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isSubmitting) return;
      if (typeof Storage.removeSavedLoginUser === 'function') {
        Storage.removeSavedLoginUser(user.username);
      }
      onRemove();
    });

    chip.appendChild(pickBtn);
    chip.appendChild(removeBtn);
    return chip;
  }

  function renderSavedUsersBlock(container) {
    container.innerHTML = '';
    const savedUsers = getCustomSavedUsers();

    if (savedUsers.length === 0) {
      if (dbQuickAccounts.length > 0) {
        const note = document.createElement('p');
        note.className = 'quick-login-note';
        note.textContent = 'Other staff accounts appear here after signing in once on this device.';
        container.appendChild(note);
      }
      return;
    }

    const header = document.createElement('div');
    header.className = 'saved-users-header';

    const label = document.createElement('span');
    label.textContent = 'Saved Staff Users (tap to fill username)';
    header.appendChild(label);

    const list = document.createElement('div');
    list.className = 'saved-users-list';
    savedUsers.forEach(u => {
      list.appendChild(buildSavedUserChip(u, () => renderSavedUsersBlock(container)));
    });

    container.appendChild(header);
    container.appendChild(list);
    syncSavedChipSelection();
  }

  function renderQuickLogin() {
    if (!quickLoginMount) return;
    quickLoginMount.innerHTML = '';

    const hasDbQuick = dbQuickAccounts.length > 0;
    const savedUsers = getCustomSavedUsers();
    if (!hasDbQuick && savedUsers.length === 0) {
      return;
    }

    const section = document.createElement('section');
    section.className = 'quick-login-section';
    section.setAttribute('aria-label', 'Quick Login');

    const divider = document.createElement('div');
    divider.className = 'quick-login-divider';
    divider.textContent = 'Quick Login';
    section.appendChild(divider);

    if (hasDbQuick) {
      const grid = document.createElement('div');
      grid.className = 'quick-login-grid';
      dbQuickAccounts.forEach(acct => {
        grid.appendChild(buildQuickCard(acct));
      });
      section.appendChild(grid);
    }

    const savedBlock = document.createElement('div');
    savedBlock.className = 'saved-users-block';
    renderSavedUsersBlock(savedBlock);
    if (savedBlock.childElementCount > 0) {
      section.appendChild(savedBlock);
    }

    quickLoginMount.appendChild(section);
  }

  async function loadQuickLoginAccounts() {
    try {
      const config = await Api.getPublic(API.QUICK_LOGIN_USERS);
      if (config?.enabled && Array.isArray(config.accounts)) {
        dbQuickAccounts = config.accounts;
      } else {
        dbQuickAccounts = [];
      }
    } catch (_) {
      dbQuickAccounts = [];
    }
    renderQuickLogin();
  }

  // ── Clear error on input ───────────────────────────────────────────────


  usernameEl.addEventListener('input', () => {
    usernameEl.classList.remove('error');
    usernameErr.textContent = '';
    syncSavedChipSelection();
  });

  passwordEl.addEventListener('input', () => {
    passwordEl.classList.remove('error');
    passwordErr.textContent = '';
    loginError.style.display = 'none';
  });

  // ── Form submit ────────────────────────────────────────────────────────

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors();

    if (!validateInputs()) return;

    const username = usernameEl.value.trim();
    const password = passwordEl.value;
    await performManualLogin(username, password);
  });

  // Initial render (shows saved staff immediately, then hydrates DB quick login accounts)
  renderQuickLogin();
  usernameEl?.focus();
  await loadQuickLoginAccounts();

});
