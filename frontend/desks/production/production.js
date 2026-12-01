/**
 * Ritham ERP — Production Department Workstations Controller (production.js)
 * Dedicated stage workstation pages and order stage progression
 */

'use strict';

document.addEventListener('DOMContentLoaded', async () => {

  if (!Router.protect([ROLES.ADMIN, ROLES.OPERATIONS_MANAGER, ROLES.PRODUCTION_EMPLOYEE])) return;

  Sidebar.init({ activePage: 'production' });
  Header.init({ title: 'Production Workflow', subtitle: 'Department Stage Workstations' });
  Sidebar.bindBottomNav?.(document.getElementById('wsBottomNav'));

  let DEPARTMENTS  = [];
  let currentStage = null;
  let allOrders    = [];
  let allEmployees = [];
  let wsStats      = null;
  let wsCurrentPage = 1;
  let wsPageSize    = 10;
  let _isLoadingWs  = false;
  let _queuedWsLoad = false;
  let _wsHasLoaded  = false;

  function closeAllWsMobileMenus(exceptMenu = null) {
    document.querySelectorAll('.pw-mcard-menu:not(.hidden)').forEach(menu => {
      if (menu !== exceptMenu) menu.classList.add('hidden');
    });
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.pw-mcard-more-wrap')) {
      closeAllWsMobileMenus();
    }
  });

  // ── Load Orders & Employees ─────────────────────────────────────────────
  async function loadOrders(silent = false) {
    if (_isLoadingWs) {
      _queuedWsLoad = true;
      return;
    }
    _isLoadingWs = true;
    let shouldRender = true;
    try {
      const [stagesRes, ordersRes, empRes, statsRes] = await Promise.allSettled([
        Api.get(`${API.PRODUCTION_STAGES}?activeOnly=false`),
        Api.get(`${API.ORDERS}?size=500&sort=createdAt,desc`),
        Api.get(`${API.EMPLOYEES}?size=100`),
        Api.get(`${API.ORDERS}/stats`),
      ]);

      const stagesOk = stagesRes.status === 'fulfilled';
      const ordersOk = ordersRes.status === 'fulfilled';
      const empOk = empRes.status === 'fulfilled';
      const statsOk = statsRes.status === 'fulfilled';

      if (silent && _wsHasLoaded && !stagesOk && !ordersOk && !statsOk) {
        shouldRender = false;
        return;
      }

      if (stagesOk) {
        const rawStages = Array.isArray(stagesRes.value) ? stagesRes.value : (stagesRes.value?.data || []);
        DEPARTMENTS = (rawStages || []).map(s => ({
          key: s.stageKey,
          icon: s.icon || (s.title ? s.title.charAt(0).toUpperCase() : 'P'),
          title: s.title,
          desc: s.description || 'Production stage workstation',
          color: s.color || '#818CF8',
          bgColor: s.bgColor || 'rgba(99, 102, 241, 0.15)'
        }));
      } else if (!silent || !_wsHasLoaded) {
        DEPARTMENTS = [];
      }

      if (ordersOk) {
        allOrders = ordersRes.value?.content ?? [];
      } else if (!silent || !_wsHasLoaded) {
        allOrders = [];
      }

      if (empOk) {
        allEmployees = empRes.value?.content ?? [];
      }

      if (statsOk) {
        wsStats = statsRes.value;
      } else if (!silent || !_wsHasLoaded) {
        wsStats = null;
      }

      if (DEPARTMENTS.length > 0) {
        if (currentStage !== 'ALL' && !DEPARTMENTS.some(d => d.key === currentStage)) {
          currentStage = DEPARTMENTS[0].key;
        }
      } else if (!silent || !_wsHasLoaded) {
        currentStage = null;
      }

      if (stagesOk || ordersOk || statsOk) {
        _wsHasLoaded = true;
      }
    } catch (_) {
      if (silent && _wsHasLoaded) {
        shouldRender = false;
      } else {
        DEPARTMENTS = [];
        allOrders = [];
        wsStats = null;
        currentStage = null;
      }
    } finally {
      try {
        if (shouldRender) {
          updateTotalActiveCount();
          renderDepartmentCards();
          renderWorkstationTable();
        }
      } finally {
        _isLoadingWs = false;
        if (_queuedWsLoad) {
          _queuedWsLoad = false;
          loadOrders(true);
        }
      }
    }
  }

  function updateTotalActiveCount() {
    const el = document.getElementById('wsTotalActiveCount');
    if (!el) return;
    if (wsStats && wsStats.inProgress != null) {
      el.textContent = wsStats.inProgress;
      return;
    }
    const activeCount = allOrders.filter(o => {
      const st = normalizeStage(o.status);
      return st !== 'READY_TO_DELIVERY' && st !== 'DELIVERY' && st !== 'COMPLETED' && st !== 'DELIVERED' && st !== 'CANCELLED';
    }).length;
    el.textContent = activeCount;
  }

  function normalizeStage(status) {
    if (!status) return (DEPARTMENTS[0]?.key || 'DESIGNING');
    const s = status.toUpperCase();
    if (s === 'PENDING' || s === 'PATTERN_MAKING') return 'DESIGNING';
    if (s === 'FABRIC_CUTTING') return 'CUTTING';
    if (s === 'EMBROIDERY_STITCHING') return 'HAND_MACHINE_WORK';
    if (s === 'MAIN_SEWING' || s === 'IN_PROGRESS') return 'STITCHING';
    if (s === 'BUTTON_FITTING') return 'HEMMING';
    if (s === 'IRONING_PRESS') return 'FINAL_IRONING';
    if (s === 'FINAL_PACKAGING' || s === 'COMPLETED') return 'READY_TO_DELIVERY';
    if (s === 'DELIVERED') return 'DELIVERY';
    return s;
  }

  const ALL_STAGE_META = {
    key: 'ALL',
    icon: 'A',
    title: 'All Stages',
    desc: 'View & manage orders across every production stage.',
    color: '#6366F1',
    bgColor: 'rgba(99, 102, 241, 0.14)',
  };

  function buildStageDeptCardHtml(dept, count, isActive) {
    return `
      <div class="stage-dept-card ${isActive ? 'active' : ''}" data-stage="${dept.key}">
        <div class="stage-dept-header">
          <span class="stage-dept-icon" style="color:${dept.color}; background:${dept.bgColor}; border-color:${dept.color}40;">${dept.icon}</span>
          <span class="stage-dept-count">${count} Orders</span>
        </div>
        <div class="stage-dept-text">
          <div class="stage-dept-title">${dept.title}</div>
          <div class="stage-dept-desc">${dept.desc}</div>
        </div>
        <span class="stage-dept-chevron" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="9 18 15 12 9 6"></polyline>
          </svg>
        </span>
      </div>
    `;
  }

  // ── Render Department Cards Grid ────────────────────────────────────────
  function renderDepartmentCards() {
    const gridEl = document.getElementById('stageCardsGrid');
    const quickSelect = document.getElementById('wsDeptQuickSelect');
    if (!gridEl) return;

    if (!DEPARTMENTS || DEPARTMENTS.length === 0) {
      gridEl.innerHTML = '';
      if (quickSelect) quickSelect.innerHTML = '<option value="ALL">All Stages (0)</option>';
      return;
    }

    const deptWithCounts = DEPARTMENTS.map(dept => ({
      dept,
      count: allOrders.filter(o => normalizeStage(o.status) === dept.key).length,
    }));

    if (quickSelect) {
      quickSelect.innerHTML = `
        <option value="ALL"${currentStage === 'ALL' ? ' selected' : ''}>All Stages (${DEPARTMENTS.length})</option>
        ${deptWithCounts.map(({ dept, count }) => `
          <option value="${Utils.escapeHtml(dept.key)}">
            ${Utils.escapeHtml(dept.title)} (${count})
          </option>
        `).join('')}
      `;
    }

    const allCardHtml = buildStageDeptCardHtml(ALL_STAGE_META, allOrders.length, currentStage === 'ALL');
    const stageCardsHtml = deptWithCounts.map(({ dept, count }) =>
      buildStageDeptCardHtml(dept, count, dept.key === currentStage)
    ).join('');

    gridEl.innerHTML = allCardHtml + stageCardsHtml;

    gridEl.querySelectorAll('.stage-dept-card').forEach(card => {
      card.addEventListener('click', () => {
        if (typeof Utils !== 'undefined' && Utils.hasTextSelection()) return;
        currentStage = card.getAttribute('data-stage');
        wsCurrentPage = 1;
        renderDepartmentCards();
        renderWorkstationTable();
      });
    });
  }

  function renderWorkstationMobileCard(o, dept, nextDept, canAdvance, isAllStage, orderDept) {
    const orderNum = Utils.escapeHtml(o.orderNumber || `#${o.id}`);
    const custName = Utils.escapeHtml(o.customerName || 'Customer');
    const mobileRaw = String(o.customerMobile || '').trim();
    const custMobile = Utils.escapeHtml(mobileRaw || '—');
    const telHref = mobileRaw ? `tel:${encodeURIComponent(mobileRaw.replace(/\s+/g, ''))}` : '';
    const dateStr = o.deliveryDate ? Utils.formatDate(o.deliveryDate) : '—';

    const garmentBadges = Utils.parseGarmentTypes(o).length > 0
      ? Utils.renderGarmentBadgesHtml(o, { fontSize: '11px', padding: '3px 9px' })
      : `<span style="font-size:11px;color:var(--text-muted);font-style:italic;">Standard</span>`;

    const staffHtml = o.assignedEmployeeName
      ? `<span class="pw-mcard-staff"><span class="pw-mcard-staff-tag">STAFF</span><span class="pw-mcard-staff-name">${Utils.escapeHtml(o.assignedEmployeeName)}</span></span>`
      : `<span class="pw-mcard-staff-empty">Unassigned</span>`;

    const actionHtml = !canAdvance
      ? `<span class="pw-mcard-action-pill"><span class="pw-mcard-action-dot" aria-hidden="true"></span><span>View Only</span></span>`
      : nextDept
        ? `<button type="button" class="btn btn-primary pw-mcard-advance-btn" data-ws-action="advance" data-id="${o.id}">Advance &rarr;</button>`
        : `<span class="badge badge-success">Ready</span>`;

    const stageTagHtml = isAllStage && orderDept
      ? `<span class="pw-mcard-stage-pill" style="color:${orderDept.color};background:${orderDept.bgColor};">${Utils.escapeHtml(orderDept.title)}</span>`
      : '';

    return `
      <article class="pw-mcard" data-id="${o.id}">
        <div class="pw-mcard-top">
          <div class="pw-mcard-top-left">
            <span class="pw-mcard-id-pill">${orderNum}</span>
            ${stageTagHtml}
          </div>
          <div class="pw-mcard-more-wrap">
            <button type="button" class="pw-mcard-more-btn" aria-label="Order options for ${orderNum}">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="12" cy="5" r="1.8"></circle>
                <circle cx="12" cy="12" r="1.8"></circle>
                <circle cx="12" cy="19" r="1.8"></circle>
              </svg>
            </button>
            <div class="pw-mcard-menu hidden" role="menu">
              <button type="button" class="pw-mcard-menu-item" role="menuitem" data-ws-action="specs" data-id="${o.id}">
                View Measurements
              </button>
              <a class="pw-mcard-menu-item" role="menuitem" href="../order/order.html?id=${o.id}">
                View Full Order
              </a>
              ${telHref ? `
                <a class="pw-mcard-menu-item" role="menuitem" href="${telHref}">
                  Call Customer
                </a>
              ` : ''}
              ${canAdvance && nextDept ? `
                <button type="button" class="pw-mcard-menu-item" role="menuitem" data-ws-action="advance" data-id="${o.id}">
                  Advance to ${Utils.escapeHtml(nextDept.title)} &rarr;
                </button>
              ` : ''}
            </div>
          </div>
        </div>

        <div class="pw-mcard-main">
          <div class="pw-mcard-cust">
            <div class="pw-mcard-name-row">
              <span class="pw-mcard-person-icon" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                  <circle cx="12" cy="7" r="4"></circle>
                </svg>
              </span>
              <span class="pw-mcard-cust-name">${custName}</span>
            </div>
            <div class="pw-mcard-mobile">${custMobile}</div>
          </div>
          <div class="pw-mcard-garment-row">
            ${garmentBadges}
            ${Utils.parseGarmentTypes(o).length > 0 ? `
              <button type="button" class="pw-mcard-spec-btn" data-ws-action="specs" data-id="${o.id}" title="View Customer Measurements">
                📐 Specs
              </button>
            ` : ''}
          </div>
        </div>

        <div class="pw-mcard-footer">
          ${staffHtml}
          <span class="pw-mcard-date">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            <span>${Utils.escapeHtml(dateStr)}</span>
          </span>
          ${actionHtml}
        </div>
      </article>
    `;
  }

  // ── Render Current Workstation Table & Mobile Cards ─────────────────────
  function renderWorkstationTable() {
    const titleEl    = document.getElementById('currentStageTitle');
    const subtitleEl = document.getElementById('currentStageSubtitle');
    const tbodyEl    = document.getElementById('stageOrdersBody');
    const mobileEl   = document.getElementById('stageOrdersMobileList');
    const pagerEl    = document.getElementById('wsPaginationBar');
    const searchVal  = (document.getElementById('stageOrderSearch')?.value || '').toLowerCase();
    const staffMode  = document.getElementById('wsStaffFilter')?.value || 'ALL';

    if (!DEPARTMENTS || DEPARTMENTS.length === 0) {
      if (titleEl) titleEl.innerHTML = `No Production Stages Configured`;
      if (subtitleEl) subtitleEl.textContent = `All production stages have been removed from the database`;
      if (tbodyEl) {
        tbodyEl.innerHTML = `
          <tr>
            <td colspan="6" style="padding:40px;text-align:center;color:var(--text-muted);">
              No production stages exist. Stages can be created in the Production Stages desk.
            </td>
          </tr>
        `;
      }
      if (mobileEl) {
        mobileEl.innerHTML = `<div class="pw-mcard-empty">No production stages exist.</div>`;
      }
      if (pagerEl) pagerEl.innerHTML = '';
      return;
    }

    const isAllStage = currentStage === 'ALL';
    const dept = isAllStage ? ALL_STAGE_META : (DEPARTMENTS.find(d => d.key === currentStage) || DEPARTMENTS[0]);
    const canAdvance = Utils.canAdvanceProductionStage();

    if (titleEl) {
      titleEl.innerHTML = `<span class="stage-dept-icon stage-title-badge" style="color:${dept.color}; background:${dept.bgColor}; border-color:${dept.color}40;">${dept.icon}</span> <span>${dept.title} Workstation</span> ${!canAdvance ? '<span class="pw-ws-viewonly-pill"><span class="pw-ws-viewonly-dot" aria-hidden="true"></span><span>View Only Mode</span></span>' : ''}`;
    }

    const stageOrders = allOrders.filter(o => isAllStage || normalizeStage(o.status) === currentStage).filter(o => {
      if (staffMode === 'ASSIGNED' && !o.assignedEmployeeName) return false;
      if (staffMode === 'UNASSIGNED' && o.assignedEmployeeName) return false;
      if (!searchVal) return true;
      return (o.orderNumber || '').toLowerCase().includes(searchVal) ||
             (o.customerName || '').toLowerCase().includes(searchVal) ||
             (o.customerMobile || '').includes(searchVal) ||
             (o.assignedEmployeeName || '').toLowerCase().includes(searchVal);
    });

    if (subtitleEl) {
      subtitleEl.textContent = `Active Workstation — ${stageOrders.length} Order${stageOrders.length !== 1 ? 's' : ''} ${isAllStage ? 'across all stages' : 'processing'}`;
    }

    if (!stageOrders.length) {
      tbodyEl.innerHTML = `
        <tr>
          <td colspan="6" style="padding:40px;text-align:center;color:var(--text-muted);">
            No active orders currently in ${dept.title}.
          </td>
        </tr>
      `;
      if (mobileEl) {
        mobileEl.innerHTML = `<div class="pw-mcard-empty">No active orders currently in ${Utils.escapeHtml(dept.title)}.</div>`;
      }
      if (pagerEl) pagerEl.innerHTML = '';
      return;
    }

    const totalItems = stageOrders.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / wsPageSize));
    if (wsCurrentPage > totalPages) wsCurrentPage = totalPages;
    if (wsCurrentPage < 1) wsCurrentPage = 1;
    const startIdx = (wsCurrentPage - 1) * wsPageSize;
    const pageOrders = stageOrders.slice(startIdx, startIdx + wsPageSize);

    tbodyEl.innerHTML = pageOrders.map(o => {
      const dateStr  = o.deliveryDate ? Utils.formatDate(o.deliveryDate) : '—';
      const orderStageKey = normalizeStage(o.status);
      const orderDept = DEPARTMENTS.find(d => d.key === orderStageKey);
      const nextDept = getNextDepartment(orderStageKey);

      const empBadgeHtml = o.assignedEmployeeName ? `
        <span style="font-size:12px;font-weight:600;color:var(--text-primary);display:inline-flex;align-items:center;gap:6px;">
          <span style="background:rgba(99,102,241,0.15);color:#818CF8;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:700;">STAFF</span>
          ${o.assignedEmployeeName}
        </span>
      ` : `<span style="font-size:11px;color:var(--text-muted);font-style:italic;">Unassigned</span>`;

      const garmentBadgeHtml = Utils.parseGarmentTypes(o).length > 0 ? `
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${Utils.renderGarmentBadgesHtml(o, { fontSize: '10px', padding: '3px 8px' })}
          <button class="btn btn-ghost btn-sm view-spec-btn" data-id="${o.id}" style="padding:2px 6px;font-size:10px;color:#818CF8;" title="View Customer Measurements">
            📐 Specs
          </button>
        </div>
      ` : `<span style="font-size:11px;color:var(--text-muted);font-style:italic;">Standard</span>`;

      const orderStagePillHtml = isAllStage && orderDept
        ? `<div style="margin-top:4px;"><span style="display:inline-flex;padding:2px 7px;border-radius:9999px;font-size:10px;font-weight:700;color:${orderDept.color};background:${orderDept.bgColor};">${Utils.escapeHtml(orderDept.title)}</span></div>`
        : '';

      return `
        <tr>
          <td style="font-family:monospace;font-size:12px;font-weight:600;">
            ${o.orderNumber || '#'+o.id}
            ${orderStagePillHtml}
          </td>
          <td>
            <div style="font-weight:600;font-size:13px;">${o.customerName || 'Customer'}</div>
            <div style="font-size:11px;color:var(--text-muted);font-family:monospace;">${o.customerMobile || ''}</div>
          </td>
          <td>${garmentBadgeHtml}</td>
          <td>${empBadgeHtml}</td>
          <td style="font-size:12px;color:var(--text-muted);">${dateStr}</td>
          <td style="text-align:right;">
            ${!canAdvance ? `
              <span class="badge badge-neutral" style="opacity:0.85;font-size:11px;padding:3px 8px;">View Only Mode</span>
            ` : nextDept ? `
              <button class="btn btn-primary btn-sm advance-dept-btn" data-id="${o.id}">
                Advance to ${nextDept.title} ➔
              </button>
            ` : `
              <span class="badge badge-success">Completed &amp; Ready</span>
            `}
          </td>
        </tr>
      `;
    }).join('');

    if (mobileEl) {
      mobileEl.innerHTML = pageOrders.map(o => {
        const orderStageKey = normalizeStage(o.status);
        const orderDept = DEPARTMENTS.find(d => d.key === orderStageKey);
        const nextDept = getNextDepartment(orderStageKey);
        return renderWorkstationMobileCard(o, dept, nextDept, canAdvance, isAllStage, orderDept);
      }).join('');
    }

    if (pagerEl && typeof Utils.renderPagination === 'function') {
      Utils.renderPagination(pagerEl, {
        currentPage: wsCurrentPage,
        totalPages,
        totalItems,
        pageSize: wsPageSize,
        itemLabel: 'orders',
        pageSizeOptions: [5, 10, 15, 25, 50],
        onPageChange: (nextPage) => {
          wsCurrentPage = nextPage;
          renderWorkstationTable();
        },
        onPageSizeChange: (nextSize) => {
          wsPageSize = nextSize;
          wsCurrentPage = 1;
          renderWorkstationTable();
        },
        scrollTarget: '#workstationContainer',
      });
    }

    tbodyEl.querySelectorAll('.view-spec-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const orderId = e.currentTarget.getAttribute('data-id');
        openWorkstationMeasurements(orderId);
      });
    });

    tbodyEl.querySelectorAll('.advance-dept-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const orderId = e.currentTarget.getAttribute('data-id');
        advanceOrderStage(orderId);
      });
    });
  }

  function getNextDepartment(currentKey) {
    const idx = DEPARTMENTS.findIndex(d => d.key === currentKey);
    if (idx >= 0 && idx < DEPARTMENTS.length - 1) {
      return DEPARTMENTS[idx + 1];
    }
    return null;
  }

  // Modal Controls
  const advanceModalBackdrop = document.getElementById('advanceStageModalBackdrop');
  const advanceModalCloseBtn = document.getElementById('advanceModalCloseBtn');
  const advanceModalCancelBtn = document.getElementById('advanceModalCancelBtn');
  const advanceStageForm = document.getElementById('advanceStageForm');
  const stageEmployeeSelect = document.getElementById('stageEmployeeSelect');

  if (advanceModalCloseBtn) advanceModalCloseBtn.addEventListener('click', closeAdvanceModal);
  if (advanceModalCancelBtn) advanceModalCancelBtn.addEventListener('click', closeAdvanceModal);

  function closeAdvanceModal() {
    if (advanceModalBackdrop) advanceModalBackdrop.classList.add('hidden');
    if (advanceStageForm) advanceStageForm.reset();
  }

  const advanceTargetStageSelect = document.getElementById('advanceTargetStageSelect');

  async function advanceOrderStage(orderId) {
    if (!Utils.canAdvanceProductionStage()) {
      Toast.warning('System Administrator account is View-Only. Advancing production stages is reserved for floor staff.');
      return;
    }
    const orderObj = allOrders.find(o => String(o.id) === String(orderId));
    const orderStageKey = orderObj ? normalizeStage(orderObj.status) : currentStage;
    const nextDept = getNextDepartment(orderStageKey) || DEPARTMENTS.find(d => d.key === orderStageKey) || DEPARTMENTS[0];
    if (!nextDept) {
      Toast.info('No production stages configured to advance order to.');
      return;
    }
    const currentDeptObj = DEPARTMENTS.find(d => d.key === orderStageKey);

    if (allEmployees.length === 0) {
      try {
        const empData = await Api.get(`${API.EMPLOYEES}?size=100`);
        allEmployees = empData?.content ?? [];
      } catch (_) {}
    }

    document.getElementById('advanceOrderId').value = orderId;
    document.getElementById('advanceTargetStage').value = nextDept.key;
    document.getElementById('advanceOrderInfo').textContent = `${orderObj?.orderNumber || ('#' + orderId)} — ${orderObj?.customerName || 'Customer'}`;
    document.getElementById('advanceStageTransition').textContent = `${currentDeptObj?.title || orderStageKey} ➔ ${nextDept.title}`;

    if (advanceTargetStageSelect) {
      advanceTargetStageSelect.innerHTML = DEPARTMENTS.map(d => `
        <option value="${d.key}" ${d.key === nextDept.key ? 'selected' : ''}>${d.title}</option>
      `).join('');
    }

    function populateStaffForTarget(targetKey) {
      const targetDept = DEPARTMENTS.find(d => d.key === targetKey);
      document.getElementById('advanceTargetStage').value = targetKey;
      document.getElementById('advanceStageTransition').textContent = `${currentDeptObj?.title || orderStageKey} ➔ ${targetDept?.title || targetKey}`;

      const stageStaff = allEmployees.filter(e => e.stage === targetKey && e.isActive !== false);
      if (stageStaff.length > 0) {
        stageEmployeeSelect.innerHTML = `
          <option value="">-- Select ${targetDept?.title || targetKey} Staff Employee --</option>
          ${stageStaff.map(e => `
            <option value="${e.id}" data-name="${e.fullName}">${e.fullName} (${e.employeeCode})</option>
          `).join('')}
        `;
      } else {
        stageEmployeeSelect.innerHTML = `
          <option value="">-- Select Employee --</option>
          ${allEmployees.filter(e => e.isActive !== false && !['EMP-001','EMP-002','EMP-003','EMP-004'].includes(e.employeeCode)).map(e => `
            <option value="${e.id}" data-name="${e.fullName}">${e.fullName} (${e.employeeCode}) — ${e.stage || 'Staff'}</option>
          `).join('')}
        `;
      }
    }

    populateStaffForTarget(nextDept.key);
    if (advanceTargetStageSelect) {
      advanceTargetStageSelect.onchange = () => populateStaffForTarget(advanceTargetStageSelect.value);
    }

    if (advanceModalBackdrop) advanceModalBackdrop.classList.remove('hidden');
  }

  if (advanceStageForm) {
    advanceStageForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const orderId = document.getElementById('advanceOrderId').value;
      const targetStage = advanceTargetStageSelect?.value || document.getElementById('advanceTargetStage').value;
      const selectedOpt = stageEmployeeSelect.options[stageEmployeeSelect.selectedIndex];

      if (!selectedOpt || !selectedOpt.value) {
        Toast.error('Please select an employee for this production stage');
        return;
      }

      const empId = Number(selectedOpt.value);
      const empName = selectedOpt.getAttribute('data-name');
      const nextDeptObj = DEPARTMENTS.find(d => d.key === targetStage);

      let newStatus = targetStage;
      if (targetStage === 'DELIVERY' || targetStage === 'COMPLETED') {
        newStatus = 'DELIVERED';
      }

      const confirmBtn = document.getElementById('confirmAdvanceBtn');
      Utils.setLoading(confirmBtn, true, 'Saving...');

      try {
        await Api.put(`${API.ORDERS}/${orderId}/status`, {
          status: newStatus,
          assignedEmployeeId: empId,
          assignedEmployeeName: empName
        });
        Toast.success(`Order advanced to ${nextDeptObj?.title || targetStage} & assigned to ${empName}`);
        closeAdvanceModal();
        await loadOrders();
      } catch (err) {
        Toast.error(err?.message || 'Failed to advance order stage');
      } finally {
        Utils.setLoading(confirmBtn, false);
      }
    });
  }

  // ── Workstation Measurements Modal ──────────────────────────────────────
  const wsMsrBackdrop = document.getElementById('workstationMeasurementModalBackdrop');
  const wsMsrBody     = document.getElementById('wsMsrModalBody');
  const wsCloseBtn    = document.getElementById('closeWsMsrModalBtn');
  const wsFooterBtn   = document.getElementById('closeWsMsrFooterBtn');

  function closeWsMeasurements() {
    wsMsrBackdrop?.classList.add('hidden');
  }

  wsCloseBtn?.addEventListener('click', closeWsMeasurements);
  wsFooterBtn?.addEventListener('click', closeWsMeasurements);
  wsMsrBackdrop?.addEventListener('click', e => {
    if (e.target === wsMsrBackdrop) closeWsMeasurements();
  });

  async function openWorkstationMeasurements(orderId) {
    if (!wsMsrBody) return;
    wsMsrBody.innerHTML = `
      <div style="padding:30px;text-align:center;color:var(--text-muted);">
        <div class="spinner" style="margin:0 auto 10px;width:24px;height:24px;border:2px solid rgba(255,255,255,0.1);border-top-color:#818CF8;border-radius:50%;animation:spin 0.7s linear infinite;"></div>
        Fetching garment measurements…
      </div>
    `;
    wsMsrBackdrop.classList.remove('hidden');

    try {
      const order = await Api.get(`${API.ORDERS}/${orderId}`);
      const sections = Utils.extractOrderGarmentMeasurementSections(order);

      document.getElementById('wsMsrModalTitle').textContent = `${order.customerName || 'Customer'} — Measurements`;
      document.getElementById('wsMsrModalSub').textContent   = `Order ${order.orderNumber || '#'+order.id} • Target Delivery: ${Utils.formatDate(order.deliveryDate)}`;

      const totalParamCount = sections.reduce((sum, s) => sum + s.entries.length, 0);

      if (totalParamCount === 0) {
        wsMsrBody.innerHTML = `
          <div style="padding:32px;text-align:center;color:var(--text-muted);background:rgba(255,255,255,0.02);border-radius:8px;">
            <div style="font-size:20px;margin-bottom:6px;">📏</div>
            <div>No specific tailoring measurements found for this order.</div>
          </div>
        `;
        return;
      }

      const sectionsHtml = sections.filter(s => s.entries.length > 0).map(({ meta, entries }) => `
        <div style="display:flex;flex-direction:column;gap:8px;padding-top:8px;border-top:1px dashed var(--border-default);">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span class="badge" style="background:${meta.bg};color:${meta.color};border:1px solid ${meta.border};font-size:11px;font-weight:700;padding:4px 10px;border-radius:5px;">
              ${meta.icon} ${Utils.escapeHtml(meta.label)} (${entries.length} Parameters)
            </span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(130px, 1fr));gap:10px;">
            ${entries.map(([k, v]) => `
              <div style="background:var(--bg-surface-2);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:8px 12px;display:flex;flex-direction:column;">
                <span style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">${Utils.escapeHtml(k)}</span>
                <span style="font-size:15px;font-weight:700;color:var(--status-completed);margin-top:2px;">${Utils.escapeHtml(v)}</span>
              </div>
            `).join('')}
          </div>
        </div>
      `).join('');

      wsMsrBody.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 14px;background:rgba(255,255,255,0.03);border-radius:8px;border:1px solid rgba(255,255,255,0.08);">
            <div style="font-size:12px;color:var(--text-secondary);">
              Mobile: <strong style="color:var(--text-primary);font-family:monospace;">${Utils.escapeHtml(order.customerMobile || '—')}</strong>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              ${Utils.renderGarmentBadgesHtml(order, { fontSize: '11px', padding: '4px 10px' })}
              ${Utils.renderLiningBadgeHtml ? Utils.renderLiningBadgeHtml(order.lining) : ''}
              ${Utils.renderWorkTypeBadgeHtml ? Utils.renderWorkTypeBadgeHtml(order.workType) : ''}
            </div>
          </div>

          <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;">
            Workshop Cutting &amp; Stitching Specs (${totalParamCount} Total Parameters)
          </div>

          ${sectionsHtml}
        </div>
      `;
    } catch (err) {
      wsMsrBody.innerHTML = `
        <div style="padding:24px;text-align:center;color:#EF4444;">
          Failed to load measurements: ${err.message || 'Unknown error'}
        </div>
      `;
    }
  }

  // ── Handlers ────────────────────────────────────────────────────────────
  document.getElementById('refreshBtn')?.addEventListener('click', async () => {
    Toast.info('Refreshing department stages…');
    await loadOrders();
    Toast.success('Stages refreshed');
  });

  document.getElementById('stageOrderSearch')?.addEventListener('input', () => {
    wsCurrentPage = 1;
    renderWorkstationTable();
  });

  document.getElementById('wsStaffFilter')?.addEventListener('change', () => {
    wsCurrentPage = 1;
    renderWorkstationTable();
  });

  document.getElementById('wsDeptQuickSelect')?.addEventListener('change', (e) => {
    const val = e.target.value;
    currentStage = (!val || val === 'ALL') ? 'ALL' : val;
    wsCurrentPage = 1;
    renderDepartmentCards();
    renderWorkstationTable();
    e.target.value = currentStage;
    document.getElementById('workstationContainer')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  document.getElementById('stageOrdersMobileList')?.addEventListener('click', (e) => {
    const moreBtn = e.target.closest('.pw-mcard-more-btn');
    if (moreBtn) {
      e.stopPropagation();
      const menu = moreBtn.nextElementSibling;
      closeAllWsMobileMenus(menu);
      menu?.classList.toggle('hidden');
      return;
    }

    const actionEl = e.target.closest('[data-ws-action]');
    if (actionEl) {
      e.stopPropagation();
      closeAllWsMobileMenus();
      const orderId = actionEl.getAttribute('data-id');
      const action = actionEl.getAttribute('data-ws-action');
      if (action === 'specs' && orderId) {
        openWorkstationMeasurements(orderId);
      } else if (action === 'advance' && orderId) {
        advanceOrderStage(orderId);
      }
      return;
    }

    if (e.target.closest('a, button, .pw-mcard-menu')) return;
    if (typeof Utils !== 'undefined' && Utils.hasTextSelection()) return;

    const card = e.target.closest('.pw-mcard');
    const id = card?.getAttribute('data-id');
    if (id) {
      closeAllWsMobileMenus();
      window.location.href = `../order/order.html?id=${id}`;
    }
  });

  document.getElementById('exportWorkstationExcelBtn')?.addEventListener('click', async () => {
    const isAllStage = currentStage === 'ALL';
    const dept = isAllStage ? ALL_STAGE_META : (DEPARTMENTS.find(d => d.key === currentStage) || DEPARTMENTS[0]);
    const stageOrders = isAllStage ? allOrders : allOrders.filter(o => normalizeStage(o.status) === currentStage);
    if (!stageOrders.length) {
      Toast.warning(`No active orders in ${dept.title} workstation to export.`);
      return;
    }

    const columns = [
      { key: 'sno', header: 'S.No' },
      { key: 'orderNumber', header: 'Order Number', transform: (v, o) => v || `#${o.id}` },
      { key: 'customerName', header: 'Customer Name', transform: v => v || '—' },
      { key: 'customerMobile', header: 'Mobile Number', transform: v => v || '—' },
      { key: 'garmentType', header: 'Garment Type', transform: v => v || '—' },
      { key: 'status', header: 'Current Stage', transform: (v, o) => DEPARTMENTS.find(d => d.key === normalizeStage(o.status))?.title || dept.title },
      { key: 'assignedEmployeeName', header: 'Assigned Staff', transform: v => v || 'Unassigned' },
      { key: 'orderDate', header: 'Order Date', transform: (v, o) => ExcelExport.formatDate(v || o.createdAt) },
      { key: 'deliveryDate', header: 'Target Delivery', transform: v => ExcelExport.formatDate(v) },
      { key: 'totalAmount', header: 'Total (Rs)', transform: v => Number(v || 0) },
      { key: 'paidAmount', header: 'Paid (Rs)', transform: v => Number(v || 0) },
    ];

    await ExcelExport.exportData({
      data: stageOrders,
      fileName: `ritham-workstation-${dept.key.toLowerCase()}`,
      sheetName: isAllStage ? 'All Stages' : `${dept.title} Stage`,
      columns,
    });
  });

  // URL stage query parameter
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.has('stage')) {
    currentStage = urlParams.get('stage');
  }

  await loadOrders();

  // ── Auto-polling & Focus Auto-refresh (guarded against overlap) ───────────
  setInterval(() => {
    if (!document.hidden) loadOrders(true);
  }, 30000);
  window.addEventListener('focus', () => {
    if (!document.hidden) loadOrders(true);
  });
});
