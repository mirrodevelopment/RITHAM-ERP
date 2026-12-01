/**
 * Ritham ERP — Order Desk Controller (order-desk.js)
 * Desktop Order-Taking, Reception & Live Floor Intake Dashboard
 */

'use strict';

let odPageSize = 5;

let _allOrders = [];
let _filteredOrders = [];
let _activeFilter = 'ALL';
let _activeSearchQuery = '';
let _currentPage = 1;
let _isRefreshingOrderDesk = false;
let _odStatsLoaded = false;
let _odOrdersLoaded = false;

document.addEventListener('DOMContentLoaded', async () => {

  // ── Auth Guard ─────────────────────────────────────────────────────────
  if (!Router.protect([ROLES.ADMIN, ROLES.RECEPTION, ROLES.OPERATIONS_MANAGER])) return;

  // ── Init Components ───────────────────────────────────────────────────
  Sidebar.init({ activePage: 'dashboard1' });
  Header.init({ title: 'Order Desk', subtitle: 'Desktop Order-Taking Dashboard' });
  Sidebar.bindBottomNav(document.getElementById('odBottomNav'));

  // Close mobile card action menus when tapping elsewhere
  document.addEventListener('click', () => {
    document.querySelectorAll('.od-mcard-menu:not(.hidden)').forEach(m => m.classList.add('hidden'));
  });

  // ── Init Stage Registry ───────────────────────────────────────────────
  await StageRegistry.init();

  // ── Initial Data Load ──────────────────────────────────────────────────
  await Promise.allSettled([loadStats(), loadRecentOrders()]);

  // ── Wire Actions ───────────────────────────────────────────────────────
  document.getElementById('newOrderBtn')?.addEventListener('click',
    () => window.location.href = '../order/order.html?action=new');

  // ── Refresh Button ────────────────────────────────────────────────────
  document.getElementById('refreshBtn')?.addEventListener('click', async () => {
    const btn = document.getElementById('refreshBtn');
    if (btn) btn.classList.add('loading');
    Toast.info('Refreshing order desk...');
    await Promise.allSettled([loadStats(), loadRecentOrders()]);
    if (btn) btn.classList.remove('loading');
    Toast.success('Order desk updated');
  });

  // ── Export Excel Button ───────────────────────────────────────────────
  document.getElementById('exportOrderDeskExcelBtn')?.addEventListener('click', async () => {
    const listToExport = Array.isArray(_filteredOrders) && _filteredOrders.length > 0 ? _filteredOrders : _allOrders;
    if (!listToExport || !listToExport.length) {
      Toast.warning('No orders available to export.');
      return;
    }
    const columns = [
      { key: 'sno', header: 'S.No' },
      { key: 'orderNumber', header: 'Order Number', transform: (v, o) => v || `#${o.id}` },
      { key: 'customerName', header: 'Customer Name', transform: v => v || '—' },
      { key: 'customerMobile', header: 'Mobile Number', transform: v => v || '—' },
      { key: 'garmentType', header: 'Garment Type', transform: v => v || '—' },
      { key: 'orderDate', header: 'Order Date', transform: (v, o) => ExcelExport.formatDate(v || o.createdAt) },
      { key: 'deliveryDate', header: 'Delivery Date', transform: v => ExcelExport.formatDate(v) },
      { key: 'status', header: 'Status / Stage', transform: v => v || '—' },
      { key: 'assignedEmployeeName', header: 'Assigned Staff', transform: v => v || 'Unassigned' }
    ];
    if (!isOperationsManager()) {
      columns.splice(
        7, 0,
        { key: 'totalAmount', header: 'Total (Rs)', transform: v => Number(v || 0) },
        { key: 'paidAmount', header: 'Paid (Rs)', transform: v => Number(v || 0) },
        { key: 'balanceDue', header: 'Balance Due (Rs)', transform: (_, o) => Math.max(0, Number(o.totalAmount || 0) - Number(o.paidAmount || 0)) }
      );
    }
    await ExcelExport.exportData({
      data: listToExport,
      fileName: 'ritham-orderdesk-recent',
      sheetName: 'Recent Orders',
      columns,
    });
  });

  // ── Search & Filter Controls ──────────────────────────────────────────
  const searchInput = document.getElementById('orderSearch');
  const clearBtn    = document.getElementById('searchClearBtn');

  searchInput?.addEventListener('input', Utils.debounce((e) => {
    _activeSearchQuery = (e.target.value || '').trim().toLowerCase();
    if (clearBtn) clearBtn.style.display = _activeSearchQuery ? 'block' : 'none';
    _currentPage = 1;
    applyFilters();
  }, 250));

  clearBtn?.addEventListener('click', () => {
    if (searchInput) {
      searchInput.value = '';
      _activeSearchQuery = '';
      clearBtn.style.display = 'none';
      _currentPage = 1;
      applyFilters();
      searchInput.focus();
    }
  });

  // Filter Tabs
  const filterTabs = document.querySelectorAll('.od-tab-btn');
  filterTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      filterTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      _activeFilter = tab.dataset.filter || 'ALL';
      _currentPage = 1;
      applyFilters();
    });
  });

  // ── Auto-polling & Window Focus (silent, overlap-guarded) ───────────────
  const refreshAll = async (silent = false) => {
    if (_isRefreshingOrderDesk) return;
    _isRefreshingOrderDesk = true;
    try {
      await Promise.allSettled([loadStats(silent), loadRecentOrders(silent)]);
    } finally {
      _isRefreshingOrderDesk = false;
    }
  };
  const pollInterval = setInterval(() => {
    if (!document.hidden) refreshAll(true);
  }, 12000);
  window.addEventListener('focus', () => {
    if (!document.hidden) refreshAll(true);
  });
  window.addEventListener('beforeunload', () => clearInterval(pollInterval));

});

