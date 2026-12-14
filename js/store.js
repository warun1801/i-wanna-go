/**
 * Shared client-side store & Hi-Fi Rush cel-shaded SVG fallback artwork
 * Merges static base list (window.BLR_BASE_PLACES) with localStorage edits,
 * custom additions from /admin, and deletions.
 */
(function (global) {
  const STORAGE_KEY = 'i_wanna_go_blr_state_v1';

  const CATEGORIES = [
    'Cafe & Coffee',
    'Bakery & Dessert',
    'Asian & Ramen',
    'Pizza & Burgers',
    'Dining & Kitchen',
    'Bars & Brews',
    'Indian & Regional'
  ];

  function loadOverrides() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { edits: {}, added: [], deleted: [] };
      const parsed = JSON.parse(raw);
      return {
        edits: parsed.edits && typeof parsed.edits === 'object' ? parsed.edits : {},
        added: Array.isArray(parsed.added) ? parsed.added : [],
        deleted: Array.isArray(parsed.deleted) ? parsed.deleted : []
      };
    } catch {
      return { edits: {}, added: [], deleted: [] };
    }
  }

  function saveOverrides(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function slugify(text) {
    return String(text || 'spot')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'spot';
  }

  function buildMapsUrl(place) {
    if (place.mapsUrl) return place.mapsUrl;
    const query = place.searchQuery || `${place.name} ${place.area || ''} Bangalore`.trim();
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  const MAX_PHOTOS = 3;
  const MAX_VIDEOS = 3;

  function resolveLocalAsset(s) {
    return String(s || '').trim().replace(/^\/+assets\//, 'assets/');
  }

  function resolveDisplaySrc(s) {
    const clean = resolveLocalAsset(s);
    if (!clean.startsWith('assets/')) return clean;
    if (global.BLR_PHOTO_DATA && global.BLR_PHOTO_DATA[clean]) {
      return global.BLR_PHOTO_DATA[clean];
    }
    const pathname = typeof location !== 'undefined' ? location.pathname : '/';
    if (pathname.endsWith('/admin/')) return `../${clean}`;
    return clean;
  }

  function normalizePhotos(place) {
    const raw = [];
    if (Array.isArray(place?.photos)) {
      for (const item of place.photos) {
        const s = resolveLocalAsset(item);
        if (s && !raw.includes(s)) raw.push(s);
      }
    }
    const single = resolveLocalAsset(place?.photo);
    if (single && !raw.includes(single)) {
      raw.unshift(single);
    }
    return raw.slice(0, MAX_PHOTOS);
  }

  function normalizeVideos(place) {
    const raw = [];
    if (Array.isArray(place?.videos)) {
      for (const item of place.videos) {
        const s = String(item || '').trim();
        if (s && !raw.includes(s)) raw.push(s);
      }
    }
    const single = String(place?.video || '').trim();
    if (single && !raw.includes(single)) {
      raw.unshift(single);
    }
    return raw.slice(0, MAX_VIDEOS);
  }

  const PIN_STORAGE_KEY = 'i_wanna_go_admin_pin';
  const remoteState = {
    enabled: false,
    mode: 'local',
    blobEnabled: false,
    requiresPin: false,
    places: null,
    listeners: []
  };

  function getAdminPin() {
    try {
      return sessionStorage.getItem(PIN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  }

  function setAdminPin(pin) {
    try {
      const val = String(pin || '').trim();
      if (val) sessionStorage.setItem(PIN_STORAGE_KEY, val);
      else sessionStorage.removeItem(PIN_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  function hydrateSinglePlace(p) {
    const combined = { ...p };
    combined.mapsUrl = buildMapsUrl(combined);
    combined.photos = normalizePhotos(combined);
    combined.photo = combined.photos[0] || '';
    combined.videos = normalizeVideos(combined);
    return combined;
  }

  function notifySyncListeners(event) {
    remoteState.listeners.forEach((fn) => {
      try {
        fn(event || getSyncStatus());
      } catch {
        // ignore listener errors
      }
    });
  }

  function onSyncChange(fn) {
    if (typeof fn === 'function') remoteState.listeners.push(fn);
  }

  function getSyncStatus() {
    return {
      enabled: remoteState.enabled,
      mode: remoteState.mode,
      blobEnabled: remoteState.blobEnabled,
      requiresPin: remoteState.requiresPin
    };
  }

  async function apiRequestWithPin(url, options = {}) {
    const buildHeaders = (pin) => {
      const h = { ...(options.headers || {}) };
      if (pin) h['x-admin-pin'] = pin;
      return h;
    };

    let res = await fetch(url, { ...options, headers: buildHeaders(getAdminPin()) });
    if (res.status === 401 && typeof global.prompt === 'function') {
      const entered = global.prompt('Enter your Admin PIN to save changes:');
      if (entered !== null && entered.trim()) {
        setAdminPin(entered.trim());
        res = await fetch(url, { ...options, headers: buildHeaders(getAdminPin()) });
      }
    }
    return res;
  }

  async function initRemoteSync() {
    try {
      const res = await fetch('/api/places', { headers: { Accept: 'application/json' } });
      if (!res.ok) return getSyncStatus();
      const data = await res.json();
      remoteState.blobEnabled = Boolean(data.blobEnabled);
      remoteState.requiresPin = Boolean(data.requiresPin);

      if (data.enabled && Array.isArray(data.places)) {
        remoteState.enabled = true;
        remoteState.mode = 'turso';
        remoteState.places = data.places.map(hydrateSinglePlace);
      } else {
        remoteState.enabled = false;
        remoteState.mode = 'local';
      }
      notifySyncListeners({ ...getSyncStatus(), synced: true });
    } catch {
      // Static-only environment or offline: stay seamlessly in local mode
      remoteState.enabled = false;
      remoteState.mode = 'local';
    }
    return getSyncStatus();
  }

  async function uploadPhotoToBlob(dataUrl, slug = 'spot') {
    const res = await apiRequestWithPin('/api/upload-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl, slug })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Photo upload failed (HTTP ${res.status})`);
    }
    return data;
  }

  function getPlaces() {
    if (remoteState.enabled && Array.isArray(remoteState.places)) {
      return remoteState.places.map((p) => ({ ...p, photos: [...p.photos] }));
    }

    const base = Array.isArray(global.BLR_BASE_PLACES) ? global.BLR_BASE_PLACES : [];
    const overrides = loadOverrides();
    const deletedSet = new Set(overrides.deleted);

    const hydrate = (p) => {
      const edit = overrides.edits[p.id] || {};
      return hydrateSinglePlace({ ...p, ...edit });
    };

    const mergedBase = base.filter((p) => !deletedSet.has(p.id)).map(hydrate);
    const added = overrides.added.filter((p) => !deletedSet.has(p.id)).map(hydrate);
    return [...added, ...mergedBase];
  }

  function updatePlace(id, patch) {
    const normalizedPatch = { ...patch };
    if ('photos' in patch || 'photo' in patch) {
      const nextPhotos = normalizePhotos(patch);
      normalizedPatch.photos = nextPhotos;
      normalizedPatch.photo = nextPhotos[0] || '';
    }
    if ('videos' in patch || 'video' in patch) {
      normalizedPatch.videos = normalizeVideos(patch);
    }

    if (remoteState.enabled && Array.isArray(remoteState.places)) {
      const idx = remoteState.places.findIndex((p) => p.id === id);
      if (idx !== -1) {
        remoteState.places[idx] = hydrateSinglePlace({ ...remoteState.places[idx], ...normalizedPatch });
      }
      apiRequestWithPin('/api/places', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, patch: normalizedPatch })
      })
        .then(async (res) => {
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            console.warn('Turso update failed:', err.error || res.status);
            notifySyncListeners({ ...getSyncStatus(), error: err.error || 'Could not save to Turso.' });
          }
        })
        .catch((err) => console.warn('Turso update error:', err.message));
      return;
    }

    const overrides = loadOverrides();
    const addedIndex = overrides.added.findIndex((p) => p.id === id);
    if (addedIndex !== -1) {
      overrides.added[addedIndex] = { ...overrides.added[addedIndex], ...normalizedPatch };
    } else {
      overrides.edits[id] = { ...(overrides.edits[id] || {}), ...normalizedPatch };
    }
    saveOverrides(overrides);
  }

  function addPlace(placeInput) {
    const existingIds = new Set(getPlaces().map((p) => p.id));
    let id = placeInput.id || slugify(`${placeInput.name}-${placeInput.area || 'blr'}`);
    if (existingIds.has(id)) {
      id = `${id}-${Date.now().toString(36).slice(-4)}`;
    }

    const photos = normalizePhotos(placeInput);
    const videos = normalizeVideos(placeInput);
    const newPlace = hydrateSinglePlace({
      id,
      name: String(placeInput.name || '').trim(),
      area: String(placeInput.area || 'Bengaluru').trim(),
      category: CATEGORIES.includes(placeInput.category) ? placeInput.category : 'Dining & Kitchen',
      searchQuery: String(placeInput.searchQuery || `${placeInput.name} ${placeInput.area || ''} Bangalore`).trim(),
      description: String(placeInput.description || '').trim(),
      address: String(placeInput.address || '').trim(),
      photo: photos[0] || '',
      photos,
      videos,
      mapsUrl: String(placeInput.mapsUrl || '').trim(),
      photosUrl: String(placeInput.photosUrl || '').trim(),
      reviewSummary: String(placeInput.reviewSummary || '').trim(),
      googleRating: typeof placeInput.googleRating === 'number' ? placeInput.googleRating : null,
      userRatingCount: typeof placeInput.userRatingCount === 'number' ? placeInput.userRatingCount : null,
      visited: Boolean(placeInput.visited),
      rating: typeof placeInput.rating === 'number' ? placeInput.rating : null,
      notes: String(placeInput.notes || '').trim()
    });

    if (remoteState.enabled && Array.isArray(remoteState.places)) {
      remoteState.places.unshift(newPlace);
      apiRequestWithPin('/api/places', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ place: newPlace })
      })
        .then(async (res) => {
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            if (data.place) {
              const i = remoteState.places.findIndex((p) => p.id === newPlace.id);
              if (i !== -1) remoteState.places[i] = hydrateSinglePlace(data.place);
              notifySyncListeners({ ...getSyncStatus(), synced: true });
            }
          } else {
            const err = await res.json().catch(() => ({}));
            notifySyncListeners({ ...getSyncStatus(), error: err.error || 'Could not add spot to Turso.' });
          }
        })
        .catch((err) => console.warn('Turso add error:', err.message));
      return newPlace;
    }

    const overrides = loadOverrides();
    overrides.added.unshift(newPlace);
    overrides.deleted = overrides.deleted.filter((d) => d !== id);
    saveOverrides(overrides);
    return newPlace;
  }

  function deletePlace(id) {
    if (remoteState.enabled && Array.isArray(remoteState.places)) {
      remoteState.places = remoteState.places.filter((p) => p.id !== id);
      apiRequestWithPin(`/api/places?id=${encodeURIComponent(id)}`, {
        method: 'DELETE'
      })
        .then(async (res) => {
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            notifySyncListeners({ ...getSyncStatus(), error: err.error || 'Could not delete from Turso.' });
          }
        })
        .catch((err) => console.warn('Turso delete error:', err.message));
      return;
    }

    const overrides = loadOverrides();
    const addedIdx = overrides.added.findIndex((p) => p.id === id);
    if (addedIdx !== -1) {
      overrides.added.splice(addedIdx, 1);
    } else if (!overrides.deleted.includes(id)) {
      overrides.deleted.push(id);
    }
    delete overrides.edits[id];
    saveOverrides(overrides);
  }

  function resetAllEdits() {
    localStorage.removeItem(STORAGE_KEY);
  }

  function exportForInputJson() {
    return getPlaces().map((p) => {
      const photos = normalizePhotos(p);
      const videos = normalizeVideos(p);
      return {
        id: p.id,
        name: p.name,
        area: p.area,
        category: p.category,
        searchQuery: p.searchQuery || `${p.name} ${p.area} Bangalore`,
        description: p.description,
        ...(p.googlePlaceId ? { googlePlaceId: p.googlePlaceId } : {}),
        ...(p.address ? { address: p.address } : {}),
        ...(photos[0] ? { photo: photos[0] } : {}),
        ...(photos.length ? { photos } : {}),
        ...(videos.length ? { videos } : {}),
        ...(p.mapsUrl ? { mapsUrl: p.mapsUrl } : {}),
        ...(p.photosUrl ? { photosUrl: p.photosUrl } : {}),
        ...(p.reviewSummary ? { reviewSummary: p.reviewSummary } : {}),
        ...(p.websiteUrl ? { websiteUrl: p.websiteUrl } : {}),
        ...(typeof p.googleRating === 'number' ? { googleRating: p.googleRating } : {}),
        ...(typeof p.userRatingCount === 'number' ? { userRatingCount: p.userRatingCount } : {}),
        visited: Boolean(p.visited),
        rating: typeof p.rating === 'number' ? p.rating : null,
        notes: p.notes || ''
      };
    });
  }

  function exportAsPlacesDataJs() {
    const clean = exportForInputJson();
    return `// Generated by I wanna go — BLR\nwindow.BLR_BASE_PLACES = ${JSON.stringify(clean, null, 2)};\n`;
  }

  function importPlacesJson(rawJson) {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) {
      throw new Error('JSON must be an array of places.');
    }

    const normalizedList = [];
    for (const item of parsed) {
      if (!item || !item.name) continue;
      const id = item.id || slugify(`${item.name}-${item.area || 'blr'}`);
      const photos = normalizePhotos(item);
      const videos = normalizeVideos(item);
      normalizedList.push(
        hydrateSinglePlace({
          id,
          name: String(item.name).trim(),
          area: String(item.area || 'Bengaluru').trim(),
          category: item.category || 'Dining & Kitchen',
          searchQuery: item.searchQuery || `${item.name} ${item.area || ''} Bangalore`,
          description: String(item.description || ''),
          address: String(item.address || ''),
          photo: photos[0] || '',
          photos,
          videos,
          mapsUrl: String(item.mapsUrl || ''),
          photosUrl: String(item.photosUrl || ''),
          reviewSummary: String(item.reviewSummary || ''),
          googleRating: typeof item.googleRating === 'number' ? item.googleRating : null,
          userRatingCount: typeof item.userRatingCount === 'number' ? item.userRatingCount : null,
          visited: Boolean(item.visited),
          rating: typeof item.rating === 'number' ? item.rating : null,
          notes: String(item.notes || '')
        })
      );
    }

    if (remoteState.enabled) {
      remoteState.places = normalizedList;
      apiRequestWithPin('/api/places', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ places: normalizedList })
      })
        .then(async (res) => {
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            notifySyncListeners({ ...getSyncStatus(), error: err.error || 'Could not import to Turso.' });
          }
        })
        .catch((err) => console.warn('Turso import error:', err.message));
      return normalizedList.length;
    }

    const base = Array.isArray(global.BLR_BASE_PLACES) ? global.BLR_BASE_PLACES : [];
    const baseIds = new Set(base.map((b) => b.id));
    const importedIds = new Set();

    const nextOverrides = { edits: {}, added: [], deleted: [] };
    for (const normalized of normalizedList) {
      importedIds.add(normalized.id);
      if (baseIds.has(normalized.id)) {
        nextOverrides.edits[normalized.id] = normalized;
      } else {
        nextOverrides.added.push(normalized);
      }
    }

    for (const bId of baseIds) {
      if (!importedIds.has(bId)) {
        nextOverrides.deleted.push(bId);
      }
    }

    saveOverrides(nextOverrides);
    return normalizedList.length;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Hi-Fi Rush cel-shaded SVG fallback artwork per category
   * Shown cleanly until Google Places photos are fetched via Option B or /admin
   */
  function getFallbackSvg(place) {
    const cat = place.category || 'Dining & Kitchen';
    const areaTag = escapeHtml((place.area || 'BLR').toUpperCase());
    const shortName = escapeHtml(place.name || 'BLR Spot');

    const palettes = {
      'Cafe & Coffee': { bg: '#221E26', stripe: '#FF6B1A', shape: '#FFD166', sub: 'BREW & CAFE' },
      'Bakery & Dessert': { bg: '#281B24', stripe: '#FF5D8F', shape: '#FDE68A', sub: 'BAKE & SWEET' },
      'Asian & Ramen': { bg: '#15232E', stripe: '#00E5FF', shape: '#FF6B1A', sub: 'ASIAN & RAMEN' },
      'Pizza & Burgers': { bg: '#2B1B15', stripe: '#FF6B1A', shape: '#B8FF2C', sub: 'SLICE & SMASH' },
      'Bars & Brews': { bg: '#1D1829', stripe: '#B8FF2C', shape: '#00E5FF', sub: 'POURS & BREWS' },
      'Indian & Regional': { bg: '#291D14', stripe: '#FFB703', shape: '#FF6B1A', sub: 'REGIONAL & TIFFIN' },
      'Dining & Kitchen': { bg: '#182423', stripe: '#B8FF2C', shape: '#FF6B1A', sub: 'KITCHEN & DINING' }
    };

    const pal = palettes[cat] || palettes['Dining & Kitchen'];

    const icons = {
      'Cafe & Coffee': `
        <rect x="148" y="76" width="84" height="68" rx="10" fill="${pal.shape}" stroke="#06070A" stroke-width="5"/>
        <path d="M232 90 H250 C262 90 262 124 250 124 H232" fill="none" stroke="#06070A" stroke-width="6"/>
        <path d="M168 62 Q176 48 168 38 M192 60 Q200 46 192 36 M214 62 Q222 48 214 38" fill="none" stroke="#F6F7F2" stroke-width="4" stroke-linecap="round"/>
        <rect x="130" y="144" width="120" height="12" rx="6" fill="#F6F7F2" stroke="#06070A" stroke-width="4"/>`,
      'Bakery & Dessert': `
        <path d="M124 142 Q200 54 276 142 Z" fill="${pal.shape}" stroke="#06070A" stroke-width="5"/>
        <path d="M148 116 Q200 84 252 116" fill="none" stroke="${pal.stripe}" stroke-width="7" stroke-linecap="round"/>
        <circle cx="200" cy="64" r="14" fill="${pal.stripe}" stroke="#06070A" stroke-width="4"/>
        <rect x="114" y="142" width="172" height="14" rx="4" fill="#F6F7F2" stroke="#06070A" stroke-width="4"/>`,
      'Asian & Ramen': `
        <path d="M122 104 H278 C272 154 240 166 200 166 C160 166 128 154 122 104 Z" fill="${pal.shape}" stroke="#06070A" stroke-width="5"/>
        <line x1="158" y1="62" x2="278" y2="86" stroke="#F6F7F2" stroke-width="6" stroke-linecap="round"/>
        <line x1="168" y1="50" x2="282" y2="74" stroke="#06070A" stroke-width="9" stroke-linecap="round"/>
        <line x1="168" y1="50" x2="282" y2="74" stroke="${pal.stripe}" stroke-width="4" stroke-linecap="round"/>
        <circle cx="172" cy="96" r="14" fill="#F6F7F2" stroke="#06070A" stroke-width="4"/>
        <circle cx="172" cy="96" r="6" fill="#FFB703"/>`,
      'Pizza & Burgers': `
        <path d="M128 104 C128 66 272 66 272 104 Z" fill="#FF9F1C" stroke="#06070A" stroke-width="5"/>
        <rect x="120" y="106" width="160" height="16" rx="6" fill="${pal.shape}" stroke="#06070A" stroke-width="4"/>
        <rect x="124" y="122" width="152" height="18" rx="6" fill="#7F3F1D" stroke="#06070A" stroke-width="4"/>
        <rect x="130" y="140" width="140" height="16" rx="8" fill="#FF9F1C" stroke="#06070A" stroke-width="5"/>`,
      'Bars & Brews': `
        <polygon points="154,66 246,66 206,118 194,118" fill="${pal.shape}" stroke="#06070A" stroke-width="5"/>
        <line x1="200" y1="118" x2="200" y2="156" stroke="#06070A" stroke-width="6"/>
        <line x1="168" y1="156" x2="232" y2="156" stroke="#06070A" stroke-width="6" stroke-linecap="round"/>
        <circle cx="232" cy="68" r="14" fill="${pal.stripe}" stroke="#06070A" stroke-width="4"/>`,
      'Indian & Regional': `
        <ellipse cx="200" cy="126" rx="100" ry="44" fill="#CBD5E1" stroke="#06070A" stroke-width="5"/>
        <path d="M118 134 Q200 72 282 114 Q212 158 118 134 Z" fill="${pal.stripe}" stroke="#06070A" stroke-width="5"/>
        <circle cx="268" cy="82" r="20" fill="#F6F7F2" stroke="#06070A" stroke-width="4"/>
        <circle cx="268" cy="82" r="11" fill="#B8FF2C"/>`,
      'Dining & Kitchen': `
        <circle cx="200" cy="112" r="54" fill="#F6F7F2" stroke="#06070A" stroke-width="5"/>
        <circle cx="200" cy="112" r="36" fill="${pal.shape}" stroke="#06070A" stroke-width="4"/>
        <circle cx="200" cy="112" r="14" fill="${pal.stripe}" stroke="#06070A" stroke-width="3.5"/>
        <rect x="112" y="68" width="10" height="86" rx="4" fill="#CBD5E1" stroke="#06070A" stroke-width="3.5"/>
        <rect x="278" y="68" width="10" height="86" rx="4" fill="#CBD5E1" stroke="#06070A" stroke-width="3.5"/>`
    };

    const art = icons[cat] || icons['Dining & Kitchen'];

    return `
      <svg viewBox="0 0 400 250" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${shortName}">
        <rect width="400" height="250" fill="${pal.bg}"/>
        <polygon points="0,0 135,0 65,250 0,250" fill="${pal.stripe}" opacity="0.16"/>
        <polygon points="325,0 400,0 400,250 265,250" fill="${pal.shape}" opacity="0.11"/>
        <g opacity="0.22" fill="#F6F7F2">
          <circle cx="26" cy="24" r="2.2"/><circle cx="42" cy="24" r="2.2"/><circle cx="58" cy="24" r="2.2"/>
          <circle cx="26" cy="40" r="2.2"/><circle cx="42" cy="40" r="2.2"/>
          <circle cx="354" cy="212" r="2.2"/><circle cx="370" cy="212" r="2.2"/><circle cx="370" cy="196" r="2.2"/>
        </g>
        ${art}
        <rect x="14" y="210" width="215" height="26" fill="#06070A" opacity="0.72"/>
        <text x="24" y="227" font-family="Space Grotesk, sans-serif" font-size="11.5" font-weight="800" letter-spacing="1" fill="#F6F7F2">${pal.sub} · ${areaTag}</text>
      </svg>`;
  }

  // Concurrency-limited image loader (prevents proxy burst-throttling on 75-card grids)
  const MAX_CONCURRENT_IMGS = 4;
  let activeImgLoads = 0;
  const imgQueue = [];
  let lazyObserver = null;

  function applyImgErrorFallback(img) {
    const raw = img.getAttribute('data-fallback');
    if (!raw) return;
    try {
      const meta = JSON.parse(raw);
      img.outerHTML = getFallbackSvg(meta);
    } catch {
      // ignore
    }
  }

  function pumpImgQueue() {
    while (activeImgLoads < MAX_CONCURRENT_IMGS && imgQueue.length > 0) {
      const img = imgQueue.shift();
      if (!img || !img.isConnected) continue;
      const src = img.getAttribute('data-src');
      if (!src) continue;
      img.removeAttribute('data-src');
      activeImgLoads++;

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        activeImgLoads = Math.max(0, activeImgLoads - 1);
        pumpImgQueue();
      };

      img.addEventListener('load', done, { once: true });
      img.addEventListener(
        'error',
        () => {
          const tries = Number(img.dataset.retry || 0);
          if (tries < 2) {
            img.dataset.retry = String(tries + 1);
            const retryUrl = src + (src.includes('?') ? '&' : '?') + 'r=' + (tries + 1);
            done();
            setTimeout(() => {
              if (!img.isConnected) return;
              img.setAttribute('data-src', retryUrl);
              imgQueue.push(img);
              pumpImgQueue();
            }, 350 * (tries + 1));
          } else {
            done();
            applyImgErrorFallback(img);
          }
        },
        { once: true }
      );
      img.setAttribute('src', src);
    }
  }

  function enqueueImg(img, priority = false) {
    if (!img || !img.getAttribute('data-src')) return;
    if (img.dataset.queued === '1') return;
    img.dataset.queued = '1';
    if (priority) {
      imgQueue.unshift(img);
    } else {
      imgQueue.push(img);
    }
    pumpImgQueue();
  }

  function observeLazyImages(rootEl) {
    if (!rootEl) return;
    const imgs = rootEl.querySelectorAll('img[data-lazy-img][data-src]');
    if (!imgs.length) return;

    if (typeof IntersectionObserver === 'undefined') {
      imgs.forEach((img) => enqueueImg(img));
      return;
    }

    if (!lazyObserver) {
      lazyObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              const img = entry.target;
              lazyObserver.unobserve(img);
              enqueueImg(img);
            }
          });
        },
        { rootMargin: '240px 0px' }
      );
    }

    imgs.forEach((img) => lazyObserver.observe(img));
  }

  function renderCarouselMarkup(place, { showCounter = false, deferSecondary = false } = {}) {
    const photos = normalizePhotos(place);
    if (!photos.length) {
      return getFallbackSvg(place);
    }

    const fallbackAttr = escapeHtml(
      JSON.stringify({
        name: place.name,
        area: place.area,
        category: place.category
      })
    );

    const imgAttrs = (src) => {
      const isExternal = /^https?:\/\//i.test(src);
      return isExternal ? ' referrerpolicy="no-referrer"' : '';
    };

    if (photos.length === 1) {
      const key = resolveLocalAsset(photos[0]);
      const displaySrc = resolveDisplaySrc(photos[0]);
      const safeSrc = escapeHtml(displaySrc);
      const keyAttr = key.startsWith('assets/') ? ` data-photo-key="${escapeHtml(key)}"` : '';
      if (deferSecondary && !displaySrc.startsWith('data:')) {
        return `<img data-src="${safeSrc}" data-lazy-img="1"${keyAttr} data-fallback="${fallbackAttr}" alt="${escapeHtml(place.name)}"${imgAttrs(displaySrc)} />`;
      }
      return `<img src="${safeSrc}"${keyAttr} data-fallback="${fallbackAttr}" alt="${escapeHtml(place.name)}"${imgAttrs(displaySrc)} onerror="window.IWannaGoStore.handleImgError(this)" />`;
    }

    const slides = photos
      .map((src, i) => {
        const key = resolveLocalAsset(src);
        const displaySrc = resolveDisplaySrc(src);
        const safeSrc = escapeHtml(displaySrc);
        const keyAttr = key.startsWith('assets/') ? ` data-photo-key="${escapeHtml(key)}"` : '';
        if (i === 0) {
          if (deferSecondary && !displaySrc.startsWith('data:')) {
            return `
              <div class="carousel-slide">
                <img data-src="${safeSrc}" data-lazy-img="1"${keyAttr} data-fallback="${fallbackAttr}" alt="${escapeHtml(place.name)} photo 1"${imgAttrs(displaySrc)} />
              </div>`;
          }
          return `
            <div class="carousel-slide">
              <img src="${safeSrc}"${keyAttr} data-fallback="${fallbackAttr}" alt="${escapeHtml(place.name)} photo 1"${imgAttrs(displaySrc)} onerror="window.IWannaGoStore.handleImgError(this)" />
            </div>`;
        }
        // Secondary slides (2 & 3): use inline bundle immediately if loaded, otherwise wait for async chunk
        if (displaySrc.startsWith('data:')) {
          return `
            <div class="carousel-slide">
              <img src="${safeSrc}"${keyAttr} data-fallback="${fallbackAttr}" alt="${escapeHtml(place.name)} photo ${i + 1}" />
            </div>`;
        }
        return `
          <div class="carousel-slide">
            <img data-src="${safeSrc}"${keyAttr} data-fallback="${fallbackAttr}" alt="${escapeHtml(place.name)} photo ${i + 1}"${imgAttrs(displaySrc)} />
          </div>`;
      })
      .join('');

    const dots = photos
      .map(
        (_, i) =>
          `<button type="button" class="carousel-dot ${i === 0 ? 'is-active' : ''}" data-carousel-dot="${i}" aria-label="Show photo ${i + 1}"></button>`
      )
      .join('');

    return `
      <div class="carousel" data-carousel data-index="0" data-count="${photos.length}">
        <div class="carousel-track">${slides}</div>
        ${showCounter ? `<span class="carousel-counter" data-carousel-counter>1 / ${photos.length}</span>` : ''}
        <button type="button" class="carousel-nav carousel-nav--prev" data-carousel-prev aria-label="Previous photo">‹</button>
        <button type="button" class="carousel-nav carousel-nav--next" data-carousel-next aria-label="Next photo">›</button>
        <div class="carousel-dots">${dots}</div>
      </div>`;
  }

  function onPhotoChunkLoaded() {
    if (!global.BLR_PHOTO_DATA || typeof document === 'undefined') return;
    document.querySelectorAll('img[data-photo-key]').forEach((img) => {
      const key = img.getAttribute('data-photo-key');
      const dataUri = key && global.BLR_PHOTO_DATA[key];
      if (!dataUri) return;
      const currentSrc = img.getAttribute('src') || '';
      if (!currentSrc.startsWith('data:')) {
        img.removeAttribute('data-src');
        img.setAttribute('src', dataUri);
      }
    });
  }

  function handleImgError(img) {
    const key = img.getAttribute('data-photo-key');
    if (key && global.BLR_PHOTO_DATA && global.BLR_PHOTO_DATA[key]) {
      img.setAttribute('src', global.BLR_PHOTO_DATA[key]);
      return;
    }
    const tries = Number(img.dataset.retry || 0);
    const orig = img.dataset.origSrc || img.getAttribute('src') || '';
    if (orig && tries < 2) {
      img.dataset.origSrc = orig;
      img.dataset.retry = String(tries + 1);
      setTimeout(() => {
        if (!img.isConnected) return;
        const k = img.getAttribute('data-photo-key');
        if (k && global.BLR_PHOTO_DATA && global.BLR_PHOTO_DATA[k]) {
          img.setAttribute('src', global.BLR_PHOTO_DATA[k]);
          return;
        }
        img.setAttribute('src', orig + (orig.includes('?') ? '&' : '?') + 'r=' + (tries + 1));
      }, 350 * (tries + 1));
      return;
    }
    applyImgErrorFallback(img);
  }

  function renderPhotoMarkup(place, options) {
    return renderCarouselMarkup(place, options);
  }

  function setCarouselIndex(carouselEl, nextIndex, onChange) {
    const count = Number(carouselEl.dataset.count || 1);
    if (count <= 1) return;
    const idx = ((nextIndex % count) + count) % count;
    carouselEl.dataset.index = String(idx);

    const track = carouselEl.querySelector('.carousel-track');
    if (track) {
      const targetImg = track.children[idx]?.querySelector('img');
      if (targetImg) {
        const key = targetImg.getAttribute('data-photo-key');
        if (key && global.BLR_PHOTO_DATA && global.BLR_PHOTO_DATA[key]) {
          targetImg.removeAttribute('data-src');
          targetImg.setAttribute('src', global.BLR_PHOTO_DATA[key]);
        } else if (targetImg.getAttribute('data-src')) {
          enqueueImg(targetImg, true);
        }
      }
      track.style.transform = `translateX(-${idx * 100}%)`;
    }

    const counter = carouselEl.querySelector('[data-carousel-counter]');
    if (counter) counter.textContent = `${idx + 1} / ${count}`;

    carouselEl.querySelectorAll('[data-carousel-dot]').forEach((dot) => {
      dot.classList.toggle('is-active', Number(dot.dataset.carouselDot) === idx);
    });

    if (typeof onChange === 'function') onChange(idx);
  }

  function bindCarousels(rootEl, onChange) {
    if (!rootEl) return;
    observeLazyImages(rootEl);
    rootEl.querySelectorAll('[data-carousel]').forEach((carousel) => {
      if (carousel.dataset.bound === '1') return;
      carousel.dataset.bound = '1';

      carousel.querySelector('[data-carousel-prev]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        setCarouselIndex(carousel, Number(carousel.dataset.index || 0) - 1, onChange);
      });

      carousel.querySelector('[data-carousel-next]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        setCarouselIndex(carousel, Number(carousel.dataset.index || 0) + 1, onChange);
      });

      carousel.querySelectorAll('[data-carousel-dot]').forEach((dot) => {
        dot.addEventListener('click', (e) => {
          e.stopPropagation();
          setCarouselIndex(carousel, Number(dot.dataset.carouselDot), onChange);
        });
      });

      // Touch swipe support
      let startX = null;
      carousel.addEventListener(
        'touchstart',
        (e) => {
          startX = e.touches[0]?.clientX ?? null;
        },
        { passive: true }
      );
      carousel.addEventListener(
        'touchend',
        (e) => {
          if (startX === null) return;
          const endX = e.changedTouches[0]?.clientX ?? startX;
          const dx = endX - startX;
          startX = null;
          if (Math.abs(dx) > 36) {
            setCarouselIndex(carousel, Number(carousel.dataset.index || 0) + (dx < 0 ? 1 : -1), onChange);
          }
        },
        { passive: true }
      );
    });
  }

  function parseVideoSource(rawUrl) {
    const url = String(rawUrl || '').trim();
    if (!url) return null;

    // Direct MP4 / WebM / MOV / Blob video / data:video
    if (
      /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(url) ||
      /^data:video\//i.test(url) ||
      /\/videos\/[^/]+\.(mp4|webm|mov)/i.test(url)
    ) {
      return { kind: 'file', url, label: 'VIDEO CLIP' };
    }

    // YouTube Shorts / watch / youtu.be
    const ytMatch =
      url.match(/(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{6,})/) ||
      url.match(/(?:youtube\.com\/watch\?.*?v=)([a-zA-Z0-9_-]{6,})/) ||
      url.match(/(?:youtu\.be\/)([a-zA-Z0-9_-]{6,})/) ||
      url.match(/(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{6,})/);
    if (ytMatch) {
      const isShort = /youtube\.com\/shorts\//i.test(url);
      return {
        kind: 'youtube',
        url,
        embedUrl: `https://www.youtube.com/embed/${ytMatch[1]}`,
        isShort,
        label: isShort ? 'YT SHORT' : 'YOUTUBE'
      };
    }

    // Instagram Reels / Posts
    const igMatch = url.match(/instagram\.com\/(?:reel|reels|p)\/([a-zA-Z0-9_-]+)/i);
    if (igMatch) {
      return {
        kind: 'instagram',
        url,
        embedUrl: `https://www.instagram.com/reel/${igMatch[1]}/embed`,
        label: 'IG REEL'
      };
    }

    return { kind: 'link', url, label: 'VIDEO LINK' };
  }

  function renderVideosMarkup(place, { removable = false } = {}) {
    const videos = normalizeVideos(place);
    if (!videos.length) return '';

    return `
      <div class="videos-list">
        ${videos
          .map((rawUrl, i) => {
            const parsed = parseVideoSource(rawUrl);
            if (!parsed) return '';
            const safeUrl = escapeHtml(parsed.url);
            const removeBtn = removable
              ? `<button type="button" class="mini-link-btn" data-remove-video="${i}" aria-label="Remove video ${i + 1}">Remove ×</button>`
              : '';

            let player = '';
            if (parsed.kind === 'file') {
              player = `
                <div class="video-frame">
                  <video src="${safeUrl}" controls playsinline preload="metadata"></video>
                </div>`;
            } else if (parsed.kind === 'youtube') {
              player = `
                <div class="video-frame ${parsed.isShort ? 'video-frame--short' : ''}">
                  <iframe
                    src="${escapeHtml(parsed.embedUrl)}"
                    title="${escapeHtml(place.name)} video ${i + 1}"
                    loading="lazy"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowfullscreen
                  ></iframe>
                </div>`;
            } else if (parsed.kind === 'instagram') {
              player = `
                <div class="video-frame video-frame--reel">
                  <iframe
                    src="${escapeHtml(parsed.embedUrl)}"
                    title="${escapeHtml(place.name)} Instagram Reel ${i + 1}"
                    loading="lazy"
                    allowtransparency="true"
                  ></iframe>
                </div>`;
            } else {
              player = `
                <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="video-link-tile">
                  <span class="video-play-dot">▶</span>
                  <span class="video-link-url">${safeUrl}</span>
                </a>`;
            }

            return `
              <div class="video-card">
                <div class="video-card__head">
                  <span class="video-chip">▶ ${escapeHtml(parsed.label)}</span>
                  <div style="display:flex;align-items:center;gap:0.65rem;">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="mini-link-btn">Open ↗</a>
                    ${removeBtn}
                  </div>
                </div>
                ${player}
              </div>`;
          })
          .join('')}
      </div>`;
  }

  global.IWannaGoStore = {
    CATEGORIES,
    MAX_PHOTOS,
    MAX_VIDEOS,
    normalizePhotos,
    normalizeVideos,
    resolveDisplaySrc,
    initRemoteSync,
    onSyncChange,
    getSyncStatus,
    getAdminPin,
    setAdminPin,
    uploadPhotoToBlob,
    getPlaces,
    updatePlace,
    addPlace,
    deletePlace,
    resetAllEdits,
    exportForInputJson,
    exportAsPlacesDataJs,
    importPlacesJson,
    escapeHtml,
    slugify,
    buildMapsUrl,
    getFallbackSvg,
    handleImgError,
    onPhotoChunkLoaded,
    parseVideoSource,
    renderVideosMarkup,
    renderCarouselMarkup,
    renderPhotoMarkup,
    setCarouselIndex,
    bindCarousels
  };
})(window);
