/**
 * Ritham ERP — Delivery Management Controller (delivery.js)
 *
 * Two-tab page:
 *  - "Ready to Deliver" — orders with status FINAL_PACKAGING or COMPLETED
 *  - "Completed Orders" — orders with status DELIVERED
 *
 * API calls:
 *  - GET  /api/orders?search={STATUS}&size=500
 *  - PUT  /api/orders/{id}/status  { status: "DELIVERED" }
 */

'use strict';

/* ── State ──────────────────────────────────────────────────────────────── */
let activeTab = 'ready';   // 'ready' | 'delivered'
let allOrders = [];
let filteredOrders = [];
let searchQuery = '';
let payFilterMode = 'ALL';
let dlvCurrentPage = 1;
let dlvPageSize = 10;
let _searchTimer = null;
let _isRefreshingDlv = false;
let _dlvHasLoaded = false;
let _dlvStatsLoaded = false;

/* ── DOM refs ───────────────────────────────────────────────────────────── */
const tableBody = document.getElementById('dlvTableBody');
const mobileCardsEl = document.getElementById('dlvMobileCards');
const paginationEl = document.getElementById('dlvPagination');
const tableHead = document.getElementById('tableHead');
const tableTitle = document.getElementById('tableTitle');
const tableSubtitle = document.getElementById('tableSubtitle');
const countLabel = document.getElementById('deliveryCountLabel');
const searchInput = document.getElementById('dlvSearch');

/* ── Status helpers ─────────────────────────────────────────────────────── */
const STAGE_LABELS = {
  READY_TO_DELIVERY: 'Ready to Delivery',
  FINAL_PACKAGING: 'Ready to Delivery',
  COMPLETED: 'Ready',
  DELIVERY: 'Delivered',
  DELIVERED: 'Delivered',
  FINAL_IRONING: 'Final Ironing',
  QUALITY_CHECK: 'Quality Check',
  DESIGNING: 'Designing',
  LINING: 'Lining',
  HAND_MACHINE_WORK: 'Hand / Machine',
  INITIAL_IRONING: 'Initial Ironing',
  CUTTING: 'Cutting',
  STRETCHING: 'Stretching',
  STITCHING: 'Stitching',
  HEMMING: 'Hemming',
};

const STAGE_CLS = {
  READY_TO_DELIVERY: 'badge-dlv-indigo',
  FINAL_PACKAGING: 'badge-dlv-indigo',
  COMPLETED: 'badge-dlv-amber',
  DELIVERY: 'badge-dlv-green',
  DELIVERED: 'badge-dlv-green',
};

const PAY_LABELS = { PAID: 'Paid', ADVANCE: 'Partial', PARTIAL: 'Partial', PENDING: 'Unpaid', REFUNDED: 'Refunded', PARTIALLY_REFUNDED: 'Partial Refund' };
const PAY_CLS = { PAID: 'badge-dlv-green', ADVANCE: 'badge-dlv-amber', PARTIAL: 'badge-dlv-amber', PENDING: 'badge-dlv-red', REFUNDED: 'badge-dlv-indigo', PARTIALLY_REFUNDED: 'badge-dlv-amber' };

const MODE_LABELS = { CASH: '💵 Cash', UPI: '📱 UPI', CARD: '💳 Card', BANK_TRANSFER: '🏦 Transfer', SPLIT: '🔀 Split' };

function stageLabel(s) { return (typeof StageRegistry !== 'undefined' ? StageRegistry.getStageTitle(s) : null) || STAGE_LABELS[s] || (s || '—').replace(/_/g, ' '); }
function stageCls(s) { return STAGE_CLS[s] || 'badge-dlv-amber'; }
function payLabel(s) { return PAY_LABELS[s] || s || '—'; }
function payCls(s) { return PAY_CLS[s] || 'badge-dlv-amber'; }
function modeLabel(m) { return MODE_LABELS[m] || m || '💵 Cash'; }

/* ── Load Stats ─────────────────────────────────────────────────────────── */
async function loadStats(silent = false) {
  try {
    const [rReady, rDeliv] = await Promise.allSettled([
      Api.get(`${API.ORDERS}?status=READY_TO_DELIVERY&size=1`),
      Api.get(`${API.ORDERS}?status=DELIVERED&size=1`),
    ]);

    if (rReady.status === 'fulfilled') {
      const readyCount = Number(rReady.value?.totalElements ?? (rReady.value?.content?.length || 0));
      document.getElementById('statReady').textContent = readyCount;
      document.getElementById('tabReadyBadge').textContent = readyCount;
    } else if (!silent || !_dlvStatsLoaded) {
      document.getElementById('statReady').textContent = 0;
      document.getElementById('tabReadyBadge').textContent = 0;
    }

    if (rDeliv.status === 'fulfilled') {
      const delivCount = Number(rDeliv.value?.totalElements ?? (rDeliv.value?.content?.length || 0));
      document.getElementById('statDelivered').textContent = delivCount;
      document.getElementById('tabDeliveredBadge').textContent = delivCount;
    } else if (!silent || !_dlvStatsLoaded) {
      document.getElementById('statDelivered').textContent = 0;
      document.getElementById('tabDeliveredBadge').textContent = 0;
    }

    if (rReady.status === 'fulfilled' || rDeliv.status === 'fulfilled') {
      _dlvStatsLoaded = true;
    }
  } catch (_) { /* silent — keep prior values */ }
}

/* ── Load Orders ────────────────────────────────────────────────────────── */
async function loadOrders(silent = false) {
  if (!silent || !_dlvHasLoaded) {
    renderLoading();
  }
  try {
    if (activeTab === 'ready') {
      const r = await Api.get(`${API.ORDERS}?status=READY_TO_DELIVERY&size=500&sort=deliveryDate,asc`);
      const seen = new Set();
      allOrders = (r?.content ?? []).filter(o => {
        if (!o || seen.has(o.id)) return false;
        // Strictly exclude orders that have been marked DELIVERED or CANCELLED
        if (o.status === 'DELIVERED' || o.status === 'DELIVERY' || o.status === 'CANCELLED') return false;
        seen.add(o.id);
        return true;
      }).sort((a, b) => new Date(a.deliveryDate || 0) - new Date(b.deliveryDate || 0));
    } else {
      const r = await Api.get(`${API.ORDERS}?status=DELIVERED&size=500&sortBy=updatedAt&sortDir=desc`);
      const seen = new Set();
      allOrders = (r?.content ?? [])
        .filter(o => {
          if (!o || seen.has(o.id)) return false;
          // Strictly include delivered orders
          if (o.status !== 'DELIVERED' && o.status !== 'DELIVERY') return false;
          seen.add(o.id);
          return true;
        })
        // Arrange completed orders by last delivered first
        .sort((a, b) => {
          const timeA = new Date(a.updatedAt || a.deliveryDate || a.createdAt || 0).getTime();
          const timeB = new Date(b.updatedAt || b.deliveryDate || b.createdAt || 0).getTime();
          return timeB - timeA;
        });
    }
    _dlvHasLoaded = true;
    applySearch();
    updateLabels();
  } catch (err) {
    if (!silent || !_dlvHasLoaded) {
      renderError('Could not load orders. Please refresh.');
    }
  }
}

