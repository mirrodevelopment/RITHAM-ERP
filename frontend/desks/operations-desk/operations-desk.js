/**
 * Ritham ERP — Operations Monitoring Desk Controller (operations-desk.js)
 * View-Only Monitoring Dashboard for Operations Managers (OM)
 */

'use strict';

document.addEventListener('DOMContentLoaded', async () => {

  if (!Router.protect([ROLES.ADMIN, ROLES.OPERATIONS_MANAGER])) return;

  Sidebar.init({ activePage: 'dashboard3' });
  Header.init({ title: 'Operations Monitoring Desk (D3)', subtitle: 'Executive View-Only Dashboard' });
  Sidebar.bindBottomNav(document.getElementById('opBottomNav'));

  document.addEventListener('click', () => {
    document.querySelectorAll('.op-mcard-menu:not(.hidden)').forEach(m => m.classList.add('hidden'));
  });

  await StageRegistry.init();

  let opMobilePageSize = 10;
  let orders = [];
  let stats = null;
  let mobilePage = 1;
  let _isRefreshingOps = false;
  let _opHasLoaded = false;

  function isOperationsManager() {
    const role = Auth.getRole();
    return role === ROLES.OPERATIONS_MANAGER || role === 'ROLE_OPERATIONS_MANAGER' || role === 'OPERATIONS_MANAGER';
  }

  async function loadOperationsData(silent = false) {
    if (_isRefreshingOps) return;
    _isRefreshingOps = true;
    try {
      const [orderData, statsData] = await Promise.allSettled([
        Api.get(`${API.ORDERS}?size=100&sort=createdAt,desc`),
        Api.get(`${API.ORDERS}/stats`)
      ]);

      const ordersOk = orderData.status === 'fulfilled';
      const statsOk = statsData.status === 'fulfilled';

      if (silent && _opHasLoaded && !ordersOk && !statsOk) {
        return;
      }

      if (ordersOk) {
        orders = orderData.value?.content ?? [];
      } else if (!silent || !_opHasLoaded) {
        orders = [];
      }

      if (statsOk) {
        stats = statsData.value;
      } else if (!silent || !_opHasLoaded) {
        stats = null;
      }

      if (ordersOk || statsOk) {
        _opHasLoaded = true;
      }
      renderMetrics();
      renderOrdersTable();
    } catch (_) {
      if (!silent || !_opHasLoaded) {
        orders = [];
        stats = null;
        renderMetrics();
        renderOrdersTable();
      }
    } finally {
      _isRefreshingOps = false;
    }
  }

  function renderMetrics() {
    const totalCount = stats?.total ?? orders.length;
    const inProdCount = stats?.inProgress ?? orders.filter(o => o.status !== 'COMPLETED' && o.status !== 'DELIVERY' && o.status !== 'DELIVERED' && o.status !== 'CANCELLED').length;
    const readyCount  = orders.filter(o => o.status === 'READY_TO_DELIVERY' || o.status === 'COMPLETED').length;
    const deliveredCount = stats?.completed ?? orders.filter(o => o.status === 'DELIVERY' || o.status === 'DELIVERED' || o.status === 'COMPLETED').length;

    document.getElementById('statTotalOrders').textContent = totalCount;
    document.getElementById('statInProduction').textContent = inProdCount;
    document.getElementById('statReadyDelivery').textContent = readyCount;
    const completedEl = document.getElementById('statCompletedOrders') || document.getElementById('statTotalValue');
    if (completedEl) {
      completedEl.textContent = deliveredCount;
    }
  }

  function renderOrdersTable() {
    const tbody = document.getElementById('opOrdersTableBody');
    const mobileList = document.getElementById('opMobileCardsList');
    const mobilePager = document.getElementById('opMobilePager');
    if (!tbody) return;

    const query = (document.getElementById('opSearchInput')?.value || '').toLowerCase();
    const filterMode = document.getElementById('opFilterSelect')?.value || 'ALL';

    const filtered = orders.filter(o => {
      const status = String(o.status || '').toUpperCase();
      const isUrgent = Boolean(o.deliveryDate && ((new Date(o.deliveryDate)).getTime() - Date.now() < 2 * 24 * 60 * 60 * 1000));

      if (filterMode === 'URGENT' && !isUrgent) return false;
      if (filterMode === 'NORMAL' && isUrgent) return false;
      if (filterMode === 'IN_PROD' && (status === 'COMPLETED' || status === 'DELIVERED' || status === 'DELIVERY' || status === 'CANCELLED')) return false;
      if (filterMode === 'READY' && status !== 'READY_TO_DELIVERY' && status !== 'COMPLETED') return false;
      if (filterMode === 'DELIVERED' && status !== 'DELIVERED' && status !== 'DELIVERY' && status !== 'COMPLETED') return false;

      if (!query) return true;
      return (o.orderNumber || '').toLowerCase().includes(query) ||
             (o.customerName || '').toLowerCase().includes(query) ||
             (o.customerMobile || '').includes(query) ||
             (StageRegistry.getStageTitle(o.status) || '').toLowerCase().includes(query);
    });

    if (!filtered.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="padding:40px;text-align:center;color:var(--text-muted);">
            No orders match the current filter.
          </td>
        </tr>
      `;
      if (mobileList) {
        mobileList.innerHTML = `
          <div class="op-mcard" style="display:block;text-align:center;padding:28px 16px;color:var(--text-muted);cursor:default;">
            No orders match the current filter.
          </div>
        `;
      }
      if (mobilePager) mobilePager.style.display = 'none';
      return;
    }

    tbody.innerHTML = filtered.map(o => {
      const dateStr  = o.deliveryDate ? Utils.formatDate(o.deliveryDate) : '—';
      const isUrgent = o.deliveryDate && ((new Date(o.deliveryDate)).getTime() - Date.now() < 2 * 24 * 60 * 60 * 1000);
      const priority = isUrgent ? 'URGENT' : 'NORMAL';

      return `
        <tr>
          <td style="font-family:monospace;font-size:12px;font-weight:600;">
            ${o.orderNumber || '#'+o.id}
            ${o.garmentType ? `<div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px;">${Utils.renderGarmentBadgesHtml(o, { fontSize: '10px', padding: '2px 6px' })}</div>` : ''}
          </td>
          <td>
            <div style="font-weight:600;font-size:13px;">${o.customerName || 'Customer'}</div>
            <div style="font-size:11px;color:var(--text-muted);font-family:monospace;">${o.customerMobile || ''}</div>
          </td>
          <td>
            ${StageRegistry.getBadgeHtml(o.status)}
          </td>
          <td style="font-size:12px;color:var(--text-muted);">${dateStr}</td>
          <td style="text-align:center;">
            <span class="badge ${priority === 'URGENT' ? 'badge-warning' : 'badge-neutral'}" style="font-size:10px;">${priority}</span>
          </td>
          <td style="text-align:right;">
            <span class="badge badge-neutral" style="opacity:0.75;font-size:10px;">👁️ Monitoring (View Only)</span>
          </td>
        </tr>
      `;
    }).join('');

    if (mobileList) {
      const totalCount = filtered.length;
      const totalPages = Math.max(1, Math.ceil(totalCount / opMobilePageSize));
      if (mobilePage > totalPages) mobilePage = totalPages;
      if (mobilePage < 1) mobilePage = 1;
      const startIdx = (mobilePage - 1) * opMobilePageSize;
      const endIdx = Math.min(startIdx + opMobilePageSize, totalCount);
      const pageItems = filtered.slice(startIdx, endIdx);

      mobileList.innerHTML = pageItems.map(o => {
        const orderNum = Utils.escapeHtml(o.orderNumber || `#${o.id}`);
        const custName = Utils.escapeHtml(o.customerName || 'Customer');
        const mobileRaw = String(o.customerMobile || '').trim();
        const custPhone = Utils.escapeHtml(mobileRaw || '—');
        const dateStr = o.deliveryDate ? Utils.formatDate(o.deliveryDate) : '—';
        const isUrgent = Boolean(o.deliveryDate && ((new Date(o.deliveryDate)).getTime() - Date.now() < 2 * 24 * 60 * 60 * 1000));
        const priority = isUrgent ? 'URGENT' : 'NORMAL';
        const garmentBadges = Utils.parseGarmentTypes(o).length > 0
          ? `<div style="display:flex;flex-wrap:wrap;gap:4px;">${Utils.renderGarmentBadgesHtml(o, { fontSize: '11px', padding: '3px 9px' })}</div>`
          : '';
        const telHref = mobileRaw ? `tel:${encodeURIComponent(mobileRaw.replace(/\s+/g, ''))}` : '';

        return `
          <article class="op-mcard" onclick="window.onOpMobileCardClick(event, '${o.id}')">
            <div class="op-mcard-left">
              <span class="op-mcard-id">${orderNum}</span>
              <div class="op-mcard-cust-wrap">
                <svg class="op-mcard-cust-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                  <circle cx="12" cy="7" r="4"></circle>
                </svg>
                <div class="op-mcard-cust-text">
                  <div class="op-mcard-cust-name">${custName}</div>
                  <div class="op-mcard-cust-phone">${custPhone}</div>
                </div>
              </div>
              <span class="op-mcard-priority ${isUrgent ? 'op-mcard-priority--urgent' : ''}">
                <span class="op-mcard-priority-dot" aria-hidden="true"></span>
                <span>${priority}</span>
              </span>
            </div>

            <div class="op-mcard-mid">
              ${garmentBadges}
              <div class="op-mcard-stage">${_opStageBadge(o.status)}</div>
              <span class="op-mcard-date">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                  <line x1="16" y1="2" x2="16" y2="6"></line>
                  <line x1="8" y1="2" x2="8" y2="6"></line>
                  <line x1="3" y1="10" x2="21" y2="10"></line>
                </svg>
                <span>${Utils.escapeHtml(dateStr)}</span>
              </span>
            </div>

            <div class="op-mcard-actions">
              <div class="op-mcard-more-wrap">
                <button type="button" class="op-mcard-more-btn" aria-label="Order monitoring options" onclick="window.toggleOpCardMenu(event, '${o.id}')">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="5" r="1.2" fill="currentColor"></circle>
                    <circle cx="12" cy="12" r="1.2" fill="currentColor"></circle>
                    <circle cx="12" cy="19" r="1.2" fill="currentColor"></circle>
                  </svg>
                </button>
                <div class="op-mcard-menu hidden" id="opCardMenu-${o.id}">
                  <a href="../order/order.html?id=${o.id}" class="op-mcard-menu-item" onclick="event.stopPropagation()">View Order (Read-Only)</a>
                  ${telHref ? `<a href="${telHref}" class="op-mcard-menu-item" onclick="event.stopPropagation()">Call Customer</a>` : ''}
                  <a href="../production-desk/production-desk.html" class="op-mcard-menu-item" onclick="event.stopPropagation()">View Floor Board</a>
                </div>
              </div>
              <button type="button" class="op-mcard-go-btn" aria-label="View order details" onclick="event.stopPropagation(); window.location.href='../order/order.html?id=${o.id}'">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
              </button>
            </div>
          </article>
        `;
      }).join('');

      if (mobilePager && typeof Utils.renderPagination === 'function') {
        Utils.renderPagination(mobilePager, {
          currentPage: mobilePage,
          totalPages,
          totalItems: totalCount,
          pageSize: opMobilePageSize,
          itemLabel: 'orders',
          pageSizeOptions: [10, 15, 25, 50],
          toggleDisplay: true,
          onPageChange: (nextPage) => window.goToOpMobilePage(nextPage),
          onPageSizeChange: (nextSize) => {
            opMobilePageSize = nextSize;
            mobilePage = 1;
            renderOrdersTable();
          },
          scrollTarget: '.op-monitoring-card',
        });
      }
    }
  }

  function _opStageBadge(status) {
    const s = String(status || '').toUpperCase();
    if (s === 'DELIVERED') {
      return `<span class="badge" style="background:var(--bg-surface-2);color:var(--text-secondary);border:1px solid var(--border-default);display:inline-flex;align-items:center;gap:6px;"><span style="width:6px;height:6px;border-radius:50%;background:#64748b;display:inline-block;"></span><span>Delivered</span></span>`;
    }
    return StageRegistry.getBadgeHtml(status);
  }

  window.toggleOpCardMenu = function(event, orderId) {
    event.stopPropagation();
    const target = document.getElementById(`opCardMenu-${orderId}`);
    document.querySelectorAll('.op-mcard-menu').forEach(m => {
      if (m !== target) m.classList.add('hidden');
    });
    target?.classList.toggle('hidden');
  };

  window.onOpMobileCardClick = function(event, orderId) {
    if (event.target.closest('button') || event.target.closest('a') || event.target.closest('.op-mcard-more-wrap')) return;
    if (typeof Utils !== 'undefined' && Utils.hasTextSelection()) return;
    window.location.href = `../order/order.html?id=${orderId}`;
  };

  window.goToOpMobilePage = function(page) {
    mobilePage = Math.max(1, Number(page) || 1);
    renderOrdersTable();
    document.querySelector('.op-monitoring-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ── Event Handlers ────────────────────────────────────────────────────────
  document.getElementById('refreshBtn')?.addEventListener('click', async () => {
    Toast.info('Refreshing Operations metrics...');
    await loadOperationsData();
    Toast.success('Metrics refreshed');
  });

  document.getElementById('opSearchInput')?.addEventListener('input', () => {
    mobilePage = 1;
    renderOrdersTable();
  });

  document.getElementById('opFilterSelect')?.addEventListener('change', () => {
    mobilePage = 1;
    renderOrdersTable();
  });

  document.getElementById('opMobileExcelBtn')?.addEventListener('click', () => {
    document.getElementById('exportOperationsExcelBtn')?.click();
  });

  document.getElementById('exportOperationsExcelBtn')?.addEventListener('click', async () => {
    if (!orders.length) {
      Toast.warning('No operational orders found to export.');
      return;
    }

    const columns = [
      { key: 'sno', header: 'S.No' },
      { key: 'orderNumber', header: 'Order Number', transform: (v, o) => v || `#${o.id}` },
      { key: 'customerName', header: 'Customer Name', transform: v => v || '—' },
      { key: 'customerMobile', header: 'Mobile Number', transform: v => v || '—' },
      { key: 'garmentType', header: 'Garment Type', transform: v => v || '—' },
      { key: 'status', header: 'Current Stage', transform: v => StageRegistry.getStageTitle(v) || v || '—' },
      { key: 'assignedEmployeeName', header: 'Assigned Staff', transform: v => v || 'Unassigned' },
      { key: 'deliveryDate', header: 'Target Delivery', transform: v => ExcelExport.formatDate(v) },
    ];
    if (!isOperationsManager()) {
      columns.push(
        { key: 'totalAmount', header: 'Total (Rs)', transform: v => Number(v || 0) },
        { key: 'paidAmount', header: 'Paid (Rs)', transform: v => Number(v || 0) },
        { key: 'balanceDue', header: 'Balance Due (Rs)', transform: (_, o) => Math.max(0, Number(o.totalAmount || 0) - Number(o.paidAmount || 0)) }
      );
    }

    await ExcelExport.exportData({
      data: orders,
      fileName: 'ritham-operations-monitoring',
      sheetName: 'Operations Orders',
      columns,
    });
  });

  // ── Auto-polling & Focus Auto-refresh (silent, non-destructive) ──────────
  setInterval(() => {
    if (!document.hidden) loadOperationsData(true);
  }, 10000);
  window.addEventListener('focus', () => {
    if (!document.hidden) loadOperationsData(true);
  });

  await loadOperationsData();
});
