/**
 * Ritham ERP — Order Management Controller (order.js)
 *
 * Features:
 *  - Live stats from GET /api/orders/stats
 *  - Paginated order list from GET /api/orders
 *  - Filter tabs (All / Pending / In Progress / Completed / Cancelled)
 *  - Debounced search by order number or mobile
 *  - New Order modal with customer mobile lookup
 *  - Status badges and payment badges
 */

'use strict';

/* ── Constants & Pagination Config ────────────────────────────────────── */
let PAGE_SIZE = 15;
const SEARCH_DEBOUNCE_MS = 400;

/* ── State ────────────────────────────────────────────────────────────── */
let currentPage = 0;
let currentSearch = '';
let currentFilter = '';     // '' = All
let totalPages = 0;
let totalElements = 0;
let searchTimer = null;
let _isRefreshingOrders = false;
let _ordersHasLoaded = false;
let _orderStatsHasLoaded = false;

/* ── DOM refs ─────────────────────────────────────────────────────────── */
const tableBody = document.getElementById('orderTableBody');
const mobileCardsEl = document.getElementById('orderMobileCards');
const pagination = document.getElementById('pagination');
const searchInput = document.getElementById('orderSearch');
const countLabel = document.getElementById('orderCountLabel');
const tableSubtitle = document.getElementById('tableSubtitle');

/* ── Status helpers ───────────────────────────────────────────────────── */
const STATUS_MAP = {
  PENDING: { cls: 'badge-pending', label: 'Designing' },
  DESIGNING: { cls: 'badge-pending', label: 'Designing' },
  LINING: { cls: 'badge-inprogress', label: 'Lining' },
  HAND_MACHINE_WORK: { cls: 'badge-inprogress', label: 'Hand / Machine Work' },
  INITIAL_IRONING: { cls: 'badge-inprogress', label: 'Initial Ironing' },
  CUTTING: { cls: 'badge-inprogress', label: 'Cutting' },
  STRETCHING: { cls: 'badge-inprogress', label: 'Stretching' },
  STITCHING: { cls: 'badge-inprogress', label: 'Stitching' },
  HEMMING: { cls: 'badge-inprogress', label: 'Hemming' },
  FINAL_IRONING: { cls: 'badge-inprogress', label: 'Final Ironing' },
  QUALITY_CHECK: { cls: 'badge-inprogress', label: 'Quality Check (QC)' },
  READY_TO_DELIVERY: { cls: 'badge-completed', label: 'Ready to Delivery' },
  DELIVERY: { cls: 'badge-completed', label: 'Delivery' },
  DELIVERED: { cls: 'badge-completed', label: 'Delivered' },
  COMPLETED: { cls: 'badge-completed', label: 'Completed' },
  CANCELLED: { cls: 'badge-cancelled', label: 'Cancelled' },
  // Legacy mappings
  PATTERN_MAKING: { cls: 'badge-pending', label: 'Designing' },
  FABRIC_CUTTING: { cls: 'badge-inprogress', label: 'Cutting' },
  EMBROIDERY: { cls: 'badge-inprogress', label: 'Hand / Machine Work' },
  EMBROIDERY_STITCHING: { cls: 'badge-inprogress', label: 'Hand / Machine Work' },
  MAIN_SEWING: { cls: 'badge-inprogress', label: 'Stitching' },
  BUTTON_FITTING: { cls: 'badge-inprogress', label: 'Hemming' },
  IRONING_PRESS: { cls: 'badge-inprogress', label: 'Final Ironing' },
  FINAL_PACKAGING: { cls: 'badge-completed', label: 'Ready to Delivery' },
  IN_PROGRESS: { cls: 'badge-inprogress', label: 'In Progress' },
};

const NON_CANCELLABLE_STATUSES = new Set(['DELIVERED', 'DELIVERY', 'COMPLETED', 'CANCELLED']);

const PAYMENT_MAP = {
  PENDING: { cls: 'badge-pending', label: 'Unpaid' },
  ADVANCE: { cls: 'badge-inprogress', label: 'Partial' },
  PAID: { cls: 'badge-completed', label: 'Paid' },
  PARTIAL: { cls: 'badge-inprogress', label: 'Partial' },
  REFUNDED: { cls: 'badge-cancelled', label: 'Refunded' },
  PARTIALLY_REFUNDED: { cls: 'badge-cancelled', label: 'Partial Refund' }
};

function isOperationsManager() {
  const role = Auth.getRole();
  return role === ROLES.OPERATIONS_MANAGER || role === 'ROLE_OPERATIONS_MANAGER' || role === 'OPERATIONS_MANAGER';
}

function statusBadge(status) {
  if (typeof StageRegistry !== 'undefined') {
    const stg = StageRegistry.getByKey(status);
    if (stg) {
      return StageRegistry.getBadgeHtml(status);
    }
  }
  const s = STATUS_MAP[status] || {
    cls: 'badge-inprogress',
    label: (status || '—').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, l => l.toUpperCase())
  };
  return `<span class="order-badge ${s.cls}">${s.label}</span>`;
}

function paymentBadge(status) {
  const s = PAYMENT_MAP[status] || { cls: 'badge-pending', label: status || '—' };
  return `<span class="order-badge ${s.cls}">${s.label}</span>`;
}

/* ── Highlight helper ─────────────────────────────────────────────────── */
function highlight(text, query) {
  if (!query || !text) return text || '';
  const re = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return String(text).replace(re, '<mark style="background:rgba(99,102,241,0.3);color:inherit;border-radius:2px;padding:0 2px">$1</mark>');
}

/* ── Load Stats ───────────────────────────────────────────────────────── */
function applyOrderStats(stats = {}) {
  const fields = [
    ['statTotal', 'tabCountAll', stats.total ?? 0],
    ['statPending', 'tabCountPending', stats.pending ?? 0],
    ['statInProgress', 'tabCountInProgress', stats.inProgress ?? 0],
    ['statCompleted', 'tabCountCompleted', stats.completed ?? 0],
    ['statCancelled', 'tabCountCancelled', stats.cancelled ?? 0],
  ];
  fields.forEach(([statId, tabId, val]) => {
    const statEl = document.getElementById(statId);
    if (statEl) statEl.textContent = val;
    const tabEl = document.getElementById(tabId);
    if (tabEl) tabEl.textContent = val;
  });
}

async function loadStats(silent = false) {
  try {
    const stats = await Api.get(`${API.ORDERS}/stats`);
    applyOrderStats(stats || {});
    _orderStatsHasLoaded = true;
  } catch (_) {
    if (!silent || !_orderStatsHasLoaded) {
      applyOrderStats({});
    }
  }
}

/* ── Load Orders ──────────────────────────────────────────────────────── */
async function loadOrders(silent = false) {
  if (!silent || !_ordersHasLoaded) {
    renderLoading();
  }
  try {
    let url = `${API.ORDERS}?page=${currentPage}&size=${PAGE_SIZE}&sort=createdAt,desc`;
    if (currentFilter && currentFilter !== 'ALL') {
      url += `&status=${encodeURIComponent(currentFilter)}`;
    }
    if (currentSearch.trim()) {
      url += `&search=${encodeURIComponent(currentSearch.trim())}`;
    }

    const data = await Api.get(url);

    totalPages = data.totalPages ?? 0;
    totalElements = data.totalElements ?? 0;
    _ordersHasLoaded = true;

    updateLabels();
    renderTable(data.content ?? []);
    renderPagination();
  } catch (err) {
    if (!silent || !_ordersHasLoaded) {
      renderError('Could not load orders. Please refresh.');
    }
  }
}

/* ── Render Table ─────────────────────────────────────────────────────── */
function getOrdersEmptyStateHtml() {
  const title = currentSearch || currentFilter ? 'No orders found' : 'No orders yet';
  const desc = currentSearch
    ? `No results for "<strong>${Utils.escapeHtml(currentSearch)}</strong>". Try a different search.`
    : currentFilter
      ? `No orders with status "${Utils.escapeHtml(currentFilter.replace(/_/g, ' '))}".`
      : 'Create your first order using the "New Order" button above.';
  return `
    <div class="order-empty">
      <svg class="order-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
        <polyline points="14 2 14 8 20 8"/>
        <line x1="16" y1="13" x2="8" y2="13"/>
        <line x1="16" y1="17" x2="8" y2="17"/>
      </svg>
      <h3>${title}</h3>
      <p>${desc}</p>
    </div>
  `;
}

function buildOrderViewData(o, isOps, canMutate) {
  const orderNum = o.orderNumber || `#${o.id}`;
  const custName = o.customerName || '—';
  const custMobile = o.customerMobile || '—';
  const deliveryDate = o.deliveryDate
    ? new Date(o.deliveryDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '—';
  const total = o.totalAmount != null ? `₹${Number(o.totalAmount).toLocaleString('en-IN')}` : '₹0';
  const balanceNum = o.balanceAmount != null ? Number(o.balanceAmount) : 0;
  const statusUpper = (o.status || '').toUpperCase();
  const canCancel = !NON_CANCELLABLE_STATUSES.has(statusUpper);
  const telDigits = custMobile && custMobile !== '—' ? custMobile.replace(/[^\d+]/g, '') : '';

  return {
    id: o.id,
    order: o,
    orderNum,
    hOrderNum: highlight(Utils.escapeHtml(orderNum), currentSearch),
    custName,
    custMobile,
    hMobile: highlight(Utils.escapeHtml(custMobile), currentSearch),
    telDigits,
    deliveryDate,
    total,
    balanceNum,
    balanceHtml: balanceNum > 0
      ? `<div class="order-balance">Balance: ₹${balanceNum.toLocaleString('en-IN')}</div>`
      : '',
    isOps,
    canCancel,
    canMutate,
    stageHtml: statusBadge(o.status),
    payHtml: isOps ? '' : paymentBadge(o.paymentStatus),
  };
}

function renderMobileOrderCard(v) {
  const escapedNum = Utils.escapeHtml(v.orderNum);
  return `
    <div class="order-mobile-card" data-order-id="${v.id}">
      <div class="order-mcard-top">
        <span class="order-mcard-num-pill">${v.hOrderNum}</span>
        <div class="order-mcard-more-wrap">
          <button type="button" class="order-mcard-more-btn" aria-label="More actions for ${escapedNum}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="12" cy="5" r="1.8"></circle>
              <circle cx="12" cy="12" r="1.8"></circle>
              <circle cx="12" cy="19" r="1.8"></circle>
            </svg>
          </button>
          <div class="order-mcard-menu hidden" role="menu">
            <button type="button" class="order-mcard-menu-item" role="menuitem" data-action="view" data-order-id="${v.id}">
              View Order Details
            </button>
            ${v.telDigits ? `
              <a class="order-mcard-menu-item" role="menuitem" href="tel:${Utils.escapeHtml(v.telDigits)}">
                Call Customer
              </a>
            ` : ''}
            ${v.canCancel && v.canMutate ? `
              <button type="button" class="order-mcard-menu-item" role="menuitem" data-action="deliver" data-order-id="${v.id}" data-order-num="${escapedNum}">
                Mark as Delivered
              </button>
              <button type="button" class="order-mcard-menu-item order-mcard-menu-item--danger" role="menuitem" data-action="cancel" data-order-id="${v.id}" data-order-num="${escapedNum}">
                Cancel Order
              </button>
            ` : ''}
          </div>
        </div>
      </div>

      <div class="order-mcard-main">
        <div class="order-mcard-customer">
          <div class="order-mcard-name-row">
            <span class="order-mcard-person-icon" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
            </span>
            <span class="order-mcard-cust-name">${Utils.escapeHtml(v.custName)}</span>
          </div>
          <div class="order-mcard-mobile">${v.hMobile}</div>
        </div>
        <div class="order-mcard-badges">
          ${v.stageHtml}
          ${v.payHtml}
        </div>
      </div>

      <div class="order-mcard-footer">
        <div class="order-mcard-meta">
          <span class="order-mcard-date">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            <span>${v.deliveryDate}</span>
          </span>
          ${!v.isOps ? `
            <span class="order-mcard-sep" aria-hidden="true"></span>
            <div class="order-mcard-price">
              <span class="order-mcard-amount">${v.total}</span>
              ${v.balanceNum > 0 ? `<span class="order-mcard-balance">Balance: ₹${v.balanceNum.toLocaleString('en-IN')}</span>` : ''}
            </div>
          ` : ''}
        </div>
        <div class="order-mcard-actions">
          <button type="button" class="order-mcard-view-btn" data-action="view" data-order-id="${v.id}">
            View
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </button>
          ${v.canCancel && v.canMutate ? `
            <button type="button" class="order-mcard-cancel-btn" data-action="cancel" data-order-id="${v.id}" data-order-num="${escapedNum}">
              Cancel
            </button>
          ` : ''}
        </div>
      </div>
    </div>
  `;
}

function renderLoading() {
  const isOps = isOperationsManager();
  const colSpan = isOps ? 6 : 8;
  const loaderHtml = `
    <div style="display:inline-flex;align-items:center;gap:8px;color:var(--text-muted);font-size:13px;">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           style="animation:spin 0.8s linear infinite;">
        <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
      </svg>
      Loading orders…
    </div>
  `;
  tableBody.innerHTML = `
    <tr>
      <td colspan="${colSpan}" style="padding:40px;text-align:center;">
        ${loaderHtml}
      </td>
    </tr>
  `;
  if (mobileCardsEl) {
    mobileCardsEl.innerHTML = `<div class="order-mobile-state-card">${loaderHtml}</div>`;
  }
}

function renderTable(orders) {
  const isOps = isOperationsManager();
  const canMutate = !Utils.isReadOnlyUser();
  const colSpan = isOps ? 6 : 8;

  // Toggle table headers for financial columns
  const amtCol = document.getElementById('colOrderAmount');
  const payCol = document.getElementById('colOrderPayment');
  if (amtCol) amtCol.style.display = isOps ? 'none' : '';
  if (payCol) payCol.style.display = isOps ? 'none' : '';

  if (!orders.length) {
    const emptyHtml = getOrdersEmptyStateHtml();
    tableBody.innerHTML = `<tr><td colspan="${colSpan}">${emptyHtml}</td></tr>`;
    if (mobileCardsEl) {
      mobileCardsEl.innerHTML = `<div class="order-mobile-state-card">${emptyHtml}</div>`;
    }
    return;
  }

  const startIndex = currentPage * PAGE_SIZE;
  const views = orders.map(o => buildOrderViewData(o, isOps, canMutate));

  tableBody.innerHTML = views.map((v, i) => {
    const idx = startIndex + i + 1;
    const o = v.order;
    return `
      <tr class="order-table-row" id="order-row-${o.id}" onclick="window.toggleOrderRowSelect(this, event)">
        <td class="text-muted" style="font-size:12px;">${idx}</td>
        <td>
          <span class="order-num">${v.hOrderNum}</span>
          <div style="display:inline-flex;flex-wrap:wrap;gap:4px;vertical-align:middle;margin-left:4px;">
            ${Utils.renderGarmentBadgesHtml(o, { fontSize: '10px', padding: '2px 6px' })}
            ${Utils.getPartialDeliveryBadgeHtml(o)}
            ${o.lining ? `<span style="font-size:9px;color:var(--text-muted);">(${Utils.escapeHtml(Utils.formatLiningLabel(o.lining, true))})</span>` : ''}
            ${o.workType ? `<span style="font-size:9px;color:var(--text-muted);">(${Utils.escapeHtml(Utils.formatWorkTypeLabel(o.workType))})</span>` : ''}
          </div>
        </td>
        <td>
          <div class="order-customer-name">${Utils.escapeHtml(v.custName)}</div>
          <div class="order-customer-mobile">${v.hMobile}</div>
        </td>
        <td style="font-size:12px;color:var(--text-muted);">${v.deliveryDate}</td>
        ${!isOps ? `
          <td>
            <div class="order-amount">${v.total}</div>
            ${v.balanceHtml}
          </td>
        ` : ''}
        <td>${v.stageHtml}</td>
        ${!isOps ? `<td>${v.payHtml}</td>` : ''}
        <td style="text-align:right;">
          <div style="display:flex;gap:6px;justify-content:flex-end;">
            <button class="btn btn-ghost btn-sm" onclick="viewOrder(${o.id})">View</button>
            ${v.canCancel
        ? `<button class="btn btn-ghost btn-sm" style="color:#EF4444;" onclick="cancelOrder(${o.id}, '${v.orderNum.replace(/'/g, "\\'")}')">Cancel</button>`
        : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');

  if (mobileCardsEl) {
    mobileCardsEl.innerHTML = views.map(renderMobileOrderCard).join('');
  }
}

function renderError(msg) {
  const errHtml = `
    <div class="order-empty">
      <svg class="order-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
      <h3>Failed to load orders</h3>
      <p>${msg}</p>
    </div>
  `;
  tableBody.innerHTML = `<tr><td colspan="8">${errHtml}</td></tr>`;
  if (mobileCardsEl) {
    mobileCardsEl.innerHTML = `<div class="order-mobile-state-card">${errHtml}</div>`;
  }
}

/* ── Labels ───────────────────────────────────────────────────────────── */
function updateLabels() {
  if (currentSearch) {
    countLabel.textContent = `${totalElements} result${totalElements !== 1 ? 's' : ''} for "${currentSearch}"`;
    tableSubtitle.textContent = 'Search results';
  } else if (currentFilter) {
    countLabel.textContent = `${totalElements} ${currentFilter.replace(/_/g, ' ')} order${totalElements !== 1 ? 's' : ''}`;
    tableSubtitle.textContent = `Filtered by status`;
  } else {
    countLabel.textContent = `${totalElements} order${totalElements !== 1 ? 's' : ''} registered`;
    tableSubtitle.textContent = 'All registered orders';
  }
}

/* ── Pagination & Rows per Page ───────────────────────────────────────── */
function renderPagination() {
  if (totalElements === 0) { pagination.innerHTML = ''; return; }
  const from = currentPage * PAGE_SIZE + 1;
  const to = Math.min((currentPage + 1) * PAGE_SIZE, totalElements);

  let pagesHtml = '';
  const start = Math.max(0, currentPage - 2);
  const end = Math.min(totalPages - 1, currentPage + 2);

  if (start > 0) {
    pagesHtml += `<button class="order-page-btn" onclick="goToPage(0)">1</button>`;
    if (start > 1) pagesHtml += `<span class="order-pagination-ellipsis">…</span>`;
  }

  for (let p = start; p <= end; p++) {
    pagesHtml += `
      <button class="order-page-btn${p === currentPage ? ' active' : ''}"
              onclick="goToPage(${p})">${p + 1}</button>
    `;
  }

  if (end < totalPages - 1) {
    if (end < totalPages - 2) pagesHtml += `<span class="order-pagination-ellipsis">…</span>`;
    pagesHtml += `<button class="order-page-btn" onclick="goToPage(${totalPages - 1})">${totalPages}</button>`;
  }

  pagination.innerHTML = `
    <div class="order-pagination-left" style="display:flex; align-items:center; gap:16px; flex-wrap:wrap;">
      <span>Showing <strong>${from}–${to}</strong> of <strong>${totalElements}</strong> orders</span>
      <div style="display:flex; align-items:center; gap:6px; font-size:12px; color:var(--text-secondary);">
        <span>Rows:</span>
        <select id="orderPageSizeSelect" class="form-select text-xs" style="width:auto; padding:2px 8px; height:28px; border-radius:6px; background:rgba(255,255,255,0.06); border:1px solid var(--border-default); color:var(--text-primary); cursor:pointer; font-weight:600;" onchange="window.handleOrderPageSizeChange(this.value)">
          <option value="10" ${PAGE_SIZE === 10 ? 'selected' : ''}>10 / page</option>
          <option value="15" ${PAGE_SIZE === 15 ? 'selected' : ''}>15 / page</option>
          <option value="25" ${PAGE_SIZE === 25 ? 'selected' : ''}>25 / page</option>
          <option value="50" ${PAGE_SIZE === 50 ? 'selected' : ''}>50 / page</option>
          <option value="100" ${PAGE_SIZE === 100 ? 'selected' : ''}>100 / page</option>
        </select>
      </div>
    </div>
    ${totalPages > 1 ? `
      <div class="order-pagination-controls">
        <button class="order-page-btn" onclick="goToPage(${currentPage - 1})" ${currentPage === 0 ? 'disabled' : ''} title="Previous Page">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        ${pagesHtml}
        <button class="order-page-btn" onclick="goToPage(${currentPage + 1})" ${currentPage >= totalPages - 1 ? 'disabled' : ''} title="Next Page">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>
    ` : ''}
  `;
}

function goToPage(p) {
  if (p < 0 || p >= totalPages) return;
  currentPage = p;
  loadOrders();
  document.getElementById('content')?.scrollTo({ top: 0, behavior: 'smooth' });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

window.handleOrderPageSizeChange = function (newSize) {
  PAGE_SIZE = parseInt(newSize, 10) || 15;
  currentPage = 0;
  loadOrders();
};

window.toggleOrderRowSelect = function (rowEl, event) {
  if (event.target.closest('button') || event.target.closest('a')) return;
  if (typeof Utils !== 'undefined' && Utils.hasTextSelection()) return;
  rowEl.classList.toggle('selected');
};

/* ── Navigation ───────────────────────────────────────────────────────── */
// viewOrder is defined below as window.viewOrder to open the detail modal


/* ── Cancel Order ─────────────────────────────────────────────────────── */
async function cancelOrder(id, orderNum) {
  window.openCancelOrderModal(id, { reopenViewModal: false, orderNumFallback: orderNum });
}

/* ── Stat Cards Click ─────────────────────────────────────────────────── */
document.querySelectorAll('.order-stat-card').forEach(card => {
  card.addEventListener('click', () => {
    if (typeof Utils !== 'undefined' && Utils.hasTextSelection()) return;
    const filter = card.dataset.filter ?? '';
    currentFilter = filter;
    currentPage = 0;
    currentSearch = '';
    searchInput.value = '';
    document.querySelectorAll('.order-stat-card').forEach(c => c.classList.toggle('active', c === card));
    document.querySelectorAll('.filter-tab').forEach(b => {
      b.classList.toggle('active', (b.dataset.status || '') === filter);
    });
    loadOrders();
  });
});

/* ── Filter Tabs ──────────────────────────────────────────────────────── */
document.getElementById('filterTabs').addEventListener('click', (e) => {
  const btn = e.target.closest('.filter-tab');
  if (!btn) return;
  document.querySelectorAll('.filter-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  currentFilter = btn.dataset.status;
  currentPage = 0;
  currentSearch = '';
  searchInput.value = '';
  document.querySelectorAll('.order-stat-card').forEach(c => {
    c.classList.toggle('active', (c.dataset.filter || '') === currentFilter);
  });
  loadOrders();
});

/* ── Search ───────────────────────────────────────────────────────────── */
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    currentSearch = searchInput.value.trim();
    currentPage = 0;
    currentFilter = '';
    document.querySelectorAll('.filter-tab').forEach((b, i) => b.classList.toggle('active', i === 0));
    document.querySelectorAll('.order-stat-card').forEach((c, i) => c.classList.toggle('active', i === 0));
    loadOrders();
  }, SEARCH_DEBOUNCE_MS);
});

