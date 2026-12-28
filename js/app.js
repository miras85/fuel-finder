import {
  CARD_PROFILES,
  DEFAULT_CENTER,
  DEFAULT_VEHICLES,
  RADIUS_OPTIONS_KM,
  applyStationOverride,
  buildReportLinks,
  evaluateStation,
  getRegionRules
} from './config.js';
import { buildNavUrl, distanceKm, formatDistance, isInPoland } from './geo.js';
import { fetchFuelStations, searchPlace } from './overpass.js';

const STORAGE_KEY = 'fuel_finder_prefs_v1';

const SHEET_HEIGHTS = {
  collapsed: '156px',
  half: '44dvh',
  expanded: '78dvh'
};

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      card: parsed.card === 'routex' ? 'routex' : 'dkv',
      regionMode: ['auto', 'pl', 'eu'].includes(parsed.regionMode) ? parsed.regionMode : 'auto',
      onlyTier1: Boolean(parsed.onlyTier1),
      radiusKm: RADIUS_OPTIONS_KM.includes(parsed.radiusKm) ? parsed.radiusKm : 15,
      sortBy: parsed.sortBy === 'distance' ? 'distance' : 'priority',
      navApp: ['apple', 'google', 'waze'].includes(parsed.navApp) ? parsed.navApp : 'apple',
      vehicles: {
        dkv: parsed.vehicles?.dkv || DEFAULT_VEHICLES.dkv,
        routex: parsed.vehicles?.routex || DEFAULT_VEHICLES.routex
      },
      iosBannerDismissed: Boolean(parsed.iosBannerDismissed)
    };
  } catch {
    return {
      card: 'dkv',
      regionMode: 'auto',
      onlyTier1: false,
      radiusKm: 15,
      sortBy: 'priority',
      navApp: 'apple',
      vehicles: { ...DEFAULT_VEHICLES },
      iosBannerDismissed: false
    };
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors in private browsing
  }
}

const state = {
  prefs: loadPrefs(),
  userPos: null,
  searchCenter: { lat: DEFAULT_CENTER.lat, lng: DEFAULT_CENTER.lng },
  rawStations: [],
  filteredStations: [],
  selectedStationId: null,
  loading: false,
  error: null,
  sheetState: 'half',
  abortController: null,
  toastTimer: null
};

// DOM elements
const els = {
  switcher: document.querySelector('.card-switcher'),
  tabDkv: document.getElementById('tab-dkv'),
  tabRoutex: document.getElementById('tab-routex'),
  carLabelDkv: document.getElementById('car-label-dkv'),
  carLabelRoutex: document.getElementById('car-label-routex'),
  chipRegion: document.getElementById('chip-region'),
  chipRegionText: document.getElementById('chip-region-text'),
  chipTier1: document.getElementById('chip-tier1'),
  chipRadius: document.getElementById('chip-radius'),
  chipRadiusText: document.getElementById('chip-radius-text'),
  sortSegment: document.getElementById('sort-segment'),
  btnSearchToggle: document.getElementById('btn-search-toggle'),
  searchPanel: document.getElementById('search-panel'),
  searchForm: document.getElementById('search-form'),
  searchInput: document.getElementById('search-input'),
  searchClear: document.getElementById('search-clear'),
  searchResults: document.getElementById('search-results'),
  btnSearchArea: document.getElementById('btn-search-area'),
  btnLocate: document.getElementById('btn-locate'),
  btnSettings: document.getElementById('btn-settings'),
  sheet: document.getElementById('sheet'),
  sheetDragZone: document.getElementById('sheet-drag-zone'),
  sheetTitle: document.getElementById('sheet-title'),
  sheetSubtitle: document.getElementById('sheet-subtitle'),
  btnSheetToggle: document.getElementById('btn-sheet-toggle'),
  stationList: document.getElementById('station-list'),
  toast: document.getElementById('toast'),
  modal: document.getElementById('settings-modal'),
  btnCloseModal: document.getElementById('btn-close-modal'),
  navPicker: document.getElementById('nav-picker'),
  inputCarDkv: document.getElementById('input-car-dkv'),
  inputCarRoutex: document.getElementById('input-car-routex'),
  legendHeading: document.getElementById('legend-heading'),
  legendContent: document.getElementById('legend-content'),
  btnReportMissing: document.getElementById('btn-report-missing'),
  reportModal: document.getElementById('report-modal'),
  btnCloseReport: document.getElementById('btn-close-report'),
  reportModalTitle: document.getElementById('report-modal-title'),
  reportModalDesc: document.getElementById('report-modal-desc'),
  reportLinkGithub: document.getElementById('report-link-github'),
  reportLinkOsm: document.getElementById('report-link-osm'),
  btnRefreshApp: document.getElementById('btn-refresh-app'),
  iosBanner: document.getElementById('ios-banner'),
  iosBannerClose: document.getElementById('ios-banner-close')
};

