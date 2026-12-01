/**
 * Ritham ERP — Company Branches Management Controller
 */

'use strict';

document.addEventListener('DOMContentLoaded', () => {
  // Guard access: Admin only
  if (!Router.protect([ROLES.ADMIN])) return;

  // Initialize Shell
  Header.init({
    title: 'Company Branches',
    subtitle: 'Manage branch locations & floor staff',
  });
  Sidebar.init({ activePage: 'branch' });

  // State
  let branchesList = [];

  // DOM Elements
  const branchesTableBody   = document.getElementById('branchesTableBody');
  const branchMobileCards   = document.getElementById('branchMobileCards');
  const brnMobileCountLine  = document.getElementById('brnMobileCountLine');
  const branchCountBadge    = document.getElementById('branchCountBadge');
  const branchCountBadgeDesktop = document.getElementById('branchCountBadgeDesktop');
  const branchSearchInput   = document.getElementById('branchSearchInput');
  const brnMobileFilterBtn  = document.getElementById('brnMobileFilterBtn');
  const brnMobileFilterPanel= document.getElementById('brnMobileFilterPanel');
  const branchStatusFilter  = document.getElementById('branchStatusFilter');
  const refreshBranchesBtn  = document.getElementById('refreshBranchesBtn');
  const addNewBranchBtn     = document.getElementById('addNewBranchBtn');
  const singleBranchInfoPill= document.getElementById('singleBranchInfoPill');
  const switchToAllBtn      = document.getElementById('switchToAllBranchesBtn');

  // View Modal Elements
  const viewBranchModalBackdrop = document.getElementById('viewBranchModalBackdrop');
  const viewBranchModalTitle    = document.getElementById('viewBranchModalTitle');
  const viewBranchModalSubtitle = document.getElementById('viewBranchModalSubtitle');
  const viewBranchModalBody     = document.getElementById('viewBranchModalBody');
  const closeViewBranchModalBtn = document.getElementById('closeViewBranchModalBtn');
  const closeViewBranchFooterBtn= document.getElementById('closeViewBranchFooterBtn');
  const viewBranchEditBtn       = document.getElementById('viewBranchEditBtn');
  const viewBranchSwitchBtn     = document.getElementById('viewBranchSwitchBtn');

  // Modal Elements
  const branchModalBackdrop = document.getElementById('branchModalBackdrop');
  const branchModalTitle    = document.getElementById('branchModalTitle');
  const branchModalSubtitle = document.getElementById('branchModalSubtitle');
  const branchForm          = document.getElementById('branchForm');
  const editBranchId        = document.getElementById('editBranchId');
  const branchCodeInput     = document.getElementById('branchCodeInput');
  const branchNameInput     = document.getElementById('branchNameInput');
  const branchCityInput     = document.getElementById('branchCityInput');
  const branchAddressInput  = document.getElementById('branchAddressInput');
  const branchPhoneInput    = document.getElementById('branchPhoneInput');
  const branchEmailInput    = document.getElementById('branchEmailInput');
  const branchGstInput      = document.getElementById('branchGstInput');
  const closeBranchModalBtn = document.getElementById('closeBranchModalBtn');
  const cancelBranchModalBtn= document.getElementById('cancelBranchModalBtn');

  // Load Data
  loadBranches();

  // Event Listeners
  if (refreshBranchesBtn)  refreshBranchesBtn.addEventListener('click', loadBranches);
  if (branchSearchInput)   branchSearchInput.addEventListener('input', renderTable);
  if (branchStatusFilter)  branchStatusFilter.addEventListener('change', renderTable);
  if (brnMobileFilterBtn && brnMobileFilterPanel) {
    brnMobileFilterBtn.addEventListener('click', () => {
      brnMobileFilterPanel.classList.toggle('hidden');
    });
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.brn-mcard-menu-wrap')) {
      document.querySelectorAll('.brn-mcard-menu').forEach(m => m.classList.add('hidden'));
    }
  });
  if (closeViewBranchModalBtn)  closeViewBranchModalBtn.addEventListener('click', closeViewModal);
  if (closeViewBranchFooterBtn) closeViewBranchFooterBtn.addEventListener('click', closeViewModal);
  if (viewBranchModalBackdrop) {
    viewBranchModalBackdrop.addEventListener('click', (e) => {
      if (e.target === viewBranchModalBackdrop) closeViewModal();
    });
  }
  if (addNewBranchBtn)     addNewBranchBtn.addEventListener('click', openCreateModal);
  if (switchToAllBtn) {
    switchToAllBtn.addEventListener('click', () => {
      Storage.setActiveBranchId('ALL', 'All Branches (Consolidated)');
      if (typeof Header?.syncBranchContext === 'function') {
        Header.syncBranchContext({ reloadOnChange: false });
      }
      Toast.success('Switched active context to All Branches (Consolidated)');
      renderTable();
    });
  }
  if (closeBranchModalBtn) closeBranchModalBtn.addEventListener('click', closeModal);
  if (cancelBranchModalBtn)cancelBranchModalBtn.addEventListener('click', closeModal);
  if (branchModalBackdrop) {
    branchModalBackdrop.addEventListener('click', (e) => {
      if (e.target === branchModalBackdrop) closeModal();
    });
  }
  const exportBranchesExcelBtn = document.getElementById('exportBranchesExcelBtn');
  if (exportBranchesExcelBtn) {
    exportBranchesExcelBtn.addEventListener('click', () => {
      if (!branchesList || branchesList.length === 0) {
        Toast.warning('No branches found to export');
        return;
      }
      const data = branchesList.map((b, idx) => ({
        'S.No': idx + 1,
        'Branch Code': b.branchCode || '—',
        'Branch Name': b.name || '—',
        'City': b.city || '—',
        'Address': b.address || '—',
        'Phone': b.phone || '—',
        'Email': b.email || '—',
        'GST Number': b.gstNumber || '—',
        'Status': b.isActive !== false ? 'Active' : 'Inactive',
        'Created Date': ExcelExport.formatDate(b.createdAt)
      }));
      ExcelExport.exportData(data, {
        filename: 'Ritham_Company_Branches',
        sheetName: 'Branches',
        columnWidths: [8, 14, 25, 18, 32, 16, 25, 18, 12, 18]
      });
    });
  }

  if (branchForm) branchForm.addEventListener('submit', handleFormSubmit);

  async function loadBranches() {
    try {
      branchesTableBody.innerHTML = `
        <tr>
          <td colspan="6" style="padding:40px; text-align:center; color:var(--text-muted);">
            Loading company branches...
          </td>
        </tr>
      `;
      if (branchMobileCards) {
        branchMobileCards.innerHTML = '<div class="brn-mobile-state-card">Loading company branches...</div>';
      }

      const res = await Api.get(API.BRANCHES);
      branchesList = res.data || res || [];
      const activeBranches = branchesList.filter(b => b.isActive !== false);
      if (typeof Storage.reconcileBranchContext === 'function') {
        Storage.reconcileBranchContext(activeBranches);
      }
      if (typeof Header?.syncBranchContext === 'function') {
        Header.syncBranchContext({ reloadOnChange: false });
      }
      renderStats();
      renderTable();
    } catch (err) {
      Toast.error(err.message || 'Failed to load company branches');
      if (branchMobileCards) {
        branchMobileCards.innerHTML = '<div class="brn-mobile-state-card">Failed to load company branches. Please check backend connection.</div>';
      }
      branchesTableBody.innerHTML = `
        <tr>
          <td colspan="6" style="padding:40px; text-align:center; color:var(--color-danger,#ef4444);">
            Failed to load company branches. Please check backend connection.
          </td>
        </tr>
      `;
    }
  }

  function renderStats() {
    const total = branchesList.length;
    const activeCount = branchesList.filter(b => b.isActive !== false).length;
    const unitLabel = total === 1 ? 'Branch' : 'Branches';
    const labelText = activeCount !== total
      ? `${total} ${unitLabel} (${activeCount} Active)`
      : `${total} ${unitLabel}`;
    if (branchCountBadgeDesktop) {
      branchCountBadgeDesktop.textContent = labelText;
    }
    if (branchCountBadge) {
      branchCountBadge.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 21h18"></path>
          <path d="M5 21V7l8-4v18"></path>
          <path d="M19 21V11l-6-4"></path>
        </svg>
        <span>${Utils.escapeHtml(labelText)}</span>
      `;
    }
    const totalCountText = document.getElementById('totalCountText');
    if (totalCountText) {
      totalCountText.textContent = total === 1
        ? '1 company branch configured'
        : `Total ${total} company branches`;
    }
  }

  function renderTable() {
    const q = (branchSearchInput?.value || '').trim().toLowerCase();
    const statusMode = branchStatusFilter?.value || 'ALL';
    if (brnMobileFilterBtn) {
      brnMobileFilterBtn.classList.toggle('has-active', statusMode !== 'ALL');
    }

    const activeBranchId = String(Storage.getActiveBranchId());
    const activeBranches = branchesList.filter(b => b.isActive !== false);
    const isSingleActiveMode = activeBranches.length === 1;

    if (singleBranchInfoPill) {
      singleBranchInfoPill.classList.toggle('hidden', !isSingleActiveMode);
    }
    if (switchToAllBtn) {
      switchToAllBtn.classList.toggle('hidden', !(activeBranches.length > 1 && activeBranchId !== 'ALL'));
    }

    const filtered = branchesList.filter(b => {
      const isBranchActive = b.isActive !== false;
      if (statusMode === 'ACTIVE' && !isBranchActive) return false;
      if (statusMode === 'INACTIVE' && isBranchActive) return false;

      if (q) {
        const matchName = (b.name || '').toLowerCase().includes(q);
        const matchCode = (b.branchCode || '').toLowerCase().includes(q);
        const matchCity = (b.city || '').toLowerCase().includes(q);
        const matchPhone= (b.phone || '').includes(q);
        const matchGst  = (b.gstNumber || '').toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchCity && !matchPhone && !matchGst) {
          return false;
        }
      }
      return true;
    });

    const totalCountText = document.getElementById('totalCountText');
    if (totalCountText) {
      const unit = branchesList.length === 1 ? 'company branch' : 'company branches';
      totalCountText.textContent = filtered.length === branchesList.length && branchesList.length === 1
        ? 'Showing the only configured company branch'
        : `Showing ${filtered.length} of ${branchesList.length} ${unit}`;
    }

    if (brnMobileCountLine) {
      const countUnit = filtered.length === 1 ? 'Branch Found' : 'Branches Found';
      brnMobileCountLine.innerHTML = `<strong>${filtered.length}</strong> ${countUnit}`;
    }

    renderMobileBranchCards(filtered, activeBranchId, isSingleActiveMode);

    if (filtered.length === 0) {
      branchesTableBody.innerHTML = `
        <tr>
          <td colspan="6" style="padding:40px; text-align:center; color:var(--text-muted);">
            ${branchesList.length === 0 ? 'No company branches configured yet. Click "Add New Branch" to create one.' : 'No company branches match your search criteria.'}
          </td>
        </tr>
      `;
      return;
    }

    branchesTableBody.innerHTML = filtered.map(b => {
      const isBranchActive = b.isActive !== false;
      const isCurrentContext = isBranchActive && activeBranchId === String(b.id);
      const safeName = Utils.escapeHtml(b.name || '');
      const safeCode = Utils.escapeHtml(b.branchCode || '');
      const safeCity = Utils.escapeHtml(b.city || '');
      const safeAddress = Utils.escapeHtml(b.address || 'Address not configured');
      const safePhone = Utils.escapeHtml(b.phone || '');
      const safeGst = Utils.escapeHtml(b.gstNumber || '');

      let contextActionHtml = '';
      if (!isBranchActive) {
        contextActionHtml = `
          <span class="status-pill" style="color:var(--text-muted); margin-right:4px;">
            <span class="status-dot-inactive"></span>
            Inactive
          </span>
        `;
      } else if (isCurrentContext) {
        contextActionHtml = `
          <span class="badge badge-primary" style="font-size:11px; padding:4px 10px;">
            Active
          </span>
        `;
      } else if (!isSingleActiveMode) {
        contextActionHtml = `
          <button type="button" class="btn btn-outline btn-sm branch-switch-btn" data-branch-id="${b.id}" data-branch-name="${safeName}" title="Switch active branch to this location">
            Switch
          </button>
        `;
      }

      return `
        <tr class="${isCurrentContext ? 'branch-row-active' : ''}">
          <td>
            <span class="branch-code-badge">${safeCode}</span>
          </td>

          <td>
            <div class="branch-title-wrap">
              <div class="branch-name">
                ${safeName}
                ${isCurrentContext ? '<span class="badge badge-primary" style="font-size:10px;">Active Context</span>' : ''}
                ${!isBranchActive ? '<span class="badge badge-neutral" style="font-size:10px;">Inactive</span>' : ''}
              </div>
              <div class="branch-address">
                ${safeCity ? `<b>${safeCity}</b> • ` : ''}${safeAddress}
              </div>
            </div>
          </td>

          <td>
            <div class="branch-contact-wrap">
              <div class="branch-contact-phone">
                ${safePhone ? `📞 ${safePhone}` : '<span style="color:var(--text-muted);">No phone</span>'}
              </div>
              <div class="branch-contact-gst">
                ${safeGst ? `GST: ${safeGst}` : 'GST: N/A'}
              </div>
            </div>
          </td>

          <td style="text-align:center;">
            <span class="branch-count-chip accent">
              ${b.employeeCount || 0} Staff
            </span>
          </td>

          <td style="text-align:center;">
            <span class="branch-count-chip">
              ${b.orderCount || 0} Orders
            </span>
          </td>

          <td style="text-align:right;">
            <div class="branch-actions-wrap">
              ${contextActionHtml}
              <button type="button" class="btn btn-ghost btn-sm" onclick="window.openEditModal(${b.id})" title="Edit Branch">
                Edit
              </button>
              <button type="button" class="btn btn-ghost btn-sm" onclick="window.toggleBranchStatus(${b.id}, ${isBranchActive})" title="${isBranchActive ? 'Deactivate Branch' : 'Activate Branch'}">
                ${isBranchActive ? 'Deactivate' : 'Activate'}
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    branchesTableBody.querySelectorAll('.branch-switch-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        window.switchToBranch(btn.dataset.branchId, btn.dataset.branchName);
      });
    });
  }

  function renderMobileBranchCards(filtered, activeBranchId, isSingleActiveMode) {
    if (!branchMobileCards) return;

    if (!filtered || filtered.length === 0) {
      branchMobileCards.innerHTML = `<div class="brn-mobile-state-card">${
        branchesList.length === 0
          ? 'No company branches configured yet. Tap "+ Add New Branch" to create one.'
          : 'No company branches match your search criteria.'
      }</div>`;
      return;
    }

    branchMobileCards.innerHTML = filtered.map(b => {
      const isBranchActive = b.isActive !== false;
      const isCurrentContext = isBranchActive && activeBranchId === String(b.id);
      const safeName = Utils.escapeHtml(b.name || 'Unnamed Branch');
      const safeCity = Utils.escapeHtml(b.city || '');
      const safeAddress = Utils.escapeHtml(b.address || 'Address not configured');
      const locationText = safeCity ? `${safeCity} – ${safeAddress}` : safeAddress;
      const safePhone = Utils.escapeHtml(b.phone || 'No phone');
      const safeGst = Utils.escapeHtml(b.gstNumber || 'N/A');
      const initials = Utils.escapeHtml(
        typeof Utils.initials === 'function'
          ? Utils.initials(b.name || 'BR')
          : String(b.name || 'BR').slice(0, 2).toUpperCase()
      );
      const empCount = Number(b.employeeCount || 0);
      const orderCount = Number(b.orderCount || 0);
      const toggleLabel = isBranchActive ? 'Deactivate' : 'Activate';

      return `
        <div class="brn-mobile-card">
          <div class="brn-mcard-header">
            <div class="brn-mcard-monogram">${initials}</div>
            <div class="brn-mcard-main">
              <div class="brn-mcard-title-row">
                <span class="brn-mcard-name">${safeName}</span>
                <span class="brn-mcard-status-pill ${isBranchActive ? 'brn-mcard-status-pill--active' : 'brn-mcard-status-pill--inactive'}">
                  <span class="brn-mcard-status-dot" aria-hidden="true"></span>
                  <span>${isBranchActive ? 'Active Branch' : 'Inactive'}</span>
                </span>
              </div>

              <div class="brn-mcard-info-line">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                  <circle cx="12" cy="10" r="3"></circle>
                </svg>
                <span>${locationText}</span>
              </div>

              <div class="brn-mcard-info-line">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
                </svg>
                <span class="brn-mcard-phone">${safePhone}</span>
              </div>

              <div class="brn-mcard-info-line">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                  <polyline points="14 2 14 8 20 8"></polyline>
                  <line x1="8" y1="13" x2="16" y2="13"></line>
                  <line x1="8" y1="17" x2="12" y2="17"></line>
                </svg>
                <span>GST: ${safeGst}</span>
              </div>
            </div>

            <div class="brn-mcard-menu-wrap">
              <button type="button" class="brn-mcard-dots-btn" aria-label="More actions for ${safeName}" onclick="window.toggleBranchCardMenu(this, event)">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                  <circle cx="12" cy="5" r="2"></circle>
                  <circle cx="12" cy="12" r="2"></circle>
                  <circle cx="12" cy="19" r="2"></circle>
                </svg>
              </button>
              <div class="brn-mcard-menu hidden">
                <button type="button" class="brn-mcard-menu-item" onclick="window.openViewBranchModal(${b.id})">View Branch Profile</button>
                <button type="button" class="brn-mcard-menu-item" onclick="window.openEditModal(${b.id})">Edit Branch</button>
                ${isBranchActive && !isCurrentContext && !isSingleActiveMode
                  ? `<button type="button" class="brn-mcard-menu-item" onclick="window.switchToBranch(${b.id}, '${safeName.replace(/'/g, "\\'")}')">Switch Active Context</button>`
                  : ''}
                <button type="button" class="brn-mcard-menu-item" onclick="window.toggleBranchStatus(${b.id}, ${isBranchActive})">${toggleLabel}</button>
              </div>
            </div>
          </div>

          <div class="brn-mcard-metrics">
            <div class="brn-metric-tile brn-metric-tile--workforce">
              <span class="brn-metric-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                  <circle cx="9" cy="7" r="4"></circle>
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                  <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                </svg>
              </span>
              <div class="brn-metric-text">
                <span class="brn-metric-label">WORKFORCE</span>
                <span class="brn-metric-value">${empCount} Staff</span>
              </div>
            </div>

            <div class="brn-metric-tile brn-metric-tile--orders">
              <span class="brn-metric-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
                  <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
                  <line x1="12" y1="22.08" x2="12" y2="12"></line>
                </svg>
              </span>
              <div class="brn-metric-text">
                <span class="brn-metric-label">ORDERS</span>
                <span class="brn-metric-value">${orderCount} Orders</span>
              </div>
            </div>
          </div>

          <div class="brn-mcard-actions">
            <div class="brn-mcard-actions-left">
              <button type="button" class="brn-mcard-btn" onclick="window.openViewBranchModal(${b.id})">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                  <circle cx="12" cy="12" r="3"></circle>
                </svg>
                <span>View</span>
              </button>
              <button type="button" class="brn-mcard-btn" onclick="window.openEditModal(${b.id})">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 20h9"></path>
                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                </svg>
                <span>Edit</span>
              </button>
            </div>
            <button type="button" class="brn-mcard-btn ${isBranchActive ? 'brn-mcard-btn--danger' : 'brn-mcard-btn--success'}" onclick="window.toggleBranchStatus(${b.id}, ${isBranchActive})">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M18.36 6.64a9 9 0 1 1-12.73 0"></path>
                <line x1="12" y1="2" x2="12" y2="12"></line>
              </svg>
              <span>${toggleLabel}</span>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  window.toggleBranchCardMenu = (btn, event) => {
    event?.stopPropagation();
    const wrap = btn?.closest('.brn-mcard-menu-wrap');
    const menu = wrap?.querySelector('.brn-mcard-menu');
    const wasHidden = menu ? menu.classList.contains('hidden') : true;
    document.querySelectorAll('.brn-mcard-menu').forEach(m => m.classList.add('hidden'));
    if (menu && wasHidden) menu.classList.remove('hidden');
  };

  window.openViewBranchModal = (id) => {
    const branch = branchesList.find(b => b.id === id);
    if (!branch || !viewBranchModalBackdrop) return;
    const isBranchActive = branch.isActive !== false;
    const activeBranchId = String(Storage.getActiveBranchId());
    const activeBranches = branchesList.filter(b => b.isActive !== false);
    const isCurrentContext = isBranchActive && activeBranchId === String(branch.id);

    if (viewBranchModalTitle) viewBranchModalTitle.textContent = branch.name || 'Branch Profile';
    if (viewBranchModalSubtitle) {
      viewBranchModalSubtitle.textContent = `${branch.branchCode || ''} • ${isBranchActive ? 'Active Branch' : 'Inactive Branch'}`;
    }

    if (viewBranchModalBody) {
      viewBranchModalBody.innerHTML = `
        <div class="brn-modal-section">
          <div class="brn-modal-section-title">Branch Details &amp; Tax Information</div>
          <div class="brn-view-grid">
            <div class="brn-view-field">
              <span class="brn-view-label">Branch Code</span>
              <span class="brn-view-value">${Utils.escapeHtml(branch.branchCode || '—')}</span>
            </div>
            <div class="brn-view-field">
              <span class="brn-view-label">Status</span>
              <span class="brn-view-value">${isBranchActive ? 'Active Branch' : 'Inactive'}</span>
            </div>
            <div class="brn-view-field">
              <span class="brn-view-label">GSTIN / Tax Number</span>
              <span class="brn-view-value">${Utils.escapeHtml(branch.gstNumber || 'N/A')}</span>
            </div>
            <div class="brn-view-field">
              <span class="brn-view-label">City / Region</span>
              <span class="brn-view-value">${Utils.escapeHtml(branch.city || '—')}</span>
            </div>
          </div>
        </div>

        <div class="brn-modal-section">
          <div class="brn-modal-section-title">Address &amp; Contact</div>
          <div class="brn-view-grid">
            <div class="brn-view-field" style="grid-column:1 / -1;">
              <span class="brn-view-label">Full Address</span>
              <span class="brn-view-value">${Utils.escapeHtml(branch.address || 'Address not configured')}</span>
            </div>
            <div class="brn-view-field">
              <span class="brn-view-label">Phone Number</span>
              <span class="brn-view-value">${Utils.escapeHtml(branch.phone || 'No phone')}</span>
            </div>
            <div class="brn-view-field">
              <span class="brn-view-label">Email Address</span>
              <span class="brn-view-value">${Utils.escapeHtml(branch.email || 'Not configured')}</span>
            </div>
          </div>
        </div>

        <div class="brn-modal-section brn-modal-section--info">
          <div class="brn-modal-section-title">Workforce, Login Permissions &amp; Order Scope</div>
          <div class="brn-view-grid" style="margin-bottom:10px;">
            <div class="brn-view-field">
              <span class="brn-view-label">Employee Allocation</span>
              <span class="brn-view-value">${Number(branch.employeeCount || 0)} Staff Assigned</span>
            </div>
            <div class="brn-view-field">
              <span class="brn-view-label">Branch Orders</span>
              <span class="brn-view-value">${Number(branch.orderCount || 0)} Total Orders</span>
            </div>
          </div>
          <p class="brn-modal-info-text">
            Branch transactions and logins stay scoped to this branch, while System Administrators can view consolidated multi-branch ERP reports.
          </p>
          <div class="brn-modal-quick-links">
            <a href="../employee/employee.html" class="btn btn-ghost btn-xs">Staff Directory</a>
            <a href="../user/user.html" class="btn btn-ghost btn-xs">Login Permissions</a>
            <a href="../order/order.html" class="btn btn-ghost btn-xs">Branch Orders</a>
            <a href="../report/report.html" class="btn btn-ghost btn-xs">ERP Reports</a>
          </div>
        </div>
      `;
    }

    if (viewBranchEditBtn) {
      viewBranchEditBtn.onclick = () => {
        closeViewModal();
        window.openEditModal(branch.id);
      };
    }
    if (viewBranchSwitchBtn) {
      const canSwitch = isBranchActive && !isCurrentContext && activeBranches.length > 1;
      viewBranchSwitchBtn.classList.toggle('hidden', !canSwitch);
      viewBranchSwitchBtn.onclick = () => {
        window.switchToBranch(branch.id, branch.name);
        closeViewModal();
      };
    }

    viewBranchModalBackdrop.classList.remove('hidden');
  };

  function closeViewModal() {
    if (viewBranchModalBackdrop) viewBranchModalBackdrop.classList.add('hidden');
  }

  // Window actions
  window.switchToBranch = (branchId, branchName) => {
    Storage.setActiveBranchId(branchId, branchName);
    if (typeof Header?.syncBranchContext === 'function') {
      Header.syncBranchContext({ reloadOnChange: false });
    }
    Toast.success(`Switched active branch to: ${branchName}`);
    renderTable();
  };

  window.openEditModal = (id) => {
    const branch = branchesList.find(b => b.id === id);
    if (!branch) return;

    editBranchId.value = branch.id;
    branchCodeInput.value = branch.branchCode;
    branchCodeInput.disabled = true; // Code cannot be edited
    branchNameInput.value = branch.name || '';
    branchCityInput.value = branch.city || '';
    branchAddressInput.value = branch.address || '';
    branchPhoneInput.value = branch.phone || '';
    branchEmailInput.value = branch.email || '';
    branchGstInput.value = branch.gstNumber || '';

    branchModalTitle.textContent = 'Edit Company Branch';
    branchModalSubtitle.textContent = `Update details for ${branch.name}`;
    branchModalBackdrop.classList.remove('hidden');
  };

  window.toggleBranchStatus = (id, currentlyActive = true) => {
    const action = currentlyActive ? 'deactivate' : 'activate';
    const branch = branchesList.find(b => b.id === id);
    const label = branch?.name || 'this branch';
    Modal.confirm(
      `Are you sure you want to ${action} ${label}?`,
      async () => {
        try {
          await Api.patch(API.BRANCH_STATUS(id));
          Toast.success(`Branch ${action}d successfully`);
          await loadBranches();
        } catch (err) {
          Toast.error(err.message || 'Failed to update branch status');
        }
      },
      {
        title: `${action.charAt(0).toUpperCase() + action.slice(1)} Branch`,
        confirmText: action.charAt(0).toUpperCase() + action.slice(1),
        danger: currentlyActive,
      }
    );
  };

  function openCreateModal() {
    branchForm.reset();
    editBranchId.value = '';
    branchCodeInput.disabled = false;
    branchModalTitle.textContent = 'Add New Branch';
    branchModalSubtitle.textContent = 'Create a new company branch location';
    branchModalBackdrop.classList.remove('hidden');
    branchCodeInput.focus();
  }

  function closeModal() {
    branchModalBackdrop.classList.add('hidden');
    branchForm.reset();
  }

  async function handleFormSubmit(e) {
    e.preventDefault();

    const isEdit = !!editBranchId.value;
    const body = {
      name:       branchNameInput.value.trim(),
      city:       branchCityInput.value.trim(),
      address:    branchAddressInput.value.trim(),
      phone:      branchPhoneInput.value.trim(),
      email:      branchEmailInput.value.trim(),
      gstNumber:  branchGstInput.value.trim().toUpperCase(),
    };

    try {
      if (isEdit) {
        await Api.put(API.BRANCH(editBranchId.value), body);
        Toast.success('Branch updated successfully');
      } else {
        body.branchCode = branchCodeInput.value.trim().toUpperCase();
        await Api.post(API.BRANCHES, body);
        Toast.success('New branch created successfully');
      }

      closeModal();
      loadBranches();
    } catch (err) {
      Toast.error(err.message || 'Failed to save branch');
    }
  }
});