/* ── Refresh ──────────────────────────────────────────────────────────── */
document.getElementById('refreshBtn').addEventListener('click', async () => {
  Toast.info('Refreshing…');
  await Promise.all([loadStats(), loadOrders()]);
  Toast.success('Data refreshed');
});

/* ── Export to Excel ─────────────────────────────────────────────────── */
document.getElementById('exportOrdersExcelBtn')?.addEventListener('click', async () => {
  try {
    Toast.info('Preparing orders export…');
    let url = `${API.ORDERS}?page=0&size=2000&sort=createdAt,desc`;
    if (currentFilter && currentFilter !== 'ALL') {
      url += `&status=${encodeURIComponent(currentFilter)}`;
    }
    if (currentSearch.trim()) {
      url += `&search=${encodeURIComponent(currentSearch.trim())}`;
    }
    const res = await Api.get(url);
    const orders = res?.content ?? [];
    if (!orders.length) {
      Toast.warning('No orders found to export.');
      return;
    }

    const columns = [
      { key: 'sno', header: 'S.No' },
      { key: 'orderNumber', header: 'Order Number', transform: (v, o) => v || `#${o.id}` },
      { key: 'customerName', header: 'Customer Name', transform: v => v || '—' },
      { key: 'customerMobile', header: 'Mobile Number', transform: v => v || '—' },
      { key: 'garmentType', header: 'Garment Type', transform: (v, o) => Utils.formatGarmentListLabel(o, '—') },
      { key: 'lining', header: 'Lining', transform: v => Utils.formatLiningLabel(v, false) || 'Without Lining' },
      { key: 'workType', header: 'Work Type', transform: v => Utils.formatWorkTypeLabel(v) || '—' },
      { key: 'orderDate', header: 'Order Date', transform: (v, o) => ExcelExport.formatDate(v || o.createdAt) },
      { key: 'deliveryDate', header: 'Target Delivery', transform: v => ExcelExport.formatDate(v) },
      { key: 'totalAmount', header: 'Total Amount (Rs)', transform: v => Number(v || 0) },
      { key: 'paidAmount', header: 'Paid Amount (Rs)', transform: v => Number(v || 0) },
      { key: 'refundAmount', header: 'Refunded (Rs)', transform: v => Number(v || 0) },
      { key: 'balanceDue', header: 'Balance Due (Rs)', transform: (_, o) => String(o.status || '').toUpperCase() === 'CANCELLED' ? 0 : (o.balanceAmount != null ? Number(o.balanceAmount) : Math.max(0, Number(o.totalAmount || 0) - Number(o.discountAmount || 0) - Number(o.paidAmount || 0))) },
      { key: 'paymentStatus', header: 'Payment Status', transform: v => (PAYMENT_MAP[v]?.label || v || '—') },
      { key: 'status', header: 'Stage / Status', transform: v => (STATUS_MAP[v]?.label || v || '—') },
      { key: 'cancelReason', header: 'Cancel Reason', transform: v => v || '—' },
      { key: 'assignedEmployeeName', header: 'Assigned Staff', transform: v => v || 'Unassigned' },
      { key: 'branchName', header: 'Branch', transform: (v, o) => v || (o.branchId ? `Branch ${o.branchId}` : 'Main Branch') },
    ];

    await ExcelExport.exportData({
      data: orders,
      fileName: 'ritham-orders',
      sheetName: 'Orders Directory',
      columns,
    });
  } catch (err) {
    Toast.error('Failed to export orders: ' + (err.message || 'Error'));
  }
});

/* ── New Order Modal ──────────────────────────────────────────────────── */
const modalBackdrop = document.getElementById('orderModalBackdrop');
const fieldMobile = document.getElementById('fieldCustomerMobile');
const fieldDate = document.getElementById('fieldDeliveryDate');
const fieldTotal = document.getElementById('fieldTotalAmount');
const fieldAdvance = document.getElementById('fieldAdvanceAmount');
const orderCreateFeedback = document.getElementById('orderCreateFeedback');
const lookupResult = document.getElementById('customerLookupResult');
const saveBtn = document.getElementById('orderSaveBtn');
const newCustBanner = document.getElementById('newCustomerBanner');
const fieldNewName = document.getElementById('fieldNewCustomerName');
const garmentTypePicker = document.getElementById('garmentTypePicker');
const customGarmentInput = document.getElementById('customGarmentInput');
const addCustomGarmentBtn = document.getElementById('addCustomGarmentBtn');
const customGarmentTags = document.getElementById('customGarmentTags');
const selectedGarmentsHint = document.getElementById('selectedGarmentsHint');
const fieldLining = document.getElementById('fieldLining');
const fieldWorkType = document.getElementById('fieldWorkType');
const liningComboRoot = document.getElementById('liningComboDropdown');
const workTypeComboRoot = document.getElementById('workTypeComboDropdown');
const _comboInstances = [];

function closeAllOrderCombos(exceptRoot = null) {
  _comboInstances.forEach(inst => {
    if (inst.root !== exceptRoot) inst.close();
  });
}

function initOrderComboDropdown(rootEl, hiddenInputEl, defaultPlaceholder) {
  if (!rootEl || !hiddenInputEl) return null;
  const triggerBtn = rootEl.querySelector('.order-combo-trigger');
  const labelEl = rootEl.querySelector('.order-combo-label');
  const menuEl = rootEl.querySelector('.order-combo-menu');
  const optionBtns = Array.from(rootEl.querySelectorAll('.order-combo-option[data-value]'));
  const customInput = rootEl.querySelector('.order-combo-custom-input');
  const applyBtn = rootEl.querySelector('.order-combo-apply-btn');

  function syncVisualState(rawValue) {
    const val = rawValue != null ? String(rawValue).trim() : '';
    hiddenInputEl.value = val;

    const matched = optionBtns.find(btn => {
      const optVal = btn.getAttribute('data-value') || '';
      return optVal && optVal.toUpperCase() === val.toUpperCase();
    });

    optionBtns.forEach(btn => {
      const optVal = btn.getAttribute('data-value') || '';
      const active = val ? (matched === btn) : (optVal === '');
      btn.classList.toggle('is-active', active);
    });

    if (!val) {
      if (labelEl) labelEl.textContent = defaultPlaceholder;
      triggerBtn?.classList.add('is-placeholder');
      if (customInput) customInput.value = '';
    } else if (matched) {
      if (labelEl) labelEl.textContent = matched.textContent.trim();
      triggerBtn?.classList.remove('is-placeholder');
      if (customInput) customInput.value = '';
    } else {
      if (labelEl) labelEl.textContent = val;
      triggerBtn?.classList.remove('is-placeholder');
      if (customInput && customInput.value !== val) customInput.value = val;
    }
  }

  function open() {
    closeAllOrderCombos(rootEl);
    rootEl.classList.add('is-open');
    if (menuEl) {
      menuEl.style.display = 'flex';
      menuEl.scrollIntoView({ block: 'nearest' });
    }
    triggerBtn?.setAttribute('aria-expanded', 'true');
  }

  function close() {
    rootEl.classList.remove('is-open');
    if (menuEl) menuEl.style.display = 'none';
    triggerBtn?.setAttribute('aria-expanded', 'false');
  }

  triggerBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (rootEl.classList.contains('is-open')) {
      close();
    } else {
      open();
    }
  });

  optionBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const optVal = btn.getAttribute('data-value') || '';
      syncVisualState(optVal);
      close();
    });
  });

  customInput?.addEventListener('input', () => {
    syncVisualState(customInput.value);
  });

  customInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      syncVisualState(customInput.value);
      close();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
      triggerBtn?.focus();
    }
  });

  applyBtn?.addEventListener('click', () => {
    syncVisualState(customInput?.value || '');
    close();
  });

  menuEl?.addEventListener('click', (e) => e.stopPropagation());

  const instance = { root: rootEl, setValue: syncVisualState, getValue: () => hiddenInputEl.value.trim() || null, open, close };
  _comboInstances.push(instance);
  syncVisualState('');
  return instance;
}

const liningCombo = initOrderComboDropdown(liningComboRoot, fieldLining, '-- Select Lining --');
const workTypeCombo = initOrderComboDropdown(workTypeComboRoot, fieldWorkType, '-- Select Work --');

document.addEventListener('click', (e) => {
  if (!e.target.closest?.('.order-combo-dropdown')) {
    closeAllOrderCombos();
  }
});
const blousePanel = document.getElementById('blouseMeasurementsPanel');
const chudiPanel = document.getElementById('chudiMeasurementsPanel');
const frockPanel = document.getElementById('frockMeasurementsPanel');
const halfSareePanel = document.getElementById('halfSareeMeasurementsPanel');
const clearBlouseBtn = document.getElementById('clearBlouseBtn');
const clearChudiBtn = document.getElementById('clearChudiBtn');
const clearFrockBtn = document.getElementById('clearFrockBtn');
const clearHalfSareeBtn = document.getElementById('clearHalfSareeBtn');
const editBlouseBtn = document.getElementById('editBlouseBtn');
const saveEditBlouseBtn = document.getElementById('saveEditBlouseBtn');
const closeEditBlouseBtn = document.getElementById('closeEditBlouseBtn');
const editChudiBtn = document.getElementById('editChudiBtn');
const saveEditChudiBtn = document.getElementById('saveEditChudiBtn');
const closeEditChudiBtn = document.getElementById('closeEditChudiBtn');
const editFrockBtn = document.getElementById('editFrockBtn');
const saveEditFrockBtn = document.getElementById('saveEditFrockBtn');
const closeEditFrockBtn = document.getElementById('closeEditFrockBtn');
const editHalfSareeBtn = document.getElementById('editHalfSareeBtn');
const saveEditHalfSareeBtn = document.getElementById('saveEditHalfSareeBtn');
const closeEditHalfSareeBtn = document.getElementById('closeEditHalfSareeBtn');
const blouseLoadedBadge = document.getElementById('blouseLoadedBadge');
const chudiLoadedBadge = document.getElementById('chudiLoadedBadge');
const frockLoadedBadge = document.getElementById('frockLoadedBadge');
const halfSareeLoadedBadge = document.getElementById('halfSareeLoadedBadge');
const clearCustomerFieldBtn = document.getElementById('clearCustomerFieldBtn');
const quickDateChips = document.getElementById('quickDateChips');
const quickAdvanceChips = document.getElementById('quickAdvanceChips');
const btnAdvFullWithDue = document.getElementById('btnAdvFullWithDue');
const measurementsWorkspace = document.getElementById('measurementsWorkspace');
const measurementNavPills = document.getElementById('measurementNavPills');
const garmentPricingCard = document.getElementById('garmentPricingCard');
const garmentPricingList = document.getElementById('garmentPricingList');
const garmentPricingSummaryBadge = document.getElementById('garmentPricingSummaryBadge');
const totalAutoSumHint = document.getElementById('totalAutoSumHint');
const billingSectionStep = document.getElementById('billingSectionStep');
const orderFooterSummary = document.getElementById('orderFooterSummary');

if (typeof Utils !== 'undefined' && Utils.renderChudiFormatMeasurementFields) {
  Utils.renderChudiFormatMeasurementFields('frockMeasurementsGrid', 'frock', 'order');
  Utils.renderChudiFormatMeasurementFields('halfSareeMeasurementsGrid', 'half_saree', 'order');
}

const GARMENT_PANEL_REFS = {
  BLOUSE: {
    panel: blousePanel, clearBtn: clearBlouseBtn, editBtn: editBlouseBtn,
    saveBtn: saveEditBlouseBtn, closeBtn: closeEditBlouseBtn, badge: blouseLoadedBadge,
    countBadgeId: 'countBadge_BLOUSE', shortLabel: '👗 Blouse',
    subElId: 'garmentSub_BLOUSE', defaultSub: '20 Specs',
  },
  CHUDI: {
    panel: chudiPanel, clearBtn: clearChudiBtn, editBtn: editChudiBtn,
    saveBtn: saveEditChudiBtn, closeBtn: closeEditChudiBtn, badge: chudiLoadedBadge,
    countBadgeId: 'countBadge_CHUDI', shortLabel: '👘 Chudi',
    subElId: 'garmentSub_CHUDI', defaultSub: '20 Specs',
  },
  FROCK: {
    panel: frockPanel, clearBtn: clearFrockBtn, editBtn: editFrockBtn,
    saveBtn: saveEditFrockBtn, closeBtn: closeEditFrockBtn, badge: frockLoadedBadge,
    countBadgeId: 'countBadge_FROCK', shortLabel: '🎀 Frock',
    subElId: 'garmentSub_FROCK', defaultSub: '20 Specs',
  },
  HALF_SAREE: {
    panel: halfSareePanel, clearBtn: clearHalfSareeBtn, editBtn: editHalfSareeBtn,
    saveBtn: saveEditHalfSareeBtn, closeBtn: closeEditHalfSareeBtn, badge: halfSareeLoadedBadge,
    countBadgeId: 'countBadge_HALF_SAREE', shortLabel: '🥻 Half Saree',
    subElId: 'garmentSub_HALF_SAREE', defaultSub: '20 Specs',
  },
};
const PANEL_GARMENT_TYPES = Object.keys(GARMENT_PANEL_REFS);
function createEmptyPanelFlags() {
  return Object.fromEntries(PANEL_GARMENT_TYPES.map(g => [g, false]));
}