// ── Role Check ─────────────────────────────────────────────────────────────
function isOperationsManager() {
  const role = Auth.getRole();
  return role === ROLES.OPERATIONS_MANAGER || role === 'ROLE_OPERATIONS_MANAGER' || role === 'OPERATIONS_MANAGER';
}

// ── Load Stats ─────────────────────────────────────────────────────────────
async function loadStats(silent = false) {
  try {
    const stats = await Api.get(`${API.ORDERS}/stats`);
    _odStatsLoaded = true;
    renderStats({
      todayOrders:      Number(stats.todayOrders  ?? 0),
      inProduction:     Number(stats.inProgress   ?? 0),
      readyForDelivery: Number(stats.completed    ?? 0),
      todayRevenue:     stats.todayRevenue != null ? Number(stats.todayRevenue) : 0,
    });
  } catch (_) {
    if (!silent || !_odStatsLoaded) {
      renderStats({
        todayOrders:      0,
        inProduction:     0,
        readyForDelivery: 0,
        todayRevenue:     0,
      });
    }
  }
}

function renderStats(stats) {
  const statsRow = document.getElementById('statsRow');
  if (!statsRow) return;

  const isOps = isOperationsManager();

  statsRow.innerHTML = `
    <!-- 1. Today's Orders -->
    <a class="od-kpi-card od-kpi-card--orders" href="${ROUTES.ORDER}" title="View all orders">
      <div class="od-kpi-header">
        <span class="od-kpi-label">TODAY'S ORDERS</span>
        <div class="od-kpi-icon-box od-kpi-icon-orders">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
            <line x1="16" y1="2" x2="16" y2="6"></line>
            <line x1="8" y1="2" x2="8" y2="6"></line>
            <line x1="3" y1="10" x2="21" y2="10"></line>
          </svg>
        </div>
      </div>
      <div class="od-kpi-value">${stats.todayOrders}</div>
      <div class="od-kpi-delta">
        <span class="od-kpi-pill">Intake</span>
        <span>New orders today</span>
      </div>
    </a>

    <!-- 2. In Production -->
    <a class="od-kpi-card od-kpi-card--production" href="${ROUTES.PRODUCTION}" title="View production floor">
      <div class="od-kpi-header">
        <span class="od-kpi-label">IN PRODUCTION</span>
        <div class="od-kpi-icon-box od-kpi-icon-production">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="6" cy="6" r="3"></circle>
            <circle cx="6" cy="18" r="3"></circle>
            <line x1="20" y1="4" x2="8.12" y2="15.88"></line>
            <line x1="14.47" y1="14.48" x2="20" y2="20"></line>
            <line x1="8.12" y1="8.12" x2="12" y2="12"></line>
          </svg>
        </div>
      </div>
      <div class="od-kpi-value">${stats.inProduction}</div>
      <div class="od-kpi-delta">
        <span class="od-kpi-pill">Active</span>
        <span>Active production orders</span>
      </div>
    </a>

    <!-- 3. Ready for Delivery -->
    <a class="od-kpi-card od-kpi-card--ready" href="${ROUTES.DELIVERY}" title="View ready orders">
      <div class="od-kpi-header">
        <span class="od-kpi-label">READY FOR PICKUP</span>
        <div class="od-kpi-icon-box od-kpi-icon-ready">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
            <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
            <line x1="12" y1="22.08" x2="12" y2="12"></line>
          </svg>
        </div>
      </div>
      <div class="od-kpi-value">${stats.readyForDelivery}</div>
      <div class="od-kpi-delta">
        <span class="od-kpi-pill">Ready</span>
        <span>Awaiting customer pickup</span>
      </div>
    </a>

    <!-- 4. Today's Revenue / Completed -->
    ${isOps ? `
      <a class="od-kpi-card od-kpi-card--revenue" href="${ROUTES.PRODUCTION}" title="View production throughput">
        <div class="od-kpi-header">
          <span class="od-kpi-label">COMPLETED TODAY</span>
          <div class="od-kpi-icon-box od-kpi-icon-revenue">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
              <polyline points="22 4 12 14.01 9 11.01"></polyline>
            </svg>
          </div>
        </div>
        <div class="od-kpi-value">${stats.readyForDelivery}</div>
        <div class="od-kpi-delta">
          <span class="od-kpi-pill">Throughput</span>
          <span>Garments finished today</span>
        </div>
      </a>
    ` : `
      <a class="od-kpi-card od-kpi-card--revenue" href="${ROUTES.REPORT}" title="View financial reports">
        <div class="od-kpi-header">
          <span class="od-kpi-label">TODAY'S REVENUE</span>
          <div class="od-kpi-icon-box od-kpi-icon-revenue" aria-hidden="true">₹</div>
        </div>
        <div class="od-kpi-value">${stats.todayRevenue !== null ? Utils.formatCurrency(stats.todayRevenue) : '₹0'}</div>
        <div class="od-kpi-delta">
          <span class="od-kpi-pill">Collected</span>
          <span>Cash & digital payments</span>
        </div>
      </a>
    `}
  `;
}

