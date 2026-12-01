/**
 * Ritham ERP — Customer Management Controller (customer.js)
 *
 * Features:
 *  - Load paginated customer list from GET /api/customers
 *  - Search (debounced) by name or mobile
 *  - Add new customer via POST /api/customers
 *  - Pagination controls (prev / page numbers / next)
 *  - Row #, Avatar initials, Name, Mobile, Created date
 */

'use strict';

/* ── Constants ──────────────────────────────────────────────────────── */

let PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 400;

/* ── State ──────────────────────────────────────────────────────────── */

let currentPage   = 0;
let currentSearch = '';
let totalPages    = 0;
let totalElements = 0;
let searchTimer   = null;
let _isLoadingCustomers = false;
let _customersHasLoaded = false;

/* ── DOM refs ───────────────────────────────────────────────────────── */

const tableBody     = document.getElementById('customerTableBody');
const mobileCards   = document.getElementById('customerMobileCards');
const pagination    = document.getElementById('pagination');
const searchInput   = document.getElementById('searchInput');
const countLabel    = document.getElementById('customerCountLabel');
const tableSubtitle = document.getElementById('tableSubtitle');

// Modal
const modalBackdrop  = document.getElementById('customerModalBackdrop');
const modalTitle     = document.getElementById('customerModalTitle');
const fieldMobile    = document.getElementById('fieldMobile');
const fieldName      = document.getElementById('fieldName');
const errorMobile    = document.getElementById('errorMobile');
const errorName      = document.getElementById('errorName');
const saveBtn        = document.getElementById('saveCustomerBtn');

/* ── Helper: avatar initials ────────────────────────────────────────── */

function initials(name) {
  if (!name) return '?';
  const words = name.trim().split(/\s+/);
  return words.length >= 2
    ? (words[0][0] + words[1][0]).toUpperCase()
    : words[0].substring(0, 2).toUpperCase();
}

/* ── Helper: highlight search term ─────────────────────────────────── */

function highlight(text, query) {
  if (!query || !text) return text || '';
  const safe = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(safe, 'gi'), m => `<span class="highlight">${m}</span>`);
}

/* ── Load customers ─────────────────────────────────────────────────── */

async function loadCustomers(silent = false) {
  if (silent && _isLoadingCustomers) return;
  _isLoadingCustomers = true;
  // Skeleton rows on initial/manual load; skip during background poll to avoid flicker
  const hasRows = !!document.querySelector('#customersTableBody tr[data-mobile], #customerTableBody tr[data-mobile], #customersBody tr[data-mobile]');
  if (!silent || (!hasRows && !_customersHasLoaded)) {
    renderSkeleton();
  }

  try {
    const params = new URLSearchParams({
      page:    currentPage,
      size:    PAGE_SIZE,
      sortBy:  'createdAt',
      sortDir: 'desc',
    });
    if (currentSearch) params.set('search', currentSearch);

    // Api.get already unwraps ApiResponse.data → PageResponse<CustomerResponse>
    const page = await Api.get(`${API.CUSTOMERS}?${params}`);

    totalPages    = page.totalPages   ?? 0;
    totalElements = page.totalElements ?? 0;
    _customersHasLoaded = true;

    const customers = page.content || [];

    renderTable(customers);
    renderPagination();
    updateLabels();

  } catch (err) {
    if (!silent || !_customersHasLoaded) {
      renderError(err.message || 'Failed to load customers.');
    }
  } finally {
    _isLoadingCustomers = false;
  }
}

/* ── Render: skeleton rows ──────────────────────────────────────────── */

function renderSkeleton() {
  tableBody.innerHTML = Array.from({ length: 6 }, (_, i) => `
    <tr>
      <td><span class="skeleton skeleton-text" style="width:24px;"></span></td>
      <td>
        <div class="customer-name-cell">
          <span class="skeleton" style="width:32px;height:32px;border-radius:50%;display:inline-block;"></span>
          <span class="skeleton skeleton-text" style="width:140px;"></span>
        </div>
      </td>
      <td><span class="skeleton skeleton-text" style="width:110px;"></span></td>
      <td style="text-align:center;"><span class="skeleton skeleton-text" style="width:36px;margin:0 auto;display:inline-block;"></span></td>
      <td><span class="skeleton skeleton-text" style="width:90px;"></span></td>
      <td style="text-align:right;"><span class="skeleton skeleton-text" style="width:120px;margin-left:auto;display:inline-block;"></span></td>
    </tr>
  `).join('');

  if (mobileCards) {
    mobileCards.innerHTML = Array.from({ length: 4 }, () => `
      <div class="cust-mcard">
        <div class="cust-mcard-top">
          <span class="skeleton" style="width:40px;height:40px;border-radius:50%;flex-shrink:0;"></span>
          <div style="flex:1;display:flex;flex-direction:column;gap:6px;">
            <span class="skeleton skeleton-text" style="width:60%;"></span>
            <span class="skeleton skeleton-text" style="width:40%;"></span>
          </div>
        </div>
        <div class="cust-mcard-footer">
          <span class="skeleton skeleton-text" style="width:72px;height:22px;border-radius:9999px;"></span>
          <span class="skeleton skeleton-text" style="width:84px;"></span>
          <span class="skeleton skeleton-text" style="width:120px;height:26px;border-radius:9px;"></span>
        </div>
      </div>
    `).join('');
  }
}