const customerDueAlert = document.getElementById('customerDueAlert');
const customerDueTotal = document.getElementById('customerDueTotal');
const customerDueDetails = document.getElementById('customerDueDetails');
const btnToggleDueOrders = document.getElementById('btnToggleDueOrders');
const dueOrdersList = document.getElementById('dueOrdersList');
const orderModalEl = document.querySelector('#orderModalBackdrop .order-modal');
let _customerSavedSpecsMap = {};
let _isEditingSpecs = createEmptyPanelFlags();
let _loadedPanels = createEmptyPanelFlags();
let _customGarments = [];
let _customerOldDue = 0;

function formatLocalDateOffset(days) {
  const dt = new Date();
  dt.setDate(dt.getDate() + (Number(days) || 0));
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function updateCustomerClearBtn() {
  if (!clearCustomerFieldBtn) return;
  const hasVal = Boolean(fieldMobile?.value?.trim() || _selectedCustomer || _isNewCustomer);
  clearCustomerFieldBtn.classList.toggle('hidden', !hasVal);
}

function syncQuickDateChipActive() {
  if (!quickDateChips || !fieldDate) return;
  const val = fieldDate.value;
  quickDateChips.querySelectorAll('.order-quick-chip[data-days]').forEach(btn => {
    const target = formatLocalDateOffset(btn.dataset.days);
    btn.classList.toggle('active', Boolean(val) && val === target);
  });
}

function syncQuickAdvanceChipActive() {
  if (!quickAdvanceChips) return;
  const total = parseFloat(fieldTotal?.value || 0) || 0;
  const rawAdv = fieldAdvance?.value?.trim();
  const adv = rawAdv === '' ? NaN : parseFloat(rawAdv);
  const hasTotal = total > 0;
  const grandTotal = total + (_customerOldDue || 0);

  if (btnAdvFullWithDue) {
    btnAdvFullWithDue.style.display = _customerOldDue > 0 ? 'inline-flex' : 'none';
  }

  quickAdvanceChips.querySelectorAll('.order-quick-chip[data-adv-mode]').forEach(btn => {
    const mode = btn.dataset.advMode;
    let active = false;
    if (!Number.isNaN(adv)) {
      if (mode === 'zero') active = adv === 0;
      else if (mode === 'half' && hasTotal) active = Math.abs(adv - Math.round(total * 0.5)) < 0.01;
      else if (mode === 'full' && hasTotal) active = Math.abs(adv - total) < 0.01;
      else if (mode === 'all_due' && _customerOldDue > 0 && grandTotal > 0) active = Math.abs(adv - grandTotal) < 0.01;
    }
    btn.classList.toggle('active', active);
  });
}

function getPanelFilledStats(gType) {
  const cfg = GARMENT_PANEL_REFS[String(gType || '').toUpperCase()];
  if (!cfg?.panel) return { filled: 0, total: 0 };
  const inputs = cfg.panel.querySelectorAll('input[data-key]');
  let filled = 0;
  inputs.forEach(inp => {
    const hasVal = inp.value.trim().length > 0;
    if (hasVal) filled++;
    inp.closest('.m-cell')?.classList.toggle('has-value', hasVal);
  });
  return { filled, total: inputs.length };
}

function updateMeasurementPanelStats(gType) {
  const gUpper = String(gType || '').toUpperCase();
  const cfg = GARMENT_PANEL_REFS[gUpper];
  if (!cfg) return;
  const { filled, total } = getPanelFilledStats(gUpper);
  const badgeEl = document.getElementById(cfg.countBadgeId);
  if (badgeEl) badgeEl.textContent = `${filled} / ${total} filled`;
  renderMeasurementNavPills();
}

function setMeasurementPanelCollapsed(gType, collapsed) {
  const gUpper = String(gType || '').toUpperCase();
  const cfg = GARMENT_PANEL_REFS[gUpper];
  if (!cfg?.panel) return;
  cfg.panel.classList.toggle('is-collapsed', Boolean(collapsed));
  const btn = cfg.panel.querySelector(`.panel-collapse-btn[data-toggle-panel="${gUpper}"]`);
  if (btn) btn.textContent = collapsed ? '▸' : '▾';
}

function renderMeasurementNavPills() {
  if (!measurementNavPills) return;
  const selected = getSelectedGarmentTypes();
  const activePanels = PANEL_GARMENT_TYPES.filter(g => selected.includes(g));
  if (activePanels.length <= 1) {
    measurementNavPills.innerHTML = '';
    return;
  }
  measurementNavPills.innerHTML = activePanels.map(g => {
    const cfg = GARMENT_PANEL_REFS[g];
    const { filled, total } = getPanelFilledStats(g);
    const isCollapsed = cfg.panel?.classList.contains('is-collapsed');
    return `<button type="button" class="measurement-tab-pill${isCollapsed ? '' : ' active'}" data-focus-panel="${g}">${cfg.shortLabel} (${filled}/${total})</button>`;
  }).join('');
}

function syncMeasurementsWorkspace() {
  const selected = getSelectedGarmentTypes();
  const hasAnyPanel = PANEL_GARMENT_TYPES.some(g => selected.includes(g));
  if (measurementsWorkspace) {
    measurementsWorkspace.style.display = hasAnyPanel ? 'flex' : 'none';
  }
  if (billingSectionStep) {
    billingSectionStep.textContent = hasAnyPanel ? '4' : '3';
  }
  renderMeasurementNavPills();
}

const MAX_GARMENT_UI_QTY = 50;
let _garmentPricingState = {};
let _hasSyncedTotalFromGarments = false;

function formatGarmentPriceNumber(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num * 100) / 100;
  return rounded.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function getOrInitGarmentPricing(gType) {
  const key = String(gType || '').trim().toUpperCase();
  if (!_garmentPricingState[key]) {
    _garmentPricingState[key] = { quantity: 1, unitPrices: [''] };
  }
  return _garmentPricingState[key];
}

function adjustGarmentPricingUnits(entry, nextQty) {
  const clamped = Math.max(1, Math.min(MAX_GARMENT_UI_QTY, parseInt(nextQty, 10) || 1));
  const nextPrices = [];
  for (let i = 0; i < clamped; i++) {
    nextPrices.push(i < entry.unitPrices.length ? entry.unitPrices[i] : '');
  }
  entry.quantity = clamped;
  entry.unitPrices = nextPrices;
  return clamped;
}

function computeGarmentPricingMetrics(entry) {
  const qty = Math.max(1, parseInt(entry?.quantity, 10) || 1);
  let subtotal = 0;
  let hasEnteredPrice = false;
  for (let i = 0; i < qty; i++) {
    const raw = entry?.unitPrices?.[i];
    const trimmed = raw != null ? String(raw).trim() : '';
    if (trimmed !== '') {
      hasEnteredPrice = true;
      const val = parseFloat(trimmed);
      if (Number.isFinite(val) && val > 0) subtotal += val;
    }
  }
  return {
    qty,
    subtotal: Math.round(subtotal * 100) / 100,
    hasEnteredPrice
  };
}

function getTotalSelectedPieceCount() {
  const selected = getSelectedGarmentTypes();
  return selected.reduce((acc, gType) => acc + computeGarmentPricingMetrics(getOrInitGarmentPricing(gType)).qty, 0);
}

function renderUnitPriceInputsHtml(gType, entry) {
  const qty = Math.max(1, parseInt(entry?.quantity, 10) || 1);
  const safeType = Utils.escapeHtml(gType);
  return Array.from({ length: qty }, (_, idx) => {
    const val = entry.unitPrices[idx] != null ? Utils.escapeHtml(String(entry.unitPrices[idx])) : '';
    const unitLabel = qty === 1 ? 'Unit Price' : `Unit #${idx + 1}`;
    return `
      <div class="unit-price-chip">
        <span class="unit-price-chip-label">${unitLabel}</span>
        <div class="unit-price-input-wrap">
          <span class="unit-price-rupee" aria-hidden="true">₹</span>
          <input
            type="number"
            class="unit-price-input"
            data-garment-price="${safeType}"
            data-unit-idx="${idx}"
            value="${val}"
            placeholder="0.00"
            min="0"
            step="0.01"
            onwheel="this.blur()"
          >
        </div>
      </div>
    `;
  }).join('');
}

function syncGarmentPricingTotals({ updateFieldTotal = true } = {}) {
  const selected = getSelectedGarmentTypes();
  let totalPieces = 0;
  let grandGarmentTotal = 0;
  let anyPriceEntered = false;

  selected.forEach(gType => {
    const entry = getOrInitGarmentPricing(gType);
    const { qty, subtotal, hasEnteredPrice } = computeGarmentPricingMetrics(entry);
    totalPieces += qty;
    grandGarmentTotal += subtotal;
    if (hasEnteredPrice) anyPriceEntered = true;

    const subEl = garmentPricingList?.querySelector(`[data-garment-subtotal="${CSS.escape(gType)}"]`);
    if (subEl) {
      subEl.textContent = `Subtotal: ₹${formatGarmentPriceNumber(subtotal)}`;
    }
  });

  grandGarmentTotal = Math.round(grandGarmentTotal * 100) / 100;

  if (garmentPricingSummaryBadge) {
    garmentPricingSummaryBadge.textContent =
      `${totalPieces} ${totalPieces === 1 ? 'pc' : 'pcs'} • ₹${formatGarmentPriceNumber(grandGarmentTotal)}`;
  }

  if (updateFieldTotal && fieldTotal) {
    if (anyPriceEntered) {
      fieldTotal.value = String(grandGarmentTotal);
      _hasSyncedTotalFromGarments = true;
      if (totalAutoSumHint) totalAutoSumHint.style.display = 'block';
      document.getElementById('errTotalAmount')?.classList.remove('visible');
      updateOrderCreateCalculation();
    } else if (_hasSyncedTotalFromGarments) {
      fieldTotal.value = '';
      _hasSyncedTotalFromGarments = false;
      if (totalAutoSumHint) totalAutoSumHint.style.display = 'none';
      updateOrderCreateCalculation();
    }
  } else {
    updateOrderFooterSummary();
  }
}

function renderGarmentPricingSection() {
  if (!garmentPricingCard || !garmentPricingList) return;
  const selected = getSelectedGarmentTypes();
  if (selected.length === 0) {
    garmentPricingCard.style.display = 'none';
    garmentPricingList.innerHTML = '';
    syncGarmentPricingTotals({ updateFieldTotal: _hasSyncedTotalFromGarments });
    return;
  }

  garmentPricingCard.style.display = 'flex';
  garmentPricingList.innerHTML = selected.map(gType => {
    const entry = getOrInitGarmentPricing(gType);
    const meta = Utils.getGarmentMeta(gType);
    const { qty, subtotal } = computeGarmentPricingMetrics(entry);
    const safeType = Utils.escapeHtml(gType);
    return `
      <div class="garment-price-row" data-garment-row="${safeType}">
        <div class="garment-price-row-top">
          <div class="garment-price-row-meta">
            <span class="badge" style="font-size:11px;font-weight:700;padding:3px 9px;border-radius:6px;background:${meta.bg};color:${meta.color};border:1px solid ${meta.border};">
              ${meta.icon} ${Utils.escapeHtml(meta.label)}
            </span>
          </div>
          <div class="garment-price-controls">
            <div class="garment-qty-box">
              <span class="garment-qty-label">Count</span>
              <button type="button" class="garment-qty-step-btn" data-garment-step="${safeType}" data-step-delta="-1" aria-label="Decrease count">&minus;</button>
              <input
                type="number"
                class="garment-qty-input"
                data-garment-qty="${safeType}"
                value="${qty}"
                min="1"
                max="${MAX_GARMENT_UI_QTY}"
                step="1"
                onwheel="this.blur()"
              >
              <button type="button" class="garment-qty-step-btn" data-garment-step="${safeType}" data-step-delta="1" aria-label="Increase count">+</button>
            </div>
            <span class="garment-subtotal-pill" data-garment-subtotal="${safeType}">Subtotal: ₹${formatGarmentPriceNumber(subtotal)}</span>
          </div>
        </div>
        <div class="unit-prices-grid" data-garment-grid="${safeType}">
          ${renderUnitPriceInputsHtml(gType, entry)}
        </div>
      </div>
    `;
  }).join('');

  syncGarmentPricingTotals({ updateFieldTotal: _hasSyncedTotalFromGarments });
}

if (garmentPricingList) {
  garmentPricingList.addEventListener('click', (e) => {
    const stepBtn = e.target.closest('.garment-qty-step-btn[data-garment-step]');
    if (!stepBtn) return;
    const gType = stepBtn.getAttribute('data-garment-step');
    const delta = parseInt(stepBtn.getAttribute('data-step-delta'), 10) || 0;
    const entry = getOrInitGarmentPricing(gType);
    const nextQty = adjustGarmentPricingUnits(entry, entry.quantity + delta);

    const qtyInp = garmentPricingList.querySelector(`.garment-qty-input[data-garment-qty="${CSS.escape(gType)}"]`);
    if (qtyInp) qtyInp.value = String(nextQty);
    const grid = garmentPricingList.querySelector(`.unit-prices-grid[data-garment-grid="${CSS.escape(gType)}"]`);
    if (grid) grid.innerHTML = renderUnitPriceInputsHtml(gType, entry);

    syncGarmentPricingTotals({ updateFieldTotal: true });
  });

  garmentPricingList.addEventListener('input', (e) => {
    const qtyInp = e.target.closest('.garment-qty-input[data-garment-qty]');
    if (qtyInp) {
      const gType = qtyInp.getAttribute('data-garment-qty');
      const raw = String(qtyInp.value || '').trim();
      if (raw === '') return;
      const parsed = parseInt(raw, 10);
      if (Number.isNaN(parsed) || parsed < 1) return;
      const entry = getOrInitGarmentPricing(gType);
      const clamped = adjustGarmentPricingUnits(entry, parsed);
      if (parsed > MAX_GARMENT_UI_QTY) qtyInp.value = String(clamped);

      const grid = garmentPricingList.querySelector(`.unit-prices-grid[data-garment-grid="${CSS.escape(gType)}"]`);
      if (grid) grid.innerHTML = renderUnitPriceInputsHtml(gType, entry);
      syncGarmentPricingTotals({ updateFieldTotal: true });
      return;
    }

    const priceInp = e.target.closest('.unit-price-input[data-garment-price]');
    if (priceInp) {
      const gType = priceInp.getAttribute('data-garment-price');
      const idx = parseInt(priceInp.getAttribute('data-unit-idx'), 10);
      const entry = getOrInitGarmentPricing(gType);
      if (!Number.isNaN(idx) && idx >= 0) {
        entry.unitPrices[idx] = priceInp.value;
      }
      syncGarmentPricingTotals({ updateFieldTotal: true });
    }
  });

  garmentPricingList.addEventListener('change', (e) => {
    const qtyInp = e.target.closest('.garment-qty-input[data-garment-qty]');
    if (!qtyInp) return;
    const gType = qtyInp.getAttribute('data-garment-qty');
    const entry = getOrInitGarmentPricing(gType);
    const clamped = adjustGarmentPricingUnits(entry, qtyInp.value);
    qtyInp.value = String(clamped);

    const grid = garmentPricingList.querySelector(`.unit-prices-grid[data-garment-grid="${CSS.escape(gType)}"]`);
    if (grid) grid.innerHTML = renderUnitPriceInputsHtml(gType, entry);
    syncGarmentPricingTotals({ updateFieldTotal: true });
  });
}

function updateOrderFooterSummary() {
  if (!orderFooterSummary) return;
  const selected = getSelectedGarmentTypes();
  const totalPieces = getTotalSelectedPieceCount();
  const total = parseFloat(fieldTotal?.value || 0) || 0;
  const advance = parseFloat(fieldAdvance?.value || 0) || 0;
  const oldDue = _customerOldDue || 0;
  const grandTotal = total + oldDue;

  const custPart = _selectedCustomer?.customerName
    ? Utils.escapeHtml(_selectedCustomer.customerName)
    : (_isNewCustomer && fieldNewName?.value?.trim() ? `${Utils.escapeHtml(fieldNewName.value.trim())} (New)` : null);
  const garmentPart = selected.length > 0
    ? (totalPieces > selected.length
      ? `${totalPieces} pcs (${selected.length} ${selected.length > 1 ? 'garments' : 'garment'})`
      : `${selected.length} garment${selected.length > 1 ? 's' : ''}`)
    : 'Standard';

  if (!custPart && selected.length === 0 && total <= 0 && !fieldDate?.value) {
    orderFooterSummary.innerHTML = '<span class="order-footer-meta">Fill mobile, delivery date &amp; amount</span>';
    return;
  }

  const pills = [];
  if (custPart) pills.push(`<span class="order-footer-pill">👤 ${custPart}</span>`);
  pills.push(`<span class="order-footer-pill">🧵 ${garmentPart}</span>`);

  if (total > 0 || oldDue > 0) {
    const bal = Math.max(0, grandTotal - advance);
    const cls = bal === 0 ? 'pill-paid' : 'pill-due';
    const label = bal === 0 ? 'Paid ✓' : `Bal ₹${bal.toLocaleString('en-IN')}`;
    pills.push(`<span class="order-footer-pill ${cls}">Payable ₹${grandTotal.toLocaleString('en-IN')} • ${label}</span>`);
  }

  orderFooterSummary.innerHTML = pills.join('');
}

let _customerValid = false;
let _lookupTimer = null;
let _selectedCustomer = null;   // { customerMobile, customerName }
let _isNewCustomer = false;  // true when mobile not found → will register on save

async function checkCustomerDue(mobile) {
  if (!mobile || mobile.length !== 10) {
    hideCustomerDue();
    return;
  }

  try {
    let dueData = null;
    try {
      const res = await Api.get(`${API.ORDERS}/customer/${mobile}/due`);
      dueData = res?.data ?? res;
    } catch (_) {
      // Fallback: search orders directly
      const ordRes = await Api.get(`${API.ORDERS}?search=${encodeURIComponent(mobile)}&size=100`);
      const orders = ordRes?.content ?? [];
      let totalDue = 0;
      let dueOrders = [];
      orders.forEach(o => {
        if (o.status === 'CANCELLED') return;
        const bal = parseFloat(o.balanceAmount || 0) || 0;
        if (bal > 0) {
          totalDue += bal;
          dueOrders.push({
            orderNumber: o.orderNumber,
            status: o.status,
            garmentType: o.garmentType || 'Standard',
            orderDate: o.orderDate ? new Date(o.orderDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : (o.createdAt ? new Date(o.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : ''),
            balanceAmount: bal,
            totalAmount: o.totalAmount
          });
        }
      });
      dueData = {
        hasDue: totalDue > 0,
        totalDue: totalDue,
        dueOrderCount: dueOrders.length,
        dueOrders: dueOrders
      };
    }

    if (dueData && dueData.hasDue && parseFloat(dueData.totalDue) > 0) {
      showCustomerDue(dueData);
    } else {
      hideCustomerDue(true);
    }
  } catch (err) {
    console.warn('Could not check customer due:', err);
    hideCustomerDue();
  }
}

function showCustomerDue(dueData) {
  if (!customerDueAlert) return;
  const dueAmount = parseFloat(dueData.totalDue || 0);
  const formattedDue = `₹${dueAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

  _customerOldDue = dueAmount;

  if (customerDueTotal) customerDueTotal.textContent = formattedDue;
  if (customerDueDetails) {
    const count = dueData.dueOrderCount || dueData.dueOrders?.length || 1;
    customerDueDetails.textContent = `${count} previous order${count > 1 ? 's have' : ' has'} pending balance of ${formattedDue}`;
  }

  if (dueOrdersList && dueData.dueOrders && dueData.dueOrders.length > 0) {
    dueOrdersList.innerHTML = dueData.dueOrders.map(o => {
      const gBadges = Utils.renderGarmentBadgesHtml(o, { fontSize: '10px', padding: '1px 6px' })
        || '<span style="font-size:11px;color:var(--text-primary);">🧵 Standard</span>';

      let dateDisplay = o.orderDate || '';
      if (!dateDisplay && o.createdAt) {
        try {
          dateDisplay = new Date(o.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        } catch (_) { }
      }

      return `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px dashed var(--status-delayed-border, rgba(239,68,68,0.25));">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-weight:700;color:var(--text-primary);">${Utils.escapeHtml(o.orderNumber)}</span>
            <span style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap;">
              ${gBadges}
              ${dateDisplay ? `<span style="color:var(--text-muted);font-size:10px;margin-left:4px;">• ${dateDisplay}</span>` : ''}
            </span>
          </div>
          <span style="font-weight:700;color:var(--status-delayed, #EF4444);font-size:12px;">₹${parseFloat(o.balanceAmount || 0).toLocaleString('en-IN')} Due</span>
        </div>
      `;
    }).join('');
  }

  customerDueAlert.style.display = 'block';

  // Update customer lookup banner with due badge
  if (lookupResult && lookupResult.classList.contains('visible')) {
    const existingDueBadge = lookupResult.querySelector('.due-badge');
    if (existingDueBadge) existingDueBadge.remove();
    const existingClearBadge = lookupResult.querySelector('.clear-badge');
    if (existingClearBadge) existingClearBadge.remove();

    lookupResult.insertAdjacentHTML('beforeend', ` <span class="due-badge" style="color:var(--status-delayed, #EF4444);font-weight:700;background:var(--status-delayed-bg, rgba(239,68,68,0.12));border:1px solid var(--status-delayed-border, rgba(239,68,68,0.28));padding:2px 8px;border-radius:9999px;font-size:11px;">⚠️ ${formattedDue} Due</span>`);
  }

  updateOrderCreateCalculation();
}

function hideCustomerDue(allClear = false) {
  _customerOldDue = 0;
  if (customerDueAlert) customerDueAlert.style.display = 'none';
  if (dueOrdersList) dueOrdersList.style.display = 'none';
  if (btnToggleDueOrders) btnToggleDueOrders.textContent = 'View Dues ▼';

  if (lookupResult && lookupResult.classList.contains('visible')) {
    const existingDueBadge = lookupResult.querySelector('.due-badge');
    if (existingDueBadge) existingDueBadge.remove();
    const existingClearBadge = lookupResult.querySelector('.clear-badge');
    if (existingClearBadge) existingClearBadge.remove();

    if (allClear && _customerValid) {
      lookupResult.insertAdjacentHTML('beforeend', ` <span class="clear-badge" style="color:var(--status-completed, #10B981);font-weight:600;background:var(--status-completed-bg, rgba(16,185,129,0.12));border:1px solid var(--status-completed-border, rgba(16,185,129,0.28));padding:2px 8px;border-radius:9999px;font-size:11px;">✓ No Dues (All Clear)</span>`);
    }
  }

  updateOrderCreateCalculation();
}

btnToggleDueOrders?.addEventListener('click', () => {
  if (!dueOrdersList) return;
  const isOpen = dueOrdersList.style.display === 'block';
  dueOrdersList.style.display = isOpen ? 'none' : 'block';
  btnToggleDueOrders.textContent = isOpen ? 'View Dues ▼' : 'Hide Dues ▲';
});

async function checkPreviousMeasurements(mobile) {
  _customerSavedSpecsMap = {};
  _loadedPanels = createEmptyPanelFlags();
  updateSavedSpecsHints();
  if (!mobile || mobile.length !== 10) return;

  try {
    // 1. Check customer measurement profiles
    const cmRes = await Api.get(`${API.MEASUREMENTS}/customer/${mobile}`);
    const cmList = cmRes?.data ?? (Array.isArray(cmRes) ? cmRes : []);
    if (Array.isArray(cmList) && cmList.length > 0) {
      cmList.forEach(item => {
        if (item.garmentType && item.measurements && Object.keys(item.measurements).length > 0) {
          _customerSavedSpecsMap[item.garmentType.toUpperCase()] = item;
        }
      });
    }

    // 2. Check /latest endpoint fallback
    if (Object.keys(_customerSavedSpecsMap).length === 0) {
      const cmLatest = await Api.get(`${API.MEASUREMENTS}/customer/${mobile}/latest`);
      const single = cmLatest?.data ?? cmLatest;
      if (single && single.garmentType && single.measurements && Object.keys(single.measurements).length > 0) {
        _customerSavedSpecsMap[single.garmentType.toUpperCase()] = single;
      }
    }

    // 3. Check past order latest measurements fallback
    if (Object.keys(_customerSavedSpecsMap).length === 0) {
      const pastRes = await Api.get(`${API.ORDERS}/customer/${mobile}/latest-measurements`);
      const past = pastRes?.data ?? pastRes;
      if (past && past.garmentType && past.measurements && Object.keys(past.measurements).length > 0) {
        _customerSavedSpecsMap[past.garmentType.toUpperCase()] = past;
      }
    }

    updateSavedSpecsHints();

    const selectedTypes = getSelectedGarmentTypes();
    if (selectedTypes.length > 0) {
      PANEL_GARMENT_TYPES.forEach(gType => {
        if (selectedTypes.includes(gType)) {
          loadSavedMeasurementsForGarment(gType);
          _loadedPanels[gType] = true;
        }
      });
    } else {
      const availableTypes = Object.keys(_customerSavedSpecsMap);
      if (availableTypes.length === 1) {
        const chk = garmentTypePicker?.querySelector(`.garment-checkbox[value="${availableTypes[0]}"]`);
        if (chk) {
          chk.checked = true;
          handleGarmentTypesChange();
        }
      }
    }
  } catch (err) {
    console.warn('Could not check previous measurements:', err);
  }
}

function updateSavedSpecsHints() {
  PANEL_GARMENT_TYPES.forEach(gType => {
    const cfg = GARMENT_PANEL_REFS[gType];
    const subEl = document.getElementById(cfg.subElId);
    if (subEl) {
      const hasSaved = !!_customerSavedSpecsMap[gType];
      subEl.textContent = hasSaved ? `${cfg.defaultSub} • Saved ✓` : cfg.defaultSub;
      subEl.style.color = hasSaved ? '#10B981' : '';
    }
  });
}

function loadSavedMeasurementsForGarment(gType) {
  if (!gType) return false;
  const gUpper = gType.toUpperCase();
  const cfg = GARMENT_PANEL_REFS[gUpper];
  const saved = _customerSavedSpecsMap[gUpper];
  if (!cfg || !cfg.panel) return false;
  const { panel, editBtn, saveBtn, closeBtn, badge } = cfg;

  if (!saved || !saved.measurements || Object.keys(saved.measurements).length === 0) {
    // No saved specs for this garment type: fields remain freely editable
    panel.classList.remove('specs-locked', 'specs-editing');
    panel.querySelectorAll('input').forEach(inp => inp.readOnly = false);
    if (editBtn) editBtn.style.display = 'none';
    if (badge) badge.style.display = 'none';
    _isEditingSpecs[gUpper] = true;
    updateMeasurementPanelStats(gUpper);
    return false;
  }

  let loadedCount = 0;
  const normalizedMeasurements = Utils.normalizeMeasurementMap(gUpper, saved.measurements);
  Object.entries(normalizedMeasurements).forEach(([k, v]) => {
    const inp = panel.querySelector(`input[data-key="${k}"]`);
    if (inp) {
      inp.value = v;
      inp.readOnly = true; // Lock until user clicks edit
      loadedCount++;
    }
  });

  if (saved.lining && liningCombo && !liningCombo.getValue()) {
    liningCombo.setValue(saved.lining);
  }

  panel.classList.add('specs-locked');
  panel.classList.remove('specs-editing');
  _isEditingSpecs[gUpper] = false;

  if (saveBtn) saveBtn.style.display = 'none';
  if (closeBtn) closeBtn.style.display = 'none';

  if (editBtn) {
    editBtn.style.display = 'inline-flex';
    editBtn.textContent = '✏️ Edit Specs';
    editBtn.classList.remove('btn-primary');
    editBtn.classList.add('btn-outline');
  }
  if (badge) {
    badge.style.display = 'inline-block';
    badge.className = 'badge badge-success';
    badge.textContent = '✓ Saved Specs';
  }
  updateMeasurementPanelStats(gUpper);

  if (loadedCount > 0) {
    Toast.success(`Auto-loaded saved ${gUpper} specs for ${_selectedCustomer?.customerName || 'customer'} 📐`);
    return true;
  }
  return false;
}

function enableSpecsEditing(gType) {
  const gUpper = String(gType || '').toUpperCase();
  const cfg = GARMENT_PANEL_REFS[gUpper];
  if (!cfg || !cfg.panel) return;
  const { panel, editBtn, saveBtn, closeBtn, badge } = cfg;

  _isEditingSpecs[gUpper] = true;
  panel.classList.remove('specs-locked');
  panel.classList.add('specs-editing');
  panel.querySelectorAll('input').forEach(inp => inp.readOnly = false);

  // Hide the Edit button (no "Unlocked to Edit" text)
  if (editBtn) {
    editBtn.style.display = 'none';
  }
  // Show the two options: Save and Close without save
  if (saveBtn) {
    saveBtn.style.display = 'inline-flex';
  }
  if (closeBtn) {
    closeBtn.style.display = 'inline-flex';
  }
  if (badge) {
    badge.className = 'badge badge-warning';
    badge.textContent = '✏️ Editing Mode';
  }

  const firstInp = panel.querySelector('input');
  if (firstInp) firstInp.focus();

  Toast.info(`Editing measurements. Click 'Save' to update or 'Close' to discard.`);
}

function lockSavedSpecsPanel(gType) {
  const gUpper = String(gType || '').toUpperCase();
  const cfg = GARMENT_PANEL_REFS[gUpper];
  if (!cfg || !cfg.panel) return;
  const { panel, editBtn, saveBtn, closeBtn, badge } = cfg;

  panel.classList.add('specs-locked');
  panel.classList.remove('specs-editing');
  panel.querySelectorAll('input').forEach(inp => inp.readOnly = true);

  _isEditingSpecs[gUpper] = false;

  if (editBtn) editBtn.style.display = 'inline-flex';
  if (saveBtn) saveBtn.style.display = 'none';
  if (closeBtn) closeBtn.style.display = 'none';

  if (badge) {
    badge.className = 'badge badge-success';
    badge.textContent = '✓ Saved Specs';
  }
  updateMeasurementPanelStats(gUpper);
}

function cancelSpecsEditing(gType) {
  const gUpper = String(gType || '').toUpperCase();
  const cfg = GARMENT_PANEL_REFS[gUpper];
  if (!cfg || !cfg.panel) return;

  // Revert all inputs to original saved measurements
  const saved = _customerSavedSpecsMap[gUpper];
  const savedMeasurements = Utils.normalizeMeasurementMap(gUpper, (saved && saved.measurements) || {});
  cfg.panel.querySelectorAll('input[data-key]').forEach(inp => {
    inp.value = savedMeasurements[inp.dataset.key] || '';
  });

  lockSavedSpecsPanel(gUpper);
  Toast.info(`Closed without saving. Original ${gUpper} specs restored.`);
}

async function saveSpecsEditing(gType) {
  const gUpper = String(gType || '').toUpperCase();
  const cfg = GARMENT_PANEL_REFS[gUpper];
  if (!cfg || !cfg.panel) return;

  // Collect updated measurements from the panel inputs
  const measurements = {};
  cfg.panel.querySelectorAll('input[data-key]').forEach(inp => {
    const val = inp.value.trim();
    if (val) measurements[inp.dataset.key] = val;
  });

  // Update in-memory saved specs map
  if (!_customerSavedSpecsMap[gUpper]) {
    _customerSavedSpecsMap[gUpper] = { garmentType: gUpper, measurements: {} };
  }
  _customerSavedSpecsMap[gUpper].measurements = measurements;

  lockSavedSpecsPanel(gUpper);

  // Also sync to customer measurements profile API if customer mobile is selected
  const mobile = fieldMobile?.value?.trim();
  if (mobile && Object.keys(measurements).length > 0) {
    try {
      const customerName = _selectedCustomer?.customerName || document.getElementById('fieldNewCustomerName')?.value?.trim() || 'Customer';
      const lining = liningCombo ? liningCombo.getValue() : (fieldLining?.value?.trim() || null);
      await Api.post(API.MEASUREMENTS, {
        customerMobile: mobile,
        customerName: customerName,
        garmentType: gUpper,
        lining: lining,
        measurements: measurements,
        notes: 'Updated via Order Specs Editor'
      });
      updateSavedSpecsHints();
      Toast.success(`Saved and updated ${gUpper} measurements profile! ✓`);
    } catch (e) {
      console.warn('Could not immediately sync to customer measurements:', e);
      Toast.success(`Measurements updated for this order! ✓`);
    }
  } else {
    Toast.success(`Measurements updated! ✓`);
  }
}

PANEL_GARMENT_TYPES.forEach(gType => {
  const cfg = GARMENT_PANEL_REFS[gType];
  cfg.editBtn?.addEventListener('click', () => enableSpecsEditing(gType));
  cfg.saveBtn?.addEventListener('click', () => saveSpecsEditing(gType));
  cfg.closeBtn?.addEventListener('click', () => cancelSpecsEditing(gType));
});

function getSelectedGarmentTypes() {
  const checked = [];
  garmentTypePicker?.querySelectorAll('.garment-checkbox:checked').forEach(chk => {
    const val = String(chk.value || '').trim().toUpperCase();
    if (val && !checked.includes(val)) checked.push(val);
  });
  _customGarments.forEach(c => {
    if (c && !checked.includes(c)) checked.push(c);
  });
  return checked;
}

function renderCustomGarmentTags() {
  if (!customGarmentTags) return;
  if (_customGarments.length === 0) {
    customGarmentTags.style.display = 'none';
    customGarmentTags.innerHTML = '';
    return;
  }
  customGarmentTags.style.display = 'flex';
  customGarmentTags.innerHTML = _customGarments.map(g => `
    <span class="garment-custom-tag">
      <span>🧵 ${Utils.escapeHtml(Utils.getGarmentMeta(g).label)}</span>
      <button type="button" class="remove-custom-garment-btn" data-garment="${Utils.escapeHtml(g)}" title="Remove">&times;</button>
    </span>
  `).join('');

  customGarmentTags.querySelectorAll('.remove-custom-garment-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-garment');
      _customGarments = _customGarments.filter(x => x !== target);
      renderCustomGarmentTags();
      handleGarmentTypesChange();
    });
  });
}

function addCustomGarment() {
  if (!customGarmentInput) return;
  const raw = customGarmentInput.value.trim().toUpperCase().replace(/[,]+/g, ' ');
  if (!raw) return;

  const normalizedKey = raw.replace(/\s+/g, '_');
  const presetChk = garmentTypePicker?.querySelector(`.garment-checkbox[value="${CSS.escape(raw)}"]`)
    || garmentTypePicker?.querySelector(`.garment-checkbox[value="${CSS.escape(normalizedKey)}"]`);
  if (presetChk) {
    presetChk.checked = true;
    customGarmentInput.value = '';
    handleGarmentTypesChange();
    return;
  }

  if (_customGarments.includes(raw)) {
    Toast.info(`${raw} is already added`);
    customGarmentInput.value = '';
    return;
  }

  const nextJoined = [...getSelectedGarmentTypes(), raw].join(', ');
  if (nextJoined.length > 50) {
    Toast.warning('Combined garment names exceed 50 characters. Please use shorter names or fewer items.');
    return;
  }

  _customGarments.push(raw);
  customGarmentInput.value = '';
  renderCustomGarmentTags();
  handleGarmentTypesChange();
}

function handleGarmentTypesChange() {
  const selected = getSelectedGarmentTypes();

  garmentTypePicker?.querySelectorAll('.garment-chip').forEach(chip => {
    const chk = chip.querySelector('.garment-checkbox');
    chip.classList.toggle('selected', !!chk?.checked);
  });

  if (selectedGarmentsHint) {
    selectedGarmentsHint.textContent = selected.length > 0
      ? `Selected (${selected.length}): ${Utils.formatGarmentListLabel(selected.join(', '))}`
      : 'None selected (Standard order)';
  }

  let hasAnyPanel = false;
  PANEL_GARMENT_TYPES.forEach(gType => {
    const cfg = GARMENT_PANEL_REFS[gType];
    const show = selected.includes(gType);
    if (cfg.panel) cfg.panel.style.display = show ? 'block' : 'none';
    if (show && !_loadedPanels[gType]) {
      loadSavedMeasurementsForGarment(gType);
      setMeasurementPanelCollapsed(gType, false);
      _loadedPanels[gType] = true;
    } else if (!show) {
      _loadedPanels[gType] = false;
      setMeasurementPanelCollapsed(gType, false);
    }
    if (show) {
      updateMeasurementPanelStats(gType);
      hasAnyPanel = true;
    }
  });

  orderModalEl?.classList.toggle('has-measurements', hasAnyPanel);
  syncMeasurementsWorkspace();
  renderGarmentPricingSection();
  updateOrderFooterSummary();
}

garmentTypePicker?.querySelectorAll('.garment-checkbox').forEach(chk => {
  chk.addEventListener('change', () => {
    const selected = getSelectedGarmentTypes();
    if (chk.checked && selected.join(', ').length > 50) {
      chk.checked = false;
      Toast.warning('Combined garment types exceed 50 characters.');
      return;
    }
    handleGarmentTypesChange();
  });
});

addCustomGarmentBtn?.addEventListener('click', addCustomGarment);
customGarmentInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    addCustomGarment();
  }
});

PANEL_GARMENT_TYPES.forEach(gType => {
  const cfg = GARMENT_PANEL_REFS[gType];
  cfg.clearBtn?.addEventListener('click', () => {
    cfg.panel?.querySelectorAll('input').forEach(inp => {
      inp.value = '';
      inp.readOnly = false;
    });
    cfg.panel?.classList.remove('specs-locked', 'specs-editing');
    if (cfg.editBtn) cfg.editBtn.style.display = 'none';
    if (cfg.saveBtn) cfg.saveBtn.style.display = 'none';
    if (cfg.closeBtn) cfg.closeBtn.style.display = 'none';
    if (cfg.badge) cfg.badge.style.display = 'none';
    _isEditingSpecs[gType] = true;
    updateMeasurementPanelStats(gType);
  });
});

measurementsWorkspace?.addEventListener('click', (e) => {
  const toggleBtn = e.target.closest('.panel-collapse-btn[data-toggle-panel]');
  if (toggleBtn) {
    const gType = toggleBtn.dataset.togglePanel;
    const panel = GARMENT_PANEL_REFS[gType]?.panel;
    setMeasurementPanelCollapsed(gType, !panel?.classList.contains('is-collapsed'));
    renderMeasurementNavPills();
    return;
  }

  const navPill = e.target.closest('.measurement-tab-pill[data-focus-panel]');
  if (navPill) {
    const gType = navPill.dataset.focusPanel;
    const panel = GARMENT_PANEL_REFS[gType]?.panel;
    if (panel) {
      setMeasurementPanelCollapsed(gType, false);
      renderMeasurementNavPills();
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const firstEditable = panel.querySelector('input:not([readonly])');
      firstEditable?.focus();
    }
  }
});

measurementsWorkspace?.addEventListener('input', (e) => {
  const inp = e.target.closest('input[data-key]');
  if (!inp) return;
  const gType = inp.closest('.measurements-section')?.dataset.garment;
  if (gType) updateMeasurementPanelStats(gType);
});

function showNewCustomerBanner() {
  _isNewCustomer = true;
  newCustBanner.style.display = 'flex';
  document.getElementById('errCustomerMobile').classList.remove('visible');
  lookupResult.classList.remove('visible');
  updateCustomerClearBtn();
  updateOrderFooterSummary();
  if (fieldMobile.value.trim().length === 10) {
    setTimeout(() => fieldNewName.focus(), 50);
  } else {
    setTimeout(() => fieldMobile.focus(), 50);
  }
}

function hideNewCustomerBanner() {
  _isNewCustomer = false;
  newCustBanner.style.display = 'none';
  fieldNewName.value = '';
  document.getElementById('errNewCustomerName').classList.remove('visible');
  updateCustomerClearBtn();
  updateOrderFooterSummary();
}

/* ── Build autocomplete dropdown DOM (once) ──────────────────────────── */
const mobileWrap = fieldMobile.parentElement;
mobileWrap.style.position = 'relative';

const autocompleteList = document.createElement('div');
autocompleteList.id = 'customerAutocomplete';
autocompleteList.style.cssText = `
  display:none;
  position:absolute;
  top:calc(100% + 4px);
  left:0;
  right:0;
  background:var(--bg-surface-2);
  border:1px solid var(--border-strong);
  border-radius:var(--radius-md);
  z-index:9999;
  max-height:200px;
  overflow-y:auto;
  box-shadow:0 8px 24px rgba(0,0,0,0.35);
`;
mobileWrap.appendChild(autocompleteList);

function showAutocomplete(customers, query) {
  let html = '';

  if (customers && customers.length > 0) {
    html = customers.map(c => `
      <div class="ac-item" data-mobile="${Utils.escapeHtml(c.customerMobile)}" data-name="${Utils.escapeHtml(c.customerName)}"
           style="padding:10px 14px;cursor:pointer;display:flex;align-items:center;
                  justify-content:space-between;border-bottom:1px solid var(--border-default);
                  transition:background 0.15s;font-size:13px;">
        <div>
          <span style="font-weight:600;color:var(--text-primary);">${Utils.escapeHtml(c.customerName)}</span>
        </div>
        <span style="font-family:monospace;font-size:12px;color:var(--text-muted);">${Utils.escapeHtml(c.customerMobile)}</span>
      </div>
    `).join('');
  } else {
    html = `
      <div style="padding:12px 14px;font-size:12px;color:var(--text-muted);text-align:center;">
        No customer found matching "${Utils.escapeHtml(query)}"
      </div>
    `;
  }

  // Add "Create New Customer" option at the bottom
  html += `
    <div class="ac-new-btn"
         style="padding:10px 14px;cursor:pointer;display:flex;align-items:center;gap:8px;
                background:rgba(99,102,241,0.12);color:var(--status-inprogress, #6366F1);font-weight:600;font-size:13px;
                border-top:1px solid var(--border-default);transition:background 0.15s;">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line>
      </svg>
      Create New Customer
    </div>
  `;

  autocompleteList.innerHTML = html;

  // Hover & click handlers for matching items
  autocompleteList.querySelectorAll('.ac-item').forEach(item => {
    item.addEventListener('mouseenter', () => item.style.background = 'var(--bg-surface-3)');
    item.addEventListener('mouseleave', () => item.style.background = '');
    item.addEventListener('mousedown', (e) => {
      e.preventDefault();
      selectCustomer(item.dataset.mobile, item.dataset.name);
    });
  });

  // Handler for "Create New Customer" option
  const newBtn = autocompleteList.querySelector('.ac-new-btn');
  if (newBtn) {
    newBtn.addEventListener('mouseenter', () => newBtn.style.background = 'rgba(99,102,241,0.22)');
    newBtn.addEventListener('mouseleave', () => newBtn.style.background = 'rgba(99,102,241,0.12)');
    newBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      hideAutocomplete();
      showNewCustomerBanner();
    });
  }

  autocompleteList.style.display = 'block';
}

function hideAutocomplete() {
  autocompleteList.style.display = 'none';
}

function selectCustomer(mobile, name) {
  fieldMobile.value = mobile;
  _selectedCustomer = { customerMobile: mobile, customerName: name };
  _customerValid = true;
  _isNewCustomer = false;
  lookupResult.innerHTML = `<div><strong>✓ ${Utils.escapeHtml(name)}</strong> — <span style="font-family:monospace;">${Utils.escapeHtml(mobile)}</span></div>`;
  lookupResult.classList.add('visible');
  document.getElementById('errCustomerMobile').classList.remove('visible');
  hideAutocomplete();
  hideNewCustomerBanner();
  updateCustomerClearBtn();
  updateOrderFooterSummary();
  checkPreviousMeasurements(mobile);
  checkCustomerDue(mobile);
  fieldDate.focus();
}

fieldMobile.addEventListener('blur', () => {
  // Small delay so mousedown on ac-item fires first
  setTimeout(hideAutocomplete, 150);
});

function updateOrderCreateCalculation() {
  const total = parseFloat(fieldTotal?.value || 0) || 0;
  const advance = parseFloat(fieldAdvance?.value || 0) || 0;
  const oldDue = _customerOldDue || 0;
  const grandTotal = total + oldDue;

  const combinedRow = document.getElementById('combinedTotalRow');
  const oldDueBadge = document.getElementById('oldDueHintBadge');

  if (oldDue > 0) {
    if (combinedRow) {
      combinedRow.style.display = 'flex';
      const sumThisOrder = document.getElementById('summaryThisOrder');
      const sumOldDue = document.getElementById('summaryOldDue');
      const sumTotalPayable = document.getElementById('summaryTotalPayable');
      if (sumThisOrder) sumThisOrder.textContent = `₹${total.toLocaleString('en-IN')}`;
      if (sumOldDue) sumOldDue.textContent = `₹${oldDue.toLocaleString('en-IN')}`;
      if (sumTotalPayable) sumTotalPayable.textContent = `₹${grandTotal.toLocaleString('en-IN')}`;
    }
    if (oldDueBadge) {
      oldDueBadge.style.display = 'inline-block';
      oldDueBadge.textContent = `+ ₹${oldDue.toLocaleString('en-IN')} Old Due`;
    }
  } else {
    if (combinedRow) combinedRow.style.display = 'none';
    if (oldDueBadge) oldDueBadge.style.display = 'none';
  }

  syncQuickAdvanceChipActive();
  updateOrderFooterSummary();

  if (total <= 0 && oldDue <= 0) {
    if (orderCreateFeedback) orderCreateFeedback.style.display = 'none';
    return;
  }

  const remainingBalance = Math.max(0, grandTotal - advance);
  const extraPaid = Math.max(0, advance - grandTotal);

  if (orderCreateFeedback) {
    orderCreateFeedback.style.display = 'block';
    const amountPrefix = oldDue > 0
      ? `Total Payable: <strong>₹${grandTotal.toLocaleString('en-IN')}</strong> (Order ₹${total.toLocaleString('en-IN')} + Old Due ₹${oldDue.toLocaleString('en-IN')})`
      : `Total Amount: <strong>₹${total.toLocaleString('en-IN')}</strong>`;

    if (extraPaid > 0) {
      orderCreateFeedback.style.background = 'var(--status-inprogress-bg, rgba(99,102,241,0.12))';
      orderCreateFeedback.style.color = 'var(--status-inprogress, #6366F1)';
      orderCreateFeedback.style.border = '1px solid var(--status-inprogress-border, rgba(99,102,241,0.3))';
      orderCreateFeedback.innerHTML = `${amountPrefix} &bull; 🌟 <strong>Fully Cleared (+₹${extraPaid.toLocaleString('en-IN')} Extra)</strong>`;
    } else if (remainingBalance === 0) {
      orderCreateFeedback.style.background = 'var(--status-completed-bg, rgba(16,185,129,0.12))';
      orderCreateFeedback.style.color = 'var(--status-completed, #10B981)';
      orderCreateFeedback.style.border = '1px solid var(--status-completed-border, rgba(16,185,129,0.3))';
      orderCreateFeedback.innerHTML = `${amountPrefix} &bull; ✓ <strong>Fully Settled &amp; Paid (₹0 Due)</strong>`;
    } else if (oldDue > 0) {
      orderCreateFeedback.style.background = 'var(--status-delayed-bg, rgba(239,68,68,0.12))';
      orderCreateFeedback.style.color = 'var(--status-delayed, #EF4444)';
      orderCreateFeedback.style.border = '1px solid var(--status-delayed-border, rgba(239,68,68,0.3))';
      orderCreateFeedback.innerHTML = `${amountPrefix} &bull; ⚠️ Total Balance Due: <strong>₹${remainingBalance.toLocaleString('en-IN')}</strong>`;
    } else {
      orderCreateFeedback.style.background = 'var(--status-pending-bg, rgba(245,158,11,0.12))';
      orderCreateFeedback.style.color = 'var(--status-pending, #D97706)';
      orderCreateFeedback.style.border = '1px solid var(--status-pending-border, rgba(245,158,11,0.3))';
      orderCreateFeedback.innerHTML = `${amountPrefix} &bull; ⚠️ Balance Due: <strong>₹${remainingBalance.toLocaleString('en-IN')}</strong>`;
    }
  }
}

fieldTotal?.addEventListener('input', () => {
  _hasSyncedTotalFromGarments = false;
  if (totalAutoSumHint) totalAutoSumHint.style.display = 'none';
  updateOrderCreateCalculation();
});
fieldAdvance?.addEventListener('input', updateOrderCreateCalculation);
fieldNewName?.addEventListener('input', updateOrderFooterSummary);

clearCustomerFieldBtn?.addEventListener('click', () => {
  fieldMobile.value = '';
  fieldMobile.dispatchEvent(new Event('input', { bubbles: true }));
  hideNewCustomerBanner();
  updateCustomerClearBtn();
  fieldMobile.focus();
});

quickDateChips?.addEventListener('click', (e) => {
  const chip = e.target.closest('.order-quick-chip[data-days]');
  if (!chip || !fieldDate) return;
  fieldDate.value = formatLocalDateOffset(chip.dataset.days);
  document.getElementById('errDeliveryDate')?.classList.remove('visible');
  syncQuickDateChipActive();
  updateOrderFooterSummary();
});

fieldDate?.addEventListener('change', () => {
  document.getElementById('errDeliveryDate')?.classList.remove('visible');
  syncQuickDateChipActive();
  updateOrderFooterSummary();
});
fieldDate?.addEventListener('input', syncQuickDateChipActive);

quickAdvanceChips?.addEventListener('click', (e) => {
  const chip = e.target.closest('.order-quick-chip[data-adv-mode]');
  if (!chip || !fieldAdvance) return;
  const mode = chip.dataset.advMode;
  const total = parseFloat(fieldTotal?.value || 0) || 0;
  if (mode === 'zero') {
    fieldAdvance.value = '0';
  } else if (mode === 'half') {
    if (total <= 0) {
      Toast.info('Enter Total Amount first');
      fieldTotal?.focus();
      return;
    }
    fieldAdvance.value = String(Math.round(total * 0.5));
  } else if (mode === 'full') {
    if (total <= 0) {
      Toast.info('Enter Total Amount first');
      fieldTotal?.focus();
      return;
    }
    fieldAdvance.value = String(total);
  } else if (mode === 'all_due') {
    if (total <= 0 && _customerOldDue <= 0) {
      fieldTotal?.focus();
      return;
    }
    fieldAdvance.value = String(total + (_customerOldDue || 0));
  }
  updateOrderCreateCalculation();
});

function resetGarmentPickerAndPanels() {
  garmentTypePicker?.querySelectorAll('.garment-checkbox').forEach(chk => { chk.checked = false; });
  garmentTypePicker?.querySelectorAll('.garment-chip').forEach(chip => chip.classList.remove('selected'));
  _customGarments = [];
  _loadedPanels = createEmptyPanelFlags();
  if (customGarmentInput) customGarmentInput.value = '';
  renderCustomGarmentTags();
  if (selectedGarmentsHint) selectedGarmentsHint.textContent = 'None selected (Standard order)';
  liningCombo?.setValue('');
  workTypeCombo?.setValue('');
  closeAllOrderCombos();
  _customerSavedSpecsMap = {};
  _isEditingSpecs = createEmptyPanelFlags();
  updateSavedSpecsHints();
  PANEL_GARMENT_TYPES.forEach(gType => {
    const cfg = GARMENT_PANEL_REFS[gType];
    if (cfg.editBtn) cfg.editBtn.style.display = 'none';
    if (cfg.saveBtn) cfg.saveBtn.style.display = 'none';
    if (cfg.closeBtn) cfg.closeBtn.style.display = 'none';
    if (cfg.badge) cfg.badge.style.display = 'none';
    if (cfg.panel) {
      cfg.panel.style.display = 'none';
      cfg.panel.classList.remove('specs-locked', 'specs-editing', 'is-collapsed');
      cfg.panel.querySelectorAll('input').forEach(inp => { inp.readOnly = false; inp.value = ''; });
    }
    updateMeasurementPanelStats(gType);
  });
  orderModalEl?.classList.remove('has-measurements');
  _garmentPricingState = {};
  _hasSyncedTotalFromGarments = false;
  if (garmentPricingCard) garmentPricingCard.style.display = 'none';
  if (garmentPricingList) garmentPricingList.innerHTML = '';
  if (totalAutoSumHint) totalAutoSumHint.style.display = 'none';
  syncMeasurementsWorkspace();
  updateOrderFooterSummary();
}

function openModal() {
  // Reset
  fieldMobile.value = '';
  fieldDate.value = '';
  fieldTotal.value = '';
  fieldAdvance.value = '';
  const fieldPayMode = document.getElementById('fieldPaymentMode');
  if (fieldPayMode) fieldPayMode.value = 'CASH';
  if (orderCreateFeedback) orderCreateFeedback.style.display = 'none';
  lookupResult.textContent = '';
  lookupResult.classList.remove('visible');
  _customerValid = false;
  _selectedCustomer = null;
  _isNewCustomer = false;
  hideAutocomplete();
  hideNewCustomerBanner();
  ['errCustomerMobile', 'errDeliveryDate', 'errTotalAmount', 'errNewCustomerName'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove('visible');
  });
  resetGarmentPickerAndPanels();
  hideCustomerDue();

  saveBtn.disabled = false;
  saveBtn.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
    Create Order`;
  // Set min date to local today
  fieldDate.min = formatLocalDateOffset(0);
  syncQuickDateChipActive();
  syncQuickAdvanceChipActive();
  updateCustomerClearBtn();
  updateOrderFooterSummary();

  modalBackdrop.classList.remove('hidden');
  fieldMobile.focus();
}

function closeModal() {
  modalBackdrop.classList.add('hidden');
  hideAutocomplete();
  hideCustomerDue();
  if (orderCreateFeedback) orderCreateFeedback.style.display = 'none';
  resetGarmentPickerAndPanels();
}

document.getElementById('newOrderBtn').addEventListener('click', openModal);
document.getElementById('orderModalCloseBtn').addEventListener('click', closeModal);
document.getElementById('orderCancelBtn').addEventListener('click', closeModal);
modalBackdrop.addEventListener('click', (e) => { if (e.target === modalBackdrop) closeModal(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || modalBackdrop.classList.contains('hidden')) return;
  if (autocompleteList.style.display === 'block') {
    hideAutocomplete();
    return;
  }
  closeModal();
});

/* ── Customer Mobile Autocomplete (live search as user types) ─────────── */
fieldMobile.addEventListener('keypress', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // Allow only digits, backspace, delete, arrow keys, tab
  if (!/[0-9]/.test(e.key) && !['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.key)) {
    e.preventDefault();
  }
});

fieldMobile.addEventListener('input', () => {
  // Strip any non-digit characters (e.g. paste)
  const cleaned = fieldMobile.value.replace(/\D/g, '').slice(0, 10);
  if (fieldMobile.value !== cleaned) fieldMobile.value = cleaned;

  clearTimeout(_lookupTimer);
  _customerValid = false;
  _selectedCustomer = null;
  lookupResult.classList.remove('visible');
  hideAutocomplete();
  hideCustomerDue();
  if (!_isNewCustomer) hideNewCustomerBanner();
  updateCustomerClearBtn();
  updateOrderFooterSummary();
  document.getElementById('errCustomerMobile').classList.remove('visible');

  const query = fieldMobile.value.trim();
  if (!query) {
    hideNewCustomerBanner();
    return;
  }

  _lookupTimer = setTimeout(async () => {
    try {
      const data = await Api.get(`${API.CUSTOMERS}?search=${encodeURIComponent(query)}&size=8`);
      const customers = data?.content ?? [];

      if (customers.length === 1 && customers[0].customerMobile === query) {
        // Exact single match → auto-select
        selectCustomer(customers[0].customerMobile, customers[0].customerName);
      } else if (customers.length > 0) {
        showAutocomplete(customers, query);
      } else {
        // No match found
        if (query.length === 10) {
          if (/^[6-9]\d{9}$/.test(query)) {
            // Exactly 10 valid digits typed & no match → show new customer name field directly
            hideAutocomplete();
            showNewCustomerBanner();
          } else {
            hideAutocomplete();
            hideNewCustomerBanner();
            document.getElementById('errCustomerMobile').textContent = 'Please enter a valid 10-digit Indian mobile number';
            document.getElementById('errCustomerMobile').classList.add('visible');
          }
        } else {
          // Fewer than 10 digits typed → show dropdown with "+ Create New Customer" option
          showAutocomplete([], query);
        }
      }
    } catch (_) {
      hideAutocomplete();
    }
  }, 250);
});

/* ── Save Order ───────────────────────────────────────────────────────── */
document.getElementById('orderSaveBtn').addEventListener('click', async () => {
  let valid = true;

  const mobile = fieldMobile.value.trim();

  if (!mobile || !/^[6-9]\d{9}$/.test(mobile)) {
    document.getElementById('errCustomerMobile').textContent = 'Please enter a valid 10-digit Indian mobile number';
    document.getElementById('errCustomerMobile').classList.add('visible');
    fieldMobile.focus();
    valid = false;
  } else if (_isNewCustomer) {
    const newName = fieldNewName.value.trim();
    if (!newName) {
      document.getElementById('errNewCustomerName').classList.add('visible');
      fieldNewName.focus();
      valid = false;
    } else {
      document.getElementById('errNewCustomerName').classList.remove('visible');
    }
  } else {
    // Case B: existing customer — must have been selected from dropdown
    if (!_customerValid) {
      document.getElementById('errCustomerMobile').textContent = 'Please select a valid customer from the dropdown';
      document.getElementById('errCustomerMobile').classList.add('visible');
      fieldMobile.focus();
      valid = false;
    } else {
      document.getElementById('errCustomerMobile').classList.remove('visible');
    }
  }

  // Validate delivery date (must be present and not in the past)
  const deliveryDate = fieldDate.value;
  const todayLocal = new Date();
  const todayStr = `${todayLocal.getFullYear()}-${String(todayLocal.getMonth() + 1).padStart(2, '0')}-${String(todayLocal.getDate()).padStart(2, '0')}`;
  if (!deliveryDate || deliveryDate < todayStr) {
    document.getElementById('errDeliveryDate').classList.add('visible');
    valid = false;
  } else {
    document.getElementById('errDeliveryDate').classList.remove('visible');
  }

  // Validate total & per-unit garment prices
  const selectedGarmentsForValidation = getSelectedGarmentTypes();
  for (const gType of selectedGarmentsForValidation) {
    const entry = getOrInitGarmentPricing(gType);
    const qty = Math.max(1, parseInt(entry.quantity, 10) || 1);
    for (let i = 0; i < qty; i++) {
      const raw = entry.unitPrices[i];
      if (raw != null && String(raw).trim() !== '') {
        const val = parseFloat(raw);
        if (Number.isNaN(val) || val < 0) {
          Toast.warning(`Enter a valid non-negative price for ${Utils.getGarmentMeta(gType).label} Unit #${i + 1}`);
          valid = false;
          break;
        }
      }
    }
    if (!valid) break;
  }

  const total = parseFloat(fieldTotal.value);
  if (isNaN(total) || total <= 0) {
    document.getElementById('errTotalAmount').classList.add('visible');
    valid = false;
  } else {
    document.getElementById('errTotalAmount').classList.remove('visible');
  }

  if (!valid) return;

  const advance = parseFloat(fieldAdvance.value) || 0;

  saveBtn.disabled = true;
  saveBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
      style="animation:spin 0.7s linear infinite;">
      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
    </svg> Saving…`;

  try {
    // If new customer → register them first
    if (_isNewCustomer) {
      const newName = fieldNewName.value.trim();
      await Api.post(API.CUSTOMERS, {
        customerMobile: mobile,
        customerName: newName,
      });
      Toast.info(`Customer "${newName}" registered`);
    }

    // Collect measurements for all selected garment types
    const selectedGarments = getSelectedGarmentTypes();
    const garmentTypeStr = selectedGarments.length > 0 ? selectedGarments.join(', ') : null;
    if (garmentTypeStr && garmentTypeStr.length > 50) {
      throw new Error('Combined garment types cannot exceed 50 characters.');
    }

    const collectPanelMeasurements = (panel) => {
      const m = {};
      if (!panel) return m;
      panel.querySelectorAll('input[data-key]').forEach(inp => {
        const val = inp.value.trim();
        if (val) m[inp.dataset.key] = val;
      });
      return m;
    };

    const garmentMeasurements = {};
    PANEL_GARMENT_TYPES.forEach(gType => {
      if (selectedGarments.includes(gType)) {
        const m = collectPanelMeasurements(GARMENT_PANEL_REFS[gType].panel);
        if (Object.keys(m).length > 0) garmentMeasurements[gType] = m;
      }
    });

    const lining = liningCombo ? liningCombo.getValue() : (fieldLining?.value?.trim() || null);
    const workType = workTypeCombo ? workTypeCombo.getValue() : (fieldWorkType?.value?.trim() || null);

    const garmentItemsPayload = selectedGarments.map(gType => {
      const entry = getOrInitGarmentPricing(gType);
      const qty = Math.max(1, Math.min(MAX_GARMENT_UI_QTY, parseInt(entry.quantity, 10) || 1));
      const unitPrices = Array.from({ length: qty }, (_, idx) => {
        const num = parseFloat(entry.unitPrices[idx]);
        return (!Number.isNaN(num) && num >= 0) ? Math.round(num * 100) / 100 : 0;
      });
      return {
        garmentType: gType,
        quantity: qty,
        unitPrices
      };
    });

    const selectedPayMode = document.getElementById('fieldPaymentMode')?.value || 'CASH';
    const payload = {
      customerMobile: mobile,
      deliveryDate: new Date(deliveryDate + 'T18:00:00').toISOString(),
      totalAmount: total,
      advanceAmount: advance,
      paymentMode: selectedPayMode,
    };
    if (garmentTypeStr) {
      payload.garmentType = garmentTypeStr;
      payload.garmentTypes = selectedGarments;
    }
    if (garmentItemsPayload.length > 0) {
      payload.garmentItems = garmentItemsPayload;
    }
    if (lining) payload.lining = lining;
    if (workType) payload.workType = workType;
    if (Object.keys(garmentMeasurements).length > 0) {
      payload.garmentMeasurements = garmentMeasurements;
      if (selectedGarments.length === 1 && garmentMeasurements[selectedGarments[0]]) {
        payload.measurements = garmentMeasurements[selectedGarments[0]];
      }
    }

    const order = await Api.post(API.ORDERS, payload);

    // Auto-sync saved measurement profiles for each garment type with specs
    if (mobile && Object.keys(garmentMeasurements).length > 0) {
      const customerName = _selectedCustomer?.customerName || document.getElementById('fieldNewCustomerName')?.value.trim() || 'Customer';
      for (const [gType, gMeas] of Object.entries(garmentMeasurements)) {
        try {
          await Api.post(API.MEASUREMENTS, {
            customerMobile: mobile,
            customerName: customerName,
            garmentType: gType,
            lining: lining,
            measurements: gMeas,
            notes: `Updated from Order ${order?.orderNumber || ''}`
          });
        } catch (cmErr) {
          console.warn(`Could not auto-sync customer measurement profile (${gType}):`, cmErr);
        }
      }
    }

    closeModal();
    Toast.success(`Order ${order.orderNumber} created & measurements saved!`);
    await Promise.all([loadStats(), loadOrders()]);
    // Auto-open the details modal for the just-created order
    if (order.id) window.viewOrder(order.id);
  } catch (err) {
    Toast.error(err?.message || 'Failed to create order');
    saveBtn.disabled = false;
    saveBtn.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
      Create Order`;
  }
});

/* ── Enter key in modal ───────────────────────────────────────────────── */
document.querySelector('.order-modal').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const target = e.target;
  if (!target || target.closest('.specs-editing, .ac-dropdown, button, a, select, textarea')) return;
  if (target.tagName !== 'INPUT') return;
  e.preventDefault();
  saveBtn.click();
});

/* ── Add spin keyframe if not already present ─────────────────────────── */
(function () {
  if (!document.getElementById('_orderSpinStyle')) {
    const s = document.createElement('style');
    s.id = '_orderSpinStyle';
    s.textContent = '@keyframes spin { to { transform: rotate(360deg); } }';
    document.head.appendChild(s);
  }
})();

/* ── Mobile Card Events & Bottom Nav ──────────────────────────────────── */
function closeAllOrderMobileMenus(exceptMenu = null) {
  document.querySelectorAll('.order-mcard-menu:not(.hidden)').forEach(menu => {
    if (menu !== exceptMenu) menu.classList.add('hidden');
  });
}

function bindMobileOrderUI() {
  if (typeof Sidebar !== 'undefined' && typeof Sidebar.bindBottomNav === 'function') {
    Sidebar.bindBottomNav(document.getElementById('orderBottomNav'));
  }

  const mobileSearchBtn = document.getElementById('mobileOrderSearchBtn');
  if (mobileSearchBtn && searchInput) {
    mobileSearchBtn.addEventListener('click', () => {
      searchInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => searchInput.focus(), 180);
    });
  }

  if (mobileCardsEl) {
    mobileCardsEl.addEventListener('click', e => {
      const moreBtn = e.target.closest('.order-mcard-more-btn');
      if (moreBtn) {
        e.stopPropagation();
        const menu = moreBtn.nextElementSibling;
        closeAllOrderMobileMenus(menu);
        menu?.classList.toggle('hidden');
        return;
      }

      const actionEl = e.target.closest('[data-action]');
      if (actionEl) {
        e.stopPropagation();
        closeAllOrderMobileMenus();
        const id = Number(actionEl.dataset.orderId);
        const orderNum = actionEl.dataset.orderNum || '';
        const action = actionEl.dataset.action;
        if (action === 'view' && id) window.viewOrder(id);
        else if (action === 'cancel' && id) cancelOrder(id, orderNum);
        else if (action === 'deliver' && id && typeof window.markAsDelivered === 'function') {
          window.markAsDelivered(id, orderNum);
        }
        return;
      }

      if (e.target.closest('a, button, .order-mcard-menu')) return;
      if (typeof Utils !== 'undefined' && Utils.hasTextSelection()) return;

      const card = e.target.closest('.order-mobile-card');
      if (card) {
        closeAllOrderMobileMenus();
        const id = Number(card.dataset.orderId);
        if (id) window.viewOrder(id);
      }
    });
  }

  document.addEventListener('click', e => {
    if (!e.target.closest('.order-mcard-more-wrap')) {
      closeAllOrderMobileMenus();
    }
  });
}

