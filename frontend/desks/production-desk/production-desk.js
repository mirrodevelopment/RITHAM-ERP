/**
 * Ritham ERP — Production Floor Desk (D2) Controller
 * Real-time Production Board & Stage Progression (Database Bound)
 */

'use strict';

document.addEventListener('DOMContentLoaded', async () => {

  // ── Auth Guard ─────────────────────────────────────────────────────────────
  if (!Router.protect([ROLES.ADMIN, ROLES.PRODUCTION_EMPLOYEE, ROLES.OPERATIONS_MANAGER])) return;

  // ── Init Components ───────────────────────────────────────────────────────
  Sidebar.init({ activePage: 'dashboard2' });
  Header.init({ title: 'Production Floor Desk (D2)', subtitle: 'Work Floor Stage Progression' });
  Sidebar.bindBottomNav(document.getElementById('d2BottomNav'));

  document.addEventListener('click', () => {
    document.querySelectorAll('.d2-mcard-menu:not(.hidden)').forEach(m => m.classList.add('hidden'));
  });

  let jobs = [];
  let pageJobs = [];
  let stageCounts = {};
  let totalActiveFloor = 0;
  let totalMatchingItems = 0;

  let STAGES = StageRegistry.getAll().map(s => ({ key: s.stageKey, title: s.title }));

  let currentStageFilter = 'ALL';
  let PAGE_SIZE = 10;
  let currentPage = 0;

  // Check URL params for initial stage
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.has('stage')) {
    currentStageFilter = urlParams.get('stage');
  }

  let allEmployees = [];
  let _employeesLoaded = false;
  let _isLoadingBoard = false;
  let _queuedReload = false;
  let _d2HasLoaded = false;

  // Incremental cache for ALL-stages active order pagination (avoids size=1000 upfront)
  let _allCache = [];
  let _allNextRawPage = 0;
  let _allRawTotalPages = 1;

  function resetAllStagesCache() {
    _allCache = [];
    _allNextRawPage = 0;
    _allRawTotalPages = 1;
  }

  function mapOrderToJob(o) {
    let stage = (o.status || 'DESIGNING').toUpperCase();
    if (stage === 'PENDING' || stage === 'NEW' || stage === 'CONFIRMED') {
      stage = 'DESIGNING';
    } else if (stage === 'IN_PROGRESS' || stage === 'IN_PRODUCTION') {
      stage = 'CUTTING';
    }

    const dateStr = o.deliveryDate ? Utils.formatDate(o.deliveryDate) : 'Today';
    const totalAmt = Number(o.totalAmount || 0);

    return {
      id: o.orderNumber || ('#' + o.id),
      dbId: o.id,
      customer: o.customerName || o.customerMobile || 'Customer',
      garment: Utils.parseGarmentTypes(o).length > 0 ? Utils.formatGarmentListLabel(o) : `Order #${o.orderNumber || o.id}`,
      garmentType: o.garmentType || null,
      garmentTypes: Utils.parseGarmentTypes(o),
      garmentItems: o.garmentItems || [],
      stage: stage,
      date: dateStr,
      status: o.status,
      totalAmount: totalAmt,
      assignedEmployeeId: o.assignedEmployeeId || null,
      assignedEmployeeName: o.assignedEmployeeName || null
    };
  }

  function showInitialLoadingState() {
    const boardEl = document.getElementById('productionBoard');
    if (boardEl && !boardEl.children.length) {
      boardEl.innerHTML = `
        <div class="d2-loading-card">
          <div class="d2-loading-spinner" aria-hidden="true"></div>
          <div>Loading active production floor orders…</div>
        </div>
      `;
    }
  }

  async function fetchStageCounts() {
    if (!STAGES.length) {
      throw new Error('Production stages not loaded');
    }
    const countReqs = [
      Api.get(`${API.ORDERS}?page=0&size=1&status=PENDING`)
        .then(r => ({ key: '__PENDING__', count: Number(r?.totalElements || 0), ok: true }))
        .catch(() => ({ key: '__PENDING__', count: 0, ok: false })),
      ...STAGES.filter(s => s.key !== 'DELIVERY').map(s =>
        Api.get(`${API.ORDERS}?page=0&size=1&status=${encodeURIComponent(s.key)}`)
          .then(r => ({ key: s.key, count: Number(r?.totalElements || 0), ok: true }))
          .catch(() => ({ key: s.key, count: 0, ok: false }))
      )
    ];

    const results = await Promise.all(countReqs);
    if (results.every(r => !r.ok)) {
      throw new Error('Could not fetch production stage counts');
    }

    const nextCounts = { ...stageCounts };
    let pendingCount = 0;
    results.forEach(({ key, count, ok }) => {
      if (key === '__PENDING__') {
        if (ok) pendingCount = count;
      } else if (ok) {
        nextCounts[key] = count;
      }
    });
    if (results.find(r => r.key === '__PENDING__')?.ok || results.find(r => r.key === 'DESIGNING')?.ok) {
      nextCounts.DESIGNING = (nextCounts.DESIGNING || 0) + pendingCount;
    }
    if (STAGES.some(s => s.key === 'DELIVERY')) {
      nextCounts.DELIVERY = 0;
    }

    stageCounts = nextCounts;
    totalActiveFloor = STAGES.reduce((sum, s) => sum + (s.key === 'DELIVERY' ? 0 : (stageCounts[s.key] || 0)), 0);
  }

  async function loadAllStagesSlice(neededStart, neededEnd) {
    const chunkSize = Math.min(Math.max(PAGE_SIZE * 2, 50), 200);
    while (_allCache.length < neededEnd && _allNextRawPage < _allRawTotalPages) {
      const data = await Api.get(`${API.ORDERS}?page=${_allNextRawPage}&size=${chunkSize}&sort=createdAt,desc`);
      const list = Array.isArray(data) ? data : (data?.content ?? []);
      _allRawTotalPages = Number(data?.totalPages ?? 1);
      _allNextRawPage += 1;

      const mappedActive = list
        .map(mapOrderToJob)
        .filter(j => j.status !== 'CANCELLED' && j.status !== 'DELIVERED');
      _allCache.push(...mappedActive);
      if (list.length === 0) break;
    }

    const slice = _allCache.slice(neededStart, neededEnd);
    const estTotal = _allNextRawPage >= _allRawTotalPages ? _allCache.length : Math.max(totalActiveFloor, _allCache.length);
    return { items: slice, total: estTotal };
  }

  async function loadViewPage(filterQuery = '', filterStage = currentStageFilter) {
    const q = (filterQuery || '').trim();
    const startIdx = currentPage * PAGE_SIZE;
    const endIdx = startIdx + PAGE_SIZE;

    if (filterStage === 'DELIVERY') {
      pageJobs = [];
      jobs = [];
      totalMatchingItems = 0;
      return;
    }

    if (filterStage === 'ALL') {
      if (q) {
        const data = await Api.get(`${API.ORDERS}?page=0&size=200&search=${encodeURIComponent(q)}&sort=createdAt,desc`);
        const list = (Array.isArray(data) ? data : (data?.content ?? []))
          .map(mapOrderToJob)
          .filter(j => j.status !== 'CANCELLED' && j.status !== 'DELIVERED');
        totalMatchingItems = list.length;
        pageJobs = list.slice(startIdx, endIdx);
        jobs = list;
        return;
      }

      const { items, total } = await loadAllStagesSlice(startIdx, endIdx);
      pageJobs = items;
      jobs = _allCache;
      totalMatchingItems = total;
      return;
    }

    if (filterStage === 'DESIGNING') {
      const fetchCap = Math.min(Math.max(endIdx + PAGE_SIZE, 100), 300);
      const qParam = q ? `&search=${encodeURIComponent(q)}` : '';
      const [designRes, pendRes] = await Promise.all([
        Api.get(`${API.ORDERS}?page=0&size=${fetchCap}&status=DESIGNING&sort=createdAt,desc${qParam}`).catch(() => ({ content: [], totalElements: 0 })),
        Api.get(`${API.ORDERS}?page=0&size=${fetchCap}&status=PENDING&sort=createdAt,desc${qParam}`).catch(() => ({ content: [], totalElements: 0 }))
      ]);
      const merged = [
        ...(designRes?.content ?? []),
        ...(pendRes?.content ?? [])
      ].sort((a, b) => new Date(b.createdAt || b.orderDate || 0) - new Date(a.createdAt || a.orderDate || 0))
       .map(mapOrderToJob);

      const exactTotal = q
        ? merged.length
        : ((Number(designRes?.totalElements || 0) + Number(pendRes?.totalElements || 0)) || merged.length);
      totalMatchingItems = Math.max(exactTotal, merged.length);
      pageJobs = merged.slice(startIdx, endIdx);
      jobs = merged;
      return;
    }

    const qParam = q ? `&search=${encodeURIComponent(q)}` : '';
    const data = await Api.get(`${API.ORDERS}?page=${currentPage}&size=${PAGE_SIZE}&status=${encodeURIComponent(filterStage)}&sort=createdAt,desc${qParam}`);
    const list = (Array.isArray(data) ? data : (data?.content ?? []))
      .map(mapOrderToJob)
      .filter(j => j.status !== 'CANCELLED' && j.status !== 'DELIVERED');
    pageJobs = list;
    jobs = list;
    totalMatchingItems = Number(data?.totalElements ?? list.length);
  }

  // ── Fetch Real Data from Database API ──────────────────────────────────────
  async function loadProductionJobs(silent = false) {
    if (_isLoadingBoard) {
      _queuedReload = true;
      return;
    }
    _isLoadingBoard = true;
    if (!silent) showInitialLoadingState();

    const prevSnapshot = {
      allCache: _allCache,
      allNextRawPage: _allNextRawPage,
      allRawTotalPages: _allRawTotalPages,
      stageCounts: { ...stageCounts },
      totalActiveFloor,
      jobs,
      pageJobs,
      totalMatchingItems,
    };

    try {
      const stagesList = await StageRegistry.init();
      if (Array.isArray(stagesList) && stagesList.length > 0) {
        STAGES = stagesList.map(s => ({ key: s.stageKey, title: s.title }));
      }

      const empPromise = !_employeesLoaded
        ? Api.get(`${API.EMPLOYEES}?size=100`).then(res => {
            allEmployees = Array.isArray(res) ? res : (res?.content ?? []);
            _employeesLoaded = true;
          }).catch(() => {})
        : Promise.resolve();

      resetAllStagesCache();
      const q = document.getElementById('jobSearch')?.value.toLowerCase() || '';

      await Promise.all([
        empPromise,
        fetchStageCounts()
      ]);

      await loadViewPage(q, currentStageFilter);

      _d2HasLoaded = true;
      renderBoard(q, currentStageFilter);
    } catch (err) {
      if (silent && _d2HasLoaded) {
        _allCache = prevSnapshot.allCache;
        _allNextRawPage = prevSnapshot.allNextRawPage;
        _allRawTotalPages = prevSnapshot.allRawTotalPages;
        stageCounts = prevSnapshot.stageCounts;
        totalActiveFloor = prevSnapshot.totalActiveFloor;
        jobs = prevSnapshot.jobs;
        pageJobs = prevSnapshot.pageJobs;
        totalMatchingItems = prevSnapshot.totalMatchingItems;
        return;
      }
      if (!silent) Toast.error('Failed to load production jobs');
      jobs = [];
      pageJobs = [];
      totalMatchingItems = 0;
      renderBoard('', currentStageFilter);
    } finally {
      _isLoadingBoard = false;
      if (_queuedReload) {
        _queuedReload = false;
        loadProductionJobs(true);
      }
    }
  }

  function getStageBadge(stageKey) {
    return StageRegistry.getBadgeHtml(stageKey);
  }

  function renderStageTabs(filterStage) {
    const tabsWrapper = document.getElementById('stageTabsWrapper');
    const selectEl = document.getElementById('stageFilter');
    if (!tabsWrapper) return;

    const allCount = totalActiveFloor;
    let tabsHtml = `
      <button class="stage-tab ${filterStage === 'ALL' ? 'active' : ''}" data-stage="ALL">
        <span>All Stages<span class="d2-kanban-desktop-tag"> (Kanban)</span></span>
        <span class="stage-tab-badge">${allCount}</span>
      </button>
    `;

    STAGES.forEach(stg => {
      const cnt = stageCounts[stg.key] || 0;
      tabsHtml += `
        <button class="stage-tab ${filterStage === stg.key ? 'active' : ''}" data-stage="${stg.key}">
          <span>${stg.title}</span>
          <span class="stage-tab-badge" id="badge-${stg.key}">${cnt}</span>
        </button>
      `;
    });

    tabsWrapper.innerHTML = tabsHtml;

    tabsWrapper.querySelectorAll('.stage-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        const stg = tab.getAttribute('data-stage');
        currentPage = 0;
        currentStageFilter = stg;
        Utils.setQueryParam('stage', stg);
        applyFilterAndPage();
      });
    });

    if (selectEl) {
      selectEl.innerHTML = `
        <option value="ALL" ${filterStage === 'ALL' ? 'selected' : ''}>All Production Stages (${allCount})</option>
        ${STAGES.map(s => {
          const cnt = stageCounts[s.key] || 0;
          return `<option value="${s.key}" ${s.key === filterStage ? 'selected' : ''}>${s.title} Stage (${cnt})</option>`;
        }).join('')}
      `;
    }
  }

  async function applyFilterAndPage() {
    const q = document.getElementById('jobSearch')?.value.toLowerCase() || '';
    try {
      await loadViewPage(q, currentStageFilter);
    } catch (err) {
      Toast.error('Could not load production orders');
      pageJobs = [];
      totalMatchingItems = 0;
    }
    renderBoard(q, currentStageFilter);
  }

  // ── Render Board & Stage Workstations (Table Format) ──────────────────────
  function renderBoard(filterQuery = '', filterStage = currentStageFilter) {
    currentStageFilter = filterStage;
    const boardEl = document.getElementById('productionBoard');
    if (!boardEl) return;

    // Update Stats dynamically from database orders across the 12 modern stages
    const preStitchingStages = ['DESIGNING', 'LINING', 'HAND_MACHINE_WORK', 'INITIAL_IRONING', 'CUTTING', 'STRETCHING'];
    const stitchingAssemblyStages = ['STITCHING', 'HEMMING', 'FINAL_IRONING'];
    const qcDispatchStages = ['QUALITY_CHECK', 'READY_TO_DELIVERY', 'DELIVERY'];

    const sumStages = keys => keys.reduce((acc, k) => acc + (stageCounts[k] || 0), 0);
    document.getElementById('statActiveJobs').textContent = totalActiveFloor;
    document.getElementById('statCutting').textContent = sumStages(preStitchingStages);
    document.getElementById('statSewing').textContent  = sumStages(stitchingAssemblyStages);
    document.getElementById('statQC').textContent      = sumStages(qcDispatchStages);

    // Render / Update dynamic tabs and select options
    renderStageTabs(filterStage);

    const stageTitle = filterStage === 'ALL'
      ? 'All Production Floor Orders'
      : ((STAGES.find(s => s.key === filterStage)?.title || filterStage) + ' Stage Table');

    const totalItems = totalMatchingItems;
    const totalPages = Math.ceil(totalItems / PAGE_SIZE) || 1;
    if (currentPage >= totalPages) currentPage = Math.max(0, totalPages - 1);
    if (currentPage < 0) currentPage = 0;

    const startIndex = currentPage * PAGE_SIZE;
    const endIndex   = totalItems > 0 ? Math.min(startIndex + pageJobs.length, totalItems) : 0;

    const tableRowsHtml = pageJobs.length === 0
      ? `
        <tr>
          <td colspan="6" style="padding:40px;text-align:center;color:var(--color-text-muted);">
            No active production orders found ${filterStage !== 'ALL' ? 'in this stage' : ''}.
          </td>
        </tr>
      `
      : pageJobs.map(j => {
          const nextStageObj = getNextStage(j.stage);

          const empBadgeHtml = j.assignedEmployeeName ? `
            <span style="font-size:12px;font-weight:600;color:var(--text-primary);display:inline-flex;align-items:center;gap:6px;">
              <span style="background:rgba(99,102,241,0.15);color:#818CF8;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:700;">STAFF</span>
              ${j.assignedEmployeeName}
            </span>
          ` : `<span style="font-size:11px;color:var(--text-muted);font-style:italic;">Unassigned</span>`;

          return `
            <tr>
              <td style="font-family:var(--font-mono);font-size:12px;font-weight:600;color:var(--text-primary);">
                ${j.id}
                ${j.garmentType ? `<div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px;">${Utils.renderGarmentBadgesHtml(j, { fontSize: '10px', padding: '2px 6px' })}</div>` : ''}
              </td>
              <td>
                <div style="font-weight:600;font-size:13px;color:var(--text-primary);">${j.customer}</div>
              </td>
              <td>
                ${getStageBadge(j.stage)}
              </td>
              <td>
                ${empBadgeHtml}
              </td>
              <td style="font-size:12px;color:var(--text-secondary);">${j.date}</td>
              <td style="text-align:right;">
                ${!Utils.canAdvanceProductionStage() ? `
                  <span class="badge badge-neutral" style="opacity:0.85;font-size:11px;padding:3px 8px;">View Only Mode</span>
                ` : nextStageObj ? `
                  <button class="btn btn-primary btn-sm advance-btn" data-id="${j.id}" data-dbid="${j.dbId}">
                    Advance to ${nextStageObj.title} ➔
                  </button>
                ` : `
                  <span class="badge badge-success">Ready for Delivery</span>
                `}
              </td>
            </tr>
          `;
        }).join('');

    // ── Generate numbered page buttons (desktop) ──
    let pagesHtml = '';
    const startPage = Math.max(0, currentPage - 2);
    const endPage   = Math.min(totalPages - 1, currentPage + 2);

    if (startPage > 0) {
      pagesHtml += `<button class="pagination-btn" onclick="window.goToProductionPage(0)" title="Page 1">1</button>`;
      if (startPage > 1) {
        pagesHtml += `<span class="pagination-ellipsis">…</span>`;
      }
    }

    for (let p = startPage; p <= endPage; p++) {
      pagesHtml += `<button class="pagination-btn ${p === currentPage ? 'active' : ''}" onclick="window.goToProductionPage(${p})" title="Page ${p + 1}">${p + 1}</button>`;
    }

    if (endPage < totalPages - 1) {
      if (endPage < totalPages - 2) {
        pagesHtml += `<span class="pagination-ellipsis">…</span>`;
      }
      pagesHtml += `<button class="pagination-btn" onclick="window.goToProductionPage(${totalPages - 1})" title="Page ${totalPages}">${totalPages}</button>`;
    }

    const paginationHtml = totalItems > 0 ? `
      <div class="card-footer" style="display:flex; align-items:center; justify-content:space-between; padding:14px 20px; border-top:1px solid var(--border-color); background:rgba(0,0,0,0.2); border-radius:0 0 12px 12px; flex-wrap:wrap; gap:12px;">
        <div style="display:flex; align-items:center; gap:16px; flex-wrap:wrap;">
          <div class="pagination-info" style="font-size:12px; color:var(--text-muted); margin:0;">
            Showing <strong style="color:var(--text-primary);">${startIndex + 1}–${endIndex}</strong> of <strong style="color:var(--text-primary);">${totalItems}</strong> orders (Page <strong style="color:var(--text-primary);">${currentPage + 1}</strong> of <strong style="color:var(--text-primary);">${totalPages}</strong>)
          </div>
          <div style="display:flex; align-items:center; gap:6px; font-size:12px; color:var(--text-secondary);">
            <span>Rows:</span>
            <select id="pageSizeSelect" class="form-select text-xs" style="width:auto; padding:3px 10px; height:28px; border-radius:6px; background:rgba(255,255,255,0.06); border:1px solid var(--border-color); color:var(--text-primary); cursor:pointer; font-weight:600;" onchange="window.handlePageSizeChange(this.value)">
              <option value="10" ${PAGE_SIZE === 10 ? 'selected' : ''}>10 / page</option>
              <option value="25" ${PAGE_SIZE === 25 ? 'selected' : ''}>25 / page</option>
              <option value="50" ${PAGE_SIZE === 50 ? 'selected' : ''}>50 / page</option>
              <option value="100" ${PAGE_SIZE === 100 ? 'selected' : ''}>100 / page</option>
            </select>
          </div>
        </div>
        ${totalPages > 1 ? `
          <div class="pagination" style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
            <button class="pagination-btn" onclick="window.goToProductionPage(${currentPage - 1})" ${currentPage === 0 ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : ''} title="Previous Page">
              &laquo;
            </button>
            ${pagesHtml}
            <button class="pagination-btn" onclick="window.goToProductionPage(${currentPage + 1})" ${currentPage >= totalPages - 1 ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : ''} title="Next Page">
              &raquo;
            </button>
          </div>
        ` : ''}
      </div>
    ` : '';

    boardEl.innerHTML = `
      <div class="d2-mobile-list-header">
        <h2 class="d2-mobile-list-title">${filterStage === 'ALL' ? 'Production Floor Orders' : Utils.escapeHtml((STAGES.find(s => s.key === filterStage)?.title || filterStage) + ' Orders')}</h2>
        ${totalItems > 0 ? `
          <div class="d2-mobile-pager">
            <span class="d2-mobile-range">${startIndex + 1}&ndash;${endIndex} of ${totalItems}</span>
            <button type="button" class="d2-pager-btn" onclick="window.goToProductionPage(${currentPage - 1})" ${currentPage === 0 ? 'disabled' : ''} aria-label="Previous page">&lsaquo;</button>
            <button type="button" class="d2-pager-btn" onclick="window.goToProductionPage(${currentPage + 1})" ${currentPage >= totalPages - 1 ? 'disabled' : ''} aria-label="Next page">&rsaquo;</button>
          </div>
        ` : ''}
      </div>

      <div class="d2-mobile-cards">
        ${pageJobs.length === 0 ? `
          <div class="d2-mobile-card" style="text-align:center;padding:28px 16px;color:var(--text-muted);cursor:default;">
            No active production orders found ${filterStage !== 'ALL' ? 'in this stage' : ''}.
          </div>
        ` : pageJobs.map(j => {
          const nextStageObj = getNextStage(j.stage);
          const canAdvance = Utils.canAdvanceProductionStage();
          const garmentBadgesHtml = Utils.parseGarmentTypes(j).length > 0
            ? Utils.renderGarmentBadgesHtml(j, { fontSize: '11px', padding: '3px 9px' })
            : '';
          const staffHtml = j.assignedEmployeeName
            ? `<span class="d2-mcard-staff"><span class="d2-mcard-staff-tag">STAFF</span><span class="d2-mcard-staff-name">${Utils.escapeHtml(j.assignedEmployeeName)}</span></span>`
            : `<span class="d2-mcard-staff-empty">Unassigned</span>`;

          return `
            <article class="d2-mobile-card" onclick="window.onD2MobileCardClick(event, '${j.dbId}')">
              <div class="d2-mcard-top">
                <span class="d2-mcard-id">${Utils.escapeHtml(j.id)}</span>
                <div class="d2-mcard-top-right">
                  ${garmentBadgesHtml}
                  <div class="d2-mcard-more-wrap">
                    <button type="button" class="d2-mcard-more-btn" aria-label="Order options" onclick="window.toggleD2CardMenu(event, '${j.dbId}')">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="5" r="1.2" fill="currentColor"></circle>
                        <circle cx="12" cy="12" r="1.2" fill="currentColor"></circle>
                        <circle cx="12" cy="19" r="1.2" fill="currentColor"></circle>
                      </svg>
                    </button>
                    <div class="d2-mcard-menu hidden" id="d2CardMenu-${j.dbId}">
                      ${canAdvance && nextStageObj ? `
                        <button type="button" class="d2-mcard-menu-item" onclick="window.onD2CardAdvanceClick(event, '${j.id}', '${j.dbId}')">Advance to ${Utils.escapeHtml(nextStageObj.title)} &rarr;</button>
                      ` : ''}
                      <a href="../order/order.html?id=${j.dbId}" class="d2-mcard-menu-item" onclick="event.stopPropagation()">View Full Order</a>
                      <a href="../production/production.html" class="d2-mcard-menu-item" onclick="event.stopPropagation()">Stage Workstations</a>
                    </div>
                  </div>
                </div>
              </div>

              <div class="d2-mcard-grid">
                <div class="d2-mcard-info">
                  <div class="d2-mcard-row">
                    <div class="d2-mcard-left">
                      <span class="d2-mcard-icon">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                          <circle cx="12" cy="7" r="4"></circle>
                        </svg>
                      </span>
                      <span class="d2-mcard-customer">${Utils.escapeHtml(j.customer)}</span>
                    </div>
                    ${staffHtml}
                  </div>
                  <div class="d2-mcard-row">
                    <div class="d2-mcard-left">
                      <span class="d2-mcard-icon">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M20.38 3.46L16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"></path>
                        </svg>
                      </span>
                      <span class="d2-mcard-current-label">Current:</span>
                      ${renderMobileStagePill(j.stage)}
                    </div>
                    <span class="d2-mcard-date">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                        <line x1="16" y1="2" x2="16" y2="6"></line>
                        <line x1="8" y1="2" x2="8" y2="6"></line>
                        <line x1="3" y1="10" x2="21" y2="10"></line>
                      </svg>
                      <span>${Utils.escapeHtml(j.date)}</span>
                    </span>
                  </div>
                </div>
                <button type="button" class="d2-mcard-go-btn" aria-label="${canAdvance && nextStageObj ? `Advance to ${nextStageObj.title}` : 'Open order'}" onclick="window.onD2CardAdvanceClick(event, '${j.id}', '${j.dbId}')">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="9 18 15 12 9 6"></polyline>
                  </svg>
                </button>
              </div>
            </article>
          `;
        }).join('')}
      </div>

      <div class="d2-mobile-bottom-pager" id="d2MobileBottomPager"></div>

      <div class="card d2-desktop-card" style="width:100%;grid-column:1/-1;">
        <div class="card-header flex items-center justify-between flex-wrap gap-2" style="padding:16px 20px;">
          <div>
            <div class="card-title mobile-wrap-row" style="font-size:16px;font-weight:700;">
              ${stageTitle} ${!Utils.canAdvanceProductionStage() ? '<span class="badge badge-warning" style="font-size:10px;">View Only Account</span>' : ''}
            </div>
            <div class="card-subtitle" style="font-size:12px;color:var(--text-muted);margin-top:2px;">
              ${totalItems > 0 ? `Showing ${startIndex + 1}–${endIndex} of ${totalItems} Active Production Orders (${totalPages} Pages • ${PAGE_SIZE} rows/page)` : '0 Active Production Orders Listed'}
            </div>
          </div>
        </div>
        <div class="table-wrapper">
          <table class="table" style="width:100%;">
            <thead>
              <tr>
                <th>Order #</th>
                <th>Customer</th>
                <th>Current Production Stage</th>
                <th>Assigned Staff Employee</th>
                <th>Delivery Date</th>
                <th style="text-align:right">Action</th>
              </tr>
            </thead>
            <tbody>
              ${tableRowsHtml}
            </tbody>
          </table>
        </div>
        ${paginationHtml}
      </div>
    `;

    const mobilePagerEl = document.getElementById('d2MobileBottomPager');
    if (mobilePagerEl && typeof Utils.renderPagination === 'function') {
      Utils.renderPagination(mobilePagerEl, {
        currentPage: currentPage + 1,
        totalPages,
        totalItems,
        pageSize: PAGE_SIZE,
        itemLabel: 'orders',
        pageSizeOptions: [10, 15, 25, 50, 100],
        onPageChange: (p) => window.goToProductionPage(p - 1),
        onPageSizeChange: (sz) => window.handlePageSizeChange(sz),
        scrollTarget: '#content',
      });
    }

    // Attach click listeners for stage advance
    boardEl.querySelectorAll('.advance-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const jobId = e.currentTarget.getAttribute('data-id');
        const dbId  = e.currentTarget.getAttribute('data-dbid');
        advanceJobStage(jobId, dbId);
      });
    });
  }

  function renderMobileStagePill(stageKey) {
    const stg = (typeof StageRegistry !== 'undefined') ? StageRegistry.getByKey(stageKey) : null;
    const label = stg?.title || StageRegistry.getStageTitle(stageKey) || 'In Production';
    const color = stg?.color || '#4f46e5';
    const bg = stg?.bgColor || 'rgba(99, 102, 241, 0.12)';
    return `<span class="d2-mcard-stage-pill" style="background:${bg};color:${color};"><span class="d2-mcard-stage-dot" style="background:${color};"></span><span>${Utils.escapeHtml(label)}</span></span>`;
  }

  window.toggleD2CardMenu = function(event, dbId) {
    event.stopPropagation();
    const menu = document.getElementById(`d2CardMenu-${dbId}`);
    document.querySelectorAll('.d2-mcard-menu').forEach(el => {
      if (el !== menu) el.classList.add('hidden');
    });
    menu?.classList.toggle('hidden');
  };

  window.onD2MobileCardClick = function(event, dbId) {
    if (event.target.closest('button') || event.target.closest('a') || event.target.closest('.d2-mcard-more-wrap')) return;
    if (typeof Utils !== 'undefined' && Utils.hasTextSelection()) return;
    window.location.href = `../order/order.html?id=${dbId}`;
  };

  window.onD2CardAdvanceClick = function(event, jobId, dbId) {
    event.stopPropagation();
    const job = jobs.find(j => j.id === jobId);
    const nextStageObj = job ? getNextStage(job.stage) : null;
    if (Utils.canAdvanceProductionStage() && nextStageObj) {
      advanceJobStage(jobId, dbId);
    } else {
      window.location.href = `../order/order.html?id=${dbId}`;
    }
  };

  function getNextStage(currentStageKey) {
    const idx = STAGES.findIndex(s => s.key === currentStageKey);
    if (idx >= 0 && idx < STAGES.length - 1) {
      return STAGES[idx + 1];
    }
    return null;
  }

  // ── Stage Advance & Employee Assignment Modal ──────────────────────────────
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

  async function advanceJobStage(jobId, dbId) {
    if (!Utils.canAdvanceProductionStage()) {
      Toast.warning('System Administrator account is View-Only. Changes restricted to floor staff.');
      return;
    }
    const job = jobs.find(j => j.id === jobId);
    if (!job) return;

    const nextStage = getNextStage(job.stage);
    if (!nextStage) return;

    const currentStageTitle = STAGES.find(s => s.key === job.stage)?.title || job.stage;

    // Filter physical staff employees strictly for target nextStage
    let stageStaff = allEmployees.filter(e => e.stage === nextStage.key && e.isActive !== false);

    // Fallback if allEmployees not preloaded
    if (allEmployees.length === 0) {
      try {
        const empData = await Api.get(`${API.EMPLOYEES}?size=100`);
        allEmployees = empData?.content ?? [];
        stageStaff = allEmployees.filter(e => e.stage === nextStage.key && e.isActive !== false);
      } catch (_) {}
    }

    // Populate modal select
    document.getElementById('advanceOrderId').value = dbId;
    document.getElementById('advanceTargetStage').value = nextStage.key;
    document.getElementById('advanceOrderInfo').textContent = `${job.id} — ${job.customer}`;
    document.getElementById('advanceStageTransition').textContent = `${currentStageTitle} ➔ ${nextStage.title}`;

    if (stageStaff.length > 0) {
      stageEmployeeSelect.innerHTML = `
        <option value="">-- Select ${nextStage.title} Staff Employee --</option>
        ${stageStaff.map(e => `
          <option value="${e.id}" data-name="${e.fullName}">${e.fullName} (${e.employeeCode})</option>
        `).join('')}
      `;
    } else {
      // Fallback if no specific stage staff found
      stageEmployeeSelect.innerHTML = `
        <option value="">-- Select Employee --</option>
        ${allEmployees.filter(e => e.isActive !== false && !['EMP-001','EMP-002','EMP-003','EMP-004'].includes(e.employeeCode)).map(e => `
          <option value="${e.id}" data-name="${e.fullName}">${e.fullName} (${e.employeeCode}) — ${e.stage || 'Staff'}</option>
        `).join('')}
      `;
    }

    if (advanceModalBackdrop) advanceModalBackdrop.classList.remove('hidden');
  }

  if (advanceStageForm) {
    advanceStageForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const dbId = document.getElementById('advanceOrderId').value;
      const targetStage = document.getElementById('advanceTargetStage').value;
      const selectedOpt = stageEmployeeSelect.options[stageEmployeeSelect.selectedIndex];

      if (!selectedOpt || !selectedOpt.value) {
        Toast.error('Please select an employee for this production stage');
        return;
      }

      const empId = Number(selectedOpt.value);
      const empName = selectedOpt.getAttribute('data-name');

      const nextStageObj = STAGES.find(s => s.key === targetStage);
      let newStatus = targetStage;
      if (targetStage === 'DELIVERY' || targetStage === 'COMPLETED') {
        newStatus = 'DELIVERED';
      }

      const confirmBtn = document.getElementById('confirmAdvanceBtn');
      Utils.setLoading(confirmBtn, true, 'Saving...');

      try {
        await Api.put(`${API.ORDERS}/${dbId}/status`, {
          status: newStatus,
          assignedEmployeeId: empId,
          assignedEmployeeName: empName
        });

        Toast.success(`Order advanced to ${nextStageObj?.title || targetStage} & assigned to ${empName}`);
        closeAdvanceModal();
        await loadProductionJobs();
      } catch (err) {
        Toast.error(err.message || 'Failed to advance stage');
      } finally {
        Utils.setLoading(confirmBtn, false);
      }
    });
  }

  // ── Event Handlers ────────────────────────────────────────────────────────
  document.getElementById('refreshBtn')?.addEventListener('click', async () => {
    Toast.info('Refreshing Production Board...');
    await loadProductionJobs();
    Toast.success('Production Board refreshed');
  });

  // ── Pagination & Page Size Navigation Handlers ────────────────────────────
  window.goToProductionPage = async function(pageIndex) {
    currentPage = Math.max(0, pageIndex);
    await applyFilterAndPage();
    const boardEl = document.getElementById('productionBoard');
    if (boardEl) {
      boardEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  window.handlePageSizeChange = async function(newSize) {
    PAGE_SIZE = parseInt(newSize, 10) || 10;
    currentPage = 0;
    await applyFilterAndPage();
  };

  const debouncedSearch = Utils.debounce(() => {
    currentPage = 0;
    applyFilterAndPage();
  }, 250);

  document.getElementById('jobSearch')?.addEventListener('input', () => {
    debouncedSearch();
  });

  document.getElementById('stageFilter')?.addEventListener('change', (e) => {
    const val = e.target.value;
    currentPage = 0;
    currentStageFilter = val;
    Utils.setQueryParam('stage', val);
    applyFilterAndPage();
  });

  document.getElementById('exportProductionDeskExcelBtn')?.addEventListener('click', async () => {
    const q = (document.getElementById('jobSearch')?.value || '').trim();
    const stage = document.getElementById('stageFilter')?.value || currentStageFilter;

    Toast.info('Preparing Production Floor Excel export...');
    let exportRaw = [];
    try {
      if (stage && stage !== 'ALL' && stage !== 'DESIGNING') {
        const res = await Api.get(`${API.ORDERS}?page=0&size=2000&status=${encodeURIComponent(stage)}${q ? `&search=${encodeURIComponent(q)}` : ''}&sort=createdAt,desc`);
        exportRaw = res?.content ?? [];
      } else {
        const res = await Api.get(`${API.ORDERS}?page=0&size=2500${q ? `&search=${encodeURIComponent(q)}` : ''}&sort=createdAt,desc`);
        exportRaw = res?.content ?? [];
      }
    } catch (_) {
      exportRaw = [];
    }

    let listToExport = exportRaw
      .map(mapOrderToJob)
      .filter(j => j.status !== 'CANCELLED' && j.status !== 'DELIVERED');
    if (stage && stage !== 'ALL') {
      listToExport = listToExport.filter(j => j.stage === stage);
    }

    if (!listToExport.length) {
      Toast.warning('No production jobs found to export.');
      return;
    }

    const columns = [
      { key: 'sno', header: 'S.No' },
      { key: 'id', header: 'Order Number' },
      { key: 'customer', header: 'Customer' },
      { key: 'garment', header: 'Garment' },
      { key: 'stage', header: 'Production Stage', transform: v => StageRegistry.getStageTitle(v) || v },
      { key: 'assignedEmployeeName', header: 'Assigned Staff', transform: v => v || 'Unassigned' },
      { key: 'date', header: 'Target Delivery' },
      { key: 'totalAmount', header: 'Order Amount (Rs)', transform: v => Number(v || 0) },
    ];

    await ExcelExport.exportData({
      data: listToExport,
      fileName: 'ritham-production-floor-jobs',
      sheetName: 'Floor Jobs',
      columns,
    });
  });

  // Initial load from real database API before starting background polling
  await loadProductionJobs(false);

  // ── Auto-polling & Focus Auto-refresh (guarded against overlap) ───────────
  setInterval(() => {
    if (!document.hidden) loadProductionJobs(true);
  }, 30000);
  window.addEventListener('focus', () => {
    if (!document.hidden) loadProductionJobs(true);
  });
});
