/**
 * Ritham ERP — Local Storage Service
 * Type-safe wrappers for storing and retrieving tokens and user data.
 */

'use strict';

const Storage = (() => {

  // ── Access Token ────────────────────────────────────────────────────────

  function getToken() {
    return localStorage.getItem(APP.TOKEN_KEY);
  }

  function setToken(token) {
    localStorage.setItem(APP.TOKEN_KEY, token);
  }

  function removeToken() {
    localStorage.removeItem(APP.TOKEN_KEY);
  }

  // ── Refresh Token ────────────────────────────────────────────────────────

  function getRefreshToken() {
    return localStorage.getItem(APP.REFRESH_KEY);
  }

  function setRefreshToken(token) {
    localStorage.setItem(APP.REFRESH_KEY, token);
  }

  function removeRefreshToken() {
    localStorage.removeItem(APP.REFRESH_KEY);
  }

  // ── User Profile ─────────────────────────────────────────────────────────

  function getUser() {
    try {
      const raw = localStorage.getItem(APP.USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setUser(user) {
    localStorage.setItem(APP.USER_KEY, JSON.stringify(user));
  }

  function removeUser() {
    localStorage.removeItem(APP.USER_KEY);
  }

  // ── Session Management ───────────────────────────────────────────────────

  /**
   * Save the full login response: tokens + user info.
   * @param {Object} loginData - Response from POST /auth/login
   */
  const ACTIVE_BRANCH_KEY      = 'ritham_active_branch_id';
  const ACTIVE_BRANCH_NAME_KEY = 'ritham_active_branch_name';
  const ALL_BRANCHES_ID        = 'ALL';
  const ALL_BRANCHES_NAME      = 'All Branches (Consolidated)';

  function _isGlobalAdminUser(user) {
    if (!user) return false;
    return !!(user.isGlobalAdmin || ((user.role === ROLES.ADMIN || user.role === 'ADMIN') && !user.branchId));
  }

  function saveSession(loginData) {
    setToken(loginData.accessToken);
    setRefreshToken(loginData.refreshToken);
    const isGlobalAdmin = loginData.isGlobalAdmin || ((loginData.role === ROLES.ADMIN || loginData.role === 'ADMIN') && !loginData.branchId);
    setUser({
      employeeId:    loginData.employeeId,
      employeeCode:  loginData.employeeCode,
      fullName:      loginData.fullName,
      username:      loginData.username,
      role:          loginData.role,
      branchId:      loginData.branchId,
      branchName:    loginData.branchName,
      branchCode:    loginData.branchCode,
      isGlobalAdmin: isGlobalAdmin,
    });

    if (isGlobalAdmin) {
      if (!localStorage.getItem(ACTIVE_BRANCH_KEY)) {
        setActiveBranchId(ALL_BRANCHES_ID, ALL_BRANCHES_NAME);
      }
    } else {
      setActiveBranchId(loginData.branchId, loginData.branchName);
    }
  }

  function clearActiveBranch() {
    localStorage.removeItem(ACTIVE_BRANCH_KEY);
    localStorage.removeItem(ACTIVE_BRANCH_NAME_KEY);
  }

  function getActiveBranchId() {
    const user = getUser();
    if (_isGlobalAdminUser(user)) {
      const val = localStorage.getItem(ACTIVE_BRANCH_KEY);
      return val !== null && val !== undefined && val !== '' ? val : ALL_BRANCHES_ID;
    }
    if (user && user.branchId) {
      return user.branchId;
    }
    const val = localStorage.getItem(ACTIVE_BRANCH_KEY);
    return val !== null && val !== undefined && val !== '' ? val : ALL_BRANCHES_ID;
  }

  function getActiveBranchName() {
    const user = getUser();
    if (_isGlobalAdminUser(user)) {
      const activeId = getActiveBranchId();
      if (activeId === ALL_BRANCHES_ID) {
        return ALL_BRANCHES_NAME;
      }
      return localStorage.getItem(ACTIVE_BRANCH_NAME_KEY) || ALL_BRANCHES_NAME;
    }
    if (user && user.branchName) {
      return user.branchName;
    }
    return localStorage.getItem(ACTIVE_BRANCH_NAME_KEY) || 'Main Branch';
  }

  /**
   * Returns the X-Branch-Id header value for Global System Administrators when scoped
   * to a specific branch, or null when using ALL branches or non-global-admin accounts.
   */
  function getActiveBranchHeaderValue() {
    const user = getUser();
    if (!_isGlobalAdminUser(user)) return null;
    const activeId = getActiveBranchId();
    if (activeId && activeId !== ALL_BRANCHES_ID) {
      return String(activeId);
    }
    return null;
  }

  function setActiveBranchId(branchId, branchName = '') {
    if (branchId === null || branchId === undefined || branchId === '' || branchId === ALL_BRANCHES_ID) {
      localStorage.setItem(ACTIVE_BRANCH_KEY, ALL_BRANCHES_ID);
      localStorage.setItem(ACTIVE_BRANCH_NAME_KEY, ALL_BRANCHES_NAME);
    } else {
      localStorage.setItem(ACTIVE_BRANCH_KEY, String(branchId));
      if (branchName) localStorage.setItem(ACTIVE_BRANCH_NAME_KEY, branchName);
    }
    window.dispatchEvent(new CustomEvent('branchChanged', { detail: { branchId, branchName } }));
  }

  /**
   * Reconciles active branch context for Global System Administrators based on active branches:
   * - Exactly 1 active branch -> auto-select that single branch and show only its data.
   * - 0 active branches -> default to ALL.
   * - 2+ active branches -> keep valid selection, or default invalid/unset selection to ALL.
   */
  function reconcileBranchContext(activeBranches = []) {
    const user = getUser();
    if (!_isGlobalAdminUser(user)) {
      return { changed: false, nameChanged: false, mode: 'FIXED', branch: null };
    }

    const list = Array.isArray(activeBranches)
      ? activeBranches.filter(b => b && b.isActive !== false)
      : [];
    const prevId = String(getActiveBranchId());

    if (list.length === 1) {
      const only = list[0];
      const nextId = String(only.id);
      const idChanged = prevId !== nextId;
      const nameChanged = getActiveBranchName() !== only.name;
      if (idChanged || nameChanged) {
        setActiveBranchId(only.id, only.name);
      }
      return { changed: idChanged, nameChanged, mode: 'SINGLE', branch: only };
    }

    if (list.length === 0) {
      const idChanged = prevId !== ALL_BRANCHES_ID;
      const nameChanged = getActiveBranchName() !== ALL_BRANCHES_NAME;
      if (idChanged || nameChanged) {
        setActiveBranchId(ALL_BRANCHES_ID, ALL_BRANCHES_NAME);
      }
      return { changed: idChanged, nameChanged, mode: 'NONE', branch: null };
    }

    const matched = list.find(b => String(b.id) === prevId);
    if (prevId === ALL_BRANCHES_ID) {
      const nameChanged = getActiveBranchName() !== ALL_BRANCHES_NAME;
      if (nameChanged) setActiveBranchId(ALL_BRANCHES_ID, ALL_BRANCHES_NAME);
      return { changed: false, nameChanged, mode: 'MULTI', branch: null };
    }

    if (!matched) {
      setActiveBranchId(ALL_BRANCHES_ID, ALL_BRANCHES_NAME);
      return { changed: true, nameChanged: true, mode: 'MULTI', branch: null };
    }

    if (getActiveBranchName() !== matched.name) {
      setActiveBranchId(matched.id, matched.name);
      return { changed: false, nameChanged: true, mode: 'MULTI', branch: matched };
    }

    return { changed: false, nameChanged: false, mode: 'MULTI', branch: matched };
  }

  /**
   * Clear all auth data from storage. Called on logout.
   */
  function clearSession() {
    removeToken();
    removeRefreshToken();
    removeUser();
    clearActiveBranch();
  }

  /**
   * Returns true if an access token exists in storage.
   */
  function hasSession() {
    return !!getToken();
  }

  // ── Remembered Quick-Login Profiles (display-only metadata, never passwords) ──

  const MAX_SAVED_LOGIN_USERS = 12;

  function _savedUsersKey() {
    return (typeof APP !== 'undefined' && APP.SAVED_USERS_KEY)
      ? APP.SAVED_USERS_KEY
      : 'ritham_saved_login_users';
  }

  /**
   * Return remembered user profiles sorted by most recent login.
   */
  function getSavedLoginUsers() {
    try {
      const raw = localStorage.getItem(_savedUsersKey());
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(item => item && typeof item.username === 'string' && item.username.trim())
        .map(item => ({
          username:    item.username.trim(),
          fullName:    typeof item.fullName === 'string' ? item.fullName.trim() : '',
          role:        typeof item.role === 'string' ? item.role.trim() : '',
          branchName:  typeof item.branchName === 'string' ? item.branchName.trim() : '',
          lastLoginAt: Number(item.lastLoginAt) || 0,
        }))
        .sort((a, b) => b.lastLoginAt - a.lastLoginAt);
    } catch {
      return [];
    }
  }

  /**
   * Store non-sensitive metadata for a user who signed in on this browser.
   */
  function saveLoginUser(profile) {
    const username = typeof profile?.username === 'string' ? profile.username.trim() : '';
    if (!username) return [];

    const entry = {
      username,
      fullName:    typeof profile.fullName === 'string' ? profile.fullName.trim() : '',
      role:        typeof profile.role === 'string' ? profile.role.trim() : '',
      branchName:  typeof profile.branchName === 'string' ? profile.branchName.trim() : '',
      lastLoginAt: Date.now(),
    };

    const remaining = getSavedLoginUsers().filter(
      item => item.username.toLowerCase() !== username.toLowerCase()
    );
    const updated = [entry, ...remaining].slice(0, MAX_SAVED_LOGIN_USERS);
    try {
      localStorage.setItem(_savedUsersKey(), JSON.stringify(updated));
    } catch {
      // Ignore storage quota errors
    }
    return updated;
  }

  /**
   * Remove a remembered username from the Quick Login picker.
   */
  function removeSavedLoginUser(username) {
    const normalized = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!normalized) return getSavedLoginUsers();

    const updated = getSavedLoginUsers().filter(
      item => item.username.toLowerCase() !== normalized
    );
    try {
      localStorage.setItem(_savedUsersKey(), JSON.stringify(updated));
    } catch {
      // Ignore storage errors
    }
    return updated;
  }

  // ── Generic ───────────────────────────────────────────────────────────────

  function get(key) {
    try {
      const val = localStorage.getItem(key);
      return val ? JSON.parse(val) : null;
    } catch {
      return localStorage.getItem(key);
    }
  }

  function set(key, value) {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    localStorage.setItem(key, serialized);
  }

  function remove(key) {
    localStorage.removeItem(key);
  }

  function clear() {
    localStorage.clear();
  }

  return {
    getToken, setToken, removeToken,
    getRefreshToken, setRefreshToken, removeRefreshToken,
    getUser, setUser, removeUser,
    saveSession, clearSession, hasSession,
    getSavedLoginUsers, saveLoginUser, removeSavedLoginUser,
    getActiveBranchId, getActiveBranchName, getActiveBranchHeaderValue,
    setActiveBranchId, clearActiveBranch, reconcileBranchContext,
    get, set, remove, clear,
  };

})();