// Leaflet map & layers
let map;
let tileLayer;
let markersLayer;
let userMarker;
const markerById = new Map();

function getEffectiveRegion() {
  if (state.prefs.card !== 'dkv') return 'pl';
  if (state.prefs.regionMode === 'pl') return 'pl';
  if (state.prefs.regionMode === 'eu') return 'eu';
  return isInPoland(state.searchCenter.lat, state.searchCenter.lng) ? 'pl' : 'eu';
}

function showToast(message, durationMs = 2600) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, durationMs);
}

function setSheetState(nextState) {
  state.sheetState = nextState;
  els.sheet.dataset.state = nextState;
  document.documentElement.style.setProperty('--sheet-height', SHEET_HEIGHTS[nextState]);
  setTimeout(() => map?.invalidateSize(), 310);
}

function initMap() {
  map = L.map('map', {
    zoomControl: false,
    attributionControl: true
  }).setView([state.searchCenter.lat, state.searchCenter.lng], 12);

  tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap'
  }).addTo(map);

  markersLayer = L.layerGroup().addTo(map);

  map.on('moveend', () => {
    const center = map.getCenter();
    const movedKm = distanceKm(
      center.lat,
      center.lng,
      state.searchCenter.lat,
      state.searchCenter.lng
    );
    if (movedKm > Math.max(2, state.prefs.radiusKm * 0.28)) {
      els.btnSearchArea.classList.remove('hidden');
    }
  });
}

function updateUserMarker(lat, lng) {
  if (!map) return;
  if (!userMarker) {
    const icon = L.divIcon({
      className: 'user-dot-wrap',
      html: '<div class="user-dot"></div>',
      iconSize: [18, 18],
      iconAnchor: [9, 9]
    });
    userMarker = L.marker([lat, lng], { icon, interactive: false, zIndexOffset: 900 }).addTo(map);
  } else {
    userMarker.setLatLng([lat, lng]);
  }
}