/* ── Init ─────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', async () => {
  if (!Router.protect([ROLES.ADMIN, ROLES.RECEPTION, ROLES.OPERATIONS_MANAGER, ROLES.PRODUCTION_EMPLOYEE])) return;

  Sidebar.init({ activePage: 'order' });
  Header.init({ title: 'Orders', subtitle: 'Order Management' });
  bindMobileOrderUI();

  if (Utils.isReadOnlyUser()) {
    const newBtn = document.getElementById('newOrderBtn') || document.querySelector('.page-header-actions .btn-primary');
    if (newBtn) newBtn.style.display = 'none';
  }

  await Promise.all([loadStats(), loadOrders()]);

  // ── Auto-polling & Focus Auto-refresh (silent, overlap-guarded) ────────────
  const refreshAllOrders = async (silent = false) => {
    if (_isRefreshingOrders) return;
    _isRefreshingOrders = true;
    try {
      await Promise.all([loadStats(silent), loadOrders(silent)]);
    } finally {
      _isRefreshingOrders = false;
    }
  };
  setInterval(() => {
    if (!document.hidden) refreshAllOrders(true);
  }, 10000);
  window.addEventListener('focus', () => {
    if (!document.hidden) refreshAllOrders(true);
  });

  // Check URL params to auto-open modal or filter search
  const params = new URLSearchParams(window.location.search);
  if (params.get('action') === 'new' || params.has('create') || params.has('new')) {
    openModal();
    const mob = params.get('mobile');
    if (mob) {
      fieldMobile.value = mob;
      fieldMobile.dispatchEvent(new Event('input'));
    }
  } else if (params.has('id')) {
    window.viewOrder(params.get('id'));
  } else if (params.has('search')) {
    currentSearch = params.get('search');
    if (searchInput) searchInput.value = currentSearch;
    await loadOrders();
  }
});

/* ── View Order Details Modal ─────────────────────────────────────────── */

