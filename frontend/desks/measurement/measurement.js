/**
 * Ritham ERP — Customer Measurement Desk (measurement.js)
 * Sizing Specifications & Profiles Linked Directly to Customer Mobile Number & Name
 */

'use strict';

document.addEventListener('DOMContentLoaded', async () => {

  if (!Router.protect()) return;

  Sidebar.init({ activePage: 'measurement' });
  Header.init({ title: 'Customer Measurements', subtitle: 'Garment Profiles by Mobile Number' });
  Sidebar.bindBottomNav?.(document.getElementById('msrBottomNav'));

  let allRecords = [];
  let currentFilter = 'ALL';
  let currentSort = 'UPDATED_DESC';
  let msrCurrentPage = 1;
  let msrPageSize = 10;
  let searchTimer = null;
  let lookupTimer = null;
  let _isLoadingRecords = false;
  let _recordsHasLoaded = false;

  const gridEl       = document.getElementById('msrCardsGrid');
  const paginationEl = document.getElementById('msrPagination');
  const searchInput  = document.getElementById('msrSearchInput');
  const sortSelect   = document.getElementById('msrSortSelect');
  const refreshBtn   = document.getElementById('refreshBtn');
  const newBtn       = document.getElementById('newMeasurementBtn');

  function closeAllMsrMobileMenus(exceptMenu = null) {
    document.querySelectorAll('.msr-mcard-menu:not(.hidden)').forEach(menu => {
      if (menu !== exceptMenu) menu.classList.add('hidden');
    });
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.msr-mcard-more-wrap')) {
      closeAllMsrMobileMenus();
    }
  });

  // Sheet View Modal
  const sheetModalBackdrop = document.getElementById('printSheetModalBackdrop');
  const sheetModalBody     = document.getElementById('sheetModalBody');
  const closeSheetBtn      = document.getElementById('closeSheetModalBtn');
  const closeSheetFooter   = document.getElementById('closeSheetFooterBtn');
  const printBtn           = document.getElementById('triggerPrintBtn');

  // Record / Edit Modal
  const recordModalBackdrop = document.getElementById('recordMeasurementModalBackdrop');
  const recordModalTitle    = document.getElementById('recordModalTitle');
  const closeRecordModalBtn = document.getElementById('closeRecordModalBtn');
  const cancelRecordModalBtn= document.getElementById('cancelRecordModalBtn');
  const saveMeasurementBtn  = document.getElementById('saveMeasurementBtn');

  const modalMobile      = document.getElementById('modalCustomerMobile');
  const modalName        = document.getElementById('modalCustomerName');
  const modalGarmentType = document.getElementById('modalGarmentType');
  const modalNotes       = document.getElementById('modalNotes');
  const lookupStatus     = document.getElementById('custLookupStatus');
  const blousePanel      = document.getElementById('modalBlousePanel');
  const chudiPanel       = document.getElementById('modalChudiPanel');
  const frockPanel       = document.getElementById('modalFrockPanel');
  const halfSareePanel   = document.getElementById('modalHalfSareePanel');
  const clearBlouseBtn   = document.getElementById('clearModalBlouseBtn');
  const clearChudiBtn    = document.getElementById('clearModalChudiBtn');
  const clearFrockBtn    = document.getElementById('clearModalFrockBtn');
  const clearHalfSareeBtn= document.getElementById('clearModalHalfSareeBtn');

  if (typeof Utils !== 'undefined' && Utils.renderChudiFormatMeasurementFields) {
    Utils.renderChudiFormatMeasurementFields('modalFrockGrid', 'frock', 'measurement');
    Utils.renderChudiFormatMeasurementFields('modalHalfSareeGrid', 'half_saree', 'measurement');
  }

  const MSR_PANELS = {
    BLOUSE: {
      panel: blousePanel,
      clearBtn: clearBlouseBtn,
      selector: '#modalBlousePanel input[data-garment="blouse"]',
      tagCls: 'tag-blouse',
      label: '👗 Blouse',
      cardTag: '👗 Blouse (20 Specs)',
      sheetTag: '👗 Blouse Tailoring Specification',
    },
    CHUDI: {
      panel: chudiPanel,
      clearBtn: clearChudiBtn,
      selector: '#modalChudiPanel input[data-garment="chudi"]',
      tagCls: 'tag-chudi',
      label: '👘 Chudi',
      cardTag: '👘 Chudi (20 Specs)',
      sheetTag: '👘 Chudi Tailoring Specification',
    },
    FROCK: {
      panel: frockPanel,
      clearBtn: clearFrockBtn,
      selector: '#modalFrockPanel input[data-garment="frock"]',
      tagCls: 'tag-frock',
      label: '🎀 Frock',
      cardTag: '🎀 Frock (20 Specs)',
      sheetTag: '🎀 Frock Tailoring Specification',
    },
    HALF_SAREE: {
      panel: halfSareePanel,
      clearBtn: clearHalfSareeBtn,
      selector: '#modalHalfSareePanel input[data-garment="half_saree"]',
      tagCls: 'tag-half-saree',
      label: '🥻 Half Saree',
      cardTag: '🥻 Half Saree (20 Specs)',
      sheetTag: '🥻 Half Saree Tailoring Specification',
    },
  };

  function getMsrPanelConfig(garmentType) {
    return MSR_PANELS[String(garmentType || 'BLOUSE').toUpperCase()] || MSR_PANELS.CHUDI;
  }

  function closeSheetModal() {
    sheetModalBackdrop?.classList.add('hidden');
  }

  function closeRecordModal() {
    recordModalBackdrop?.classList.add('hidden');
  }

  closeSheetBtn?.addEventListener('click', closeSheetModal);
  closeSheetFooter?.addEventListener('click', closeSheetModal);
  sheetModalBackdrop?.addEventListener('click', e => {
    if (e.target === sheetModalBackdrop) closeSheetModal();
  });

  closeRecordModalBtn?.addEventListener('click', closeRecordModal);
  cancelRecordModalBtn?.addEventListener('click', closeRecordModal);
  recordModalBackdrop?.addEventListener('click', e => {
    if (e.target === recordModalBackdrop) closeRecordModal();
  });

  printBtn?.addEventListener('click', () => {
    window.print();
  });

  // Toggle Blouse / Chudi / Frock panels in modal
  function updateModalGarmentPanels() {
    const selected = String(modalGarmentType.value || 'BLOUSE').toUpperCase();
    Object.entries(MSR_PANELS).forEach(([gType, cfg]) => {
      if (cfg.panel) cfg.panel.style.display = selected === gType ? 'block' : 'none';
    });
  }
  modalGarmentType?.addEventListener('change', () => {
    updateModalGarmentPanels();
    if (modalMobile.value.trim().length === 10) {
      checkExistingCustomerSpecs(modalMobile.value.trim(), modalGarmentType.value);
    }
  });

  Object.values(MSR_PANELS).forEach(cfg => {
    cfg.clearBtn?.addEventListener('click', () => {
      document.querySelectorAll(cfg.selector).forEach(inp => inp.value = '');
    });
  });

  // Mobile number lookup in Record modal
  modalMobile?.addEventListener('input', () => {
    clearTimeout(lookupTimer);
    const mobile = modalMobile.value.trim();
    if (!/^\d+$/.test(mobile)) {
      modalMobile.value = mobile.replace(/\D/g, '');
    }

    if (modalMobile.value.length === 10) {
      if (/^[6-9]\d{9}$/.test(modalMobile.value)) {
        lookupTimer = setTimeout(() => performCustomerLookup(modalMobile.value), 250);
      } else {
        if (lookupStatus) lookupStatus.innerHTML = '<span style="color:#EF4444;">⚠️ Please enter a valid Indian mobile number (starts with 6-9)</span>';
      }
    } else {
      if (lookupStatus) lookupStatus.innerHTML = '';
    }
  });

  async function performCustomerLookup(mobile) {
    if (!lookupStatus) return;
    lookupStatus.innerHTML = '<span style="color:#818CF8;">Checking customer directory…</span>';

    try {
      const res = await Api.get(API.CUSTOMER(mobile));
      const cust = res?.data ?? res;
      if (cust && cust.customerName) {
        if (!modalName.value.trim() || modalName.value === 'Customer') {
          modalName.value = cust.customerName;
        }
        lookupStatus.innerHTML = `<span style="color:#10B981;">✅ Registered: <strong>${cust.customerName}</strong></span>`;
      } else {
        lookupStatus.innerHTML = '<span style="color:#F59E0B;">✨ New customer — will be saved to directory</span>';
      }
    } catch (_) {
      lookupStatus.innerHTML = '<span style="color:#F59E0B;">✨ New customer — will be saved to directory</span>';
    }

    // Check if specs already exist for this mobile & garment
    checkExistingCustomerSpecs(mobile, modalGarmentType.value);
  }

  async function checkExistingCustomerSpecs(mobile, garmentType) {
    try {
      const res = await Api.get(`${API.MEASUREMENTS}/customer/${mobile}/garment/${garmentType}`);
      const record = res?.data ?? res;
      if (record && record.measurements && Object.keys(record.measurements).length > 0) {
        populateModalMeasurements(record.garmentType, record.measurements, record.notes);
        Toast.info(`Loaded existing saved ${record.garmentType} specs for editing`);
      }
    } catch (_) {}
  }

  function populateModalMeasurements(garmentType, measurements = {}, notes = '') {
    const gUpper = String(garmentType || 'BLOUSE').toUpperCase();
    if (modalGarmentType && MSR_PANELS[gUpper]) modalGarmentType.value = gUpper;
    if (modalNotes) modalNotes.value = (notes && !notes.includes('Order #') && !notes.includes('Auto-synced')) ? notes : '';
    updateModalGarmentPanels();

    const normalized = Utils.normalizeMeasurementMap(gUpper, measurements);
    const { selector } = getMsrPanelConfig(gUpper);

    document.querySelectorAll(selector).forEach(input => {
      const key = input.getAttribute('data-key');
      input.value = normalized[key] || '';
    });
  }

  function collectModalMeasurements(garmentType) {
    const measurements = {};
    const { selector } = getMsrPanelConfig(garmentType);

    document.querySelectorAll(selector).forEach(input => {
      const val = input.value.trim();
      const key = input.getAttribute('data-key');
      if (val && key) {
        measurements[key] = val;
      }
    });
    return measurements;
  }

  // Open Record Modal (New)
  newBtn?.addEventListener('click', () => {
    recordModalTitle.textContent = 'Record Customer Measurements';
    modalMobile.value = '';
    modalMobile.readOnly = false;
    modalName.value = '';
    modalGarmentType.value = 'BLOUSE';
    modalNotes.value = '';
    if (lookupStatus) lookupStatus.innerHTML = '';
    document.querySelectorAll('#recordMeasurementModalBackdrop input[data-key]').forEach(inp => inp.value = '');
    updateModalGarmentPanels();
    recordModalBackdrop.classList.remove('hidden');
    modalMobile.focus();
  });

  // Open Edit Modal for a specific saved profile
  window.editCustomerMeasurement = function(recordId) {
    const r = allRecords.find(item => String(item.id) === String(recordId));
    if (!r) return;

    recordModalTitle.textContent = `Edit Measurements — ${r.customerName}`;
    modalMobile.value = r.customerMobile;
    modalMobile.readOnly = false;
    modalName.value = r.customerName;
    if (lookupStatus) lookupStatus.innerHTML = `<span style="color:#10B981;">📱 Mobile: ${r.customerMobile}</span>`;

    populateModalMeasurements(r.garmentType, r.measurements, r.notes);
    recordModalBackdrop.classList.remove('hidden');
  };

  // Save Customer Measurement Action
  saveMeasurementBtn?.addEventListener('click', async () => {
    const mobile = modalMobile.value.trim();
    const name   = modalName.value.trim();
    const garment= modalGarmentType.value;
    const rawNotes = modalNotes.value.trim();
    const notes = (rawNotes && !rawNotes.includes('Order #') && !rawNotes.includes('Auto-synced')) ? rawNotes : null;

    if (!mobile || !/^[6-9]\d{9}$/.test(mobile)) {
      Toast.error('Please enter a valid 10-digit Indian mobile number');
      modalMobile.focus();
      return;
    }

    if (!name || name.length < 2) {
      Toast.error('Please enter customer name');
      modalName.focus();
      return;
    }

    const measurements = collectModalMeasurements(garment);
    if (Object.keys(measurements).length === 0) {
      Toast.error(`Please enter at least 1 measurement for ${garment}`);
      return;
    }

    const payload = {
      customerMobile: mobile,
      customerName: name,
      garmentType: garment,
      measurements: measurements,
      notes: notes
    };

    Utils.setLoading(saveMeasurementBtn, true, 'Saving Specs…');

    try {
      await Api.post(API.MEASUREMENTS, payload);
      Toast.success(`Customer measurements saved for ${name} (${mobile})! 🎉`);
      closeRecordModal();
      await loadRecords();
    } catch (err) {
      Toast.error(err.message || 'Failed to save customer measurements');
    } finally {
      Utils.setLoading(saveMeasurementBtn, false);
    }
  });

  // ── Load Measurement Records Directly Linked by Mobile & Name ──────────
  async function loadRecords(silent = false) {
    if (_isLoadingRecords) return;
    _isLoadingRecords = true;
    if (!silent || !_recordsHasLoaded) {
      if (paginationEl) paginationEl.innerHTML = '';
      gridEl.innerHTML = `
        <div style="grid-column:1/-1;padding:48px;text-align:center;color:var(--text-muted);">
          <div class="spinner" style="margin:0 auto 12px;width:26px;height:26px;border:2px solid rgba(255,255,255,0.1);border-top-color:#818CF8;border-radius:50%;animation:spin 0.7s linear infinite;"></div>
          Loading customer tailoring measurement profiles…
        </div>
      `;
    }

    try {
      const data = await Api.get(`${API.MEASUREMENTS}?size=250&sortBy=updatedAt&sortDir=desc`);
      const records = data?.content ?? data ?? [];

      allRecords = records.filter(r => r && r.measurements && Object.keys(r.measurements).length > 0);
      _recordsHasLoaded = true;

      updateStats();
      renderCards();
    } catch (err) {
      if (!silent || !_recordsHasLoaded) {
        if (paginationEl) paginationEl.innerHTML = '';
        gridEl.innerHTML = `
          <div style="grid-column:1/-1;padding:48px;text-align:center;color:var(--text-muted);">
            <div style="font-size:24px;margin-bottom:8px;">⚠️</div>
            <div style="font-weight:600;color:var(--text-primary);margin-bottom:4px;">Failed to load measurement records</div>
            <div style="font-size:12px;">${err.message || 'Please verify connection and retry'}</div>
          </div>
        `;
      }
    } finally {
      _isLoadingRecords = false;
    }
  }

  // ── Stats update ──────────────────────────────────────────────────────
  function updateStats() {
    const total     = allRecords.length;
    const blouse    = allRecords.filter(r => r.garmentType === 'BLOUSE').length;
    const chudi     = allRecords.filter(r => r.garmentType === 'CHUDI').length;
    const frock     = allRecords.filter(r => r.garmentType === 'FROCK').length;
    const halfSaree = allRecords.filter(r => r.garmentType === 'HALF_SAREE').length;

    document.getElementById('statTotalProfiles').textContent  = total;
    document.getElementById('statBlouseProfiles').textContent = blouse;
    document.getElementById('statChudiProfiles').textContent  = chudi;
    const statFrock = document.getElementById('statFrockProfiles');
    if (statFrock) statFrock.textContent = frock;
    const statHalfSaree = document.getElementById('statHalfSareeProfiles');
    if (statHalfSaree) statHalfSaree.textContent = halfSaree;

    document.getElementById('countAll').textContent    = total;
    document.getElementById('countBlouse').textContent = blouse;
    document.getElementById('countChudi').textContent  = chudi;
    const countFrock = document.getElementById('countFrock');
    if (countFrock) countFrock.textContent = frock;
    const countHalfSaree = document.getElementById('countHalfSaree');
    if (countHalfSaree) countHalfSaree.textContent = halfSaree;
  }

  function sortRecords(list) {
    const arr = [...list];
    if (currentSort === 'NAME_ASC') {
      arr.sort((a, b) => String(a.customerName || '').localeCompare(String(b.customerName || '')));
    } else if (currentSort === 'SPECS_DESC') {
      arr.sort((a, b) => Object.keys(b.measurements || {}).length - Object.keys(a.measurements || {}).length);
    } else {
      arr.sort((a, b) => {
        const ta = new Date(a.updatedAt || a.createdAt || 0).getTime();
        const tb = new Date(b.updatedAt || b.createdAt || 0).getTime();
        return tb - ta;
      });
    }
    return arr;
  }

  // ── Render Cards (Customer Profile Based, Paginated) ──────────────────
  function renderCards() {
    const query = (searchInput?.value || '').toLowerCase().trim();

    let filtered = allRecords.filter(r => {
      if (currentFilter !== 'ALL' && (r.garmentType || '').toUpperCase() !== currentFilter) return false;

      if (!query) return true;
      return (r.customerName   || '').toLowerCase().includes(query) ||
             (r.customerMobile || '').includes(query) ||
             (r.notes          || '').toLowerCase().includes(query);
    });

    filtered = sortRecords(filtered);

    if (filtered.length === 0) {
      gridEl.innerHTML = `
        <div style="grid-column:1/-1;padding:48px;text-align:center;color:var(--text-muted);background:var(--bg-surface-1);border-radius:12px;border:1px solid var(--border-default);">
          <div style="font-size:28px;margin-bottom:8px;">📐</div>
          <div style="font-weight:600;color:var(--text-primary);margin-bottom:4px;">No measurement records found</div>
          <div style="font-size:12px;">${query ? `No customer match for "${Utils.escapeHtml(query)}"` : 'Record customer measurements using the button above.'}</div>
        </div>
      `;
      if (paginationEl) paginationEl.innerHTML = '';
      return;
    }

    const totalItems = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / msrPageSize));
    if (msrCurrentPage > totalPages) msrCurrentPage = totalPages;
    if (msrCurrentPage < 1) msrCurrentPage = 1;
    const startIdx = (msrCurrentPage - 1) * msrPageSize;
    const pageRecords = filtered.slice(startIdx, startIdx + msrPageSize);

    gridEl.innerHTML = pageRecords.map(r => {
      const cfg = getMsrPanelConfig(r.garmentType);
      const badgeCls = cfg.tagCls;
      const measurements = Utils.normalizeMeasurementMap(r.garmentType, r.measurements || {});
      const entries = Object.entries(measurements);
      const badgeTxt = `${cfg.label} (${entries.length} Specs)`;
      const mobileRaw = String(r.customerMobile || '').trim();
      const telHref = mobileRaw ? `tel:${encodeURIComponent(mobileRaw.replace(/\s+/g, ''))}` : '';

      const cleanNote = (r.notes && !r.notes.includes('Order #') && !r.notes.includes('Auto-synced')) ? r.notes : null;

      const specGridHtml = entries.length > 0 ? `
        <div class="msr-specs-wrap">
          <div class="msr-specs-inner">
            <div class="msr-specs-grid">
              ${entries.slice(0, 12).map(([k, v], idx) => `
                <div class="msr-spec-cell${idx >= 8 ? ' msr-spec-cell--extra' : ''}">
                  <span class="msr-spec-k">${Utils.escapeHtml(k)}</span>
                  <span class="msr-spec-v" title="${Utils.escapeHtml(v)}">${Utils.escapeHtml(v)}</span>
                </div>
              `).join('')}
              ${entries.length > 12 ? `
                <div class="msr-spec-cell msr-spec-more-desktop" style="background:rgba(129,140,248,0.1);border-color:rgba(129,140,248,0.2);align-items:center;justify-content:center;">
                  <span style="font-size:10px;font-weight:700;color:#818CF8;">+${entries.length - 12} MORE</span>
                </div>
              ` : ''}
            </div>
            ${entries.length > 8 ? `
              <button type="button" class="msr-more-link" data-msr-action="sheet" data-id="${r.id}">+${entries.length - 8} More</button>
            ` : ''}
          </div>
          <button type="button" class="msr-mcard-chevron" data-msr-action="sheet" data-id="${r.id}" aria-label="Open specification sheet">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </button>
        </div>
      ` : `<div style="font-size:12px;color:var(--text-muted);font-style:italic;">No specs recorded</div>`;

      return `
        <div class="msr-card" data-id="${r.id}">
          <div class="msr-card-head">
            <div style="min-width:0;flex:1;">
              <div class="msr-card-customer">${Utils.escapeHtml(r.customerName || 'Customer')}</div>
              <div class="msr-card-meta">
                <span style="font-family:monospace;font-weight:600;color:#6366F1;">📱 ${Utils.escapeHtml(r.customerMobile)}</span>
                ${cleanNote ? `<span>•</span><span style="font-size:11px;color:var(--text-muted);">${Utils.escapeHtml(cleanNote)}</span>` : ''}
              </div>
            </div>
            <div class="msr-card-head-right">
              <span class="garment-tag ${badgeCls}">${badgeTxt}</span>
              <div class="msr-mcard-more-wrap">
                <button type="button" class="msr-mcard-more-btn" aria-label="More options for ${Utils.escapeHtml(r.customerName || 'Customer')}">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <circle cx="12" cy="5" r="1.8"></circle>
                    <circle cx="12" cy="12" r="1.8"></circle>
                    <circle cx="12" cy="19" r="1.8"></circle>
                  </svg>
                </button>
                <div class="msr-mcard-menu hidden" role="menu">
                  <button type="button" class="msr-mcard-menu-item" role="menuitem" data-msr-action="sheet" data-id="${r.id}">Spec Sheet</button>
                  <button type="button" class="msr-mcard-menu-item" role="menuitem" data-msr-action="edit" data-id="${r.id}">Edit Measurements</button>
                  <button type="button" class="msr-mcard-menu-item" role="menuitem" data-msr-action="copy" data-id="${r.id}">Copy Specs</button>
                  ${telHref ? `<a class="msr-mcard-menu-item" role="menuitem" href="${telHref}">Call Customer</a>` : ''}
                </div>
              </div>
            </div>
          </div>

          ${specGridHtml}

          <div class="msr-card-footer">
            <span style="font-size:11.5px;color:var(--text-muted);">
              📅 Updated: ${Utils.formatDate(r.updatedAt || r.createdAt)}
            </span>
            <div class="msr-card-actions">
              <button type="button" class="msr-btn" data-msr-action="copy" data-id="${r.id}" title="Copy specs to clipboard">
                📋 Copy
              </button>
              <button type="button" class="msr-btn" data-msr-action="edit" data-id="${r.id}" title="Edit customer measurements">
                ✏️ Edit
              </button>
              <button type="button" class="msr-btn" style="color:#6366F1;border-color:rgba(99,102,241,0.32);" data-msr-action="sheet" data-id="${r.id}">
                🔍 Spec Sheet
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    if (paginationEl && typeof Utils.renderPagination === 'function') {
      Utils.renderPagination(paginationEl, {
        currentPage: msrCurrentPage,
        totalPages,
        totalItems,
        pageSize: msrPageSize,
        itemLabel: 'profiles',
        pageSizeOptions: [5, 10, 15, 25, 50],
        onPageChange: (nextPage) => {
          msrCurrentPage = nextPage;
          renderCards();
        },
        onPageSizeChange: (nextSize) => {
          msrPageSize = nextSize;
          msrCurrentPage = 1;
          renderCards();
        },
        scrollTarget: '#content',
      });
    }
  }

  // ── Open Spec Sheet Modal (Linked to Customer Mobile) ───────────────────
  window.openSpecSheet = function(recordId) {
    const record = allRecords.find(r => String(r.id) === String(recordId));
    if (!record) return;

    const cfg = getMsrPanelConfig(record.garmentType);
    const badgeCls = cfg.tagCls;
    const badgeTxt = cfg.sheetTag;
    const entries  = Object.entries(Utils.normalizeMeasurementMap(record.garmentType, record.measurements || {}));
    const cleanNote = (record.notes && !record.notes.includes('Order #') && !record.notes.includes('Auto-synced')) ? record.notes : null;

    document.getElementById('sheetModalTitle').textContent = `${record.customerName} — Specification Profile`;
    document.getElementById('sheetModalSub').textContent   = `Customer Mobile: ${record.customerMobile} • Updated ${Utils.formatDate(record.updatedAt || record.createdAt)}`;

    sheetModalBody.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:16px;">
        <!-- Header Info -->
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;background:rgba(255,255,255,0.03);padding:14px 18px;border-radius:10px;border:1px solid rgba(255,255,255,0.08);">
          <div>
            <div style="font-size:11px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;">Customer Profile</div>
            <div style="font-size:18px;font-weight:700;color:var(--text-primary);margin-top:2px;">
              ${Utils.escapeHtml(record.customerName)} 
              <span style="font-size:13px;color:#818CF8;font-family:monospace;margin-left:8px;">(📱 ${Utils.escapeHtml(record.customerMobile)})</span>
            </div>
            ${cleanNote ? `<div style="font-size:12px;color:var(--text-muted);margin-top:4px;">📝 ${Utils.escapeHtml(cleanNote)}</div>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="msr-badge ${badgeCls}" style="font-size:12px;padding:6px 12px;">${badgeTxt}</span>
          </div>
        </div>

        <!-- Full Measurements Table -->
        <div style="background:var(--bg-surface-2);border-radius:10px;border:1px solid var(--border-default);padding:16px;">
          <div style="font-size:11px;font-weight:700;color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:12px;">
            Recorded Dimensions (${entries.length} Fields)
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(130px, 1fr));gap:10px;">
            ${entries.map(([k, v]) => `
              <div style="background:var(--bg-surface-1);border:1px solid rgba(255,255,255,0.05);border-radius:8px;padding:8px 12px;display:flex;flex-direction:column;">
                <span style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">${k}</span>
                <span style="font-size:15px;font-weight:700;color:var(--status-completed);margin-top:3px;">${v}</span>
              </div>
            `).join('')}
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:12px;color:var(--text-muted);padding:8px 4px;">
          <div>Customer Profile Key: <strong style="color:var(--text-primary);">${record.customerMobile}</strong></div>
          <div>Last Sizing Update: <strong style="color:var(--text-primary);">${Utils.formatDate(record.updatedAt || record.createdAt)}</strong></div>
        </div>
      </div>
    `;

    sheetModalBackdrop.classList.remove('hidden');
  };

  // ── Copy Specs to Clipboard ───────────────────────────────────────────
  window.copySpecs = function(recordId) {
    const record = allRecords.find(r => String(r.id) === String(recordId));
    if (!record) return;

    const cleanNote = (record.notes && !record.notes.includes('Order #') && !record.notes.includes('Auto-synced')) ? record.notes : null;

    const lines = [
      `=== RITHAM ERP TAILORING SPECIFICATION ===`,
      `Customer Name: ${record.customerName}`,
      `Mobile Number: ${record.customerMobile}`,
      `Garment: ${record.garmentType}`,
      `Updated: ${Utils.formatDate(record.updatedAt || record.createdAt)}`,
      ...(cleanNote ? [`Notes: ${cleanNote}`] : []),
      `------------------------------------------`,
      ...Object.entries(record.measurements || {}).map(([k, v]) => `${k.padEnd(8)} : ${v}`),
      `==========================================`
    ];

    Utils.copyToClipboard(lines.join('\n')).then(() => {
      Toast.success('Customer measurements copied to clipboard! 📋');
    }).catch(() => {
      Toast.info('Unable to copy automatically');
    });
  };

  // ── Filter Tabs, Stat Cards, Search, Sort & Card Actions ──────────────
  function applyFilterSelection(filterKey) {
    currentFilter = filterKey || 'ALL';
    msrCurrentPage = 1;
    document.querySelectorAll('.msr-tab').forEach(t => {
      t.classList.toggle('active', t.getAttribute('data-filter') === currentFilter);
    });
    renderCards();
  }

  document.querySelectorAll('.msr-tab').forEach(tab => {
    tab.addEventListener('click', () => applyFilterSelection(tab.getAttribute('data-filter')));
  });

  document.querySelectorAll('.msr-stat-card[data-filter]').forEach(card => {
    card.addEventListener('click', () => {
      if (typeof Utils !== 'undefined' && Utils.hasTextSelection()) return;
      applyFilterSelection(card.getAttribute('data-filter'));
    });
  });

  sortSelect?.addEventListener('change', (e) => {
    currentSort = e.target.value || 'UPDATED_DESC';
    msrCurrentPage = 1;
    renderCards();
  });

  gridEl?.addEventListener('click', (e) => {
    const moreBtn = e.target.closest('.msr-mcard-more-btn');
    if (moreBtn) {
      e.stopPropagation();
      const menu = moreBtn.nextElementSibling;
      closeAllMsrMobileMenus(menu);
      menu?.classList.toggle('hidden');
      return;
    }

    const actionEl = e.target.closest('[data-msr-action]');
    if (actionEl) {
      e.stopPropagation();
      closeAllMsrMobileMenus();
      const id = actionEl.getAttribute('data-id');
      const action = actionEl.getAttribute('data-msr-action');
      if (action === 'sheet' && id) window.openSpecSheet(id);
      else if (action === 'edit' && id) window.editCustomerMeasurement(id);
      else if (action === 'copy' && id) window.copySpecs(id);
      return;
    }
  });

  // ── Search input ──────────────────────────────────────────────────────
  searchInput?.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      msrCurrentPage = 1;
      renderCards();
    }, 250);
  });

  // ── Refresh ───────────────────────────────────────────────────────────
  refreshBtn?.addEventListener('click', async () => {
    Toast.info('Refreshing measurement records...');
    await loadRecords();
    Toast.success('Records refreshed');
  });

  // ── Excel Export ──────────────────────────────────────────────────────
  const exportExcelBtn = document.getElementById('exportMeasurementsExcelBtn');
  exportExcelBtn?.addEventListener('click', () => {
    if (!allRecords || allRecords.length === 0) {
      Toast.warning('No measurement records available to export');
      return;
    }
    const q = (searchInput?.value || '').trim().toLowerCase();
    const filteredRecords = allRecords.filter(r => {
      if (currentFilter !== 'ALL' && (r.garmentType || '').toUpperCase() !== currentFilter) return false;
      if (!q) return true;
      return (r.customerName || '').toLowerCase().includes(q)
        || (r.customerMobile || '').toLowerCase().includes(q)
        || (r.notes || '').toLowerCase().includes(q);
    });
    if (filteredRecords.length === 0) {
      Toast.warning('No records match current filter to export');
      return;
    }

    const data = filteredRecords.map((r, index) => {
      const normalized = Utils.normalizeMeasurementMap(r.garmentType, r.measurements || {});
      const msrList = Object.entries(normalized)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      return {
        'S.No': index + 1,
        'Customer Name': r.customerName || '—',
        'Mobile Number': r.customerMobile || '—',
        'Garment Type': r.garmentType || '—',
        'Dimensions Recorded': Object.keys(r.measurements || {}).length,
        'Measurements Summary': msrList || '—',
        'Notes': r.notes || '',
        'Last Updated': ExcelExport.formatDate(r.updatedAt || r.createdAt)
      };
    });

    ExcelExport.exportData(data, {
      filename: `Customer_Measurements_${currentFilter}`,
      sheetName: 'Measurements',
      columnWidths: [8, 22, 16, 16, 18, 40, 25, 20]
    });
  });

  // Auto-refresh on focus (silent, non-destructive)
  window.addEventListener('focus', () => {
    if (!document.hidden) loadRecords(true);
  });

  await loadRecords();
});