function syncControlsUI() {
  const { card, regionMode, onlyTier1, radiusKm, sortBy, vehicles, navApp } = state.prefs;
  const effectiveRegion = getEffectiveRegion();
  const isDkv = card === 'dkv';

  // Switcher
  els.switcher.dataset.active = card;
  els.tabDkv.classList.toggle('active', isDkv);
  els.tabDkv.setAttribute('aria-selected', String(isDkv));
  els.tabRoutex.classList.toggle('active', !isDkv);
  els.tabRoutex.setAttribute('aria-selected', String(!isDkv));

  els.carLabelDkv.textContent = vehicles.dkv;
  els.carLabelRoutex.textContent = vehicles.routex;

  // Region chip (relevant only for DKV)
  els.chipRegion.classList.toggle('hidden', !isDkv);
  if (isDkv) {
    const regUpper = effectiveRegion.toUpperCase();
    els.chipRegionText.textContent =
      regionMode === 'auto'
        ? `Auto · ${regUpper}`
        : regionMode === 'pl'
          ? 'Tylko PL'
          : 'Tylko EU';
  }

  // Max discount chip (only when Tier 2 exists)
  const rules = getRegionRules(card, effectiveRegion);
  const hasTier2 = rules.tier2.length > 0;
  els.chipTier1.classList.toggle('hidden', !hasTier2);
  els.chipTier1.classList.toggle('active', hasTier2 && onlyTier1);
  els.chipTier1.setAttribute('aria-pressed', String(hasTier2 && onlyTier1));

  // Radius & Sort segmented control (only shown when Tier 2 exists, e.g. DKV)
  els.chipRadiusText.textContent = `${radiusKm} km`;
  els.sortSegment.classList.toggle('hidden', !hasTier2);
  els.sortSegment.dataset.active = sortBy;
  els.sortSegment.querySelectorAll('.sort-segment-btn').forEach((btn) => {
    const isActive = btn.dataset.sort === sortBy;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });

  // Sheet subtitle
  const carName = vehicles[card] || DEFAULT_VEHICLES[card];
  const cardName = CARD_PROFILES[card].name;
  els.sheetSubtitle.textContent = `${carName} • Karta ${cardName} (${rules.label})`;

  // Modal fields
  els.inputCarDkv.value = vehicles.dkv;
  els.inputCarRoutex.value = vehicles.routex;
  els.navPicker.querySelectorAll('.nav-opt').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === navApp);
  });

  renderLegend(card, effectiveRegion, carName);
}

function renderLegend(card, regionKey, carName) {
  const rules = getRegionRules(card, regionKey);
  const cardName = CARD_PROFILES[card].name;
  els.legendHeading.textContent = `${carName} • ${cardName} (${rules.label})`;

  const t1Html = rules.tier1Brands
    .map((b) => `<span class="legend-tag">${escapeHtml(b.name)}</span>`)
    .join('');

  let html = `
    <div class="legend-group">
      <div class="legend-group-title">
        <span class="legend-dot tier-1"></span>
        <span>Priorytet 1 — ${escapeHtml(rules.tier1Label)}</span>
      </div>
      <div class="legend-tags">${t1Html}</div>
    </div>
  `;

  if (rules.tier2Brands.length > 0) {
    const t2Html = rules.tier2Brands
      .map((b) => `<span class="legend-tag">${escapeHtml(b.name)}</span>`)
      .join('');
    html += `
      <div class="legend-group">
        <div class="legend-group-title">
          <span class="legend-dot tier-2"></span>
          <span>Priorytet 2 — ${escapeHtml(rules.tier2Label)}</span>
        </div>
        <div class="legend-tags">${t2Html}</div>
      </div>
    `;
  }

  els.legendContent.innerHTML = html;
}

function computeFilteredStations() {
  const { card, regionMode, onlyTier1, sortBy } = state.prefs;
  const effectiveRegion = getEffectiveRegion();
  const rules = getRegionRules(card, effectiveRegion);
  const hasTier2 = rules.tier2.length > 0;
  const refPoint = state.userPos || state.searchCenter;

  const matched = [];
  for (const rawSt of state.rawStations) {
    const st = applyStationOverride(rawSt);
    const stationInPoland = isInPoland(st.lat, st.lng);
    const match = evaluateStation(st.tags, card, regionMode, stationInPoland);
    if (!match) continue;
    if (hasTier2 && onlyTier1 && match.tier !== 1) continue;

    const dist = distanceKm(refPoint.lat, refPoint.lng, st.lat, st.lng);
    matched.push({
      ...st,
      ...match,
      distanceKm: dist,
      is24h: /24\/7/i.test(st.openingHours || '')
    });
  }

  matched.sort((a, b) => {
    if (sortBy === 'priority' && a.tier !== b.tier) {
      return a.tier - b.tier;
    }
    return a.distanceKm - b.distanceKm;
  });

  state.filteredStations = matched;
}