/* ── Search & Payment Filter ────────────────────────────────────────────── */
function matchesPaymentFilter(o) {
  if (!payFilterMode || payFilterMode === 'ALL') return true;
  const st = String(o.paymentStatus || '').toUpperCase();
  if (payFilterMode === 'PAID') return st === 'PAID';
  if (payFilterMode === 'PARTIAL') return st === 'PARTIAL' || st === 'ADVANCE';
  if (payFilterMode === 'UNPAID') return st === 'PENDING' || st === 'UNPAID';
  return true;
}

function applySearch() {
  const q = searchQuery.toLowerCase();
  filteredOrders = allOrders.filter(o => {
    if (!matchesPaymentFilter(o)) return false;
    if (!q) return true;
    return (o.orderNumber || '').toLowerCase().includes(q) ||
      (o.customerName || '').toLowerCase().includes(q) ||
      (o.customerMobile || '').includes(q);
  });
  renderTable(filteredOrders);
}

let _dlvSearchInteracted = false;

['focus', 'pointerdown', 'keydown', 'paste'].forEach(evt => {
  searchInput?.addEventListener(evt, () => { _dlvSearchInteracted = true; });
});

function clearBrowserSearchAutofill() {
  if (!searchInput) return;
  let isWebkitAutofill = false;
  try { isWebkitAutofill = searchInput.matches(':-webkit-autofill'); } catch (_) { }
  if ((!_dlvSearchInteracted && searchInput.value) || isWebkitAutofill) {
    searchInput.value = '';
    searchQuery = '';
  }
}

searchInput?.addEventListener('input', () => {
  let isWebkitAutofill = false;
  try { isWebkitAutofill = searchInput.matches(':-webkit-autofill'); } catch (_) { }
  if ((!_dlvSearchInteracted && searchInput.value) || isWebkitAutofill) {
    searchInput.value = '';
    if (searchQuery) {
      searchQuery = '';
      dlvCurrentPage = 1;
      applySearch();
      updateLabels();
    }
    return;
  }
  clearTimeout(_searchTimer);
  _searchTimer = setTimeout(() => {
    searchQuery = searchInput.value.trim();
    dlvCurrentPage = 1;
    applySearch();
    updateLabels();
  }, 300);
});

document.getElementById('dlvPayFilter')?.addEventListener('change', e => {
  payFilterMode = e.target.value || 'ALL';
  dlvCurrentPage = 1;
  applySearch();
  updateLabels();
});

/* ── Labels ─────────────────────────────────────────────────────────────── */
function updateLabels() {
  const count = filteredOrders.length;
  const archiveActions = document.getElementById('dlvArchiveActions');
  const btnDeleteOld = document.getElementById('btnDeleteOld');
  const user = Storage.getUser();
  const isAdmin = user && (user.role === ROLES.ADMIN || user.role === 'ROLE_ADMIN');

  if (activeTab === 'ready') {
    countLabel.textContent = `${count} order${count !== 1 ? 's' : ''} ready for delivery`;
    tableTitle.textContent = 'Ready to Deliver';
    tableSubtitle.textContent = 'Orders packaged and awaiting customer dispatch';
    if (archiveActions) archiveActions.style.display = 'none';
  } else {
    countLabel.textContent = `${count} order${count !== 1 ? 's' : ''} delivered`;
    tableTitle.textContent = 'Completed Orders';
    tableSubtitle.textContent = 'Orders successfully handed to customers';
    if (archiveActions) archiveActions.style.display = 'flex';
    if (btnDeleteOld) btnDeleteOld.style.display = isAdmin ? 'inline-flex' : 'none';
  }
}


/* ── Render helpers ─────────────────────────────────────────────────────── */
function renderLoading() {
  const loaderHtml = `
    <div style="display:inline-flex;align-items:center;gap:8px;color:var(--text-muted);font-size:13px;">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           style="animation:dlvSpin 0.7s linear infinite;">
        <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
      </svg>
      Loading orders…
    </div>
  `;
  tableBody.innerHTML = `<tr><td colspan="8" style="padding:48px;text-align:center;">${loaderHtml}</td></tr>`;
  if (mobileCardsEl) {
    mobileCardsEl.innerHTML = `<div class="dlv-mobile-state-card">${loaderHtml}</div>`;
  }
  if (paginationEl) paginationEl.innerHTML = '';
}

function isOperationsManager() {
  const role = Auth.getRole();
  return role === ROLES.OPERATIONS_MANAGER || role === 'ROLE_OPERATIONS_MANAGER' || role === 'OPERATIONS_MANAGER';
}

function renderError(msg) {
  const errHtml = `
    <div class="dlv-empty">
      <svg class="dlv-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
      <h3>Failed to load</h3>
      <p>${msg}</p>
    </div>
  `;
  tableBody.innerHTML = `<tr><td colspan="8">${errHtml}</td></tr>`;
  if (mobileCardsEl) {
    mobileCardsEl.innerHTML = `<div class="dlv-mobile-state-card">${errHtml}</div>`;
  }
  if (paginationEl) paginationEl.innerHTML = '';
}

function modeChipText(m) {
  const map = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', BANK_TRANSFER: 'Transfer' };
  return map[m] || 'Cash';
}