// ── Load Recent Orders ─────────────────────────────────────────────────────
async function loadRecentOrders(silent = false) {
  const tbody = document.getElementById('ordersBody');
  if (!tbody) return;

  try {
    const data = await Api.get(`${API.ORDERS}?size=100&sort=createdAt,desc`);
    _allOrders = data?.content ?? data ?? [];
    _odOrdersLoaded = true;

    const badge = document.getElementById('ordersCountBadge');
    if (badge) badge.textContent = `${_allOrders.length} Orders`;

    const subtitle = document.getElementById('ordersSubtitle');
    if (subtitle) subtitle.textContent = `Showing ${_allOrders.length} recent orders from active branch`;

    applyFilters();
  } catch (_) {
    if (silent && _odOrdersLoaded) return;
    const mobileList = document.getElementById('ordersMobileList');
    const errorHtml = `
      <div class="od-empty-state">
        <div class="od-empty-icon">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
          </svg>
        </div>
        <div class="od-empty-title">Could not load orders</div>
        <div class="od-empty-sub">Please verify your server connection and retry.</div>
      </div>
    `;
    tbody.innerHTML = `<tr><td colspan="7">${errorHtml}</td></tr>`;
    if (mobileList) mobileList.innerHTML = `<div class="od-mcard-empty">${errorHtml}</div>`;
    const paginationBar = document.getElementById('odPaginationBar');
    if (paginationBar) paginationBar.style.display = 'none';
  }
}

// ── Filter & Search Logic ──────────────────────────────────────────────────
function applyFilters() {
  let list = [..._allOrders];

  // Tab Status Filtering
  if (_activeFilter === 'PENDING') {
    list = list.filter(o => {
      const s = (o.status || '').toUpperCase();
      return s === 'PENDING' || s === 'NEW' || s === 'CONFIRMED' || s === 'PATTERN_MAKING' || s === 'DESIGNING';
    });
  } else if (_activeFilter === 'IN_PROGRESS') {
    list = list.filter(o => {
      const s = (o.status || '').toUpperCase();
      return s !== 'PENDING' && s !== 'NEW' && s !== 'CONFIRMED' && s !== 'COMPLETED' && s !== 'DELIVERED' && s !== 'CANCELLED';
    });
  } else if (_activeFilter === 'COMPLETED') {
    list = list.filter(o => {
      const s = (o.status || '').toUpperCase();
      return s === 'COMPLETED' || s === 'DELIVERED';
    });
  }

  // Search Query
  if (_activeSearchQuery) {
    list = list.filter(o => {
      const num    = (o.orderNumber || '').toLowerCase();
      const cust   = (o.customerName || '').toLowerCase();
      const mob    = (o.customerMobile || '').toLowerCase();
      const garm   = `${o.garmentType || ''} ${Utils.formatGarmentListLabel(o, '')}`.toLowerCase();
      const stg    = (o.status || '').toLowerCase();
      return num.includes(_activeSearchQuery) ||
             cust.includes(_activeSearchQuery) ||
             mob.includes(_activeSearchQuery) ||
             garm.includes(_activeSearchQuery) ||
             stg.includes(_activeSearchQuery);
    });
  }

  _filteredOrders = list;
  renderOrdersTable(list);
}