function renderMarkers() {
  markersLayer.clearLayers();
  markerById.clear();

  for (const st of state.filteredStations) {
    const isSelected = st.id === state.selectedStationId;
    const size = st.tier === 1 ? 34 : 26;
    const pinText = st.short.length > 4 ? st.short.slice(0, 3) : st.short;
    const pinHtml = `
      <div class="fuel-pin tier-${st.tier} ${isSelected ? 'selected' : ''}">
        <span>${escapeHtml(pinText)}</span>
        ${st.tier === 1 ? '<span class="fuel-pin-star">★</span>' : ''}
      </div>
    `;

    const icon = L.divIcon({
      className: 'fuel-pin-wrap',
      html: pinHtml,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2]
    });

    const marker = L.marker([st.lat, st.lng], {
      icon,
      zIndexOffset: isSelected ? 800 : st.tier === 1 ? 400 : 100
    });

    marker.on('click', () => selectStation(st.id, { scrollList: true, panMap: false }));
    marker.addTo(markersLayer);
    markerById.set(st.id, marker);
  }
}

function renderStationList() {
  if (state.loading) {
    els.sheetTitle.textContent = 'Szukam preferowanych stacji…';
    els.stationList.innerHTML = `
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
    `;
    return;
  }

  if (state.error) {
    els.sheetTitle.textContent = 'Nie udało się pobrać stacji';
    els.stationList.innerHTML = `
      <div class="empty-state">
        <p class="empty-state-title">Serwer mapy chwilowo nie odpowiada</p>
        <p class="empty-state-desc">Publiczne serwery OpenStreetMap bywają obciążone. Spróbuj ponownie za chwilę.</p>
        <div class="empty-actions">
          <button type="button" class="btn-primary" id="btn-retry">Spróbuj ponownie</button>
        </div>
      </div>
    `;
    document.getElementById('btn-retry')?.addEventListener('click', () => loadStations({ forceRefresh: true }));
    return;
  }

  const list = state.filteredStations;
  const tier1Count = list.filter((s) => s.tier === 1).length;

  if (list.length === 0) {
    els.sheetTitle.textContent = `Brak stacji w promieniu ${state.prefs.radiusKm} km`;
    const nextRadius = RADIUS_OPTIONS_KM.find((r) => r > state.prefs.radiusKm);
    const rules = getRegionRules(state.prefs.card, getEffectiveRegion());
    const canDisableTier1 = rules.tier2.length > 0 && state.prefs.onlyTier1;

    els.stationList.innerHTML = `
      <div class="empty-state">
        <p class="empty-state-title">Nie znaleziono pasujących stacji</p>
        <p class="empty-state-desc">Spróbuj zwiększyć promień wyszukiwania${canDisableTier1 ? ' lub pokazać stacje 2. kolejności' : ''}.</p>
        <div class="empty-actions">
          ${nextRadius ? `<button type="button" class="btn-primary" id="btn-expand-radius">Zwiększ promień do ${nextRadius} km</button>` : ''}
          ${canDisableTier1 ? `<button type="button" class="btn-secondary" id="btn-show-all-tiers">Pokaż wszystkie priorytety</button>` : ''}
        </div>
      </div>
    `;

    document.getElementById('btn-expand-radius')?.addEventListener('click', () => {
      state.prefs.radiusKm = nextRadius;
      savePrefs(state.prefs);
      syncControlsUI();
      loadStations();
    });

    document.getElementById('btn-show-all-tiers')?.addEventListener('click', () => {
      state.prefs.onlyTier1 = false;
      savePrefs(state.prefs);
      syncControlsUI();
      refreshView();
    });
    return;
  }

  const plural = list.length === 1 ? 'stacja' : list.length < 5 ? 'stacje' : 'stacji';
  if (state.prefs.card === 'dkv' && tier1Count > 0) {
    els.sheetTitle.textContent = `${list.length} ${plural} • ${tier1Count} z max rabatem`;
  } else {
    els.sheetTitle.textContent = `${list.length} ${plural} w pobliżu`;
  }

  els.stationList.innerHTML = list
    .map((st) => {
      const isSelected = st.id === state.selectedStationId;
      const navUrl = buildNavUrl(state.prefs.navApp, st.lat, st.lng, st.brandName);
      const subtitle = st.address || (st.rawName !== st.brandName ? st.rawName : 'Stacja paliw');
      return `
        <article class="station-card tier-${st.tier} ${isSelected ? 'selected' : ''}" data-id="${escapeHtml(st.id)}">
          <div class="brand-badge tier-${st.tier}">${escapeHtml(st.short)}</div>
          <div class="station-info">
            <div class="station-top-line">
              <span class="station-name">${escapeHtml(st.brandName)}</span>
              <span class="tier-pill tier-${st.tier}">${st.tier === 1 ? '★ ' : ''}${escapeHtml(st.tierLabel)}</span>
            </div>
            <div class="station-meta">${escapeHtml(subtitle)}</div>
            <div class="station-sub-tags">
              <span class="station-distance">${formatDistance(st.distanceKm)}</span>
              ${st.is24h ? '<span class="open-24h">24h</span>' : ''}
            </div>
          </div>
          <div class="station-actions">
            <button
              type="button"
              class="btn-report-mini"
              data-report-id="${escapeHtml(st.id)}"
              title="Zgłoś błędną sieć lub błąd danych"
              aria-label="Zgłoś błąd dla ${escapeHtml(st.brandName)}"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                <line x1="4" y1="22" x2="4" y2="15" />
              </svg>
            </button>
            <a
              class="btn-nav"
              href="${escapeHtml(navUrl)}"
              target="_blank"
              rel="noopener noreferrer"
              data-nav-btn="true"
              aria-label="Nawiguj do ${escapeHtml(st.brandName)}"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z" />
              </svg>
              <span>Nawiguj</span>
            </a>
          </div>
        </article>
      `;
    })
    .join('');

  els.stationList.querySelectorAll('.station-card').forEach((cardEl) => {
    cardEl.addEventListener('click', (e) => {
      if (e.target.closest('[data-nav-btn]')) return;
      const reportBtn = e.target.closest('[data-report-id]');
      if (reportBtn) {
        const target = state.filteredStations.find((s) => s.id === reportBtn.dataset.reportId);
        if (target) openReportModal(target);
        return;
      }
      selectStation(cardEl.dataset.id, { scrollList: false, panMap: true });
    });
  });
}