/* ── Render: customer rows ──────────────────────────────────────────── */

function renderTable(customers) {
  if (!customers.length) {
    const emptyStateHtml = `
      <div class="customer-empty">
        <svg class="customer-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
          <circle cx="9" cy="7" r="4"/>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
          <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
        </svg>
        <h3>${currentSearch ? 'No customers found' : 'No customers yet'}</h3>
        <p>${currentSearch
            ? `No results for "<strong>${Utils.escapeHtml(currentSearch)}</strong>". Try a different search.`
            : 'Add your first customer using the "New Customer" button above.'}</p>
      </div>
    `;
    tableBody.innerHTML = `<tr><td colspan="6">${emptyStateHtml}</td></tr>`;
    if (mobileCards) mobileCards.innerHTML = `<div class="cust-mcard-empty">${emptyStateHtml}</div>`;
    return;
  }

  const startIndex = currentPage * PAGE_SIZE;
  tableBody.innerHTML = customers.map((c, i) => {
    const idx      = startIndex + i + 1;
    const name     = c.customerName  || '—';
    const mobile   = c.customerMobile || '—';
    const orders   = c.totalOrders   ?? 0;
    const created  = c.createdAt
      ? new Date(c.createdAt).toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' })
      : '—';
    const av       = initials(name);
    const hName    = highlight(name,   currentSearch);
    const hMobile  = highlight(mobile, currentSearch);

    const orderBadge = orders > 0
      ? `<span style="
          display:inline-flex;align-items:center;justify-content:center;
          min-width:28px;height:22px;padding:0 8px;
          background:rgba(99,102,241,0.15);
          border:1px solid rgba(99,102,241,0.3);
          border-radius:9999px;
          font-size:11px;font-weight:600;
          color:#818CF8;
        ">${orders}</span>`
      : `<span style="
          display:inline-flex;align-items:center;justify-content:center;
          min-width:28px;height:22px;padding:0 8px;
          background:rgba(255,255,255,0.03);
          border:1px solid var(--border-default);
          border-radius:9999px;
          font-size:11px;font-weight:500;
          color:var(--text-muted);
        ">0</span>`;

    return `
      <tr data-mobile="${Utils.escapeHtml(mobile)}">
        <td class="text-muted" style="font-size:12px;">${idx}</td>
        <td>
          <div class="customer-name-cell">
            <div class="customer-avatar" title="${Utils.escapeHtml(name)}">${Utils.escapeHtml(av)}</div>
            <span>${hName}</span>
          </div>
        </td>
        <td>
          <span style="font-family:monospace;font-size:13px;">${hMobile}</span>
        </td>
        <td style="text-align:center;">${orderBadge}</td>
        <td class="text-muted" style="font-size:12px;">${Utils.escapeHtml(created)}</td>
        <td style="text-align:right;">
          <div style="display:inline-flex;gap:6px;">
            <button class="btn btn-secondary btn-sm" onclick="window.openCustomerMeasurements('${mobile.replace(/'/g,"\\'")}','${name.replace(/'/g,"\\'")}')" title="Customer Tailoring Measurements">📐 Measurements</button>
            <button class="btn btn-ghost btn-sm" onclick="viewCustomer('${mobile.replace(/'/g,"\\'")}','${name.replace(/'/g,"\\'")}')">View</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  if (mobileCards) {
    mobileCards.innerHTML = customers.map((c, idx) => {
      const name = c.customerName || '—';
      const mobileRaw = String(c.customerMobile || '').trim();
      const mobile = mobileRaw || '—';
      const orders = Number(c.totalOrders ?? 0);
      const created = c.createdAt
        ? new Date(c.createdAt).toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' })
        : '—';
      const av = initials(name);
      const hName = highlight(Utils.escapeHtml(name), Utils.escapeHtml(currentSearch));
      const hMobile = highlight(Utils.escapeHtml(mobile), Utils.escapeHtml(currentSearch));
      const escMobileArg = mobile.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const escNameArg = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const menuId = `custCardMenu-${idx}`;
      const telHref = mobileRaw ? `tel:${encodeURIComponent(mobileRaw.replace(/\s+/g, ''))}` : '';
      const orderText = `${orders} ${orders === 1 ? 'Order' : 'Orders'}`;

      return `
        <article class="cust-mcard" onclick="window.onCustMobileCardClick(event, '${escMobileArg}', '${escNameArg}')">
          <div class="cust-mcard-top">
            <div class="cust-mcard-avatar">${Utils.escapeHtml(av)}</div>
            <div class="cust-mcard-info">
              <div class="cust-mcard-name">${hName}</div>
              <div class="cust-mcard-phone">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
                </svg>
                <span>${hMobile}</span>
              </div>
            </div>
            <div class="cust-mcard-more-wrap">
              <button type="button" class="cust-mcard-more-btn" aria-label="Customer actions" onclick="window.toggleCustCardMenu(event, '${menuId}')">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="5" r="1.2" fill="currentColor"></circle>
                  <circle cx="12" cy="12" r="1.2" fill="currentColor"></circle>
                  <circle cx="12" cy="19" r="1.2" fill="currentColor"></circle>
                </svg>
              </button>
              <div class="cust-mcard-menu hidden" id="${menuId}">
                <button type="button" class="cust-mcard-menu-item" onclick="event.stopPropagation(); viewCustomer('${escMobileArg}','${escNameArg}')">View Customer &amp; Orders</button>
                <button type="button" class="cust-mcard-menu-item" onclick="event.stopPropagation(); window.openCustomerMeasurements('${escMobileArg}','${escNameArg}')">Customer Measurements</button>
                <a href="../order/order.html?action=new&mobile=${encodeURIComponent(mobileRaw)}" class="cust-mcard-menu-item" onclick="event.stopPropagation()">+ New Order</a>
                ${telHref ? `<a href="${telHref}" class="cust-mcard-menu-item" onclick="event.stopPropagation()">Call Customer</a>` : ''}
              </div>
            </div>
          </div>

          <div class="cust-mcard-footer">
            <span class="cust-mcard-orders-pill ${orders === 0 ? 'is-zero' : ''}">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="4" ry="4"></rect>
                <line x1="8" y1="9" x2="16" y2="9"></line>
                <line x1="8" y1="13" x2="14" y2="13"></line>
              </svg>
              <span>${orderText}</span>
            </span>
            <span class="cust-mcard-date">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="16" y1="2" x2="16" y2="6"></line>
                <line x1="8" y1="2" x2="8" y2="6"></line>
                <line x1="3" y1="10" x2="21" y2="10"></line>
              </svg>
              <span>${Utils.escapeHtml(created)}</span>
            </span>
            <div class="cust-mcard-actions">
              <button type="button" class="cust-mcard-btn" onclick="event.stopPropagation(); window.openCustomerMeasurements('${escMobileArg}','${escNameArg}')">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M3 20h18L3 4v16z"></path>
                  <path d="M7 16h5"></path>
                </svg>
                <span>Measurements</span>
              </button>
              <button type="button" class="cust-mcard-btn" onclick="event.stopPropagation(); viewCustomer('${escMobileArg}','${escNameArg}')">
                <span>View</span>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
              </button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }
}

window.toggleCustCardMenu = function(event, menuId) {
  event.stopPropagation();
  const target = document.getElementById(menuId);
  document.querySelectorAll('.cust-mcard-menu').forEach(m => {
    if (m !== target) m.classList.add('hidden');
  });
  target?.classList.toggle('hidden');
};

window.onCustMobileCardClick = function(event, mobile, name) {
  if (event.target.closest('button') || event.target.closest('a') || event.target.closest('.cust-mcard-more-wrap')) return;
  if (typeof Utils !== 'undefined' && Utils.hasTextSelection()) return;
  viewCustomer(mobile, name);
};

/* ── Render: error state ────────────────────────────────────────────── */

function renderError(msg) {
  const errHtml = `
    <div class="customer-empty">
      <svg class="customer-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
      <h3>Failed to load customers</h3>
      <p>${Utils.escapeHtml(msg)}</p>
    </div>
  `;
  tableBody.innerHTML = `<tr><td colspan="6">${errHtml}</td></tr>`;
  if (mobileCards) mobileCards.innerHTML = `<div class="cust-mcard-empty">${errHtml}</div>`;
}

/* ── Render: pagination ─────────────────────────────────────────────── */

function renderPagination() {
  if (!pagination) return;
  if (typeof Utils.renderPagination === 'function') {
    Utils.renderPagination(pagination, {
      currentPage: currentPage + 1,
      totalPages,
      totalItems: totalElements,
      pageSize: PAGE_SIZE,
      itemLabel: 'customers',
      pageSizeOptions: [10, 15, 25, 50, 100],
      onPageChange: (nextPage) => goToPage(nextPage - 1),
      onPageSizeChange: (nextSize) => {
        PAGE_SIZE = nextSize;
        currentPage = 0;
        loadCustomers();
      },
      scrollTarget: '#content',
    });
  }
}

/* ── Labels ─────────────────────────────────────────────────────────── */

function updateLabels() {
  if (currentSearch) {
    countLabel.textContent    = `${totalElements} result${totalElements !== 1 ? 's' : ''} for "${currentSearch}"`;
    tableSubtitle.textContent = `Search results`;
  } else {
    countLabel.textContent    = `${totalElements} customer${totalElements !== 1 ? 's' : ''} registered`;
    tableSubtitle.textContent = 'All registered customers';
  }
}

/* ── Pagination nav ─────────────────────────────────────────────────── */

function goToPage(p) {
  if (p < 0 || p >= totalPages) return;
  currentPage = p;
  loadCustomers();
  document.getElementById('content')?.scrollTo({ top: 0, behavior: 'smooth' });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ── Search ─────────────────────────────────────────────────────────── */

searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    currentSearch = searchInput.value.trim();
    currentPage   = 0;
    loadCustomers();
  }, SEARCH_DEBOUNCE_MS);
});