// ── Render Orders Table & Mobile Cards (5 per page) ───────────────────────
function renderOrdersTable(orders) {
  const tbody = document.getElementById('ordersBody');
  const mobileList = document.getElementById('ordersMobileList');
  const paginationBar = document.getElementById('odPaginationBar');
  const footerInfo = document.getElementById('ordersFooterInfo');
  if (!tbody) return;

  const isOps = isOperationsManager();
  const amtCol = document.getElementById('colOrderDeskAmount');
  if (amtCol) amtCol.style.display = isOps ? 'none' : '';

  const colSpan = isOps ? 6 : 7;

  if (!orders || orders.length === 0) {
    const emptyHtml = `
      <div class="od-empty-state">
        <div class="od-empty-icon">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
        </div>
        <div class="od-empty-title">No orders found</div>
        <div class="od-empty-sub">No matching orders found. Try adjusting your search or tab filters.</div>
      </div>
    `;
    tbody.innerHTML = `<tr><td colspan="${colSpan}">${emptyHtml}</td></tr>`;
    if (mobileList) mobileList.innerHTML = `<div class="od-mcard-empty">${emptyHtml}</div>`;
    if (paginationBar) paginationBar.style.display = 'none';
    if (footerInfo) footerInfo.textContent = 'Showing 0 orders';
    return;
  }

  const totalCount = orders.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / odPageSize));
  if (_currentPage > totalPages) _currentPage = totalPages;
  if (_currentPage < 1) _currentPage = 1;

  const startIndex = (_currentPage - 1) * odPageSize;
  const endIndex = Math.min(startIndex + odPageSize, totalCount);
  const pageOrders = orders.slice(startIndex, endIndex);

  if (footerInfo) {
    footerInfo.textContent = `Showing ${startIndex + 1}–${endIndex} of ${totalCount} orders`;
  }

  tbody.innerHTML = pageOrders.map(order => {
    // Garment styling (single or multi-garment)
    const garmentTypes = Utils.parseGarmentTypes(order);
    let garmentHtml = '';
    if (garmentTypes.length > 0) {
      garmentHtml = `<div style="display:flex;flex-wrap:wrap;gap:4px;">${Utils.renderGarmentBadgesHtml(order, { fontSize: '11px', padding: '3px 8px' })}</div>`;
    } else {
      garmentHtml = `<span style="font-size:12px; color:var(--text-muted);">${order.itemCount ?? 1} item${(order.itemCount ?? 1) !== 1 ? 's' : ''}</span>`;
    }

    // Due Date Urgency
    const dueFormatted = Utils.formatDate(order.deliveryDate);
    const isToday = isDateToday(order.deliveryDate);

    // Balance
    const balance = Number(order.balanceAmount ?? 0);

    return `
      <tr onclick="onOrderRowClick(event, '${order.id}')">
        <td>
          <span class="od-order-no-pill">${Utils.escapeHtml(order.orderNumber || '#' + order.id)}</span>
        </td>
        <td>
          <div class="od-customer-cell">
            <span class="od-customer-name">${Utils.escapeHtml(order.customerName || 'Walk-in Customer')}</span>
            <div class="od-customer-sub">
              <span>${Utils.escapeHtml(order.customerMobile || '—')}</span>
              ${order.customerDue ? `<span class="od-due-badge">⚠️ ₹${Utils.escapeHtml(String(order.customerDue))} Due</span>` : ''}
            </div>
          </div>
        </td>
        <td>${garmentHtml}</td>
        <td>
          <div class="od-date-cell">
            <span class="od-date-main">${dueFormatted}</span>
            ${isToday ? `<span class="od-date-urgent">Due Today</span>` : ''}
          </div>
        </td>
        ${!isOps ? `
          <td>
            <div class="od-amount-cell">
              <span class="od-amount-main">${Utils.formatCurrency(order.totalAmount)}</span>
              ${balance > 0 ? `<span class="od-amount-balance">Bal: ${Utils.formatCurrency(balance)}</span>` : ''}
            </div>
          </td>
        ` : ''}
        <td>${_statusBadge(order.status)}</td>
        <td style="text-align: right;">
          <button class="btn od-view-btn" onclick="event.stopPropagation(); viewOrder('${order.id}')">
            View
          </button>
        </td>
      </tr>
    `;
  }).join('');

  if (mobileList) {
    mobileList.innerHTML = pageOrders.map(order => {
      const orderNum = Utils.escapeHtml(order.orderNumber || `#${order.id}`);
      const custName = Utils.escapeHtml(order.customerName || 'Walk-in Customer');
      const mobileRaw = String(order.customerMobile || '').trim();
      const custMobile = Utils.escapeHtml(mobileRaw || '—');
      const displayDate = Utils.formatDate(order.deliveryDate || order.orderDate || order.createdAt);
      const isToday = isDateToday(order.deliveryDate);
      const telHref = mobileRaw ? `tel:${encodeURIComponent(mobileRaw.replace(/\s+/g, ''))}` : '';

      return `
        <article class="od-mobile-order-card" onclick="onOrderRowClick(event, '${order.id}')">
          <div class="od-mcard-top">
            <span class="od-order-no-pill">${orderNum}</span>
            <div class="od-mcard-top-right">
              ${_mobileStatusBadge(order.status)}
              <div class="od-mcard-more-wrap">
                <button type="button" class="od-mcard-more-btn" aria-label="Order actions" onclick="toggleMobileCardMenu(event, '${order.id}')">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="5" r="1.2" fill="currentColor"></circle>
                    <circle cx="12" cy="12" r="1.2" fill="currentColor"></circle>
                    <circle cx="12" cy="19" r="1.2" fill="currentColor"></circle>
                  </svg>
                </button>
                <div class="od-mcard-menu hidden" id="odCardMenu-${order.id}">
                  <button type="button" class="od-mcard-menu-item" onclick="event.stopPropagation(); viewOrder('${order.id}')">View Order Details</button>
                  ${telHref ? `<a href="${telHref}" class="od-mcard-menu-item" onclick="event.stopPropagation()">Call Customer</a>` : ''}
                  <a href="${ROUTES.ORDER}" class="od-mcard-menu-item" onclick="event.stopPropagation()">Open Full Directory</a>
                </div>
              </div>
            </div>
          </div>

          <div class="od-mcard-body">
            <div class="od-mcard-line">
              <span class="od-mcard-line-icon">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                  <circle cx="12" cy="7" r="4"></circle>
                </svg>
              </span>
              <span class="od-mcard-cust-name">${custName}</span>
              ${order.customerDue ? `<span class="od-due-badge">⚠️ ₹${Utils.escapeHtml(String(order.customerDue))} Due</span>` : ''}
            </div>
            <div class="od-mcard-line">
              <span class="od-mcard-line-icon">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
                </svg>
              </span>
              <span class="od-mcard-phone">${custMobile}</span>
              ${isToday ? `<span class="od-date-urgent">Due Today</span>` : ''}
            </div>
          </div>

          <div class="od-mcard-footer">
            <div class="od-mcard-meta">
              <span class="od-mcard-date">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                  <line x1="16" y1="2" x2="16" y2="6"></line>
                  <line x1="8" y1="2" x2="8" y2="6"></line>
                  <line x1="3" y1="10" x2="21" y2="10"></line>
                </svg>
                <span>${displayDate}</span>
              </span>
              ${!isOps ? `
                <span class="od-mcard-sep"></span>
                <span class="od-mcard-amount">${Utils.formatCurrency(order.totalAmount)}</span>
              ` : ''}
            </div>
            <button type="button" class="od-mcard-view-btn" onclick="event.stopPropagation(); viewOrder('${order.id}')">
              <span>View</span>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </button>
          </div>
        </article>
      `;
    }).join('');
  }

  _renderPaginationBar(paginationBar, _currentPage, totalPages, totalCount);
}