function openReportModal(station = null) {
  const center = map ? map.getCenter() : state.searchCenter;
  const lat = station ? station.lat : center.lat;
  const lng = station ? station.lng : center.lng;
  const { osmUrl, githubUrl } = buildReportLinks({
    station,
    lat,
    lng,
    card: state.prefs.card,
    region: getEffectiveRegion()
  });

  if (station) {
    els.reportModalTitle.textContent = `Zgłoś błąd: ${station.brandName}`;
    els.reportModalDesc.textContent =
      `Jeśli stacja${station.address ? ` (${station.address})` : ''} zmieniła sieć lub ma błędne dane, możesz zgłosić ją jednym kliknięciem albo poprawić bezpośrednio w OpenStreetMap.`;
  } else {
    els.reportModalTitle.textContent = 'Zgłoś brakującą stację';
    els.reportModalDesc.textContent =
      `Brakuje stacji w bieżącym obszarze mapy (${lat.toFixed(4)}, ${lng.toFixed(4)})? Wyślij zgłoszenie z gotowymi współrzędnymi lub dodaj ją w OpenStreetMap.`;
  }

  els.reportLinkGithub.href = githubUrl;
  els.reportLinkOsm.href = osmUrl;
  els.modal.classList.add('hidden');
  els.reportModal.classList.remove('hidden');
}

