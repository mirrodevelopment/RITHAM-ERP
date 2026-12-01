/**
 * Ritham ERP — Employee Management Page Controller (employee.js)
 */

'use strict';

document.addEventListener('DOMContentLoaded', async () => {

  // Auth Guard: Admin & Operations Manager
  if (!Router.protect([ROLES.ADMIN, ROLES.OPERATIONS_MANAGER])) return;

  // Initialize Layout Components
  Sidebar.init({ activePage: 'employee' });
  Header.init({ title: 'Employee Management', subtitle: 'Staff accounts and assignments' });

  // State
  let currentPage = 0;
  let pageSize = 10;
  let totalPages = 0;
  let filteredEmployees = [];
  let allRoles = [];
  let allDepartments = [];
  let currentSearch = '';
  let isEditing = false;

  let hasLoadedBaseKpis = false;

  const isAdmin = Auth.hasRole(ROLES.ADMIN);

  // DOM Elements
  const tbody = document.getElementById('employeeTableBody');
  Utils.bindAdminPasswordVaultHandlers(tbody);
  const mobileCardsEl = document.getElementById('employeeMobileCards');
  const mobileCountLine = document.getElementById('empMobileCountLine');
  const empKpiTotal = document.getElementById('empKpiTotal');
  const empKpiActive = document.getElementById('empKpiActive');
  const empKpiInactive = document.getElementById('empKpiInactive');
  const searchInput = document.getElementById('searchInput');
  const stageFilter = document.getElementById('stageFilter');
  const deptFilter = document.getElementById('deptFilter');
  const statusFilter = document.getElementById('statusFilter');
  const refreshBtn = document.getElementById('refreshBtn');
  const addEmployeeBtn = document.getElementById('addEmployeeBtn');
  const exportEmployeesExcelBtn = document.getElementById('exportEmployeesExcelBtn');
  const mobileExportEmployeesBtn = document.getElementById('mobileExportEmployeesBtn');
  const mobileAddEmployeeBtn = document.getElementById('mobileAddEmployeeBtn');

  // Hide Add buttons if not Admin; show Old Password column strictly for System Administrator
  const empPasswordColHeader = document.getElementById('empPasswordColHeader');
  if (!isAdmin) {
    Utils.hideEl('#addEmployeeBtn');
    Utils.hideEl('#mobileAddEmployeeBtn');
  } else if (empPasswordColHeader) {
    empPasswordColHeader.style.display = '';
  }

  const modalBackdrop = document.getElementById('employeeModalBackdrop');
  const modalCloseBtn = document.getElementById('modalCloseBtn');
  const modalCancelBtn = document.getElementById('modalCancelBtn');
  const employeeForm = document.getElementById('employeeForm');
  const modalTitle = document.getElementById('modalTitle');
  const saveBtnText = document.getElementById('saveBtnText');

  // Input Fields
  const employeeIdInput = document.getElementById('employeeId');
  const fullNameInput = document.getElementById('fullName');
  const mobileInput = document.getElementById('mobileNumber');
  const emailInput = document.getElementById('email');
  const deptSelect = document.getElementById('departmentId');
  const stageSelect = document.getElementById('stageSelect');
  const advanceInput = document.getElementById('advance');
  const joiningDateInput = document.getElementById('joiningDate');

  // Initialize stage registry and metadata safely
  try {
    if (typeof StageRegistry !== 'undefined') {
      await StageRegistry.init();
    }
  } catch (e) {
    console.warn('StageRegistry init non-fatal warning:', e);
  }

  try {
    await loadMetadata();
  } catch (e) {
    console.warn('loadMetadata non-fatal warning:', e);
  }

  // Load Employee List
  await loadEmployees();

  // ── Event Listeners ───────────────────────────────────────────────────────

  // Search input debounced
  searchInput.addEventListener('input', Utils.debounce((e) => {
    currentSearch = e.target.value.trim();
    currentPage = 0;
    loadEmployees();
  }, 300));

  // Filters
  stageFilter?.addEventListener('change', () => { currentPage = 0; loadEmployees(); });
  deptFilter?.addEventListener('change', () => { currentPage = 0; loadEmployees(); });
  statusFilter?.addEventListener('change', () => { currentPage = 0; loadEmployees(); });

  refreshBtn.addEventListener('click', async () => {
    Toast.info('Refreshing employees...');
    await loadEmployees();
    Toast.success('Employee list updated');
  });

  document.getElementById('exportEmployeesExcelBtn')?.addEventListener('click', async () => {
    try {
      Toast.info('Preparing employees export…');
      const url = `${API.EMPLOYEES}?page=0&size=500&search=${encodeURIComponent(currentSearch)}`;
      const data = await Api.get(url);
      const items = data.content || data || [];

      if (!items.length) {
        Toast.warning('No employee records available to export.');
        return;
      }

      const columns = [
        { key: 'sno', header: 'S.No' },
        { key: 'employeeCode', header: 'Employee Code', transform: (v, e) => v || `EMP-${e.id}` },
        { key: 'fullName', header: 'Full Name', transform: v => v || '—' },
        { key: 'mobileNumber', header: 'Mobile Number', transform: v => v || '—' },
        { key: 'email', header: 'Email Address', transform: v => v || '—' },
        { key: 'username', header: 'Username', transform: v => v || '—' },
        { key: 'role', header: 'Role', transform: (v, e) => e.roleLabel || v || '—' },
        { key: 'department', header: 'Department', transform: v => v || '—' },
        { key: 'branchName', header: 'Branch', transform: (v, e) => e.branchName || (e.branchId ? `Branch ${e.branchId}` : 'Main Branch') },
        { key: 'stage', header: 'Assigned Stage', transform: v => v || 'General' },
        { key: 'advance', header: 'Advance Balance (Rs)', transform: v => Number(v || 0) },
        { key: 'isActive', header: 'Active Status', transform: v => v !== false ? 'Active' : 'Inactive' },
        { key: 'joiningDate', header: 'Joining Date', transform: v => ExcelExport.formatDate(v) },
      ];

      await ExcelExport.exportData({
        data: items,
        fileName: 'ritham-employees',
        sheetName: 'Staff Directory',
        columns,
      });
    } catch (err) {
      Toast.error('Failed to export employees: ' + (err.message || 'Error'));
    }
  });

  // Modal Open / Close
  if (addEmployeeBtn) {
    addEmployeeBtn.addEventListener('click', openCreateModal);
  }
  if (mobileAddEmployeeBtn) {
    mobileAddEmployeeBtn.addEventListener('click', openCreateModal);
  }
  if (mobileExportEmployeesBtn) {
    mobileExportEmployeesBtn.addEventListener('click', () => exportEmployeesExcelBtn?.click());
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.emp-mcard-menu-wrap')) {
      document.querySelectorAll('.emp-mcard-menu').forEach(m => m.classList.add('hidden'));
    }
  });
  modalCloseBtn.addEventListener('click', closeModal);
  modalCancelBtn.addEventListener('click', closeModal);

  modalBackdrop.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) closeModal();
  });

  // View Modal Close
  const viewModalCloseBtn = document.getElementById('viewModalCloseBtn');
  const viewModalCloseFooterBtn = document.getElementById('viewModalCloseFooterBtn');
  const viewBackdropEl = document.getElementById('viewEmployeeModalBackdrop');

  viewModalCloseBtn?.addEventListener('click', closeViewModal);
  viewModalCloseFooterBtn?.addEventListener('click', closeViewModal);
  viewBackdropEl?.addEventListener('click', (e) => {
    if (e.target === viewBackdropEl) closeViewModal();
  });

  // Form Submission
  employeeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validateForm()) return;

    if (isEditing) {
      await updateEmployee();
    } else {
      await createEmployee();
    }
  });

  // ── Functions ─────────────────────────────────────────────────────────────

  async function loadMetadata() {
    try {
      const [rolesRes, deptsRes] = await Promise.all([
        Api.get(API.EMPLOYEES + '/roles'),
        Api.get(API.EMPLOYEES + '/departments')
      ]);

      allRoles = rolesRes || [];
      allDepartments = deptsRes || [];

      // Populate Department select options
      const deptOptionsHtml = allDepartments.map(d => `
        <option value="${d.id}">${d.name}</option>
      `).join('');

      if (deptSelect) deptSelect.innerHTML = '<option value="">Select Department (Optional)</option>' + deptOptionsHtml;
      if (deptFilter) deptFilter.innerHTML = '<option value="">All Departments</option>' + deptOptionsHtml;

      // Populate Stage select options dynamically from database table
      const stages = (typeof StageRegistry !== 'undefined') ? StageRegistry.getAll() : [];
      if (stageSelect && stages.length > 0) {
        stageSelect.innerHTML = '<option value="">Select Production Stage (Optional)</option>' +
          stages.map(s => `<option value="${s.stageKey}">${s.title}</option>`).join('');
      }
      if (stageFilter && stages.length > 0) {
        stageFilter.innerHTML = '<option value="">All Production Stages</option>' +
          stages.map(s => `<option value="${s.stageKey}">${s.title}</option>`).join('');
      }

    } catch (err) {
      Toast.error('Failed to load roles and departments');
    }
  }

  async function loadEmployees() {
    const colSpan = isAdmin ? 7 : 6;
    tbody.innerHTML = `
      <tr>
        <td colspan="${colSpan}" style="padding:48px; text-align:center;">
          <div class="spinner" style="margin:0 auto; width:28px; height:28px; border:2px solid rgba(255,255,255,0.1); border-top-color:#888; border-radius:50%; animation:spin 0.7s linear infinite;"></div>
        </td>
      </tr>
    `;
    if (mobileCardsEl) {
      mobileCardsEl.innerHTML = '<div class="emp-mobile-state-card">Loading employees...</div>';
    }

    try {
      const url = `${API.EMPLOYEES}?page=0&size=500&search=${encodeURIComponent(currentSearch)}`;
      const data = await Api.get(url);

      const items = data.content || [];

      // Client-side filtering for dropdown filters
      const selectedStage = stageFilter?.value || '';
      const selectedDept = deptFilter?.value || '';
      const selectedStatus = statusFilter?.value || '';

      // Filter out system login accounts from Employee Directory page
      const SYSTEM_ACCOUNTS = ['EMP-001', 'EMP-002', 'EMP-003', 'EMP-004', '9000000001', '9000000002', '9000000003', '9000000004'];
      const directoryItems = items.filter(e => !SYSTEM_ACCOUNTS.includes(e.employeeCode) && !SYSTEM_ACCOUNTS.includes(e.mobileNumber));

      if (!currentSearch || !hasLoadedBaseKpis) {
        updateEmployeeKpis(directoryItems);
        if (!currentSearch) hasLoadedBaseKpis = true;
      }

      let filteredItems = directoryItems;

      if (selectedStage) {
        filteredItems = filteredItems.filter(e => (e.stage || '').toUpperCase() === selectedStage.toUpperCase());
      }
      if (selectedDept) {
        filteredItems = filteredItems.filter(e => String(e.departmentId) === selectedDept);
      }
      if (selectedStatus) {
        filteredItems = filteredItems.filter(e => String(e.isActive) === selectedStatus);
      }

      filteredEmployees = filteredItems;
      renderEmployeePage();

    } catch (err) {
      filteredEmployees = [];
      renderPagination(0);
      if (mobileCountLine) {
        mobileCountLine.innerHTML = '<strong>0</strong> Employees Found';
      }
      if (mobileCardsEl) {
        mobileCardsEl.innerHTML = `<div class="emp-mobile-state-card">Error loading employees: ${escapeHtml(err.message || 'Please try again later')}</div>`;
      }
      tbody.innerHTML = `
        <tr>
          <td colspan="${colSpan}">
            <div class="empty-state">
              <div class="empty-state-title">Error loading employees</div>
              <div class="empty-state-desc">${err.message || 'Please try again later'}</div>
            </div>
          </td>
        </tr>
      `;
    }
  }

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function updateEmployeeKpis(list) {
    const items = Array.isArray(list) ? list : [];
    const total = items.length;
    const active = items.filter(e => e.isActive !== false).length;
    const inactive = items.filter(e => e.isActive === false).length;
    if (empKpiTotal) empKpiTotal.textContent = String(total);
    if (empKpiActive) empKpiActive.textContent = String(active);
    if (empKpiInactive) empKpiInactive.textContent = String(inactive);
  }

  function buildMobileStagePill(stageKey) {
    if (!stageKey) {
      return '<span class="emp-mcard-stage-pill" style="background:var(--bg-surface-2, #f1f5f9); color:var(--text-muted, #64748b); border:1px solid var(--border-default, #e2e8f0);">General</span>';
    }
    const stg = (typeof StageRegistry !== 'undefined') ? StageRegistry.getByKey(stageKey) : null;
    const title = stg ? stg.title : String(stageKey);
    const color = stg?.color || '#10b981';
    const bg = stg?.bgColor || 'rgba(16, 185, 129, 0.14)';
    const letter = stg?.icon || (title ? title.charAt(0).toUpperCase() : '');
    const letterHtml = letter
      ? `<span class="emp-mcard-stage-initial" style="background:${color}22; color:${color}; border:1px solid ${color}45;">${escapeHtml(letter)}</span>`
      : '';
    return `
      <span class="emp-mcard-stage-pill" style="background:${bg}; color:${color}; border:1px solid ${color}38;">
        <span class="emp-mcard-stage-dot" style="background:${color};"></span>
        ${letterHtml}
        <span>${escapeHtml(title)}</span>
      </span>
    `;
  }

  function renderMobileCards(employees, totalCount) {
    if (mobileCountLine) {
      const label = totalCount === 1 ? 'Employee Found' : 'Employees Found';
      mobileCountLine.innerHTML = `<strong>${totalCount}</strong> ${label}`;
    }
    if (!mobileCardsEl) return;

    if (!employees || employees.length === 0) {
      mobileCardsEl.innerHTML = '<div class="emp-mobile-state-card">No employees match the current filters.</div>';
      return;
    }

    const avatarThemes = ['emp-avatar--indigo', 'emp-avatar--blue', 'emp-avatar--emerald', 'emp-avatar--amber'];
    mobileCardsEl.innerHTML = employees.map((emp, idx) => {
      const active = emp.isActive !== false;
      const code = emp.employeeCode || `EMP-${emp.id}`;
      const name = emp.fullName || 'Unnamed';
      const mobile = emp.mobileNumber || '—';
      const dept = emp.department || 'General';
      const initials = typeof Utils?.initials === 'function' ? Utils.initials(name) : name.slice(0, 2).toUpperCase();
      const avatarClass = avatarThemes[idx % avatarThemes.length];
      const toggleLabel = active ? 'Deactivate' : 'Activate';

      return `
        <div class="emp-mobile-card">
          <div class="emp-mcard-avatar ${avatarClass}">${escapeHtml(initials)}</div>
          <div class="emp-mcard-body">
            <div class="emp-mcard-top">
              <span class="emp-code-badge">${escapeHtml(code)}</span>
              <div class="emp-mcard-menu-wrap">
                <button type="button" class="emp-mcard-dots-btn" aria-label="More actions for ${escapeHtml(name)}" onclick="toggleEmpCardMenu(this, event)">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="12" cy="5" r="2"></circle>
                    <circle cx="12" cy="12" r="2"></circle>
                    <circle cx="12" cy="19" r="2"></circle>
                  </svg>
                </button>
                <div class="emp-mcard-menu hidden">
                  <button type="button" class="emp-mcard-menu-item" onclick="handleView(${emp.id})">View Details</button>
                  ${isAdmin ? `
                    <button type="button" class="emp-mcard-menu-item" onclick="handleEdit(${emp.id})">Edit Employee</button>
                    <button type="button" class="emp-mcard-menu-item" onclick="handleToggleStatus(${emp.id}, ${active})">${toggleLabel}</button>
                  ` : ''}
                </div>
              </div>
            </div>

            <div class="emp-mcard-name-row">
              <span class="emp-mcard-name">${escapeHtml(name)}</span>
              <span class="emp-mcard-mobile">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
                </svg>
                <span>${escapeHtml(mobile)}</span>
              </span>
            </div>

            <div class="emp-mcard-bottom">
              <div class="emp-mcard-meta">
                <span class="emp-mcard-dept">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M3 21h18"></path>
                    <path d="M5 21V7l8-4v18"></path>
                    <path d="M19 21V11l-6-4"></path>
                  </svg>
                  <span>${escapeHtml(dept)}</span>
                </span>
                <span class="emp-mcard-sep" aria-hidden="true">|</span>
                ${buildMobileStagePill(emp.stage)}
              </div>

              <div class="emp-mcard-actions">
                <button type="button" class="emp-mcard-btn" onclick="handleView(${emp.id})">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                    <circle cx="12" cy="12" r="3"></circle>
                  </svg>
                  <span>View</span>
                </button>
                ${isAdmin ? `
                  <button type="button" class="emp-mcard-btn" onclick="handleEdit(${emp.id})">
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M12 20h9"></path>
                      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                    </svg>
                    <span>Edit</span>
                  </button>
                  <button type="button" class="emp-mcard-btn ${active ? 'emp-mcard-btn--danger' : 'emp-mcard-btn--success'}" onclick="handleToggleStatus(${emp.id}, ${active})">
                    ${toggleLabel}
                  </button>
                ` : ''}
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  window.toggleEmpCardMenu = (btn, event) => {
    event?.stopPropagation();
    const wrap = btn?.closest('.emp-mcard-menu-wrap');
    const menu = wrap?.querySelector('.emp-mcard-menu');
    const wasHidden = menu ? menu.classList.contains('hidden') : true;
    document.querySelectorAll('.emp-mcard-menu').forEach(m => m.classList.add('hidden'));
    if (menu && wasHidden) menu.classList.remove('hidden');
  };

  function renderTable(employees) {
    const colSpan = isAdmin ? 7 : 6;
    if (!employees || employees.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="${colSpan}">
            <div class="empty-state">
              <div class="empty-state-title">No employees found</div>
              <div class="empty-state-desc">Try clearing filters or adding a new employee.</div>
            </div>
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = employees.map(emp => {
      const stageBadge = emp.stage ? StageRegistry.getBadgeHtml(emp.stage) : '<span style="color:var(--text-muted);">—</span>';

      return `
        <tr>
          <td><span class="emp-code-badge">${emp.employeeCode}</span></td>
          <td>
            <div style="font-weight:var(--weight-medium); color:var(--text-primary);">${emp.fullName}</div>
          </td>
          <td>${emp.mobileNumber}</td>
          <td>${stageBadge}</td>
          <td>${emp.department || '—'}</td>
          ${isAdmin ? `<td>${Utils.renderAdminPasswordCellHtml(emp)}</td>` : ''}
          <td style="text-align:right;">
            <div class="table-actions" style="justify-content: flex-end;">
              <button class="btn btn-ghost btn-sm" onclick="handleView(${emp.id})" title="View Employee Details">View</button>
              ${isAdmin ? `
                <button class="btn btn-ghost btn-sm" onclick="handleEdit(${emp.id})" title="Edit">Edit</button>
                <button class="btn btn-ghost btn-sm ${emp.isActive ? 'btn-danger' : ''}" onclick="handleToggleStatus(${emp.id}, ${emp.isActive})" title="${emp.isActive ? 'Deactivate' : 'Activate'}">
                  ${emp.isActive ? 'Deactivate' : 'Activate'}
                </button>
              ` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderEmployeePage() {
    const total = filteredEmployees.length;
    totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (currentPage >= totalPages) currentPage = Math.max(0, totalPages - 1);
    if (currentPage < 0) currentPage = 0;
    const start = currentPage * pageSize;
    const pageRows = filteredEmployees.slice(start, start + pageSize);
    renderTable(pageRows);
    renderMobileCards(pageRows, total);
    renderPagination(total);
  }

  function renderPagination(totalElements) {
    const wrapper = document.getElementById('paginationWrapper');
    if (wrapper && typeof Utils.renderPagination === 'function') {
      wrapper.style.padding = '0';
      wrapper.style.borderTop = 'none';
      Utils.renderPagination(wrapper, {
        currentPage: currentPage + 1,
        totalPages,
        totalItems: totalElements,
        pageSize,
        itemLabel: 'employees',
        pageSizeOptions: [10, 15, 25, 50, 100],
        toggleDisplay: true,
        onPageChange: (nextPage) => window.changePage(nextPage - 1),
        onPageSizeChange: (nextSize) => {
          pageSize = nextSize;
          currentPage = 0;
          renderEmployeePage();
        },
        scrollTarget: '#content',
      });
    }
  }

  window.changePage = (page) => {
    if (page < 0 || page >= totalPages) return;
    currentPage = page;
    renderEmployeePage();
  };

  // ── Modal Actions ─────────────────────────────────────────────────────────

  function openCreateModal() {
    isEditing = false;
    modalTitle.textContent = 'Add New Employee';
    saveBtnText.textContent = 'Save Employee';

    clearForm();
    if (advanceInput) advanceInput.value = '';
    if (joiningDateInput) joiningDateInput.value = new Date().toISOString().split('T')[0];

    modalBackdrop.classList.remove('hidden');
    fullNameInput.focus();
  }

  window.handleEdit = async (id) => {
    try {
      const emp = await Api.get(`${API.EMPLOYEES}/${id}`);
      isEditing = true;
      modalTitle.textContent = `Edit Employee — ${emp.employeeCode}`;
      saveBtnText.textContent = 'Update Employee';

      clearForm();

      employeeIdInput.value = emp.id;
      fullNameInput.value = emp.fullName || '';
      mobileInput.value = emp.mobileNumber || '';
      if (emailInput) emailInput.value = emp.email || '';
      if (deptSelect) deptSelect.value = emp.departmentId || '';
      if (stageSelect) stageSelect.value = emp.stage || '';
      if (advanceInput) advanceInput.value = emp.advance != null ? emp.advance : 0;
      if (joiningDateInput) joiningDateInput.value = emp.joiningDate || '';

      modalBackdrop.classList.remove('hidden');
      fullNameInput.focus();

    } catch (err) {
      Toast.error('Failed to load employee details');
    }
  };

  window.handleView = async (id) => {
    try {
      const emp = await Api.get(`${API.EMPLOYEES}/${id}`);
      const viewBackdrop = document.getElementById('viewEmployeeModalBackdrop');
      if (!viewBackdrop) return;

      const codeEl = document.getElementById('viewModalCode');
      if (codeEl) codeEl.textContent = emp.employeeCode || '';

      const nameEl = document.getElementById('viewFullName');
      if (nameEl) nameEl.textContent = emp.fullName || '—';

      const avatarEl = document.getElementById('viewAvatar');
      if (avatarEl) avatarEl.textContent = Utils.initials(emp.fullName || 'E');

      const roleEl = document.getElementById('viewRoleLabel');
      if (roleEl) roleEl.textContent = emp.roleLabel || emp.role || 'Staff Member';

      const mobileEl = document.getElementById('viewMobile');
      if (mobileEl) mobileEl.textContent = emp.mobileNumber || '—';

      const deptEl = document.getElementById('viewDept');
      if (deptEl) deptEl.textContent = emp.department || '—';

      const stageEl = document.getElementById('viewStage');
      if (stageEl) {
        stageEl.innerHTML = emp.stage ? StageRegistry.getBadgeHtml(emp.stage) : '<span style="color:var(--text-muted);">—</span>';
      }

      const emailEl = document.getElementById('viewEmail');
      if (emailEl) emailEl.textContent = emp.email || '—';

      const viewOldPwGroup = document.getElementById('viewOldPasswordGroup');
      const viewOldPwValue = document.getElementById('viewOldPasswordValue');
      if (viewOldPwGroup && viewOldPwValue) {
        if (isAdmin) {
          viewOldPwGroup.style.display = '';
          viewOldPwValue.innerHTML = Utils.renderAdminPasswordCellHtml(emp);
          Utils.bindAdminPasswordVaultHandlers(viewOldPwValue);
        } else {
          viewOldPwGroup.style.display = 'none';
          viewOldPwValue.innerHTML = '';
        }
      }

      const advanceEl = document.getElementById('viewAdvance');
      if (advanceEl) advanceEl.textContent = `₹${Number(emp.advance || 0).toLocaleString('en-IN')}`;

      const joinEl = document.getElementById('viewJoiningDate');
      if (joinEl) joinEl.textContent = emp.joiningDate ? Utils.formatDate(emp.joiningDate) : 'Not specified';

      const statusEl = document.getElementById('viewStatusBadge');
      if (statusEl) {
        statusEl.innerHTML = `
          <span class="badge ${emp.isActive ? 'badge-completed' : 'badge-neutral'}">
            ${emp.isActive ? 'Active' : 'Inactive'}
          </span>
        `;
      }

      const editBtn = document.getElementById('viewModalEditBtn');
      if (editBtn) {
        if (isAdmin) {
          editBtn.style.display = 'inline-flex';
          editBtn.onclick = () => {
            closeViewModal();
            handleEdit(emp.id);
          };
        } else {
          editBtn.style.display = 'none';
        }
      }

      viewBackdrop.classList.remove('hidden');
    } catch (err) {
      Toast.error('Failed to load employee details');
    }
  };

  function closeViewModal() {
    const viewBackdrop = document.getElementById('viewEmployeeModalBackdrop');
    if (viewBackdrop) viewBackdrop.classList.add('hidden');
  }

  window.handleToggleStatus = (id, currentStatus) => {
    const action = currentStatus ? 'deactivate' : 'activate';
    Modal.confirm(
      `Are you sure you want to ${action} this employee?`,
      async () => {
        try {
          await Api.patch(`${API.EMPLOYEES}/${id}/status`);
          Toast.success(`Employee ${action}d successfully`);
          loadEmployees();
        } catch (err) {
          Toast.error(err.message || `Failed to ${action} employee`);
        }
      },
      {
        title: `${action.charAt(0).toUpperCase() + action.slice(1)} Employee`,
        confirmText: action.charAt(0).toUpperCase() + action.slice(1),
        danger: currentStatus
      }
    );
  };

  function closeModal() {
    modalBackdrop.classList.add('hidden');
    clearForm();
  }

  function clearForm() {
    employeeForm.reset();
    employeeIdInput.value = '';
    if (advanceInput) advanceInput.value = '';
    if (joiningDateInput) joiningDateInput.value = '';
    Validation.clearForm(employeeForm);
  }

  function validateForm() {
    Validation.clearForm(employeeForm);
    let valid = true;

    // Full Name
    const nameErr = Validation.required(fullNameInput.value, 'Full name');
    if (nameErr) { Validation.setFieldError(fullNameInput, nameErr); valid = false; }

    // Mobile
    const mobileErr = Validation.mobile(mobileInput.value);
    if (mobileErr) { Validation.setFieldError(mobileInput, mobileErr); valid = false; }

    return valid;
  }

  async function createEmployee() {
    const rawName = fullNameInput.value.trim();

    // Generate a secure random temp password (admin should share this with the employee)
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#!';
    const tempPassword = Array.from({ length: 10 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');

    const payload = {
      fullName: rawName,
      mobileNumber: mobileInput.value.trim(),
      email: emailInput?.value?.trim() || null,
      password: tempPassword,
      departmentId: deptSelect?.value ? Number(deptSelect.value) : null,
      stage: stageSelect?.value || null,
      advance: advanceInput?.value ? parseInt(advanceInput.value, 10) : 0,
      joiningDate: joiningDateInput?.value || null
    };

    const saveBtn = document.getElementById('saveEmployeeBtn');
    Utils.setLoading(saveBtn, true, 'Saving...');

    try {
      await Api.post(API.EMPLOYEES, payload);
      closeModal();
      await loadEmployees();
      // Show temp credentials to admin so they can share with the new employee
      Toast.success(`Employee created — Mobile: ${payload.mobileNumber} | Temp Password: ${tempPassword}`, 10000);
    } catch (err) {
      const msg = err.message || 'Failed to create employee';
      Toast.error(msg);
      if (msg.toLowerCase().includes('mobile')) {
        Validation.setFieldError(mobileInput, msg);
      }
    } finally {
      Utils.setLoading(saveBtn, false);
    }
  }


  async function updateEmployee() {
    const id = employeeIdInput.value;
    const payload = {
      fullName: fullNameInput.value.trim(),
      mobileNumber: mobileInput.value.trim(),
      email: emailInput?.value?.trim() || null,
      departmentId: deptSelect?.value ? Number(deptSelect.value) : null,
      stage: stageSelect?.value || null,
      advance: advanceInput?.value ? parseInt(advanceInput.value, 10) : 0,
      joiningDate: joiningDateInput?.value || null
    };

    const saveBtn = document.getElementById('saveEmployeeBtn');
    Utils.setLoading(saveBtn, true, 'Updating...');

    try {
      await Api.put(`${API.EMPLOYEES}/${id}`, payload);
      Toast.success('Employee updated successfully');
      closeModal();
      loadEmployees();
    } catch (err) {
      Toast.error(err.message || 'Failed to update employee');
    } finally {
      Utils.setLoading(saveBtn, false);
    }
  }

});