function _renderPaginationBar(container, currentPage, totalPages, totalCount) {
  if (!container) return;
  if (typeof Utils.renderPagination === 'function') {
    Utils.renderPagination(container, {
      currentPage,
      totalPages,
      totalItems: totalCount,
      pageSize: odPageSize,
      itemLabel: 'orders',
      pageSizeOptions: [5, 10, 15, 25, 50],
      toggleDisplay: true,
      onPageChange: (nextPage) => goToOrderDeskPage(nextPage),
      onPageSizeChange: (nextSize) => {
        odPageSize = nextSize;
        _currentPage = 1;
        renderOrdersTable(_filteredOrders);
      },
      scrollTarget: '.od-orders-section',
    });
  }
}

function goToOrderDeskPage(page) {
  const totalPages = Math.max(1, Math.ceil((_filteredOrders?.length || 0) / odPageSize));
  const nextPage = Math.max(1, Math.min(Number(page) || 1, totalPages));
  if (nextPage === _currentPage) return;
  _currentPage = nextPage;
  renderOrdersTable(_filteredOrders);

  const section = document.querySelector('.od-orders-section');
  if (section) {
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else {
    document.getElementById('content')?.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function toggleMobileCardMenu(event, id) {
  event.stopPropagation();
  const target = document.getElementById(`odCardMenu-${id}`);
  document.querySelectorAll('.od-mcard-menu').forEach(menu => {
    if (menu !== target) menu.classList.add('hidden');
  });
  target?.classList.toggle('hidden');
}

function onOrderRowClick(event, id) {
  // Prevent redirect if clicking on link/button, card menu, or highlighting text to copy
  if (event.target.closest('button') || event.target.closest('a') || event.target.closest('.od-mcard-more-wrap')) return;
  if (typeof Utils !== 'undefined' && Utils.hasTextSelection()) return;
  viewOrder(id);
}

function isDateToday(dateString) {
  if (!dateString) return false;
  const target = new Date(dateString);
  const today = new Date();
  return target.toDateString() === today.toDateString();
}

function viewOrder(id) {
  window.location.href = `../order/order.html?id=${id}`;
}

function _statusBadge(status) {
  if (typeof StageRegistry !== 'undefined') {
    const stg = StageRegistry.getByKey(status);
    if (stg) return StageRegistry.getBadgeHtml(status);
  }
  const STAGE_CONFIG = {
    COMPLETED: { cls: 'badge-completed', label: 'Completed' },
    DELIVERED: { cls: 'badge-completed', label: 'Delivered' },
    CANCELLED: { cls: 'badge-neutral',   label: 'Cancelled' },
  };
  const cfg = STAGE_CONFIG[status] || {
    cls: 'badge-inprogress',
    label: (status || 'IN PRODUCTION').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, l => l.toUpperCase())
  };
  return `<span class="badge ${cfg.cls}">${cfg.label}</span>`;
}

function _mobileStatusBadge(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'DELIVERED') {
    return `<span class="od-mcard-status-pill" style="background:rgba(22,163,74,0.12);color:#15803d;"><span class="od-mcard-status-dot" style="background:#16a34a;"></span><span>Delivered</span></span>`;
  }
  if (s === 'COMPLETED' || s === 'READY_TO_DELIVERY') {
    return `<span class="od-mcard-status-pill" style="background:rgba(16,185,129,0.12);color:#047857;"><span class="od-mcard-status-dot" style="background:#10b981;"></span><span>${s === 'COMPLETED' ? 'Completed' : 'Ready'}</span></span>`;
  }
  if (s === 'CANCELLED') {
    return `<span class="od-mcard-status-pill" style="background:rgba(239,68,68,0.12);color:#dc2626;"><span class="od-mcard-status-dot" style="background:#ef4444;"></span><span>Cancelled</span></span>`;
  }
  if (s === 'PENDING' || s === 'NEW') {
    return `<span class="od-mcard-status-pill" style="background:rgba(217,119,6,0.12);color:#b45309;"><span class="od-mcard-status-dot" style="background:#f59e0b;"></span><span>Pending</span></span>`;
  }
  const stg = (typeof StageRegistry !== 'undefined') ? StageRegistry.getByKey(status) : null;
  const label = stg?.title || 'In Production';
  const color = stg?.color || '#2563eb';
  const bg = stg?.bgColor || 'rgba(37, 99, 235, 0.12)';
  return `<span class="od-mcard-status-pill" style="background:${bg};color:${color};"><span class="od-mcard-status-dot" style="background:${color};"></span><span>${Utils.escapeHtml(label)}</span></span>`;
}