const viewOrderCancelActionBtn = document.getElementById('viewOrderCancelActionBtn');

function closeViewModal() {
  document.getElementById('viewOrderModalBackdrop')?.classList.add('hidden');
  viewOrderCancelActionBtn?.classList.add('hidden');
}

document.getElementById('closeViewOrderModalBtn')?.addEventListener('click', closeViewModal);
document.getElementById('closeViewOrderModalFooterBtn')?.addEventListener('click', closeViewModal);
document.getElementById('viewOrderModalBackdrop')?.addEventListener('click', e => {
  if (e.target.id === 'viewOrderModalBackdrop') closeViewModal();
});

window.viewOrder = async function (id) {
  const modal = document.getElementById('viewOrderModalBackdrop');
  const body = document.getElementById('viewOrderModalBody');
  const title = document.getElementById('viewOrderNumber');
  const sub = document.getElementById('viewOrderSub');

  if (!modal || !body) return;

  viewOrderCancelActionBtn?.classList.add('hidden');
  body.innerHTML = `
    <div style="padding:40px;text-align:center;color:var(--text-muted);">
      <div class="spinner" style="margin:0 auto 12px;width:24px;height:24px;border:2px solid rgba(255,255,255,0.1);border-top-color:#888;border-radius:50%;animation:spin 0.7s linear infinite;"></div>
      Loading order details…
    </div>
  `;
  modal.classList.remove('hidden');

  try {
    const order = await Api.get(`${API.ORDERS}/${id}`);

    if (title) title.textContent = order.orderNumber || `#${order.id}`;
    if (sub) sub.textContent = `Registered on ${Utils.formatDate(order.orderDate || order.createdAt)}`;

    const stgBadge = statusBadge(order.status);
    const payBadge = paymentBadge(order.paymentStatus);
    const statusUpper = String(order.status || '').toUpperCase();
    const isCancelled = statusUpper === 'CANCELLED';
    const canCancel = !NON_CANCELLABLE_STATUSES.has(statusUpper);
    const isOps = isOperationsManager();

    const totalAmt = Number(order.totalAmount || 0);
    const advAmt = Number(order.advanceAmount || 0);
    const paidAmt = Number(order.paidAmount || 0);
    const refundAmt = Number(order.refundAmount || 0);
    const originalPaidAmt = paidAmt + refundAmt;
    const balAmt = isCancelled
      ? 0
      : (order.balanceAmount != null ? Math.max(0, Number(order.balanceAmount)) : Math.max(0, totalAmt - paidAmt));

    const unitSummary = Utils.getOrderGarmentUnitSummary(order);
    const deliverBtnLabel = unitSummary.hasPartialDelivery && unitSummary.remainingCount > 0
      ? `Deliver Remaining (${unitSummary.remainingCount} ${unitSummary.remainingCount === 1 ? 'Item' : 'Items'})`
      : 'Mark as Delivered';
    const garmentsHtml = Utils.buildViewOrderGarmentsHtml(order, { isOps });
    const financialsHtml = Utils.buildViewOrderFinancialsHtml(order, {
      isOps,
      canAddBalance: !Utils.isReadOnlyUser(),
      balWidgetPrefix: 'orderViewBal',
    });

    body.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:16px;">
        <!-- Status Row -->
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;background:var(--bg-surface-2);padding:12px 16px;border-radius:8px;border:1px solid var(--border-default);">
          <div>
            <div style="font-size:11px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;">Current Stage</div>
            <div style="margin-top:4px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">${stgBadge}${Utils.getPartialDeliveryBadgeHtml(order)}</div>
          </div>
          ${!isOps ? `
          <div style="text-align:right;">
            <div style="font-size:11px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;">Payment Status</div>
            <div style="margin-top:4px;">${payBadge}</div>
          </div>
          ` : ''}
        </div>

        ${isCancelled ? `
        <!-- Cancelled Order & Refund Data Banner -->
        <div class="cancelled-order-banner">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span style="font-size:13px;font-weight:700;color:var(--status-delayed, #EF4444);">✕ Order Cancelled</span>
            <span style="font-size:11px;color:var(--text-secondary);">Cancelled on ${Utils.formatDate(order.cancelledAt || order.updatedAt)}</span>
          </div>
          ${order.cancelReason ? `
            <div style="font-size:12px;color:var(--text-secondary);">
              Reason: <strong style="color:var(--text-primary);">${Utils.escapeHtml(order.cancelReason)}</strong>
            </div>
          ` : ''}
          ${!isOps ? `
            <div class="responsive-grid-3" style="padding-top:8px;border-top:1px dashed var(--status-delayed-border, rgba(239,68,68,0.3));text-align:center;">
              <div>
                <div style="font-size:10px;color:var(--text-muted);">Original Paid</div>
                <div style="font-weight:700;font-size:13px;color:var(--text-primary);margin-top:2px;">₹${originalPaidAmt.toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div style="font-size:10px;color:var(--text-muted);">Refunded${order.refundMode ? ` (${Utils.escapeHtml(order.refundMode)})` : ''}</div>
                <div style="font-weight:700;font-size:13px;color:${refundAmt > 0 ? 'var(--status-delayed, #EF4444)' : 'var(--text-secondary)'};margin-top:2px;">₹${refundAmt.toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div style="font-size:10px;color:var(--text-muted);">Net Retained</div>
                <div style="font-weight:700;font-size:13px;color:var(--status-completed, #10B981);margin-top:2px;">₹${paidAmt.toLocaleString('en-IN')}</div>
              </div>
            </div>
          ` : ''}
        </div>
        ` : ''}

        <!-- Production Stage Quick Changer (Floor Staff Only) -->
        ${Utils.canAdvanceProductionStage() ? `
        <div style="background:rgba(99,102,241,0.06);padding:14px 16px;border-radius:8px;border:1px solid rgba(99,102,241,0.2);">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
            <div style="font-size:11px;font-weight:700;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.5px;">Change Production Stage</div>
            <span style="font-size:11px;color:var(--text-muted);">Assigned: <strong style="color:var(--text-primary);">${Utils.escapeHtml(order.assignedEmployeeName || 'Unassigned')}</strong></span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <select id="quickStageSelect" class="order-form-input" style="flex:1;min-width:160px;height:38px;padding:6px 10px;font-size:13px;background:var(--bg-surface-2);color:var(--text-primary);border-radius:6px;border:1px solid var(--border-default);">
              ${(typeof StageRegistry !== 'undefined' ? StageRegistry.getAll() : []).map(s => `
                <option value="${Utils.escapeHtml(s.stageKey)}" ${s.stageKey === statusUpper ? 'selected' : ''}>${Utils.escapeHtml(s.title)}</option>
              `).join('')}
            </select>
            <select id="quickWorkerSelect" class="order-form-input" style="flex:1;min-width:160px;height:38px;padding:6px 10px;font-size:13px;background:var(--bg-surface-2);color:var(--text-primary);border-radius:6px;border:1px solid var(--border-default);">
              <option value="">-- Auto-assign Stage Worker --</option>
            </select>
            <button id="btnApplyStageChange" class="btn btn-primary" style="padding:8px 18px;height:38px;font-size:13px;white-space:nowrap;font-weight:600;cursor:pointer;">
              Update Stage
            </button>
          </div>
        </div>
        ` : ''}

        <!-- Customer Info -->
        <div style="background:var(--bg-surface-2);padding:14px 16px;border-radius:8px;border:1px solid var(--border-default);">
          <div style="font-size:11px;font-weight:600;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:8px;">Customer Information</div>
          <div class="responsive-grid-2">
            <div>
              <div style="font-size:11px;color:var(--text-muted);">Name</div>
              <div style="font-weight:600;font-size:14px;color:var(--text-primary);margin-top:2px;">${Utils.escapeHtml(order.customerName || 'Customer')}</div>
            </div>
            <div>
              <div style="font-size:11px;color:var(--text-muted);">Mobile Number</div>
              <div style="font-family:monospace;font-size:13px;color:var(--text-primary);margin-top:2px;">${Utils.escapeHtml(order.customerMobile || '—')}</div>
            </div>
          </div>
        </div>

        ${garmentsHtml}

        <!-- Dates -->
        <div class="responsive-grid-2">
          <div style="background:var(--bg-surface-2);padding:12px 16px;border-radius:8px;border:1px solid var(--border-default);">
            <div style="font-size:11px;color:var(--text-muted);">Order Date</div>
            <div style="font-weight:600;font-size:13px;color:var(--text-primary);margin-top:2px;">${Utils.formatDate(order.orderDate || order.createdAt)}</div>
          </div>
          <div style="background:var(--bg-surface-2);padding:12px 16px;border-radius:8px;border:1px solid var(--border-default);">
            <div style="font-size:11px;color:var(--text-muted);">Target Delivery Date</div>
            <div style="font-weight:600;font-size:13px;color:var(--status-completed);margin-top:2px;">${Utils.formatDate(order.deliveryDate)}</div>
          </div>
        </div>

        <!-- Financial Summary (hidden for Operations Managers) -->
        ${financialsHtml}

        ${order.status === 'READY_TO_DELIVERY' ? `
        <!-- Mark as Delivered Button -->
        <div style="margin-top:4px;">
          <button
            id="markDeliveredBtn"
            onclick="markAsDelivered(${order.id}, '${(order.orderNumber || '').replace(/'/g, "\\'")}')"
            style="
              width:100%;
              padding:13px 20px;
              background:linear-gradient(135deg,#16a34a,#15803d);
              color:#fff;
              border:none;
              border-radius:8px;
              font-size:14px;
              font-weight:600;
              font-family:inherit;
              cursor:pointer;
              display:flex;
              align-items:center;
              justify-content:center;
              gap:8px;
              letter-spacing:0.3px;
              transition:opacity 0.15s ease, transform 0.1s ease;
              box-shadow:0 2px 12px rgba(22,163,74,0.35);
            "
            onmouseover="this.style.opacity='0.88'"
            onmouseout="this.style.opacity='1'"
            onmousedown="this.style.transform='scale(0.98)'"
            onmouseup="this.style.transform=''"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 12l5 5L20 7"/>
            </svg>
            ${deliverBtnLabel}
          </button>
        </div>
        ` : order.status === 'DELIVERED' ? `
        <!-- Already Delivered Banner -->
        <div style="
          display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;
          padding:12px 16px;
          background:var(--status-completed-bg);
          border:1px solid var(--status-completed-border);
          border-radius:8px;
          color:var(--status-completed);
          font-size:13px;
          font-weight:600;
        ">
          <div style="display:flex;align-items:center;gap:8px;">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 12l5 5L20 7"/>
            </svg>
            Order Delivered Successfully
          </div>
          ${order.receiverName ? `
            <div style="font-size:12px;color:var(--text-secondary);font-weight:400;margin-top:2px;">
              Received by: <strong style="color:var(--text-primary);">${Utils.escapeHtml(order.receiverName)}</strong>
            </div>
          ` : ''}
        </div>
        ` : ''}
      </div>
    `;

    if (viewOrderCancelActionBtn) {
      viewOrderCancelActionBtn.classList.toggle('hidden', !canCancel);
      viewOrderCancelActionBtn.onclick = () => {
        window.openCancelOrderModal(order.id, { reopenViewModal: true });
      };
    }

    if (!isOps && !isCancelled && balAmt > 0 && !Utils.isReadOnlyUser()) {
      Utils.bindBalancePaymentForm(body, order, balAmt, async (orderId) => {
        await Promise.all([loadStats(), loadOrders()]);
        await window.viewOrder(orderId);
      }, 'orderViewBal');
    }

    // ── Wire up Stage Changer ───────────────────────────────────────────────
    const quickStageSelect = document.getElementById('quickStageSelect');
    const quickWorkerSelect = document.getElementById('quickWorkerSelect');
    const btnApplyStageChange = document.getElementById('btnApplyStageChange');

    if (quickStageSelect && quickWorkerSelect && btnApplyStageChange) {
      let emps = [];
      try {
        const res = await Api.get(`${API.EMPLOYEES}?size=100`);
        emps = res?.content ?? res?.data?.content ?? [];
      } catch (_) { }

      function updateWorkerDropdown(selectedKey) {
        const stageStaff = emps.filter(e => (e.stage || '').toUpperCase() === (selectedKey || '').toUpperCase() && e.isActive !== false);
        if (stageStaff.length > 0) {
          quickWorkerSelect.innerHTML = stageStaff.map(e => `
            <option value="${e.id}" data-name="${Utils.escapeHtml(e.fullName)}" ${e.id === order.assignedEmployeeId ? 'selected' : ''}>
              ${Utils.escapeHtml(e.fullName)} (${Utils.escapeHtml(e.employeeCode)})
            </option>
          `).join('');
        } else {
          quickWorkerSelect.innerHTML = `<option value="">-- No specific staff for stage --</option>` +
            emps.filter(e => e.isActive !== false && !['EMP-001', 'EMP-002', 'EMP-003', 'EMP-004'].includes(e.employeeCode)).map(e => `
              <option value="${e.id}" data-name="${Utils.escapeHtml(e.fullName)}">${Utils.escapeHtml(e.fullName)} (${Utils.escapeHtml(e.employeeCode)})</option>
            `).join('');
        }
      }

      updateWorkerDropdown(quickStageSelect.value);
      quickStageSelect.addEventListener('change', () => updateWorkerDropdown(quickStageSelect.value));

      btnApplyStageChange.addEventListener('click', async () => {
        const targetStage = quickStageSelect.value;
        const selectedWorkerOpt = quickWorkerSelect.options[quickWorkerSelect.selectedIndex];
        const assignedId = selectedWorkerOpt?.value ? Number(selectedWorkerOpt.value) : null;
        const assignedName = selectedWorkerOpt?.getAttribute('data-name') || null;

        Utils.setLoading(btnApplyStageChange, true, 'Updating...');
        try {
          await Api.put(`${API.ORDERS}/${order.id}/status`, {
            status: targetStage,
            assignedEmployeeId: assignedId,
            assignedEmployeeName: assignedName
          });
          Toast.success(`Production stage updated to ${targetStage}`);
          await Promise.all([loadStats(), loadOrders()]);
          window.viewOrder(order.id);
        } catch (err) {
          Toast.error(err?.message || 'Failed to update stage');
        } finally {
          Utils.setLoading(btnApplyStageChange, false);
        }
      });
    }

  } catch (err) {
    viewOrderCancelActionBtn?.classList.add('hidden');
    body.innerHTML = `
      <div style="padding:30px;text-align:center;color:var(--status-delayed, #EF4444);">
        Could not load order details. ${Utils.escapeHtml(err.message || '')}
      </div>
    `;
  }
};

/* ── Cancel Order & Refund Modal Logic ────────────────────────────────── */
let _cancelModalState = {
  order: null,
  paidAmt: 0,
  reopenViewModal: false,
  mode: 'FULL',
};

const cancelModalBackdrop = document.getElementById('cancelOrderModalBackdrop');
const cancelModalTitle = document.getElementById('cancelOrderModalTitle');
const cancelModalSub = document.getElementById('cancelOrderModalSub');
const cancelOrderMetaCard = document.getElementById('cancelOrderMetaCard');
const cancelRefundFinanceSection = document.getElementById('cancelRefundFinanceSection');
const cancelPaymentSummary = document.getElementById('cancelPaymentSummary');
const cancelRefundChoiceBox = document.getElementById('cancelRefundChoiceBox');
const refundChoiceGrid = document.getElementById('refundChoiceGrid');
const refundChoiceFullAmt = document.getElementById('refundChoiceFullAmt');
const cancelRefundInputsRow = document.getElementById('cancelRefundInputsRow');
const cancelRefundAmountInput = document.getElementById('cancelRefundAmountInput');
const cancelRefundModeGroup = document.getElementById('cancelRefundModeGroup');
const cancelRefundModeSelect = document.getElementById('cancelRefundModeSelect');
const cancelRetainedHint = document.getElementById('cancelRetainedHint');
const errCancelRefundAmount = document.getElementById('errCancelRefundAmount');
const cancelNoPaymentNotice = document.getElementById('cancelNoPaymentNotice');
const cancelOpsNotice = document.getElementById('cancelOpsNotice');
const cancelReasonInput = document.getElementById('cancelReasonInput');
const cancelReasonChips = document.getElementById('cancelReasonChips');
const confirmCancelOrderBtn = document.getElementById('confirmCancelOrderBtn');

function closeCancelOrderModal() {
  cancelModalBackdrop?.classList.add('hidden');
  _cancelModalState.order = null;
}

document.getElementById('closeCancelOrderModalBtn')?.addEventListener('click', closeCancelOrderModal);
document.getElementById('cancelOrderBackBtn')?.addEventListener('click', closeCancelOrderModal);
cancelModalBackdrop?.addEventListener('click', (e) => {
  if (e.target === cancelModalBackdrop) closeCancelOrderModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (cancelModalBackdrop && !cancelModalBackdrop.classList.contains('hidden')) {
    closeCancelOrderModal();
    return;
  }
  const viewModal = document.getElementById('viewOrderModalBackdrop');
  if (viewModal && !viewModal.classList.contains('hidden')) {
    closeViewModal();
  }
});

function updateCancelRetainedHint() {
  if (!cancelRetainedHint) return;
  const paid = _cancelModalState.paidAmt || 0;
  const raw = parseFloat(cancelRefundAmountInput?.value || '0');
  const refund = Number.isNaN(raw) ? 0 : Math.max(0, raw);
  const retained = Math.max(0, paid - refund);
  cancelRetainedHint.textContent = `Retained by shop: ₹${retained.toLocaleString('en-IN')}`;
}

function setRefundChoiceMode(mode, focusPartial = false) {
  _cancelModalState.mode = mode;
  errCancelRefundAmount?.classList.remove('visible');

  refundChoiceGrid?.querySelectorAll('.refund-choice-card').forEach(card => {
    const isMatch = card.dataset.refundMode === mode;
    card.classList.toggle('active', isMatch);
    const radio = card.querySelector('input[type="radio"]');
    if (radio) radio.checked = isMatch;
  });

  const paid = _cancelModalState.paidAmt || 0;
  if (mode === 'FULL') {
    if (cancelRefundInputsRow) cancelRefundInputsRow.style.display = 'grid';
    if (cancelRefundModeGroup) cancelRefundModeGroup.style.display = 'flex';
    if (cancelRefundAmountInput) {
      cancelRefundAmountInput.value = String(paid);
      cancelRefundAmountInput.readOnly = true;
    }
  } else if (mode === 'PARTIAL') {
    if (cancelRefundInputsRow) cancelRefundInputsRow.style.display = 'grid';
    if (cancelRefundModeGroup) cancelRefundModeGroup.style.display = 'flex';
    if (cancelRefundAmountInput) {
      cancelRefundAmountInput.readOnly = false;
      if (Number(cancelRefundAmountInput.value) === paid || Number(cancelRefundAmountInput.value) === 0) {
        cancelRefundAmountInput.value = '';
      }
      if (focusPartial) setTimeout(() => cancelRefundAmountInput.focus(), 40);
    }
  } else {
    if (cancelRefundInputsRow) cancelRefundInputsRow.style.display = 'none';
    if (cancelRefundAmountInput) {
      cancelRefundAmountInput.value = '0';
      cancelRefundAmountInput.readOnly = true;
    }
  }
  updateCancelRetainedHint();
}

refundChoiceGrid?.addEventListener('click', (e) => {
  const card = e.target.closest('.refund-choice-card[data-refund-mode]');
  if (!card) return;
  setRefundChoiceMode(card.dataset.refundMode, true);
});

cancelRefundAmountInput?.addEventListener('input', () => {
  errCancelRefundAmount?.classList.remove('visible');
  updateCancelRetainedHint();
});

cancelReasonChips?.addEventListener('click', (e) => {
  const chip = e.target.closest('.order-quick-chip[data-reason]');
  if (!chip || !cancelReasonInput) return;
  cancelReasonInput.value = chip.dataset.reason || '';
  cancelReasonChips.querySelectorAll('.order-quick-chip').forEach(btn => {
    btn.classList.toggle('active', btn === chip);
  });
});

cancelReasonInput?.addEventListener('input', () => {
  const cur = cancelReasonInput.value.trim().toLowerCase();
  cancelReasonChips?.querySelectorAll('.order-quick-chip[data-reason]').forEach(btn => {
    btn.classList.toggle('active', (btn.dataset.reason || '').toLowerCase() === cur);
  });
});

window.openCancelOrderModal = async function (orderId, opts = {}) {
  if (!cancelModalBackdrop) return;
  _cancelModalState = {
    order: null,
    paidAmt: 0,
    reopenViewModal: Boolean(opts.reopenViewModal),
    mode: 'FULL',
  };

  if (cancelReasonInput) cancelReasonInput.value = '';
  cancelReasonChips?.querySelectorAll('.order-quick-chip').forEach(btn => btn.classList.remove('active'));
  errCancelRefundAmount?.classList.remove('visible');
  if (confirmCancelOrderBtn) confirmCancelOrderBtn.disabled = true;

  if (cancelModalTitle) {
    const label = opts.orderNumFallback ? Utils.escapeHtml(opts.orderNumFallback) : `#${orderId}`;
    cancelModalTitle.innerHTML = `<span style="color:var(--status-delayed, #EF4444);">✕</span> Cancel Order ${label}`;
  }
  if (cancelModalSub) cancelModalSub.textContent = 'Loading latest order & payment details…';
  if (cancelOrderMetaCard) cancelOrderMetaCard.innerHTML = '<div style="color:var(--text-muted);">Loading…</div>';
  if (cancelRefundFinanceSection) cancelRefundFinanceSection.style.display = 'none';
  if (cancelOpsNotice) cancelOpsNotice.style.display = 'none';
  cancelModalBackdrop.classList.remove('hidden');

  try {
    const order = await Api.get(`${API.ORDERS}/${orderId}`);
    const statusUpper = String(order.status || '').toUpperCase();
    if (NON_CANCELLABLE_STATUSES.has(statusUpper)) {
      closeCancelOrderModal();
      Toast.error(`Order ${order.orderNumber || ''} cannot be cancelled (${order.status})`);
      return;
    }

    _cancelModalState.order = order;
    const isOps = isOperationsManager();
    const totalAmt = Number(order.totalAmount || 0);
    const paidAmt = Number(order.paidAmount || 0);
    _cancelModalState.paidAmt = paidAmt;

    if (cancelModalTitle) {
      cancelModalTitle.innerHTML = `<span style="color:var(--status-delayed, #EF4444);">✕</span> Cancel Order ${Utils.escapeHtml(order.orderNumber || `#${order.id}`)}`;
    }
    if (cancelModalSub) {
      cancelModalSub.textContent = isOps
        ? 'Confirm order cancellation and record reason'
        : (paidAmt > 0
          ? 'Choose how to refund the money already paid on this order'
          : 'No payment received yet — confirm cancellation');
    }

    if (cancelOrderMetaCard) {
      cancelOrderMetaCard.innerHTML = `
        <div class="cancel-meta-grid">
          <div>
            <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;">Customer</div>
            <div style="font-weight:700;color:var(--text-primary);margin-top:2px;">${Utils.escapeHtml(order.customerName || 'Customer')}</div>
            <div style="font-family:monospace;font-size:11px;color:var(--text-muted);">${Utils.escapeHtml(order.customerMobile || '—')}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;">Current Stage</div>
            <div style="margin-top:4px;">${statusBadge(order.status)}</div>
          </div>
        </div>
      `;
    }

    if (isOps) {
      if (cancelRefundFinanceSection) cancelRefundFinanceSection.style.display = 'none';
      if (cancelOpsNotice) cancelOpsNotice.style.display = 'block';
    } else {
      if (cancelOpsNotice) cancelOpsNotice.style.display = 'none';
      if (cancelRefundFinanceSection) cancelRefundFinanceSection.style.display = 'flex';

      const paymentHistoryChips = (Array.isArray(order.payments) && order.payments.length > 0)
        ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;padding-top:8px;border-top:1px dashed var(--border-default);">
            ${order.payments.map(p => `
              <span style="font-size:11px;padding:2px 8px;border-radius:9999px;background:var(--bg-surface-1);border:1px solid var(--border-default);color:var(--text-secondary);">
                ${Utils.escapeHtml(p.paymentType || 'PAY')}: ₹${Math.abs(Number(p.amount || 0)).toLocaleString('en-IN')} (${Utils.escapeHtml(p.paymentMethod || 'CASH')})
              </span>
            `).join('')}
          </div>`
        : '';

      if (cancelPaymentSummary) {
        cancelPaymentSummary.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
            <div>
              <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;">Order Total</div>
              <div style="font-weight:700;font-size:14px;color:var(--text-primary);">₹${totalAmt.toLocaleString('en-IN')}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;">Paid on This Order</div>
              <div style="font-weight:700;font-size:15px;color:${paidAmt > 0 ? 'var(--status-completed, #10B981)' : 'var(--text-muted)'};">₹${paidAmt.toLocaleString('en-IN')}</div>
            </div>
          </div>
          ${paymentHistoryChips}
        `;
      }

      if (paidAmt > 0) {
        if (cancelRefundChoiceBox) cancelRefundChoiceBox.style.display = 'flex';
        if (cancelNoPaymentNotice) cancelNoPaymentNotice.style.display = 'none';
        if (refundChoiceFullAmt) refundChoiceFullAmt.textContent = `₹${paidAmt.toLocaleString('en-IN')}`;
        if (cancelRefundAmountInput) cancelRefundAmountInput.max = String(paidAmt);

        const preferredMode = String(order.paymentMode || 'CASH').split(',')[0].trim().toUpperCase();
        if (cancelRefundModeSelect) {
          const hasOpt = Array.from(cancelRefundModeSelect.options).some(opt => opt.value === preferredMode);
          cancelRefundModeSelect.value = hasOpt ? preferredMode : 'CASH';
        }
        setRefundChoiceMode('FULL', false);
      } else {
        if (cancelRefundChoiceBox) cancelRefundChoiceBox.style.display = 'none';
        if (cancelNoPaymentNotice) cancelNoPaymentNotice.style.display = 'block';
        _cancelModalState.mode = 'NONE';
        if (cancelRefundAmountInput) cancelRefundAmountInput.value = '0';
      }
    }

    if (confirmCancelOrderBtn) confirmCancelOrderBtn.disabled = false;
  } catch (err) {
    closeCancelOrderModal();
    Toast.error(err?.message || 'Could not load order for cancellation');
  }
};

confirmCancelOrderBtn?.addEventListener('click', async () => {
  const order = _cancelModalState.order;
  if (!order) return;

  const isOps = isOperationsManager();
  const paidAmt = _cancelModalState.paidAmt || 0;
  let refundAmount = 0;
  let refundMode = null;

  if (!isOps && paidAmt > 0) {
    if (_cancelModalState.mode === 'FULL') {
      refundAmount = paidAmt;
      refundMode = cancelRefundModeSelect?.value || 'CASH';
    } else if (_cancelModalState.mode === 'PARTIAL') {
      const parsed = parseFloat(cancelRefundAmountInput?.value || '');
      if (Number.isNaN(parsed) || parsed <= 0 || parsed > paidAmt) {
        errCancelRefundAmount?.classList.add('visible');
        cancelRefundAmountInput?.focus();
        return;
      }
      refundAmount = Math.round(parsed * 100) / 100;
      refundMode = cancelRefundModeSelect?.value || 'CASH';
    } else {
      refundAmount = 0;
    }
  }

  const cancelReason = cancelReasonInput?.value?.trim() || null;

  Utils.setLoading(confirmCancelOrderBtn, true, 'Cancelling…');
  try {
    await Api.post(API.ORDER_CANCEL(order.id), {
      refundAmount,
      refundMode,
      cancelReason,
    });

    const reopenView = _cancelModalState.reopenViewModal ||
      !document.getElementById('viewOrderModalBackdrop')?.classList.contains('hidden');
    closeCancelOrderModal();

    if (!isOps && refundAmount > 0) {
      Toast.success(`Order ${order.orderNumber} cancelled • Refund ₹${refundAmount.toLocaleString('en-IN')} (${refundMode})`);
    } else {
      Toast.success(`Order ${order.orderNumber} cancelled`);
    }

    await Promise.all([loadStats(), loadOrders()]);
    if (reopenView) {
      await window.viewOrder(order.id);
    }
  } catch (err) {
    Toast.error(err?.message || 'Could not cancel this order');
  } finally {
    Utils.setLoading(confirmCancelOrderBtn, false);
  }
});

/* ── Mark as Delivered Modal Logic ────────────────────────────────────── */
let _activeDeliveryOrder = null;
let _orderDeliveryUnitCtrl = null;
let _orderDeliveryAmountEdited = false;

const dlvModalBackdrop = document.getElementById('deliveryConfirmModalBackdrop');
const dlvCloseBtn = document.getElementById('closeDeliveryConfirmModalBtn');
const dlvCancelBtn = document.getElementById('cancelDeliveryConfirmBtn');
const dlvSubmitBtn = document.getElementById('submitDeliveryConfirmBtn');

function closeDeliveryConfirmModal() {
  if (dlvModalBackdrop) dlvModalBackdrop.classList.add('hidden');
  const feedbackEl = document.getElementById('dlvOrderLiveFeedback');
  if (feedbackEl) feedbackEl.style.display = 'none';
  _activeDeliveryOrder = null;
  _orderDeliveryUnitCtrl = null;
  _orderDeliveryAmountEdited = false;
}

function getOrderDeliverySettlementOpts() {
  if (!_activeDeliveryOrder) return null;
  return {
    total: Number(_activeDeliveryOrder.totalAmount || 0),
    priorDiscount: Number(_activeDeliveryOrder.discountAmount || 0),
    alreadyPaid: Number(_activeDeliveryOrder.paidAmount || 0),
    isOps: isOperationsManager(),
    unitSelection: _orderDeliveryUnitCtrl ? _orderDeliveryUnitCtrl.getState() : null,
    amountInput: document.getElementById('dlvAmountPaid'),
    modeSelect: document.getElementById('dlvPaymentMode'),
    balanceEl: document.getElementById('dlvBalanceSummary'),
    sectionPillEl: document.getElementById('dlvOrderSectionPill'),
    unitSectionPillEl: document.getElementById('dlvOrderUnitSectionPill'),
    settlementPillEl: document.getElementById('dlvOrderSettlementPill'),
    chipContainer: document.getElementById('dlvOrderQuickChips'),
    feedbackEl: document.getElementById('dlvOrderLiveFeedback'),
    payModeContainer: document.getElementById('dlvPaymentModeContainer'),
    footerSummaryEl: document.getElementById('dlvOrderFooterSummary'),
    confirmBtnEl: dlvSubmitBtn,
    confirmBtnLabelEl: document.getElementById('submitDeliveryConfirmLabel'),
  };
}

function updateOrderDeliveryCalculation() {
  const opts = getOrderDeliverySettlementOpts();
  if (!opts) return;
  Utils.updateDeliverySettlement(opts);
}

document.getElementById('dlvAmountPaid')?.addEventListener('input', () => {
  _orderDeliveryAmountEdited = true;
  updateOrderDeliveryCalculation();
});
document.getElementById('dlvPaymentMode')?.addEventListener('change', updateOrderDeliveryCalculation);
document.getElementById('dlvOrderQuickChips')?.querySelectorAll('[data-dlv-amt-mode]').forEach(btn => {
  btn.addEventListener('click', () => {
    const opts = getOrderDeliverySettlementOpts();
    if (!opts) return;
    _orderDeliveryAmountEdited = true;
    Utils.applyDeliveryQuickChip(btn.getAttribute('data-dlv-amt-mode'), opts);
    updateOrderDeliveryCalculation();
  });
});

dlvCloseBtn?.addEventListener('click', closeDeliveryConfirmModal);
dlvCancelBtn?.addEventListener('click', closeDeliveryConfirmModal);
dlvModalBackdrop?.addEventListener('click', (e) => {
  if (e.target === dlvModalBackdrop) closeDeliveryConfirmModal();
});

dlvSubmitBtn?.addEventListener('click', async () => {
  if (!_activeDeliveryOrder) return;
  const orderId = _activeDeliveryOrder.id;
  const orderNum = _activeDeliveryOrder.orderNumber || `#${orderId}`;

  const receiverInput = document.getElementById('dlvReceiverName');
  const errReceiver = document.getElementById('errDlvReceiverName');
  const amountInput = document.getElementById('dlvAmountPaid');
  const modeSelect = document.getElementById('dlvPaymentMode');

  const receiverName = receiverInput?.value.trim() || '';
  if (!receiverName) {
    if (errReceiver) errReceiver.style.display = 'block';
    receiverInput?.focus();
    return;
  }
  if (errReceiver) errReceiver.style.display = 'none';

  const selState = _orderDeliveryUnitCtrl ? _orderDeliveryUnitCtrl.getState() : null;
  if (selState && selState.selectedCount === 0) {
    Toast.warning('Please select at least one garment unit to deliver.');
    return;
  }

  const amountPaidVal = parseFloat(amountInput?.value || 0) || 0;
  const paymentMode = modeSelect?.value || 'CASH';
  const isPartialUnitHandover = Boolean(selState && !selState.allRemainingSelected);

  Utils.setLoading(dlvSubmitBtn, true, 'Confirming...');
  try {
    const payload = {
      receiverName: receiverName
    };
    if (!isPartialUnitHandover) {
      payload.status = 'DELIVERED';
    }
    if (selState && selState.deliveredItemsPayload?.length > 0) {
      payload.deliveredItems = selState.deliveredItemsPayload;
    }
    if (amountPaidVal > 0) {
      payload.finalPayment = String(amountPaidVal);
      payload.paymentMode = paymentMode;
    }

    const updatedOrder = await Api.put(`${API.ORDERS}/${orderId}/status`, payload);
    const deliveredNow = selState ? selState.selectedCount : 0;
    const isNowDelivered = String(updatedOrder?.status || '').toUpperCase() === 'DELIVERED';
    Toast.success(
      isNowDelivered
        ? `Order ${orderNum} marked as Delivered to ${receiverName}! 🎉`
        : `Delivered ${deliveredNow} unit${deliveredNow === 1 ? '' : 's'} of ${orderNum} to ${receiverName}!`
    );
    closeDeliveryConfirmModal();

    await Promise.all([
      window.viewOrder(orderId),
      loadStats(),
      loadOrders()
    ]);
  } catch (err) {
    Toast.error(err?.message || 'Could not complete delivery');
  } finally {
    Utils.setLoading(dlvSubmitBtn, false);
    updateOrderDeliveryCalculation();
  }
});

window.markAsDelivered = async function (id, orderNum) {
  try {
    const order = await Api.get(`${API.ORDERS}/${id}`);
    _activeDeliveryOrder = order;
    _orderDeliveryUnitCtrl = null;
    _orderDeliveryAmountEdited = false;

    const totalAmt = Number(order.totalAmount || 0);
    const paidAmt = Number(order.paidAmount || 0);
    const balAmt = order.balanceAmount != null ? Math.max(0, Number(order.balanceAmount)) : Math.max(0, totalAmt - paidAmt);
    const isOps = isOperationsManager();

    const subEl = document.getElementById('dlvConfirmSubtitle');
    if (subEl) subEl.textContent = `${order.orderNumber || `#${order.id}`} • Receiver verification & final settlement`;

    const custEl = document.getElementById('dlvCustomerSummary');
    if (custEl) custEl.textContent = `${order.customerName || '—'} (${order.customerMobile || '—'})`;

    const totEl = document.getElementById('dlvTotalSummary');
    if (totEl) totEl.textContent = `₹${totalAmt.toLocaleString('en-IN')}`;

    const pdEl = document.getElementById('dlvPaidSummary');
    if (pdEl) pdEl.textContent = `₹${paidAmt.toLocaleString('en-IN')}`;

    const balEl = document.getElementById('dlvBalanceSummary');
    if (balEl) balEl.textContent = `₹${balAmt.toLocaleString('en-IN')}`;

    const receiverInput = document.getElementById('dlvReceiverName');
    if (receiverInput) {
      receiverInput.value = order.customerName || '';
    }
    const errReceiver = document.getElementById('errDlvReceiverName');
    if (errReceiver) errReceiver.style.display = 'none';

    const amountInput = document.getElementById('dlvAmountPaid');
    const amountHelp = document.getElementById('dlvAmountHelp');
    if (amountInput) {
      amountInput.value = (!isOps && balAmt > 0) ? balAmt : '';
    }
    if (amountHelp) {
      amountHelp.textContent = balAmt > 0 ? `Due: ₹${balAmt.toLocaleString('en-IN')}` : 'Fully Paid';
    }

    const modeSelect = document.getElementById('dlvPaymentMode');
    const ordMode = String(order.paymentMode || 'CASH').toUpperCase();
    if (modeSelect && ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'].includes(ordMode)) {
      modeSelect.value = ordMode;
    }

    // Separate garment units selector (shown when order has > 1 garment unit)
    const unitSection = document.getElementById('dlvOrderUnitSection');
    const unitBody = document.getElementById('dlvOrderUnitSelectorBody');
    const settlementStep = document.getElementById('dlvOrderSettlementStepBadge');
    const unitSummary = Utils.getOrderGarmentUnitSummary(order);
    const showUnits = unitSummary.isMultiUnit && unitSummary.remainingCount > 0;

    if (unitSection && unitBody) {
      if (showUnits) {
        unitBody.innerHTML = Utils.buildDeliveryUnitSelectorHtml(order, 'dlvOrderUnit');
        unitSection.style.display = 'flex';
        if (settlementStep) settlementStep.textContent = '3';
        _orderDeliveryUnitCtrl = Utils.bindDeliveryUnitSelector(unitBody, order, (selState) => {
          if (!isOps && !_orderDeliveryAmountEdited && amountInput) {
            const calc = Utils.updateDeliverySettlement({ ...getOrderDeliverySettlementOpts(), unitSelection: selState });
            if (selState.selectedCount > 0 && calc.dueBeforeDelivery > 0) {
              amountInput.value = String(calc.selectedSuggested);
            } else if (selState.selectedCount === 0) {
              amountInput.value = '0';
            }
          }
          updateOrderDeliveryCalculation();
        }, 'dlvOrderUnit');
      } else {
        unitSection.style.display = 'none';
        unitBody.innerHTML = '';
        if (settlementStep) settlementStep.textContent = '2';
      }
    }

    const summaryGrid = document.getElementById('dlvOrderSummaryGrid');
    if (summaryGrid) summaryGrid.style.display = isOps ? 'none' : '';

    const sectionPill = document.getElementById('dlvOrderSectionPill');
    if (sectionPill) sectionPill.style.display = isOps ? 'none' : '';

    const settlementSection = document.getElementById('dlvOrderSettlementSection');
    if (settlementSection) settlementSection.style.display = isOps ? 'none' : '';

    updateOrderDeliveryCalculation();

    if (dlvModalBackdrop) {
      dlvModalBackdrop.classList.remove('hidden');
      setTimeout(() => receiverInput?.focus(), 150);
    }
  } catch (err) {
    Toast.error('Could not load order details for delivery');
  }
};