function selectStation(stationId, { scrollList = false, panMap = false } = {}) {
  state.selectedStationId = stationId;
  renderMarkers();

  els.stationList.querySelectorAll('.station-card').forEach((el) => {
    el.classList.toggle('selected', el.dataset.id === stationId);
  });

  const st = state.filteredStations.find((s) => s.id === stationId);
  if (!st) return;

  if (panMap) {
    map.flyTo([st.lat, st.lng], Math.max(map.getZoom(), 14), { duration: 0.45 });
  }

  if (scrollList) {
    if (state.sheetState === 'collapsed') setSheetState('half');
    const cardEl = els.stationList.querySelector(`[data-id="${CSS.escape(stationId)}"]`);
    cardEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function refreshView() {
  computeFilteredStations();
  renderMarkers();
  renderStationList();
}

async function loadStations({ forceRefresh = false } = {}) {
  if (state.abortController) {
    state.abortController.abort();
  }
  state.abortController = new AbortController();
  state.loading = true;
  state.error = null;
  els.btnSearchArea.classList.add('hidden');
  syncControlsUI();
  renderStationList();

  try {
    const { stations } = await fetchFuelStations(
      state.searchCenter.lat,
      state.searchCenter.lng,
      state.prefs.radiusKm,
      { forceRefresh, signal: state.abortController.signal }
    );
    state.rawStations = stations;
    state.loading = false;
    refreshView();
  } catch (err) {
    if (err?.name === 'AbortError') return;
    state.loading = false;
    state.error = err;
    renderStationList();
  }
}

function requestGPS({ silentOnFail = false } = {}) {
  if (!('geolocation' in navigator)) {
    if (!silentOnFail) showToast('Brak dostępu do GPS w tej przeglądarce');
    loadStations();
    return;
  }

  els.btnLocate.classList.add('locating');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      els.btnLocate.classList.remove('locating');
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      state.userPos = { lat, lng };
      state.searchCenter = { lat, lng };
      updateUserMarker(lat, lng);
      map.flyTo([lat, lng], 12, { duration: 0.7 });
      loadStations();
    },
    () => {
      els.btnLocate.classList.remove('locating');
      if (!silentOnFail) {
        showToast('Nie udało się pobrać GPS — możesz wpisać miasto');
      } else {
        showToast(`Widok domyślny: ${DEFAULT_CENTER.label} (włącz GPS)`);
      }
      if (state.rawStations.length === 0) {
        loadStations();
      }
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

function bindEvents() {
  // Card switcher
  [els.tabDkv, els.tabRoutex].forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextCard = btn.dataset.card;
      if (state.prefs.card === nextCard) return;
      state.prefs.card = nextCard;
      state.selectedStationId = null;
      savePrefs(state.prefs);
      syncControlsUI();
      refreshView();
    });
  });

  // Region mode cycle for DKV: auto -> pl -> eu -> auto
  els.chipRegion.addEventListener('click', () => {
    const order = ['auto', 'pl', 'eu'];
    const idx = order.indexOf(state.prefs.regionMode);
    state.prefs.regionMode = order[(idx + 1) % order.length];
    savePrefs(state.prefs);
    syncControlsUI();
    refreshView();
    const label =
      state.prefs.regionMode === 'auto'
        ? `Region: Auto (${getEffectiveRegion().toUpperCase()})`
        : state.prefs.regionMode === 'pl'
          ? 'Filtr: Tylko stacje w Polsce'
          : 'Filtr: Tylko stacje poza Polską (EU)';
    showToast(label, 1800);
  });

  // Max discount toggle
  els.chipTier1.addEventListener('click', () => {
    state.prefs.onlyTier1 = !state.prefs.onlyTier1;
    savePrefs(state.prefs);
    syncControlsUI();
    refreshView();
  });

  // Radius cycle
  els.chipRadius.addEventListener('click', () => {
    const idx = RADIUS_OPTIONS_KM.indexOf(state.prefs.radiusKm);
    state.prefs.radiusKm = RADIUS_OPTIONS_KM[(idx + 1) % RADIUS_OPTIONS_KM.length];
    savePrefs(state.prefs);
    syncControlsUI();
    loadStations();
  });

  // Sort segmented control
  els.sortSegment.querySelectorAll('.sort-segment-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextSort = btn.dataset.sort;
      if (state.prefs.sortBy === nextSort) return;
      state.prefs.sortBy = nextSort;
      savePrefs(state.prefs);
      syncControlsUI();
      refreshView();
    });
  });

  // Search toggle & place autocomplete
  els.btnSearchToggle.addEventListener('click', () => {
    const isHidden = els.searchPanel.classList.toggle('hidden');
    els.btnSearchToggle.classList.toggle('active', !isHidden);
    els.btnSearchToggle.setAttribute('aria-expanded', String(!isHidden));
    if (!isHidden) {
      setTimeout(() => els.searchInput.focus(), 60);
    }
  });

  els.searchInput.addEventListener('input', () => {
    els.searchClear.classList.toggle('hidden', !els.searchInput.value);
  });

  els.searchClear.addEventListener('click', () => {
    els.searchInput.value = '';
    els.searchClear.classList.add('hidden');
    els.searchResults.classList.add('hidden');
    els.searchResults.innerHTML = '';
    els.searchInput.focus();
  });

  els.searchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = els.searchInput.value.trim();
    if (!q) return;

    els.searchResults.classList.remove('hidden');
    els.searchResults.innerHTML = `<li class="search-result-item"><span class="search-result-sub">Szukam „${escapeHtml(q)}”…</span></li>`;

    try {
      const places = await searchPlace(q);
      if (places.length === 0) {
        els.searchResults.innerHTML = `<li class="search-result-item"><span class="search-result-sub">Nie znaleziono miejscowości</span></li>`;
        return;
      }
      els.searchResults.innerHTML = places
        .map(
          (p, i) => `
          <li class="search-result-item" data-idx="${i}" role="option">
            <span class="search-result-name">${escapeHtml(p.name)}</span>
            <span class="search-result-sub">${escapeHtml(p.subtitle)}</span>
          </li>
        `
        )
        .join('');

      els.searchResults.querySelectorAll('.search-result-item').forEach((item) => {
        item.addEventListener('click', () => {
          const place = places[Number(item.dataset.idx)];
          if (!place) return;
          state.searchCenter = { lat: place.lat, lng: place.lng };
          map.flyTo([place.lat, place.lng], 12, { duration: 0.6 });
          els.searchPanel.classList.add('hidden');
          els.btnSearchToggle.classList.remove('active');
          els.searchResults.classList.add('hidden');
          loadStations();
        });
      });
    } catch {
      els.searchResults.innerHTML = `<li class="search-result-item"><span class="search-result-sub">Błąd wyszukiwania — spróbuj ponownie</span></li>`;
    }
  });

  // Search this area button
  els.btnSearchArea.addEventListener('click', () => {
    const c = map.getCenter();
    state.searchCenter = { lat: c.lat, lng: c.lng };
    loadStations();
  });

  // GPS locate button
  els.btnLocate.addEventListener('click', () => requestGPS({ silentOnFail: false }));

  // Sheet height toggle + touch drag
  els.btnSheetToggle.addEventListener('click', () => {
    const next = state.sheetState === 'expanded' ? 'half' : state.sheetState === 'half' ? 'expanded' : 'half';
    setSheetState(next);
  });

  let dragStartY = null;
  let dragStartHeight = null;

  els.sheetDragZone.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.target.closest('.sort-segment')) return;
    dragStartY = e.clientY;
    dragStartHeight = els.sheet.getBoundingClientRect().height;
    els.sheet.classList.add('dragging');
    els.sheetDragZone.setPointerCapture(e.pointerId);
  });

  els.sheetDragZone.addEventListener('pointermove', (e) => {
    if (dragStartY === null) return;
    const delta = dragStartY - e.clientY;
    const minH = 140;
    const maxH = window.innerHeight * 0.84;
    const clamped = Math.max(minH, Math.min(maxH, dragStartHeight + delta));
    els.sheet.style.height = `${clamped}px`;
  });

  const endDrag = (e) => {
    if (dragStartY === null) return;
    const delta = dragStartY - e.clientY;
    els.sheet.classList.remove('dragging');
    els.sheet.style.height = '';

    const ratio = (dragStartHeight + delta) / window.innerHeight;
    if (Math.abs(delta) < 10) {
      // Tap toggles collapsed <-> half
      setSheetState(state.sheetState === 'collapsed' ? 'half' : state.sheetState === 'half' ? 'collapsed' : 'half');
    } else if (ratio < 0.28) {
      setSheetState('collapsed');
    } else if (ratio > 0.6) {
      setSheetState('expanded');
    } else {
      setSheetState('half');
    }
    dragStartY = null;
    dragStartHeight = null;
  };

  els.sheetDragZone.addEventListener('pointerup', endDrag);
  els.sheetDragZone.addEventListener('pointercancel', endDrag);

  // Settings Modal
  const openModal = () => {
    syncControlsUI();
    els.modal.classList.remove('hidden');
  };
  const closeModal = () => els.modal.classList.add('hidden');

  els.btnSettings.addEventListener('click', openModal);
  els.btnCloseModal.addEventListener('click', closeModal);
  els.modal.addEventListener('click', (e) => {
    if (e.target === els.modal) closeModal();
  });

  // Report Modal
  const closeReportModal = () => els.reportModal.classList.add('hidden');
  els.btnReportMissing.addEventListener('click', () => openReportModal(null));
  els.btnCloseReport.addEventListener('click', closeReportModal);
  els.reportModal.addEventListener('click', (e) => {
    if (e.target === els.reportModal) closeReportModal();
  });

  els.navPicker.querySelectorAll('.nav-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.prefs.navApp = btn.dataset.nav;
      savePrefs(state.prefs);
      syncControlsUI();
      renderStationList();
    });
  });

  const updateCarName = (cardKey, inputEl) => {
    const val = inputEl.value.trim() || DEFAULT_VEHICLES[cardKey];
    state.prefs.vehicles[cardKey] = val;
    savePrefs(state.prefs);
    syncControlsUI();
  };

  els.inputCarDkv.addEventListener('change', () => updateCarName('dkv', els.inputCarDkv));
  els.inputCarRoutex.addEventListener('change', () => updateCarName('routex', els.inputCarRoutex));

  // Manual app refresh button in Settings
  els.btnRefreshApp?.addEventListener('click', async () => {
    showToast('Odświeżam aplikację…', 2000);
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update();
      }
    } catch {
      // Proceed to reload regardless
    }
    window.location.reload();
  });

  // iOS install banner dismiss
  els.iosBannerClose.addEventListener('click', () => {
    els.iosBanner.classList.add('hidden');
    state.prefs.iosBannerDismissed = true;
    savePrefs(state.prefs);
  });
}

function maybeShowIosInstallBanner() {
  if (state.prefs.iosBannerDismissed) return;
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isIos && !isStandalone) {
    els.iosBanner.classList.remove('hidden');
  }
}

function registerServiceWorker() {
  if (
    !('serviceWorker' in navigator) ||
    !(location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
  ) {
    return;
  }

  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  });

  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          reg.update().catch(() => {});
        }
      });
    })
    .catch(() => {});
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function bootstrap() {
  initMap();
  syncControlsUI();
  bindEvents();
  setSheetState('half');
  maybeShowIosInstallBanner();
  registerServiceWorker();
  requestGPS({ silentOnFail: true });
}

bootstrap();
