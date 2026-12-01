/**
 * Ritham ERP — User Management Page Controller (user.js)
 */

'use strict';

document.addEventListener('DOMContentLoaded', async () => {

  // Auth Guard: Admin & Operations Manager
  if (!Router.protect([ROLES.ADMIN, ROLES.OPERATIONS_MANAGER])) return;

  // Initialize Layout Components
  Sidebar.init({ activePage: 'user' });
  Header.init({ title: 'User Management', subtitle: 'System users, staff accounts, and roles' });
  Sidebar.bindBottomNav?.(document.getElementById('userBottomNav'));

  // State
  let allRoles = [];
  let renderedUsers = [];
  let currentSearch = '';
  let currentSort = 'DEFAULT';
  let usrCurrentPage = 1;
  let usrPageSize = 10;
  let originalModalUsername = '';

  // DOM Elements
  const tbody = document.getElementById('userTableBody');
  const mobileCardsEl = document.getElementById('userMobileCards');
  const mobileCountEl = document.getElementById('mobileCountText');
  const paginationControlsEl = document.getElementById('paginationControls');
  const searchInput = document.getElementById('searchInput');
  const sortSelect = document.getElementById('usrSortSelect');
  const roleFilter = document.getElementById('roleFilter');
  const statusFilter = document.getElementById('statusFilter');
  const refreshBtn = document.getElementById('refreshBtn');

  function closeAllUsrMobileMenus(exceptMenu = null) {
    document.querySelectorAll('.usr-mcard-menu:not(.hidden)').forEach(menu => {
      if (menu !== exceptMenu) menu.classList.add('hidden');
    });
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.usr-mcard-more-wrap')) {
      closeAllUsrMobileMenus();
    }
  });

  const modalBackdrop = document.getElementById('userModalBackdrop');
  const modalCloseBtn = document.getElementById('modalCloseBtn');
  const modalCancelBtn = document.getElementById('modalCancelBtn');
  const userForm = document.getElementById('userForm');
  const modalTitle = document.getElementById('modalTitle');
  const saveBtnText = document.getElementById('saveBtnText');

  // Input Fields
  const userIdInput = document.getElementById('userId');
  const fullNameInput = document.getElementById('fullName');
  const usernameInput = document.getElementById('username');
  const oldPasswordGroup = document.getElementById('oldPasswordGroup');
  const oldPasswordDisplay = document.getElementById('oldPasswordDisplay');
  const toggleOldPasswordBtn = document.getElementById('toggleOldPasswordBtn');
  const copyOldPasswordBtn = document.getElementById('copyOldPasswordBtn');
  const previousPasswordHint = document.getElementById('previousPasswordHint');
  const oldPasswordColHeader = document.getElementById('oldPasswordColHeader');
  const passwordInput = document.getElementById('password');
  const confirmPasswordInput = document.getElementById('confirmPassword');

  const isSystemAdmin = Auth.hasRole(ROLES.ADMIN);
  if (isSystemAdmin && oldPasswordColHeader) {
    oldPasswordColHeader.style.display = '';
  }
  Utils.bindAdminPasswordVaultHandlers(tbody);

  let modalCachedOldPassword = null;
  let modalCachedPrevPassword = null;

  // Load Metadata (Roles)
  async function loadMetadata() {
    try {
      const rolesRes = await Api.get(API.EMPLOYEES + '/roles');
      allRoles = rolesRes || [];

      if (roleFilter) {
        roleFilter.innerHTML = '<option value="">All Roles</option>' +
          allRoles.map(r => `<option value="${r.id}">${r.description || r.name}</option>`).join('');
      }
    } catch (err) {
      Toast.error('Failed to load roles');
    }
  }

  // Helper: Determine if employee is a system dashboard account (strictly from DB fields)
  function isDashboardUser(e) {
    if (!e.username) return false;
    // Exclude workshop stage workers
    if (e.stage && e.stage.trim() !== '') return false;
    return !!(e.isQuickLogin || ['ROLE_ADMIN', 'ROLE_OPERATIONS_MANAGER', 'ROLE_RECEPTION', 'ROLE_PRODUCTION_EMPLOYEE'].includes(e.role));
  }

  // Helper: Sort order for dashboard accounts from DB roles/branch context
  function getDashboardSortWeight(u) {
    if (u.role === ROLES.ADMIN || u.roleId === 1) return 0;
    const branchWeight = (u.branchId || 1) * 10;
    let roleWeight = 4;
    if (u.role === ROLES.RECEPTION || u.roleId === 4) roleWeight = 1;
    else if (u.role === ROLES.PRODUCTION_EMPLOYEE || u.roleId === 3) roleWeight = 2;
    else if (u.role === ROLES.OPERATIONS_MANAGER || u.roleId === 2) roleWeight = 3;
    return branchWeight + roleWeight;
  }

  // Helper: User display name resolution directly from DB user_credentials / employees
  function getDashboardName(user) {
    if (user.displayLabel && user.displayLabel.trim()) return user.displayLabel.trim();
    if (user.fullName && user.fullName.trim()) return user.fullName.trim();
    return user.username || 'System User';
  }

  function getRoleCardMeta(user) {
    const r = String(user.roleName || user.role || '').toUpperCase();
    const id = Number(user.roleId);
    if (r === 'ROLE_ADMIN' || r === 'ADMIN' || id === 1) {
      return {
        avatarCls: 'usr-avatar--admin',
        pillCls: 'usr-role--admin',
        fallbackInitials: 'SA',
        iconSvg: `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm0 2h14v2H5v-2z"/></svg>`,
      };
    }
    if (r === 'ROLE_RECEPTION' || r === 'RECEPTION' || id === 4) {
      return {
        avatarCls: 'usr-avatar--reception',
        pillCls: 'usr-role--reception',
        fallbackInitials: 'OD',
        iconSvg: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`,
      };
    }
    if (r === 'ROLE_PRODUCTION_EMPLOYEE' || r === 'PRODUCTION_EMPLOYEE' || id === 3) {
      return {
        avatarCls: 'usr-avatar--production',
        pillCls: 'usr-role--production',
        fallbackInitials: 'PF',
        iconSvg: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.03 1.51 1H21a2 2 0 0 1 0 4h-.09c-.74.03-1.25.43-1.51 1z"/></svg>`,
      };
    }
    return {
      avatarCls: 'usr-avatar--ops',
      pillCls: 'usr-role--ops',
      fallbackInitials: 'OM',
      iconSvg: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>`,
    };
  }

  // Shared fetcher & filter pipeline for System Dashboard Accounts (DRY across table + Excel export)
  async function fetchFilteredDashboardUsers() {
    const res = await Api.get(`${API.EMPLOYEES}?dashboardOnly=true&size=200&sortBy=id&sortDir=asc`);
    const items = res.content || [];

    let dashboardUsers = items.filter(isDashboardUser);

    if (currentSearch) {
      const q = currentSearch.toLowerCase();
      dashboardUsers = dashboardUsers.filter(u =>
        (u.fullName || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.branchName || '').toLowerCase().includes(q)
      );
    }
    if (roleFilter?.value) {
      dashboardUsers = dashboardUsers.filter(u => String(u.roleId) === roleFilter.value);
    }
    if (statusFilter?.value !== '' && statusFilter?.value != null) {
      dashboardUsers = dashboardUsers.filter(u => String(u.isActive) === statusFilter.value);
    }

    if (currentSort === 'NAME_ASC') {
      dashboardUsers.sort((a, b) => getDashboardName(a).localeCompare(getDashboardName(b)));
    } else if (currentSort === 'USERNAME_ASC') {
      dashboardUsers.sort((a, b) => String(a.username || '').localeCompare(String(b.username || '')));
    } else {
      dashboardUsers.sort((a, b) => getDashboardSortWeight(a) - getDashboardSortWeight(b));
    }

    return dashboardUsers;
  }

  // Load User Accounts List (Strictly System Dashboard Logins)
  async function loadUsers() {
    const colSpan = isSystemAdmin ? 6 : 5;
    try {
      tbody.innerHTML = Loader.skeletonTableRows(colSpan, 4);
      if (mobileCardsEl) {
        mobileCardsEl.innerHTML = `<div class="usr-mobile-state-card">Loading system accounts…</div>`;
      }
      const dashboardUsers = await fetchFilteredDashboardUsers();
      renderedUsers = dashboardUsers;
      renderTable(dashboardUsers, dashboardUsers.length);
    } catch (err) {
      renderedUsers = [];
      tbody.innerHTML = `<tr><td colspan="${colSpan}" class="text-center py-6 text-danger">Failed to load system accounts: ${Utils.escapeHtml(err.message)}</td></tr>`;
      if (mobileCardsEl) {
        mobileCardsEl.innerHTML = `<div class="usr-mobile-state-card">Failed to load system accounts: ${Utils.escapeHtml(err.message)}</div>`;
      }
      if (paginationControlsEl) paginationControlsEl.innerHTML = '';
    }
  }

  function renderMobileUserCard(user) {
    const dashboardName = getDashboardName(user);
    const meta = getRoleCardMeta(user);
    const initials = (typeof Utils.initials === 'function' && Utils.initials(dashboardName)) || meta.fallbackInitials;
    const roleDisplay = user.roleLabel || Utils.getRoleLabel(user.roleName || user.role);
    const branchText = user.branchName
      ? user.branchName
      : ((user.role === ROLES.ADMIN && !user.branchId) ? 'All Branches (Global)' : 'Main Branch');

    const statusHtml = user.isActive
      ? `<span class="usr-status-pill usr-status-pill--active"><span class="usr-status-dot" aria-hidden="true"></span><span>Active</span></span>`
      : `<span class="usr-status-pill usr-status-pill--inactive"><span class="usr-status-dot" aria-hidden="true"></span><span>Inactive</span></span>`;

    const branchIconSvg = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/></svg>`;

    return `
      <article class="usr-mobile-card" data-id="${user.id}">
        <div class="usr-mcard-top">
          <div class="usr-mcard-avatar ${meta.avatarCls}">${Utils.escapeHtml(initials)}</div>

          <div class="usr-mcard-info">
            <div class="usr-mcard-name">${Utils.escapeHtml(dashboardName)}</div>
            <div class="usr-mcard-username">${Utils.escapeHtml(user.username || '—')}</div>
            <div class="usr-mcard-branch">${branchIconSvg}<span>${Utils.escapeHtml(branchText)}</span></div>
          </div>

          <div class="usr-mcard-more-wrap">
            <button type="button" class="usr-mcard-more-btn" aria-label="Account options for ${Utils.escapeHtml(dashboardName)}">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="12" cy="5" r="1.8"></circle>
                <circle cx="12" cy="12" r="1.8"></circle>
                <circle cx="12" cy="19" r="1.8"></circle>
              </svg>
            </button>
            <div class="usr-mcard-menu hidden" role="menu">
              ${isSystemAdmin ? `
                <button type="button" class="usr-mcard-menu-item" role="menuitem" data-usr-action="edit" data-id="${user.id}">
                  Edit Login &amp; Password
                </button>
              ` : ''}
              <button type="button" class="usr-mcard-menu-item" role="menuitem" data-usr-action="copy-user" data-username="${Utils.escapeHtml(user.username || '')}">
                Copy Username
              </button>
            </div>
          </div>
        </div>

        <div class="usr-mcard-bottom">
          <div class="usr-mcard-badges">
            <span class="usr-role-pill ${meta.pillCls}">${meta.iconSvg}<span>${Utils.escapeHtml(roleDisplay)}</span></span>
            ${statusHtml}
          </div>
          ${isSystemAdmin ? `
            <button type="button" class="usr-mcard-edit-btn" data-usr-action="edit" data-id="${user.id}">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 20h9"></path>
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
              </svg>
              Edit
            </button>
          ` : `<span class="badge badge-muted" style="font-size:10px;">View</span>`}
        </div>
      </article>
    `;
  }

  // Render Table Rows & Mobile Cards
  function renderTable(users, totalElements) {
    const colSpan = isSystemAdmin ? 6 : 5;
    document.getElementById('totalCountText').textContent = `Total ${totalElements} system dashboard account${totalElements === 1 ? '' : 's'}`;
    if (mobileCountEl) {
      mobileCountEl.textContent = `${totalElements} system dashboard account${totalElements === 1 ? '' : 's'}`;
    }

    if (!users.length) {
      tbody.innerHTML = `<tr><td colspan="${colSpan}" class="text-center py-8 text-muted">No dashboard accounts found</td></tr>`;
      if (mobileCardsEl) {
        mobileCardsEl.innerHTML = `<div class="usr-mobile-state-card">No dashboard accounts found</div>`;
      }
      if (paginationControlsEl) paginationControlsEl.innerHTML = '';
      return;
    }

    const totalPages = Math.max(1, Math.ceil(totalElements / usrPageSize));
    if (usrCurrentPage > totalPages) usrCurrentPage = totalPages;
    if (usrCurrentPage < 1) usrCurrentPage = 1;
    const startIdx = (usrCurrentPage - 1) * usrPageSize;
    const pageUsers = users.slice(startIdx, startIdx + usrPageSize);

    const canManagePasswords = isSystemAdmin;

    tbody.innerHTML = pageUsers.map(user => {
      const dashboardName = getDashboardName(user);

      const statusBadge = user.isActive
        ? `<span class="badge badge-success">● Active</span>`
        : `<span class="badge badge-muted">● Inactive</span>`;

      const roleDisplay = user.roleLabel || Utils.getRoleLabel(user.roleName || user.role);
      const roleBadge = `<span class="badge badge-info">${Utils.escapeHtml(roleDisplay)}</span>`;

      const branchLabel = user.branchName
        ? `🏢 ${user.branchName}`
        : ((user.role === ROLES.ADMIN && !user.branchId)
            ? '🌐 All Branches (Global)'
            : '🏢 Main Branch');

      return `
        <tr>
          <td>
            <div class="font-semibold text-primary">${Utils.escapeHtml(dashboardName)}</div>
            <div class="text-xs text-muted" style="margin-top:2px;">${Utils.escapeHtml(branchLabel)}</div>
          </td>
          <td class="font-mono text-sm text-secondary">${Utils.escapeHtml(user.username)}</td>
          ${isSystemAdmin ? `<td>${Utils.renderAdminPasswordCellHtml(user)}</td>` : ''}
          <td>${roleBadge}</td>
          <td>${statusBadge}</td>
          <td class="text-right">
            ${canManagePasswords
              ? `<button class="btn btn-ghost btn-xs edit-password-btn" data-id="${user.id}" style="color:var(--color-primary, #6366f1); font-weight:600;">
                  ✏️ Edit Login
                </button>`
              : `<span class="badge badge-muted">View Only</span>`}
          </td>
        </tr>
      `;
    }).join('');

    if (mobileCardsEl) {
      mobileCardsEl.innerHTML = pageUsers.map(renderMobileUserCard).join('');
    }

    if (paginationControlsEl && typeof Utils.renderPagination === 'function') {
      Utils.renderPagination(paginationControlsEl, {
        currentPage: usrCurrentPage,
        totalPages,
        totalItems: totalElements,
        pageSize: usrPageSize,
        itemLabel: 'accounts',
        pageSizeOptions: [5, 10, 15, 25, 50],
        onPageChange: (nextPage) => {
          usrCurrentPage = nextPage;
          renderTable(renderedUsers, renderedUsers.length);
        },
        onPageSizeChange: (nextSize) => {
          usrPageSize = nextSize;
          usrCurrentPage = 1;
          renderTable(renderedUsers, renderedUsers.length);
        },
        scrollTarget: '#content',
      });
    }

    attachRowEvents(pageUsers);
  }

  // Attach Action Events
  function attachRowEvents(users) {
    document.querySelectorAll('.edit-password-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = parseInt(btn.dataset.id, 10);
        const user = users.find(u => u.id === id);
        if (user) openModalForPasswordChange(user);
      });
    });
  }

  // Open Modal for Editing Username & Optional Password
  function openModalForPasswordChange(user) {
    const dashboardName = getDashboardName(user);

    modalTitle.textContent = `Edit Login — ${dashboardName}`;
    saveBtnText.textContent = 'Save Changes';
    userIdInput.value = user.id;
    originalModalUsername = user.username || '';
    modalCachedOldPassword = null;
    modalCachedPrevPassword = null;

    fullNameInput.value = dashboardName;
    usernameInput.value = originalModalUsername;

    if (previousPasswordHint) {
      previousPasswordHint.textContent = '';
      previousPasswordHint.classList.add('hidden');
    }

    if (oldPasswordGroup && oldPasswordDisplay) {
      if (isSystemAdmin) {
        oldPasswordGroup.classList.remove('hidden');
        oldPasswordDisplay.type = 'password';
        if (user.hasSavedPassword) {
          oldPasswordDisplay.value = '••••••••';
          oldPasswordDisplay.placeholder = '';
          if (toggleOldPasswordBtn) {
            toggleOldPasswordBtn.disabled = false;
            toggleOldPasswordBtn.textContent = '👁️ Show';
            toggleOldPasswordBtn.classList.remove('hidden');
          }
        } else {
          oldPasswordDisplay.value = '';
          oldPasswordDisplay.placeholder = 'Not saved yet';
          if (toggleOldPasswordBtn) toggleOldPasswordBtn.classList.add('hidden');
        }
        if (copyOldPasswordBtn) copyOldPasswordBtn.classList.add('hidden');
      } else {
        oldPasswordGroup.classList.add('hidden');
      }
    }

    passwordInput.value = '';
    confirmPasswordInput.value = '';

    modalBackdrop.classList.remove('hidden');
    usernameInput.focus();
    usernameInput.select();
  }

  toggleOldPasswordBtn?.addEventListener('click', async () => {
    if (!isSystemAdmin || !userIdInput.value) return;
    if (oldPasswordDisplay.type === 'text') {
      oldPasswordDisplay.type = 'password';
      oldPasswordDisplay.value = '••••••••';
      toggleOldPasswordBtn.textContent = '👁️ Show';
      copyOldPasswordBtn?.classList.add('hidden');
      previousPasswordHint?.classList.add('hidden');
      return;
    }

    if (!modalCachedOldPassword) {
      toggleOldPasswordBtn.disabled = true;
      toggleOldPasswordBtn.textContent = 'Loading...';
      try {
        const res = await Api.get(`${API.EMPLOYEES}/${userIdInput.value}/reveal-password`);
        const activePwd = res?.currentPassword || res?.oldPassword;
        if (!activePwd) {
          oldPasswordDisplay.value = '';
          oldPasswordDisplay.placeholder = 'Not saved yet';
          toggleOldPasswordBtn.classList.add('hidden');
          Toast.info('Password not recorded yet — captured on next change or login');
          return;
        }
        modalCachedOldPassword = activePwd;
        modalCachedPrevPassword = res?.previousPassword || null;
      } catch (err) {
        Toast.error(err?.message || 'Failed to reveal old password');
        toggleOldPasswordBtn.disabled = false;
        toggleOldPasswordBtn.textContent = '👁️ Show';
        return;
      }
      toggleOldPasswordBtn.disabled = false;
    }

    oldPasswordDisplay.value = modalCachedOldPassword;
    oldPasswordDisplay.type = 'text';
    toggleOldPasswordBtn.textContent = '🙈 Hide';
    copyOldPasswordBtn?.classList.remove('hidden');
    if (previousPasswordHint) {
      if (modalCachedPrevPassword) {
        previousPasswordHint.textContent = `Previous password before last change: ${modalCachedPrevPassword}`;
        previousPasswordHint.classList.remove('hidden');
      } else {
        previousPasswordHint.textContent = '';
        previousPasswordHint.classList.add('hidden');
      }
    }
  });

  copyOldPasswordBtn?.addEventListener('click', async () => {
    if (!modalCachedOldPassword) return;
    try {
      await Utils.copyToClipboard(modalCachedOldPassword);
      Toast.success('Old password copied');
    } catch (_) {
      Toast.error('Could not copy password');
    }
  });

  // Close Modal
  function closeModal() {
    modalBackdrop.classList.add('hidden');
    userForm.reset();
    originalModalUsername = '';
    modalCachedOldPassword = null;
    modalCachedPrevPassword = null;
    previousPasswordHint?.classList.add('hidden');
    if (oldPasswordDisplay) oldPasswordDisplay.type = 'password';
  }

  // Form Submit Handler (Username & Optional Password Update)
  userForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const id = userIdInput.value;
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    const confirmPwd = confirmPasswordInput.value;

    if (!username || username.length < 3 || username.length > 50 || !/^[A-Za-z0-9._-]+$/.test(username)) {
      Toast.error('Username must be 3–50 characters (letters, numbers, ., _, -)');
      usernameInput.focus();
      return;
    }

    if (password || confirmPwd) {
      if (password.length < 6 || password.length > 100) {
        Toast.error('New password must be 6–100 characters long');
        passwordInput.focus();
        return;
      }
      if (password !== confirmPwd) {
        Toast.error('New password and confirm password do not match');
        confirmPasswordInput.focus();
        return;
      }
    }

    const saveBtn = document.getElementById('saveUserBtn');
    try {
      saveBtn.disabled = true;
      saveBtnText.textContent = 'Saving...';

      const res = await Api.put(`${API.EMPLOYEES}/${id}/credentials`, {
        username,
        password: password || null
      });

      if (res?.session?.accessToken) {
        Storage.saveSession(res.session);
        const currentUser = Storage.getUser();
        if (typeof Storage.saveLoginUser === 'function' && currentUser?.username) {
          if (originalModalUsername && originalModalUsername.toLowerCase() !== currentUser.username.toLowerCase()) {
            Storage.removeSavedLoginUser(originalModalUsername);
          }
          Storage.saveLoginUser(currentUser);
        }
      } else if (
        typeof Storage.removeSavedLoginUser === 'function' &&
        originalModalUsername &&
        originalModalUsername.toLowerCase() !== username.toLowerCase()
      ) {
        Storage.removeSavedLoginUser(originalModalUsername);
      }

      const pwdChanged = !!password;
      const userChanged = originalModalUsername && originalModalUsername !== username;
      if (userChanged && pwdChanged) {
        Toast.success(`Username changed to "${username}" & password updated!`);
      } else if (userChanged) {
        Toast.success(`Username changed to "${username}"!`);
      } else if (pwdChanged) {
        Toast.success('Password updated successfully! 🔑');
      } else {
        Toast.success('Account details saved');
      }

      closeModal();
      await loadUsers();

    } catch (err) {
      Toast.error(err.message || 'Failed to update account credentials');
    } finally {
      saveBtn.disabled = false;
      saveBtnText.textContent = 'Save Changes';
    }
  });

  // Filter, Sort & Mobile Card Event Listeners
  searchInput.addEventListener('input', Utils.debounce(() => {
    currentSearch = searchInput.value.trim();
    usrCurrentPage = 1;
    loadUsers();
  }, 300));

  sortSelect?.addEventListener('change', (e) => {
    currentSort = e.target.value || 'DEFAULT';
    usrCurrentPage = 1;
    loadUsers();
  });

  roleFilter?.addEventListener('change', () => {
    usrCurrentPage = 1;
    loadUsers();
  });

  statusFilter?.addEventListener('change', () => {
    usrCurrentPage = 1;
    loadUsers();
  });

  refreshBtn?.addEventListener('click', () => loadUsers());

  mobileCardsEl?.addEventListener('click', (e) => {
    const moreBtn = e.target.closest('.usr-mcard-more-btn');
    if (moreBtn) {
      e.stopPropagation();
      const menu = moreBtn.nextElementSibling;
      closeAllUsrMobileMenus(menu);
      menu?.classList.toggle('hidden');
      return;
    }

    const actionEl = e.target.closest('[data-usr-action]');
    if (actionEl) {
      e.stopPropagation();
      closeAllUsrMobileMenus();
      const action = actionEl.dataset.usrAction;
      if (action === 'edit') {
        const id = parseInt(actionEl.dataset.id, 10);
        const user = renderedUsers.find(u => u.id === id);
        if (user) openModalForPasswordChange(user);
      } else if (action === 'copy-user') {
        const uname = actionEl.dataset.username || '';
        if (uname) {
          Utils.copyToClipboard(uname).then(() => Toast.success('Username copied')).catch(() => {});
        }
      }
    }
  });

  document.getElementById('exportUsersExcelBtn')?.addEventListener('click', async () => {
    try {
      Toast.info('Preparing system users export…');
      const users = await fetchFilteredDashboardUsers();

      if (!users.length) {
        Toast.warning('No system users found to export.');
        return;
      }

      const columns = [
        { key: 'sno', header: 'S.No' },
        { key: 'employeeCode', header: 'Code', transform: (v, u) => v || `EMP-${u.id}` },
        { key: 'fullName', header: 'Dashboard Login Name', transform: v => v || '—' },
        { key: 'username', header: 'Username', transform: v => v || '—' },
        { key: 'role', header: 'Access Role', transform: (v, u) => u.roleLabel || v || '—' },
        { key: 'branchName', header: 'Assigned Branch', transform: (v, u) => u.branchName || (u.branchId ? `Branch ${u.branchId}` : 'All Branches (Global)') },
        { key: 'isActive', header: 'Status', transform: v => v !== false ? 'Active' : 'Inactive' },
        { key: 'updatedAt', header: 'Last Password Update', transform: v => ExcelExport.formatDate(v) },
      ];

      await ExcelExport.exportData({
        data: users,
        fileName: 'ritham-system-users',
        sheetName: 'System Logins',
        columns,
      });
    } catch (err) {
      Toast.error('Failed to export system users: ' + (err.message || 'Error'));
    }
  });

  modalCloseBtn?.addEventListener('click', closeModal);
  modalCancelBtn?.addEventListener('click', closeModal);

  // Initialize
  await loadMetadata();
  await loadUsers();
});