function buildDeliveryViewData(o, today, isOps) {
  const orderNum = o.orderNumber || `#${o.id}`;
  const custName = o.customerName || '—';
  const custMobile = o.customerMobile || '—';
  const telDigits = custMobile !== '—' ? custMobile.replace(/[^\d+]/g, '') : '';
  const totalAmt = Number(o.totalAmount || 0);
  const paidAmt = Number(o.paidAmount || 0);
  const balAmt = Math.max(0, totalAmt - paidAmt);

  let dateStr = '—', dateCls = '';
  if (activeTab === 'ready') {
    const delivDate = o.deliveryDate ? new Date(o.deliveryDate) : null;
    if (delivDate) {
      const diff = Math.floor((delivDate - today) / 86400000);
      dateStr = delivDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
      if (diff < 0) {
        dateCls = 'dlv-date-overdue';
        dateStr += ` (${Math.abs(diff)}d late)`;
      } else if (diff === 0) {
        dateCls = 'dlv-date-today';
        dateStr += ' (Today)';
      } else if (diff <= 2) {
        dateCls = 'dlv-date-soon';
      }
    }
  } else {
    const delivDate = o.updatedAt ? new Date(o.updatedAt) : (o.deliveryDate ? new Date(o.deliveryDate) : null);
    if (delivDate) {
      const isToday = delivDate.toDateString() === today.toDateString();
      const timePart = delivDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      dateStr = isToday
        ? `Today, ${timePart}`
        : delivDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    }
  }

  return {
    id: o.id,
    order: o,
    orderNum,
    safeOrderNum: orderNum.replace(/'/g, "\\'"),
    custName,
    custMobile,
    telDigits,
    totalAmt,
    balAmt,
    dateStr,
    dateCls,
    isOps,
  };
}

function renderMobileDeliveryCard(v) {
  const o = v.order;
  const escapedNum = Utils.escapeHtml(v.orderNum);
  const stageBadgeHtml = activeTab === 'ready'
    ? `<span class="dlv-badge ${stageCls(o.status)}">${Utils.escapeHtml(stageLabel(o.status))}</span>`
    : `<span class="dlv-stamp"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg> Delivered</span>`;

  const garmentHtml = Utils.parseGarmentTypes(o).length > 0
    ? Utils.renderGarmentBadgesHtml(o, { fontSize: '11px', padding: '3px 9px' })
    : '';

  const modeSvg = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>`;

  return `
    <article class="dlv-mobile-card" data-id="${v.id}">
      <div class="dlv-mcard-top">
        <span class="dlv-mcard-id-pill">${escapedNum}</span>
        <div class="dlv-mcard-more-wrap">
          <button type="button" class="dlv-mcard-more-btn" aria-label="Delivery options for ${escapedNum}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="12" cy="5" r="1.8"></circle>
              <circle cx="12" cy="12" r="1.8"></circle>
              <circle cx="12" cy="19" r="1.8"></circle>
            </svg>
          </button>
          <div class="dlv-mcard-menu hidden" role="menu">
            <button type="button" class="dlv-mcard-menu-item" role="menuitem" data-dlv-action="view" data-id="${v.id}">
              View Order Details
            </button>
            ${v.telDigits ? `
              <a class="dlv-mcard-menu-item" role="menuitem" href="tel:${Utils.escapeHtml(v.telDigits)}">
                Call Customer
              </a>
            ` : ''}
            ${activeTab === 'ready' && !v.isOps ? `
              <button type="button" class="dlv-mcard-menu-item" role="menuitem" data-dlv-action="deliver" data-id="${v.id}" data-num="${escapedNum}">
                Mark Delivered
              </button>
            ` : ''}
          </div>
        </div>
      </div>

      <div class="dlv-mcard-cust-row">
        <div class="dlv-mcard-cust">
          <div class="dlv-mcard-name-row">
            <span class="dlv-mcard-person-icon" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
            </span>
            <span class="dlv-mcard-cust-name">${Utils.escapeHtml(v.custName)}</span>
          </div>
          <div class="dlv-mcard-mobile">${Utils.escapeHtml(v.custMobile)}</div>
        </div>
        <div class="dlv-mcard-stage-wrap">${stageBadgeHtml}</div>
      </div>

      <div class="dlv-mcard-mid-row">
        <span class="dlv-mcard-date">
          <span class="dlv-mcard-date-icon" aria-hidden="true">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
          </span>
          <span class="${v.dateCls}">${Utils.escapeHtml(v.dateStr)}</span>
        </span>
        ${!v.isOps ? `
          <div class="dlv-mcard-price">
            <span class="dlv-mcard-amount">₹${v.totalAmt.toLocaleString('en-IN')}</span>
            ${activeTab === 'ready' && v.balAmt > 0 ? `<span class="dlv-mcard-bal">Bal: ₹${v.balAmt.toLocaleString('en-IN')}</span>` : ''}
          </div>
          <div class="dlv-mcard-pay-group">
            <span class="dlv-badge ${payCls(o.paymentStatus)}">${Utils.escapeHtml(payLabel(o.paymentStatus))}</span>
            <span class="dlv-mcard-mode-chip">${modeSvg}<span>${Utils.escapeHtml(modeChipText(o.paymentMode))}</span></span>
          </div>
        ` : ''}
      </div>

      <div class="dlv-mcard-footer">
        <div class="dlv-mcard-garments">
          ${garmentHtml}
          ${Utils.getPartialDeliveryBadgeHtml(o)}
          ${activeTab === 'delivered' && o.receiverName ? `<span class="dlv-mcard-receiver">Received: <strong>${Utils.escapeHtml(o.receiverName)}</strong></span>` : ''}
        </div>
        <div class="dlv-mcard-actions">
          <button type="button" class="dlv-mcard-view-btn" data-dlv-action="view" data-id="${v.id}">
            View
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </button>
          ${activeTab === 'ready' && !v.isOps ? `
            <button type="button" class="dlv-deliver-btn dlv-mcard-deliver-btn" data-dlv-action="deliver" data-id="${v.id}" data-num="${escapedNum}">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 12l5 5L20 7"/>
              </svg>
              Mark Delivered
            </button>
          ` : ''}
        </div>
      </div>
    </article>
  `;
}

/* ── Set Table Headers ──────────────────────────────────────────────────── */
function setTableHead() {
  const isOps = isOperationsManager();
  if (activeTab === 'ready') {
    tableHead.innerHTML = `
      <th>#</th>
      <th>Order No.</th>
      <th>Customer</th>
      <th>Delivery Date</th>
      ${!isOps ? '<th>Amount</th>' : ''}
      <th>Stage</th>
      ${!isOps ? '<th>Payment</th>' : ''}
      <th style="text-align:right;">Action</th>
    `;
  } else {
    tableHead.innerHTML = `
      <th>#</th>
      <th>Order No.</th>
      <th>Customer</th>
      <th>Delivered On</th>
      ${!isOps ? '<th>Amount</th>' : ''}
      ${!isOps ? '<th>Payment</th>' : ''}
      <th style="text-align:right;">Details</th>
    `;
  }
}

/* ── Render Table & Mobile Cards ────────────────────────────────────────── */
function renderTable(orders) {
  setTableHead();
  const isOps = isOperationsManager();
  const colSpan = activeTab === 'ready' ? (isOps ? 6 : 8) : (isOps ? 5 : 7);

  if (!orders.length) {
    const emptyMsg = activeTab === 'ready'
      ? 'No orders are ready for delivery yet. Orders appear here when they reach Ready to Delivery stage.'
      : 'No delivered orders yet. Mark orders as delivered from the "Ready to Deliver" tab.';

    const emptyIcon = activeTab === 'ready'
      ? `<rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/>
         <circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>`
      : `<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>`;

    const emptyHtml = `
      <div class="dlv-empty">
        <svg class="dlv-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          ${emptyIcon}
        </svg>
        <h3>${searchQuery ? `No results for "${Utils.escapeHtml(searchQuery)}"` : (activeTab === 'ready' ? 'No orders ready' : 'No delivered orders')}</h3>
        <p>${searchQuery ? 'Try a different search term.' : emptyMsg}</p>
      </div>
    `;
    tableBody.innerHTML = `<tr><td colspan="${colSpan}">${emptyHtml}</td></tr>`;
    if (mobileCardsEl) {
      mobileCardsEl.innerHTML = `<div class="dlv-mobile-state-card">${emptyHtml}</div>`;
    }
    if (paginationEl) paginationEl.innerHTML = '';
    return;
  }

  const totalItems = orders.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / dlvPageSize));
  if (dlvCurrentPage > totalPages) dlvCurrentPage = totalPages;
  if (dlvCurrentPage < 1) dlvCurrentPage = 1;
  const startIdx = (dlvCurrentPage - 1) * dlvPageSize;
  const pageOrders = orders.slice(startIdx, startIdx + dlvPageSize);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const views = pageOrders.map(o => buildDeliveryViewData(o, today, isOps));

  tableBody.innerHTML = views.map((v, i) => {
    const o = v.order;
    const rowNum = startIdx + i + 1;

    if (activeTab === 'ready') {
      return `
        <tr>
          <td style="font-size:12px;color:var(--text-muted);">${rowNum}</td>
          <td>
            <span class="dlv-order-num">${Utils.escapeHtml(v.orderNum)}</span>
            ${(o.garmentType || Utils.getPartialDeliveryBadgeHtml(o)) ? `<div style="margin-top:3px;display:flex;flex-wrap:wrap;gap:4px;">${Utils.renderGarmentBadgesHtml(o, { fontSize: '10px', padding: '2px 6px' })}${Utils.getPartialDeliveryBadgeHtml(o)}</div>` : ''}
          </td>
          <td>
            <div class="dlv-cust-name">${Utils.escapeHtml(v.custName)}</div>
            <div class="dlv-cust-mobile">${Utils.escapeHtml(v.custMobile)}</div>
          </td>
          <td><span class="${v.dateCls}">${v.dateStr}</span></td>
          ${!isOps ? `
            <td>
              <div class="dlv-amount">₹${v.totalAmt.toLocaleString('en-IN')}</div>
              ${v.balAmt > 0 ? `<div class="dlv-balance">Bal: ₹${v.balAmt.toLocaleString('en-IN')}</div>` : ''}
            </td>
          ` : ''}
          <td><span class="dlv-badge ${stageCls(o.status)}">${stageLabel(o.status)}</span></td>
          ${!isOps ? `
            <td>
              <span class="dlv-badge ${payCls(o.paymentStatus)}">${payLabel(o.paymentStatus)}</span>
              <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">${modeLabel(o.paymentMode)}</div>
            </td>
          ` : ''}
          <td style="text-align:right;">
            <div style="display:flex;gap:6px;justify-content:flex-end;align-items:center;">
              <button class="btn btn-ghost btn-sm" onclick="viewDeliveryOrder(${o.id})">View</button>
              <button class="dlv-deliver-btn" id="dlv-btn-${o.id}"
                      onclick="markAsDelivered(${o.id}, '${v.safeOrderNum}')">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M5 12l5 5L20 7"/>
                </svg>
                Mark Delivered
              </button>
            </div>
          </td>
        </tr>
      `;
    } else {
      return `
        <tr>
          <td style="font-size:12px;color:var(--text-muted);">${rowNum}</td>
          <td>
            <span class="dlv-order-num">${Utils.escapeHtml(v.orderNum)}</span>
            ${(o.garmentType || Utils.getPartialDeliveryBadgeHtml(o)) ? `<div style="margin-top:3px;display:flex;flex-wrap:wrap;gap:4px;">${Utils.renderGarmentBadgesHtml(o, { fontSize: '10px', padding: '2px 6px' })}${Utils.getPartialDeliveryBadgeHtml(o)}</div>` : ''}
          </td>
          <td>
            <div class="dlv-cust-name">${Utils.escapeHtml(v.custName)}</div>
            <div class="dlv-cust-mobile">${Utils.escapeHtml(v.custMobile)}</div>
            ${o.receiverName ? `<div style="font-size:11px;color:var(--text-secondary);margin-top:2px;">Received by: <strong style="color:var(--text-primary);">${Utils.escapeHtml(o.receiverName)}</strong></div>` : ''}
          </td>
          <td>
            <div class="dlv-stamp">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M5 12l5 5L20 7"/>
              </svg>
              ${v.dateStr}
            </div>
          </td>
          ${!isOps ? `<td><div class="dlv-amount">₹${v.totalAmt.toLocaleString('en-IN')}</div></td>` : ''}
          ${!isOps ? `
            <td>
              <span class="dlv-badge ${payCls(o.paymentStatus)}">${payLabel(o.paymentStatus)}</span>
              <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">${modeLabel(o.paymentMode)}</div>
            </td>
          ` : ''}
          <td style="text-align:right;">
            <button class="btn btn-ghost btn-sm" onclick="viewDeliveryOrder(${o.id})">View</button>
          </td>
        </tr>
      `;
    }
  }).join('');

  if (mobileCardsEl) {
    mobileCardsEl.innerHTML = views.map(renderMobileDeliveryCard).join('');
  }

  if (paginationEl && typeof Utils.renderPagination === 'function') {
    Utils.renderPagination(paginationEl, {
      currentPage: dlvCurrentPage,
      totalPages,
      totalItems,
      pageSize: dlvPageSize,
      itemLabel: 'orders',
      pageSizeOptions: [5, 10, 15, 25, 50],
      onPageChange: (nextPage) => {
        dlvCurrentPage = nextPage;
        renderTable(filteredOrders);
      },
      onPageSizeChange: (nextSize) => {
        dlvPageSize = nextSize;
        dlvCurrentPage = 1;
        renderTable(filteredOrders);
      },
      scrollTarget: '#content',
    });
  }
}

/* ── Tab Switching ──────────────────────────────────────────────────────── */
document.getElementById('dlvTabs').addEventListener('click', e => {
  const btn = e.target.closest('.dlv-tab');
  if (!btn) return;
  const tab = btn.dataset.tab;
  if (tab === activeTab) return;

  activeTab = tab;
  document.querySelectorAll('.dlv-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');

  // Reset search, payment filter, & page
  searchQuery = '';
  searchInput.value = '';
  payFilterMode = 'ALL';
  const paySelect = document.getElementById('dlvPayFilter');
  if (paySelect) paySelect.value = 'ALL';
  dlvCurrentPage = 1;

  loadOrders();
});

/* ── Delivery Payment Collection Modal ──────────────────────────────────── */

// State for current delivery action
let _deliveryState = {
  id: null,
  orderNum: '',
  total: 0,
  paid: 0,
  customerName: '',
  order: null,
  unitCtrl: null,
  amountEdited: false,
};

const payModalBackdrop = document.getElementById('deliveryPayModalBackdrop');

function closePayModal() {
  payModalBackdrop?.classList.add('hidden');
  const amtInput = document.getElementById('dlvPayAmount');
  if (amtInput) amtInput.value = '';
  const errEl = document.getElementById('dlvPayError');
  if (errEl) errEl.style.display = 'none';
  const recInput = document.getElementById('dlvModalReceiverName');
  if (recInput) recInput.value = '';
  const recErr = document.getElementById('dlvReceiverError');
  if (recErr) recErr.style.display = 'none';
  const feedbackEl = document.getElementById('dlvLiveFeedback');
  if (feedbackEl) feedbackEl.style.display = 'none';
  _deliveryState.unitCtrl = null;
  _deliveryState.amountEdited = false;
}

function getDeliverySettlementOpts() {
  return {
    total: _deliveryState.total,
    priorDiscount: Number(_deliveryState.order?.discountAmount || 0),
    alreadyPaid: _deliveryState.paid,
    isOps: isOperationsManager(),
    unitSelection: _deliveryState.unitCtrl ? _deliveryState.unitCtrl.getState() : null,
    amountInput: document.getElementById('dlvPayAmount'),
    modeSelect: document.getElementById('dlvPayMode'),
    balanceEl: document.getElementById('dlvPayBalance'),
    sectionPillEl: document.getElementById('dlvPaySectionPill'),
    unitSectionPillEl: document.getElementById('dlvUnitSectionPill'),
    settlementPillEl: document.getElementById('dlvPaySettlementPill'),
    chipContainer: document.getElementById('dlvQuickAmountChips'),
    feedbackEl: document.getElementById('dlvLiveFeedback'),
    payModeContainer: document.getElementById('dlvPaymentModeContainer'),
    footerSummaryEl: document.getElementById('dlvPayFooterSummary'),
    confirmBtnEl: document.getElementById('dlvPayConfirmBtn'),
    confirmBtnLabelEl: document.getElementById('dlvPayConfirmLabel'),
  };
}

function updateDeliveryCalculation() {
  Utils.updateDeliverySettlement(getDeliverySettlementOpts());
}

document.getElementById('dlvPayAmount')?.addEventListener('input', () => {
  _deliveryState.amountEdited = true;
  updateDeliveryCalculation();
});
document.getElementById('dlvPayMode')?.addEventListener('change', updateDeliveryCalculation);
document.getElementById('dlvQuickAmountChips')?.querySelectorAll('[data-dlv-amt-mode]').forEach(btn => {
  btn.addEventListener('click', () => {
    _deliveryState.amountEdited = true;
    Utils.applyDeliveryQuickChip(btn.getAttribute('data-dlv-amt-mode'), getDeliverySettlementOpts());
    updateDeliveryCalculation();
  });
});

document.getElementById('closePayModalBtn')?.addEventListener('click', closePayModal);
payModalBackdrop?.addEventListener('click', e => {
  if (e.target === payModalBackdrop) closePayModal();
});

document.getElementById('dlvPayCancelBtn')?.addEventListener('click', closePayModal);

document.getElementById('dlvPayConfirmBtn')?.addEventListener('click', async () => {
  const receiverInput = document.getElementById('dlvModalReceiverName');
  const recErrEl = document.getElementById('dlvReceiverError');
  const amountInput = document.getElementById('dlvPayAmount');
  const errEl = document.getElementById('dlvPayError');
  const confirmBtn = document.getElementById('dlvPayConfirmBtn');

  const receiverName = receiverInput?.value.trim() || '';
  if (!receiverName) {
    if (recErrEl) recErrEl.style.display = 'block';
    receiverInput?.focus();
    return;
  }
  if (recErrEl) recErrEl.style.display = 'none';

  const selState = _deliveryState.unitCtrl ? _deliveryState.unitCtrl.getState() : null;
  if (selState && selState.selectedCount === 0) {
    if (errEl) {
      errEl.textContent = 'Please select at least one garment unit to deliver.';
      errEl.style.display = 'block';
    }
    return;
  }

  const rawAmt = amountInput?.value.trim();
  const amt = parseFloat(rawAmt || 0) || 0;

  if (amt < 0) {
    errEl.textContent = 'Please enter a valid amount (0 or more).';
    errEl.style.display = 'block';
    amountInput?.focus();
    return;
  }
  errEl.style.display = 'none';

  const isPartialUnitHandover = Boolean(selState && !selState.allRemainingSelected);

  // Lock UI
  confirmBtn.disabled = true;
  confirmBtn.textContent = 'Processing…';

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
    if (amt > 0) {
      payload.finalPayment = String(amt);
      payload.paymentMode = document.getElementById('dlvPayMode')?.value || 'CASH';
    }

    const updatedOrder = await Api.put(`${API.ORDERS}/${_deliveryState.id}/status`, payload);

    const deliveredNow = selState ? selState.selectedCount : 0;
    const isNowDelivered = String(updatedOrder?.status || '').toUpperCase() === 'DELIVERED';

    Toast.success(
      isNowDelivered
        ? `Order ${_deliveryState.orderNum} delivered to ${receiverName}! 🎉`
        : `Delivered ${deliveredNow} unit${deliveredNow === 1 ? '' : 's'} of ${_deliveryState.orderNum} to ${receiverName}!`
    );
    closePayModal();

    if (isNowDelivered) {
      allOrders = allOrders.filter(o => o.id !== _deliveryState.id);
    } else if (updatedOrder && updatedOrder.id) {
      allOrders = allOrders.map(o => (o.id === updatedOrder.id ? updatedOrder : o));
    }
    applySearch();
    updateLabels();

    await refresh();
  } catch (err) {
    Toast.error(err?.message || 'Could not update delivery status');
    confirmBtn.disabled = false;
    confirmBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg><span id="dlvPayConfirmLabel">Confirm Delivery</span>`;
    updateDeliveryCalculation();
  }
});