/* ── View customer & order history modal ────────────────────────────── */

let _currentViewingCustomer = null;

async function viewCustomer(mobile, name) {
  _currentViewingCustomer = { mobile, name };
  const backdrop  = document.getElementById('viewCustomerOrdersModalBackdrop');
  const titleEl   = document.getElementById('viewCustomerNameTitle');
  const mobileEl  = document.getElementById('viewCustomerMobileSub');
  const avatarEl  = document.getElementById('viewCustomerAvatar');
  const summaryEl = document.getElementById('viewCustomerTotalOrdersSummary');
  const tbodyEl   = document.getElementById('viewCustomerOrdersTableBody');

  const cleanName = (name || 'Customer').trim();
  const initials  = cleanName.split(/\s+/).map(n => n[0]).join('').toUpperCase().slice(0, 2);

  avatarEl.textContent  = initials || 'CU';
  titleEl.textContent   = cleanName;
  mobileEl.textContent  = mobile;
  summaryEl.textContent = 'Loading orders…';

  tbodyEl.innerHTML = `
    <tr>
      <td colspan="5" style="padding:24px;text-align:center;color:var(--text-muted);font-size:12px;">
        Loading customer orders…
      </td>
    </tr>
  `;

  backdrop.classList.remove('hidden');

  try {
    const data = await Api.get(`${API.ORDERS}?search=${encodeURIComponent(mobile)}&size=50`);
    const orders = data?.content ?? [];
    summaryEl.textContent = `${orders.length} Order${orders.length !== 1 ? 's' : ''}`;

    if (!orders.length) {
      tbodyEl.innerHTML = `
        <tr>
          <td colspan="5" style="padding:32px;text-align:center;color:var(--text-muted);font-size:12px;">
            No orders found for this customer.
          </td>
        </tr>
      `;
      return;
    }

    const statusBadge = (s) => {
      if (typeof StageRegistry !== 'undefined') {
        const badge = StageRegistry.getBadgeHtml(s);
        if (badge) return badge;
      }
      const label = (s || '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, l => l.toUpperCase());
      return `<span style="padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;background:rgba(99,102,241,0.12);color:#818CF8;border:1px solid rgba(99,102,241,0.25);">${label}</span>`;
    };

    const payBadge = (p) => {
      const map = {
        PAID:    '<span style="padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;background:rgba(16,185,129,0.12);color:#10B981;border:1px solid rgba(16,185,129,0.25);">Paid</span>',
        PARTIAL: '<span style="padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;background:rgba(245,158,11,0.12);color:#F59E0B;border:1px solid rgba(245,158,11,0.25);">Partial</span>',
        PENDING: '<span style="padding:2px 8px;border-radius:10px;font-size:10px;font-weight:600;background:rgba(239,68,68,0.12);color:#EF4444;border:1px solid rgba(239,68,68,0.25);">Unpaid</span>',
      };
      return map[p] || `<span style="font-size:10px;">${p}</span>`;
    };

    const isOps = (Auth.getRole() === ROLES.OPERATIONS_MANAGER || Auth.getRole() === 'ROLE_OPERATIONS_MANAGER' || Auth.getRole() === 'OPERATIONS_MANAGER');
    const amtHead = document.getElementById('colCustOrderAmount');
    const payHead = document.getElementById('colCustOrderPayment');
    if (amtHead) amtHead.style.display = isOps ? 'none' : '';
    if (payHead) payHead.style.display = isOps ? 'none' : '';

    tbodyEl.innerHTML = orders.map(o => {
      const dateStr = o.deliveryDate ? Utils.formatDate(o.deliveryDate) : '—';
      const amt     = o.totalAmount != null ? `₹${Number(o.totalAmount).toLocaleString('en-IN')}` : '₹0';
      return `
        <tr style="border-bottom:1px solid var(--border-subtle, rgba(255,255,255,0.04));">
          <td style="padding:10px 12px;font-family:monospace;font-size:12px;color:var(--text-secondary);">${o.orderNumber || '#'+o.id}</td>
          <td style="padding:10px 12px;font-size:12px;color:var(--text-muted);">${dateStr}</td>
          ${!isOps ? `<td style="padding:10px 12px;font-size:12px;font-weight:600;text-align:right;color:var(--text-primary);">${amt}</td>` : ''}
          <td style="padding:10px 12px;text-align:center;">${statusBadge(o.status)}</td>
          ${!isOps ? `<td style="padding:10px 12px;text-align:center;">${payBadge(o.paymentStatus)}</td>` : ''}
        </tr>
      `;
    }).join('');

  } catch (err) {
    summaryEl.textContent = '0 Orders';
    tbodyEl.innerHTML = `
      <tr>
        <td colspan="5" style="padding:24px;text-align:center;color:#EF4444;font-size:12px;">
          Failed to load orders for this customer.
        </td>
      </tr>
    `;
  }
}

function closeViewCustomerOrdersModal() {
  document.getElementById('viewCustomerOrdersModalBackdrop')?.classList.add('hidden');
}

// Event listeners for closing & navigating
document.getElementById('closeViewCustomerOrdersModal')?.addEventListener('click', closeViewCustomerOrdersModal);
document.getElementById('closeViewCustomerOrdersModalFooter')?.addEventListener('click', closeViewCustomerOrdersModal);
document.getElementById('viewCustomerOrdersModalBackdrop')?.addEventListener('click', (e) => {
  if (e.target === document.getElementById('viewCustomerOrdersModalBackdrop')) closeViewCustomerOrdersModal();
});

document.getElementById('viewCustomerCreateOrderBtn')?.addEventListener('click', () => {
  if (_currentViewingCustomer) {
    window.location.href = `../order/order.html?action=new&mobile=${encodeURIComponent(_currentViewingCustomer.mobile)}`;
  }
});

document.getElementById('viewCustomerEditBtn')?.addEventListener('click', () => {
  if (!_currentViewingCustomer) return;
  const currentName = _currentViewingCustomer.name;
  const mobile = _currentViewingCustomer.mobile;

  Modal.open({
    title: 'Edit Customer Name',
    body: `
      <div>
        <label style="display:block;font-size:12px;font-weight:600;margin-bottom:6px;color:var(--text-secondary);">
          Customer Name <span style="color:#EF4444;">*</span>
        </label>
        <input type="text" id="editCustomerNameInput" value="${currentName.replace(/"/g, '&quot;')}" style="width:100%;height:38px;padding:8px 12px;font-size:13px;border-radius:6px;border:1px solid var(--border-default);background:var(--bg-surface-2);color:var(--text-primary);">
        <p style="font-size:11px;color:var(--text-muted);margin-top:6px;">Mobile number: <strong style="color:var(--text-primary);">${mobile}</strong> (Mobile cannot be changed)</p>
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" id="cancelEditCustomerBtn">Cancel</button>
      <button class="btn btn-primary" id="saveEditCustomerBtn">Save Changes</button>
    `,
    size: 'sm'
  });

  const inputEl = document.getElementById('editCustomerNameInput');
  setTimeout(() => {
    inputEl?.focus();
    inputEl?.select();
  }, 100);

  document.getElementById('cancelEditCustomerBtn')?.addEventListener('click', () => Modal.close());

  document.getElementById('saveEditCustomerBtn')?.addEventListener('click', async () => {
    const newName = inputEl?.value.trim();
    if (!newName) {
      Toast.error('Customer name cannot be empty');
      return;
    }
    try {
      await Api.put(`${API.CUSTOMERS}/${encodeURIComponent(mobile)}`, { customerName: newName });
      Toast.success('Customer name updated successfully!');
      _currentViewingCustomer.name = newName;
      document.getElementById('viewCustomerNameTitle').textContent = newName;
      document.getElementById('viewCustomerAvatar').textContent = newName.split(/\s+/).map(n => n[0]).join('').toUpperCase().slice(0, 2);
      Modal.close();
      await loadCustomers();
    } catch (err) {
      Toast.error(err.message || 'Failed to update customer');
    }
  });
});

document.getElementById('viewCustomerAllOrdersBtn')?.addEventListener('click', () => {
  if (_currentViewingCustomer) {
    window.location.href = `../order/order.html?search=${encodeURIComponent(_currentViewingCustomer.mobile)}`;
  }
});

/* ── Modal: open / close ────────────────────────────────────────────── */

function openAddModal() {
  modalTitle.textContent   = 'New Customer';
  fieldMobile.value        = '';
  fieldName.value          = '';
  fieldMobile.disabled     = false;
  clearFieldError(fieldMobile, errorMobile);
  clearFieldError(fieldName,   errorName);
  modalBackdrop.classList.remove('hidden');
  setTimeout(() => fieldMobile.focus(), 50);
}

function closeModal() {
  modalBackdrop.classList.add('hidden');
}

document.getElementById('addCustomerBtn').addEventListener('click', openAddModal);
document.getElementById('closeCustomerModal').addEventListener('click', closeModal);
document.getElementById('cancelCustomerBtn').addEventListener('click', closeModal);
modalBackdrop.addEventListener('click', e => { if (e.target === modalBackdrop) closeModal(); });

/* ── Form validation ────────────────────────────────────────────────── */

function setFieldError(input, errorEl, msg) {
  input.classList.add('input-error');
  errorEl.textContent = msg;
  errorEl.classList.remove('hidden');
}

function clearFieldError(input, errorEl) {
  input.classList.remove('input-error');
  errorEl.textContent = '';
  errorEl.classList.add('hidden');
}

function validateForm() {
  let valid = true;
  const mobile = fieldMobile.value.trim();
  const name   = fieldName.value.trim();

  clearFieldError(fieldMobile, errorMobile);
  clearFieldError(fieldName,   errorName);

  if (!mobile) {
    setFieldError(fieldMobile, errorMobile, 'Mobile number is required.');
    valid = false;
  } else if (!/^[6-9]\d{9}$/.test(mobile)) {
    setFieldError(fieldMobile, errorMobile, 'Please enter a valid 10-digit Indian mobile number.');
    valid = false;
  }

  if (!name) {
    setFieldError(fieldName, errorName, 'Customer name is required.');
    valid = false;
  } else if (name.length < 2) {
    setFieldError(fieldName, errorName, 'Name must be at least 2 characters.');
    valid = false;
  }

  return valid;
}

/* ── Save customer ──────────────────────────────────────────────────── */

saveBtn.addEventListener('click', async () => {
  if (!validateForm()) return;

  const payload = {
    customerMobile: fieldMobile.value.trim(),
    customerName:   fieldName.value.trim(),
  };

  saveBtn.disabled    = true;
  saveBtn.textContent = 'Saving…';

  try {
    await Api.post(API.CUSTOMERS, payload);
    Toast.show('✅ Customer created successfully!', 'success');
    closeModal();
    currentPage   = 0;
    currentSearch = '';
    searchInput.value = '';
    loadCustomers();
  } catch (err) {
    Toast.show(err.message || 'Failed to create customer.', 'error');
  } finally {
    saveBtn.disabled  = false;
    saveBtn.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>
      Save Customer`;
  }
});

/* ── Allow Enter key in form ────────────────────────────────────────── */

document.getElementById('customerForm').addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    e.preventDefault();
    saveBtn.click();
  }
});

/* ── Refresh button ─────────────────────────────────────────────────── */

/* ── Customer Measurements Modal Logic ──────────────────────────────── */

let _activeCustMobile = null;
let _activeCustName   = null;

const msrModalBackdrop = document.getElementById('customerMeasurementsModalBackdrop');
const msrNameTitle     = document.getElementById('msrCustNameTitle');
const msrMobileSub     = document.getElementById('msrCustMobileSub');
const msrGarmentSelect = document.getElementById('custMsrGarmentType');
const msrNotesInput    = document.getElementById('custMsrNotes');
const msrBlousePanel    = document.getElementById('custMsrBlousePanel');
const msrChudiPanel     = document.getElementById('custMsrChudiPanel');
const msrFrockPanel     = document.getElementById('custMsrFrockPanel');
const msrHalfSareePanel = document.getElementById('custMsrHalfSareePanel');
const saveCustMsrBtn    = document.getElementById('saveCustMsrBtn');
const closeCustMsrBtn   = document.getElementById('closeCustomerMeasurementsModal');
const closeCustMsrBtn2  = document.getElementById('closeCustMsrModalBtn');

if (typeof Utils !== 'undefined' && Utils.renderChudiFormatMeasurementFields) {
  Utils.renderChudiFormatMeasurementFields('custMsrFrockGrid', 'frock', 'customer');
  Utils.renderChudiFormatMeasurementFields('custMsrHalfSareeGrid', 'half_saree', 'customer');
}

const CUST_MSR_PANELS = {
  BLOUSE:     { panel: msrBlousePanel,    selector: '#custMsrBlousePanel input[data-garment="blouse"]' },
  CHUDI:      { panel: msrChudiPanel,     selector: '#custMsrChudiPanel input[data-garment="chudi"]' },
  FROCK:      { panel: msrFrockPanel,     selector: '#custMsrFrockPanel input[data-garment="frock"]' },
  HALF_SAREE: { panel: msrHalfSareePanel, selector: '#custMsrHalfSareePanel input[data-garment="half_saree"]' },
};

function getCustMsrConfig(garmentType) {
  return CUST_MSR_PANELS[String(garmentType || 'BLOUSE').toUpperCase()] || CUST_MSR_PANELS.CHUDI;
}

function closeCustomerMeasurements() {
  msrModalBackdrop?.classList.add('hidden');
}

closeCustMsrBtn?.addEventListener('click', closeCustomerMeasurements);
closeCustMsrBtn2?.addEventListener('click', closeCustomerMeasurements);
msrModalBackdrop?.addEventListener('click', e => {
  if (e.target === msrModalBackdrop) closeCustomerMeasurements();
});

function toggleMsrPanels() {
  const selected = String(msrGarmentSelect?.value || 'BLOUSE').toUpperCase();
  Object.entries(CUST_MSR_PANELS).forEach(([gType, cfg]) => {
    if (cfg.panel) cfg.panel.style.display = selected === gType ? 'block' : 'none';
  });
}

msrGarmentSelect?.addEventListener('change', () => {
  toggleMsrPanels();
  if (_activeCustMobile) {
    loadSavedSpecsForGarment(_activeCustMobile, msrGarmentSelect.value);
  }
});

async function loadSavedSpecsForGarment(mobile, garmentType) {
  try {
    const res = await Api.get(`${API.MEASUREMENTS}/customer/${mobile}/garment/${garmentType}`);
    const record = res?.data ?? res;
    clearMsrInputs();
    if (record && record.measurements) {
      const cleanNote = (record.notes && !record.notes.includes('Order #') && !record.notes.includes('Auto-synced')) ? record.notes : '';
      if (msrNotesInput) msrNotesInput.value = cleanNote;
      const normalized = Utils.normalizeMeasurementMap(garmentType, record.measurements);
      const { selector } = getCustMsrConfig(garmentType);
      document.querySelectorAll(selector).forEach(inp => {
        const k = inp.getAttribute('data-key');
        inp.value = normalized[k] || '';
      });
    }
  } catch (_) {}
}

function clearMsrInputs() {
  document.querySelectorAll('#customerMeasurementsModalBackdrop input[data-key]').forEach(inp => inp.value = '');
}

window.openCustomerMeasurements = async function(mobile, name) {
  _activeCustMobile = mobile;
  _activeCustName   = (name || 'Customer').trim();

  if (msrNameTitle) msrNameTitle.textContent = `${_activeCustName} — Sizing Specs`;
  if (msrMobileSub) msrMobileSub.textContent = `📱 ${_activeCustMobile}`;

  clearMsrInputs();
  if (msrGarmentSelect) msrGarmentSelect.value = 'BLOUSE';
  if (msrNotesInput) msrNotesInput.value = '';
  toggleMsrPanels();

  msrModalBackdrop?.classList.remove('hidden');

  try {
    const res = await Api.get(`${API.MEASUREMENTS}/customer/${mobile}/latest`);
    const record = res?.data ?? res;
    if (record && record.garmentType && record.measurements) {
      const gType = record.garmentType.toUpperCase();
      if (msrGarmentSelect && CUST_MSR_PANELS[gType]) msrGarmentSelect.value = gType;
      toggleMsrPanels();
      const cleanNote = (record.notes && !record.notes.includes('Order #') && !record.notes.includes('Auto-synced')) ? record.notes : '';
      if (msrNotesInput) msrNotesInput.value = cleanNote;
      const normalized = Utils.normalizeMeasurementMap(gType, record.measurements);
      const { selector } = getCustMsrConfig(gType);
      document.querySelectorAll(selector).forEach(inp => {
        const k = inp.getAttribute('data-key');
        inp.value = normalized[k] || '';
      });
    }
  } catch (_) {}
};

document.getElementById('viewCustomerMeasurementsModalBtn')?.addEventListener('click', () => {
  if (_currentViewingCustomer) {
    window.openCustomerMeasurements(_currentViewingCustomer.mobile, _currentViewingCustomer.name);
  }
});

saveCustMsrBtn?.addEventListener('click', async () => {
  if (!_activeCustMobile) return;

  const garment = msrGarmentSelect.value;
  const rawNotes = msrNotesInput.value.trim();
  const notes = (rawNotes && !rawNotes.includes('Order #') && !rawNotes.includes('Auto-synced')) ? rawNotes : null;

  const measurements = {};
  const { selector } = getCustMsrConfig(garment);

  document.querySelectorAll(selector).forEach(inp => {
    const v = inp.value.trim();
    const k = inp.getAttribute('data-key');
    if (v && k) measurements[k] = v;
  });

  if (Object.keys(measurements).length === 0) {
    Toast.error('Please fill at least 1 measurement field');
    return;
  }

  const payload = {
    customerMobile: _activeCustMobile,
    customerName: _activeCustName,
    garmentType: garment,
    measurements: measurements,
    notes: notes
  };

  Utils.setLoading(saveCustMsrBtn, true, 'Saving…');
  try {
    await Api.post(API.MEASUREMENTS, payload);
    Toast.success(`Measurements saved for ${_activeCustName}! 📐`);
    closeCustomerMeasurements();
  } catch (err) {
    Toast.error(err.message || 'Failed to save measurements');
  } finally {
    Utils.setLoading(saveCustMsrBtn, false);
  }
});

/* ── Init ───────────────────────────────────────────────────────────── */

document.addEventListener('DOMContentLoaded', async () => {

  // ── Auth Guard ──────────────────────────────────────────────────────
  if (!Router.protect([ROLES.ADMIN, ROLES.RECEPTION, ROLES.OPERATIONS_MANAGER])) return;

  // ── Init Components ─────────────────────────────────────────────────
  Sidebar.init({ activePage: 'customer' });
  Header.init({ title: 'Customers', subtitle: 'Customer Management' });
  Sidebar.bindBottomNav(document.getElementById('customerBottomNav'));

  document.addEventListener('click', () => {
    document.querySelectorAll('.cust-mcard-menu:not(.hidden)').forEach(m => m.classList.add('hidden'));
  });

  if (typeof StageRegistry !== 'undefined') {
    try { await StageRegistry.init(); } catch (_) {}
  }

  // ── Buttons & Actions ───────────────────────────────────────────────
  document.getElementById('refreshBtn')?.addEventListener('click', async () => {
    Toast.info('Refreshing customers…');
    await loadCustomers();
    Toast.success('Customers refreshed');
  });

  document.getElementById('exportCustomersExcelBtn')?.addEventListener('click', async () => {
    try {
      Toast.info('Preparing customers export…');
      let url = `${API.CUSTOMERS}?page=0&size=2000&sort=createdAt,desc`;
      if (currentSearch.trim()) {
        url += `&search=${encodeURIComponent(currentSearch.trim())}`;
      }
      const res = await Api.get(url);
      const customers = res?.content ?? res ?? [];
      if (!customers.length) {
        Toast.warning('No customers found to export.');
        return;
      }

      const columns = [
        { key: 'sno', header: 'S.No' },
        { key: 'customerName', header: 'Customer Name', transform: (v, c) => v || c.fullName || c.name || '—' },
        { key: 'customerMobile', header: 'Mobile Number', transform: (v, c) => v || c.mobileNumber || c.mobile || '—' },
        { key: 'totalOrders', header: 'Total Orders', transform: v => Number(v || 0) },
        { key: 'createdAt', header: 'Registered On', transform: v => ExcelExport.formatDate(v) },
      ];

      await ExcelExport.exportData({
        data: customers,
        fileName: 'ritham-customers',
        sheetName: 'Customer Directory',
        columns,
      });
    } catch (err) {
      Toast.error('Failed to export customers: ' + (err.message || 'Error'));
    }
  });

  // ── Load Data ───────────────────────────────────────────────────────
  await loadCustomers();

  // ── Auto-polling & Focus Auto-refresh (silent, non-destructive) ──────────
  setInterval(() => {
    if (!document.hidden) loadCustomers(true);
  }, 10000);
  window.addEventListener('focus', () => {
    if (!document.hidden) loadCustomers(true);
  });

  // Check URL params to auto-open modal or focus search if navigated from Quick Actions
  const params = new URLSearchParams(window.location.search);
  if (params.get('action') === 'new' || params.has('create') || params.has('new')) {
    if (typeof openAddModal === 'function') openAddModal();
  } else if (params.get('focus') === 'search') {
    document.getElementById('searchInput')?.focus();
  }
});