/* ── Mark as Delivered — opens payment modal ────────────────────────────── */
window.markAsDelivered = async function (id, orderNum, totalAmt, paidAmt) {
  let orderObj = allOrders.find(o => Number(o.id) === Number(id)) || null;
  let total = Number(totalAmt || orderObj?.totalAmount || 0);
  let paid = Number(paidAmt || orderObj?.paidAmount || 0);
  let custName = orderObj?.customerName || '';
  let orderPayMode = orderObj?.paymentMode ? String(orderObj.paymentMode).toUpperCase() : 'CASH';

  try {
    const order = await Api.get(`${API.ORDERS}/${id}`);
    orderObj = order;
    total = Number(order.totalAmount || 0);
    paid = Number(order.paidAmount || 0);
    custName = order.customerName || '';
    if (order.paymentMode) orderPayMode = String(order.paymentMode).toUpperCase();
  } catch (_) { /* use provided or fallback */ }

  const balance = orderObj?.balanceAmount != null ? Math.max(0, Number(orderObj.balanceAmount)) : Math.max(0, total - paid);

  _deliveryState = {
    id,
    orderNum,
    total,
    paid,
    customerName: custName,
    order: orderObj,
    unitCtrl: null,
    amountEdited: false,
  };

  // Populate modal
  document.getElementById('dlvPayOrderNum').textContent = orderNum;
  document.getElementById('dlvPayTotal').textContent = `₹${total.toLocaleString('en-IN')}`;
  document.getElementById('dlvPayAlreadyPaid').textContent = `₹${paid.toLocaleString('en-IN')}`;
  document.getElementById('dlvPayBalance').textContent = `₹${balance.toLocaleString('en-IN')}`;

  const receiverInput = document.getElementById('dlvModalReceiverName');
  if (receiverInput) {
    receiverInput.value = custName || '';
  }
  const recErr = document.getElementById('dlvReceiverError');
  if (recErr) recErr.style.display = 'none';

  const isOps = isOperationsManager();

  const amountInput = document.getElementById('dlvPayAmount');
  if (amountInput) {
    amountInput.value = (!isOps && balance > 0) ? balance : '';
  }

  const modeSelect = document.getElementById('dlvPayMode');
  if (modeSelect && ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'].includes(orderPayMode)) {
    modeSelect.value = orderPayMode;
  }

  const payErr = document.getElementById('dlvPayError');
  if (payErr) payErr.style.display = 'none';

  const confirmBtn = document.getElementById('dlvPayConfirmBtn');
  if (confirmBtn) {
    confirmBtn.disabled = false;
    confirmBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg><span id="dlvPayConfirmLabel">Confirm Delivery</span>`;
  }

  // Unit Selector Section (shown when order has > 1 garment piece)
  const unitSection = document.getElementById('dlvUnitSection');
  const unitBody = document.getElementById('dlvUnitSelectorBody');
  const settlementStep = document.getElementById('dlvSettlementStepBadge');
  const unitSummary = Utils.getOrderGarmentUnitSummary(orderObj);
  const showUnits = unitSummary.isMultiUnit && unitSummary.remainingCount > 0;

  if (unitSection && unitBody) {
    if (showUnits) {
      unitBody.innerHTML = Utils.buildDeliveryUnitSelectorHtml(orderObj, 'dlvUnit');
      unitSection.style.display = 'flex';
      if (settlementStep) settlementStep.textContent = '3';
      _deliveryState.unitCtrl = Utils.bindDeliveryUnitSelector(unitBody, orderObj, (selState) => {
        if (!isOps && !_deliveryState.amountEdited && amountInput) {
          const calc = Utils.updateDeliverySettlement({ ...getDeliverySettlementOpts(), unitSelection: selState });
          if (selState.selectedCount > 0 && calc.dueBeforeDelivery > 0) {
            amountInput.value = String(calc.selectedSuggested);
          } else if (selState.selectedCount === 0) {
            amountInput.value = '0';
          }
        }
        updateDeliveryCalculation();
      }, 'dlvUnit');
    } else {
      unitSection.style.display = 'none';
      unitBody.innerHTML = '';
      if (settlementStep) settlementStep.textContent = '2';
    }
  }

  const paySummary = document.getElementById('dlvPaySummaryGrid');
  if (paySummary) paySummary.style.display = isOps ? 'none' : '';

  const sectionPill = document.getElementById('dlvPaySectionPill');
  if (sectionPill) sectionPill.style.display = isOps ? 'none' : '';

  const settlementSection = document.getElementById('dlvSettlementSection');
  if (settlementSection) settlementSection.style.display = isOps ? 'none' : '';

  // Informative banner if already fully paid (hidden for Ops)
  const nothingDue = document.getElementById('dlvPayNothingDue');
  if (nothingDue) {
    nothingDue.style.display = (!isOps && balance <= 0) ? 'flex' : 'none';
  }

  updateDeliveryCalculation();

  payModalBackdrop?.classList.remove('hidden');
  setTimeout(() => receiverInput?.focus(), 100);
};

/* ── View Order Detail Modal ────────────────────────────────────────────── */
const viewModalBackdrop = document.getElementById('viewModalBackdrop');
const viewModalBody = document.getElementById('viewModalBody');
const viewModalTitle = document.getElementById('viewModalOrderNum');
const viewModalSub = document.getElementById('viewModalSub');

function closeViewModal() {
  viewModalBackdrop?.classList.add('hidden');
}

document.getElementById('closeViewModalBtn')?.addEventListener('click', closeViewModal);
document.getElementById('closeViewModalFooterBtn')?.addEventListener('click', closeViewModal);
viewModalBackdrop?.addEventListener('click', e => {
  if (e.target === viewModalBackdrop) closeViewModal();
});

window.viewDeliveryOrder = async function (id) {
  if (!viewModalBackdrop || !viewModalBody) return;

  viewModalBody.innerHTML = `
    <div style="padding:40px;text-align:center;color:var(--text-muted);">
      <div style="margin:0 auto 12px;width:24px;height:24px;border:2px solid rgba(255,255,255,0.1);border-top-color:#888;border-radius:50%;animation:dlvSpin 0.7s linear infinite;"></div>
      Loading order details…
    </div>
  `;
  viewModalBackdrop.classList.remove('hidden');

  try {
    const order = await Api.get(`${API.ORDERS}/${id}`);
    const totalAmt = Number(order.totalAmount || 0);
    const paidAmt = Number(order.paidAmount || 0);
    const isCancelled = String(order.status || '').toUpperCase() === 'CANCELLED';
    const balAmt = isCancelled ? 0 : (order.balanceAmount != null ? Math.max(0, Number(order.balanceAmount)) : Math.max(0, totalAmt - paidAmt));
    const isDelivered = order.status === 'DELIVERED';
    const isOps = isOperationsManager();
    const canAddBalance = !isOps && !Utils.isReadOnlyUser() && !isCancelled && balAmt > 0;
    const unitSummary = Utils.getOrderGarmentUnitSummary(order);
    const deliverBtnLabel = unitSummary.hasPartialDelivery && unitSummary.remainingCount > 0
      ? `Deliver Remaining (${unitSummary.remainingCount} ${unitSummary.remainingCount === 1 ? 'Item' : 'Items'})`
      : 'Mark as Delivered';

    if (viewModalTitle) viewModalTitle.textContent = order.orderNumber || `#${order.id}`;
    if (viewModalSub) viewModalSub.textContent = `Registered on ${Utils.formatDate(order.orderDate || order.createdAt)}`;

    const safeOrderNum = (order.orderNumber || '').replace(/'/g, "\\'");
    const garmentsHtml = Utils.buildViewOrderGarmentsHtml(order, { isOps });
    const financialsHtml = Utils.buildViewOrderFinancialsHtml(order, {
      isOps,
      canAddBalance,
      balWidgetPrefix: 'dlvViewBal',
      modeLabelFn: modeLabel,
    });

    viewModalBody.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px;">

        <!-- Stage + Payment Row -->
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;
                    background:var(--bg-surface-2);padding:12px 16px;border-radius:8px;
                    border:1px solid var(--border-default);">
          <div>
            <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;">Stage</div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="dlv-badge ${stageCls(order.status)}">${stageLabel(order.status)}</span>
              ${Utils.getPartialDeliveryBadgeHtml(order)}
            </div>
          </div>
          ${!isOps ? `
          <div style="text-align:right;">
            <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;">Payment</div>
            <span class="dlv-badge ${payCls(order.paymentStatus)}">${payLabel(order.paymentStatus)}</span>
          </div>
          ` : ''}
        </div>

        <!-- Customer -->
        <div style="background:var(--bg-surface-2);padding:14px 16px;border-radius:8px;border:1px solid var(--border-default);">
          <div style="font-size:10px;font-weight:700;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:10px;">Customer</div>
          <div class="responsive-grid-2">
            <div>
              <div style="font-size:11px;color:var(--text-muted);">Name</div>
              <div style="font-weight:600;font-size:14px;color:var(--text-primary);margin-top:2px;">${Utils.escapeHtml(order.customerName || 'Customer')}</div>
            </div>
            <div>
              <div style="font-size:11px;color:var(--text-muted);">Mobile</div>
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
            <div style="font-size:11px;color:var(--text-muted);">Target Delivery</div>
            <div style="font-weight:600;font-size:13px;color:var(--status-completed);margin-top:2px;">${Utils.formatDate(order.deliveryDate)}</div>
          </div>
        </div>

        <!-- Payment Breakdown (hidden for Operations Manager) -->
        ${financialsHtml}

        <!-- Action / Status Banner -->
        ${!isDelivered ? `
          <button
            onclick="markAsDelivered(${order.id}, '${safeOrderNum}'); closeViewModal();"
            style="
              width:100%;padding:13px 20px;
              background:linear-gradient(135deg,#16a34a,#15803d);
              color:#fff;border:none;border-radius:8px;
              font-size:14px;font-weight:600;font-family:inherit;
              cursor:pointer;display:flex;align-items:center;
              justify-content:center;gap:8px;
              box-shadow:0 2px 12px rgba(22,163,74,0.35);
              transition:opacity 0.15s;
            "
            onmouseover="this.style.opacity='0.88'"
            onmouseout="this.style.opacity='1'"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 12l5 5L20 7"/>
            </svg>
            ${deliverBtnLabel}
          </button>
        ` : `
          <div style="
            display:flex;align-items:center;justify-content:center;gap:8px;
            padding:12px 16px;
            background:var(--status-completed-bg);border:1px solid var(--status-completed-border);
            border-radius:8px;color:var(--status-completed);font-size:13px;font-weight:600;">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 12l5 5L20 7"/>
            </svg>
            Order Successfully Delivered${order.receiverName ? ` · Received by ${Utils.escapeHtml(order.receiverName)}` : ''}
          </div>
        `}
      </div>
    `;

    if (canAddBalance) {
      Utils.bindBalancePaymentForm(viewModalBody, order, balAmt, async (orderId) => {
        await Promise.all([loadStats(), loadOrders()]);
        await window.viewDeliveryOrder(orderId);
      }, 'dlvViewBal');
    }
  } catch (err) {
    viewModalBody.innerHTML = `
      <div style="padding:30px;text-align:center;color:#F87171;">
        Could not load order details. ${err.message || ''}
      </div>
    `;
  }
};

/* ── Export & Archive Operations ───────────────────────────────────────── */

async function exportExcel() {
  const listToExport = filteredOrders.length ? filteredOrders : allOrders;
  if (!listToExport.length) {
    Toast.error('No delivery orders available to export.');
    return;
  }

  const isOps = isOperationsManager();
  const columns = [
    { key: 'sno', header: 'S.No' },
    { key: 'orderNumber', header: 'Order Number', transform: (v, o) => v || `#${o.id}` },
    { key: 'customerName', header: 'Customer Name', transform: v => v || '—' },
    { key: 'customerMobile', header: 'Mobile Number', transform: v => v || '—' },
    { key: 'garmentType', header: 'Garment Type', transform: v => v || '—' },
    { key: 'orderDate', header: 'Order Date', transform: (v, o) => ExcelExport.formatDate(v || o.createdAt) },
    { key: 'deliveryDate', header: activeTab === 'ready' ? 'Target Delivery' : 'Delivered Date', transform: (v, o) => ExcelExport.formatDate(activeTab === 'ready' ? v : (o.updatedAt || v)) },
  ];
  if (!isOps) {
    columns.push(
      { key: 'totalAmount', header: 'Total Amount (Rs)', transform: v => Number(v || 0) },
      { key: 'paidAmount', header: 'Paid Amount (Rs)', transform: v => Number(v || 0) },
      { key: 'balanceDue', header: 'Balance Due (Rs)', transform: (_, o) => Math.max(0, Number(o.totalAmount || 0) - Number(o.paidAmount || 0)) },
      { key: 'paymentStatus', header: 'Payment Status', transform: v => payLabel(v) },
      { key: 'paymentMode', header: 'Payment Mode', transform: v => modeLabel(v) }
    );
  }
  columns.push({ key: 'status', header: 'Delivery Status', transform: v => stageLabel(v) });

  const sheetTitle = activeTab === 'ready' ? 'Ready Deliveries' : 'Completed Deliveries';
  const fileName = activeTab === 'ready' ? 'ritham-ready-deliveries' : 'ritham-completed-deliveries';

  await ExcelExport.exportData({
    data: listToExport,
    fileName,
    sheetName: sheetTitle,
    columns,
  });
}

function exportPDF() {
  const listToExport = filteredOrders.length ? filteredOrders : allOrders;
  if (!listToExport.length) {
    Toast.error('No delivered orders available to export.');
    return;
  }

  if (!window.jspdf || !window.jspdf.jsPDF) {
    Toast.error('PDF library is loading, please try again in a moment.');
    return;
  }

  const isOps = isOperationsManager();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF('p', 'pt', 'a4');

  // Title & Header
  doc.setFontSize(16);
  doc.setTextColor(22, 163, 74);
  doc.text('Ritham ERP — Delivered Orders Report', 40, 42);

  doc.setFontSize(9);
  doc.setTextColor(120);
  const todayStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  doc.text(`Report Date: ${todayStr}  |  Total Delivered Orders: ${listToExport.length}`, 40, 58);

  const headRow = isOps
    ? ['#', 'Order No.', 'Customer', 'Mobile', 'Delivered Date', 'Status']
    : ['#', 'Order No.', 'Customer', 'Mobile', 'Delivered Date', 'Amount', 'Status', 'Mode'];

  const tableRows = listToExport.map((o, idx) => {
    const base = [
      idx + 1,
      o.orderNumber || `#${o.id}`,
      o.customerName || '—',
      o.customerMobile || '—',
      Utils.formatDate(o.updatedAt || o.deliveryDate),
    ];
    if (isOps) {
      base.push(stageLabel(o.status));
    } else {
      base.push(
        `Rs ${Number(o.totalAmount || 0).toLocaleString('en-IN')}`,
        payLabel(o.paymentStatus),
        modeLabel(o.paymentMode)
      );
    }
    return base;
  });

  doc.autoTable({
    startY: 72,
    head: [headRow],
    body: tableRows,
    theme: 'grid',
    headStyles: { fillColor: [22, 163, 74], textColor: 255, fontStyle: 'bold' },
    styles: { fontSize: 8, cellPadding: 5 },
  });

  const fileDate = new Date().toISOString().slice(0, 10);
  doc.save(`ritham-delivered-orders-${fileDate}.pdf`);
  Toast.success('PDF report downloaded successfully! 📄');
}

document.getElementById('btnExportExcel')?.addEventListener('click', exportExcel);
document.getElementById('btnExportPdf')?.addEventListener('click', exportPDF);

/* ── Archive Delete Modal (Admin Only) ─────────────────────────────────── */

const archiveModalBackdrop = document.getElementById('deleteArchiveModalBackdrop');
const archivePasswordInput = document.getElementById('archiveAdminPassword');
const archiveConfirmBtn = document.getElementById('archiveConfirmBtn');
const archiveErrorEl = document.getElementById('archiveError');

function closeArchiveModal() {
  archiveModalBackdrop?.classList.add('hidden');
  if (archivePasswordInput) {
    archivePasswordInput.value = '';
    archivePasswordInput.setAttribute('readonly', '');
  }
  if (archiveErrorEl) archiveErrorEl.style.display = 'none';
  if (archiveConfirmBtn) {
    archiveConfirmBtn.disabled = true;
    archiveConfirmBtn.textContent = '🗑 Delete Old Records';
  }
}

document.getElementById('closeArchiveModalBtn')?.addEventListener('click', closeArchiveModal);
document.getElementById('archiveCancelBtn')?.addEventListener('click', closeArchiveModal);
archiveModalBackdrop?.addEventListener('click', e => {
  if (e.target === archiveModalBackdrop) closeArchiveModal();
});

archivePasswordInput?.addEventListener('input', () => {
  const pwd = archivePasswordInput.value.trim();
  archiveConfirmBtn.disabled = pwd.length === 0;
  if (archiveErrorEl) archiveErrorEl.style.display = 'none';
});

document.getElementById('btnDeleteOld')?.addEventListener('click', async () => {
  try {
    const res = await Api.get(`${API_BASE_URL}/orders/delivered/archive-stats?keepDays=30`);
    document.getElementById('archiveToDeleteCount').textContent = res?.toDelete ?? 0;
    document.getElementById('archiveToKeepCount').textContent = res?.toKeep ?? 0;
    document.getElementById('archiveCutoffDate').textContent = res?.cutoffDate ?? '—';

    archivePasswordInput?.removeAttribute('readonly');
    archivePasswordInput.value = '';
    archiveConfirmBtn.disabled = true;
    archiveConfirmBtn.textContent = '🗑 Delete Old Records';
    if (archiveErrorEl) archiveErrorEl.style.display = 'none';

    archiveModalBackdrop?.classList.remove('hidden');
    setTimeout(() => archivePasswordInput?.focus(), 100);
  } catch (err) {
    Toast.error('Could not fetch archive stats: ' + (err.message || 'Server error'));
  }
});

archiveConfirmBtn?.addEventListener('click', async () => {
  const user = Storage.getUser();
  const password = archivePasswordInput.value.trim();

  if (!password) {
    archiveErrorEl.textContent = 'Admin password is required.';
    archiveErrorEl.style.display = 'block';
    archivePasswordInput.focus();
    return;
  }

  archiveConfirmBtn.disabled = true;
  archiveConfirmBtn.textContent = 'Deleting…';

  try {
    const res = await Api.post(`${API_BASE_URL}/orders/delivered/archive`, {
      adminUsername: user?.username || 'admin',
      password: password,
      keepDays: '30'
    });

    const deletedCount = res?.deletedCount ?? 0;
    Toast.success(`Archive cleanup complete! Purged ${deletedCount} record(s) older than 30 days. 🗑️`);
    closeArchiveModal();
    await refresh();
  } catch (err) {
    archiveErrorEl.textContent = err?.message || 'Invalid admin password. Access denied.';
    archiveErrorEl.style.display = 'block';
    archiveConfirmBtn.disabled = false;
    archiveConfirmBtn.textContent = '🗑 Delete Old Records';
    archivePasswordInput.focus();
  }
});

/* ── Refresh all ────────────────────────────────────────────────────────── */

async function refresh(silent = false) {
  if (_isRefreshingDlv) return;
  _isRefreshingDlv = true;
  try {
    await Promise.all([loadStats(silent), loadOrders(silent)]);
  } finally {
    _isRefreshingDlv = false;
  }
}

document.getElementById('refreshBtn').addEventListener('click', async () => {
  Toast.info('Refreshing…');
  await refresh();
  Toast.success('Data refreshed');
});

/* ── Mobile Cards Menu & Actions ───────────────────────────────────────── */
function closeAllDlvMobileMenus(exceptMenu = null) {
  document.querySelectorAll('.dlv-mcard-menu:not(.hidden)').forEach(menu => {
    if (menu !== exceptMenu) menu.classList.add('hidden');
  });
}

function bindMobileDeliveryUI() {
  if (typeof Sidebar !== 'undefined' && typeof Sidebar.bindBottomNav === 'function') {
    Sidebar.bindBottomNav(document.getElementById('dlvBottomNav'));
  }

  if (mobileCardsEl) {
    mobileCardsEl.addEventListener('click', e => {
      const moreBtn = e.target.closest('.dlv-mcard-more-btn');
      if (moreBtn) {
        e.stopPropagation();
        const menu = moreBtn.nextElementSibling;
        closeAllDlvMobileMenus(menu);
        menu?.classList.toggle('hidden');
        return;
      }

      const actionEl = e.target.closest('[data-dlv-action]');
      if (actionEl) {
        e.stopPropagation();
        closeAllDlvMobileMenus();
        const id = Number(actionEl.dataset.id);
        const orderNum = actionEl.dataset.num || '';
        const action = actionEl.dataset.dlvAction;
        if (action === 'view' && id && typeof window.viewDeliveryOrder === 'function') {
          window.viewDeliveryOrder(id);
        } else if (action === 'deliver' && id && typeof window.markAsDelivered === 'function') {
          window.markAsDelivered(id, orderNum);
        }
        return;
      }

      if (e.target.closest('a, button, .dlv-mcard-menu')) return;
      if (typeof Utils !== 'undefined' && Utils.hasTextSelection()) return;

      const card = e.target.closest('.dlv-mobile-card');
      const id = Number(card?.dataset.id);
      if (id && typeof window.viewDeliveryOrder === 'function') {
        closeAllDlvMobileMenus();
        window.viewDeliveryOrder(id);
      }
    });
  }

  document.addEventListener('click', e => {
    if (!e.target.closest('.dlv-mcard-more-wrap')) {
      closeAllDlvMobileMenus();
    }
  });
}

/* ── Init ───────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', async () => {
  if (!Router.protect([ROLES.ADMIN, ROLES.RECEPTION, ROLES.OPERATIONS_MANAGER])) return;

  Sidebar.init({ activePage: 'delivery' });
  Header.init({ title: 'Deliveries', subtitle: 'Delivery Management' });
  bindMobileDeliveryUI();
  clearBrowserSearchAutofill();
  setTimeout(clearBrowserSearchAutofill, 150);
  window.addEventListener('pageshow', clearBrowserSearchAutofill);

  if (typeof StageRegistry !== 'undefined') {
    try { await StageRegistry.init(); } catch (_) { }
  }

  await refresh();

  // Auto-refresh every 15s + focus refresh (silent, non-destructive)
  setInterval(() => {
    if (!document.hidden) refresh(true);
  }, 15000);
  window.addEventListener('focus', () => {
    if (!document.hidden) refresh(true);
  });
});
