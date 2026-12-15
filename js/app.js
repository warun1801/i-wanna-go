/**
 * Main app controller for "I wanna go" (BLR)
 * Handles grid rendering, status/area/category/rating/Google ★/quick-toggle/search/sort filters,
 * random spot picker, slide-over detail drawer, 0.5-increment /10 ratings, notes, and JSON sync.
 */
(function () {
  const Store = window.IWannaGoStore;
  const { escapeHtml } = Store;

  const state = {
    filter: 'all',
    category: 'all',
    area: 'all',
    myRating: 'all',
    googleRating: 'all',
    hasNotes: false,
    topRated: false,
    hasPhoto: false,
    hasVideo: false,
    search: '',
    sort: 'featured',
    selectedId: null
  };

  // DOM references
  const gridEl = document.getElementById('places-grid');
  const categoryStripEl = document.getElementById('category-strip');
  const areaSelectEl = document.getElementById('area-select');
  const myRatingSelectEl = document.getElementById('my-rating-select');
  const googleRatingSelectEl = document.getElementById('google-rating-select');
  const sortSelectEl = document.getElementById('sort-select');
  const searchInputEl = document.getElementById('search-input');
  const toggleHasNotesEl = document.getElementById('toggle-has-notes');
  const toggleTopRatedEl = document.getElementById('toggle-top-rated');
  const toggleHasPhotoEl = document.getElementById('toggle-has-photo');
  const toggleHasVideoEl = document.getElementById('toggle-has-video');
  const randomPickBtn = document.getElementById('random-pick-btn');
  const activeFiltersBarEl = document.getElementById('active-filters-bar');
  const mobileFiltersToggleEl = document.getElementById('mobile-filters-toggle');
  const mobileFiltersPanelEl = document.getElementById('mobile-filters-panel');
  const mobileFiltersCountEl = document.getElementById('mobile-filters-count');

  const avgStickerEl = document.getElementById('avg-sticker');
  const countAllEl = document.getElementById('count-all');
  const countVisitedEl = document.getElementById('count-visited');
  const countWishlistEl = document.getElementById('count-wishlist');
  const resultsCountEl = document.getElementById('results-count');
  const clearFiltersBtn = document.getElementById('clear-filters-btn');

  const drawerEl = document.getElementById('detail-drawer');
  const drawerBackdropEl = document.getElementById('drawer-backdrop');
  const drawerContentEl = document.getElementById('drawer-content');

  const backupModalEl = document.getElementById('backup-modal');
  const toastEl = document.getElementById('toast');

  let toastTimer = null;
  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2200);
  }

  function getFilteredPlaces() {
    const all = Store.getPlaces();
    const q = state.search.trim().toLowerCase();

    let list = all.filter((p) => {
      if (state.filter === 'visited' && !p.visited) return false;
      if (state.filter === 'wishlist' && p.visited) return false;
      if (state.category !== 'all' && p.category !== state.category) return false;
      if (state.area !== 'all' && p.area !== state.area) return false;

      // My Rating filter
      if (state.myRating === 'rated' && typeof p.rating !== 'number') return false;
      if (state.myRating === 'unrated' && typeof p.rating === 'number') return false;
      if (['9', '8', '7'].includes(state.myRating)) {
        const min = Number(state.myRating);
        if (typeof p.rating !== 'number' || p.rating < min) return false;
      }

      // Google Rating filter
      if (state.googleRating !== 'all') {
        const minG = Number(state.googleRating);
        if (typeof p.googleRating !== 'number' || p.googleRating < minG) return false;
      }

      // Quick toggles
      if (state.hasNotes && !(p.notes && p.notes.trim())) return false;
      if (state.topRated && (typeof p.rating !== 'number' || p.rating < 8.5)) return false;
      if (state.hasPhoto && !(p.photo && p.photo.trim())) return false;
      if (state.hasVideo && !Store.normalizeVideos(p).length) return false;

      if (q) {
        const hay = `${p.name} ${p.area} ${p.category} ${p.description} ${p.notes} ${p.address || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (state.sort === 'rating') {
      list = [...list].sort((a, b) => {
        const ra = typeof a.rating === 'number' ? a.rating : -1;
        const rb = typeof b.rating === 'number' ? b.rating : -1;
        if (rb !== ra) return rb - ra;
        return a.name.localeCompare(b.name);
      });
    } else if (state.sort === 'googleRating') {
      list = [...list].sort((a, b) => {
        const ga = typeof a.googleRating === 'number' ? a.googleRating : -1;
        const gb = typeof b.googleRating === 'number' ? b.googleRating : -1;
        if (gb !== ga) return gb - ga;
        return a.name.localeCompare(b.name);
      });
    } else if (state.sort === 'name') {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    } else if (state.sort === 'area') {
      list = [...list].sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
    }

    return list;
  }

  function syncQuickToggleUI() {
    toggleHasNotesEl.classList.toggle('is-active', state.hasNotes);
    toggleHasNotesEl.setAttribute('aria-pressed', String(state.hasNotes));

    toggleTopRatedEl.classList.toggle('is-active', state.topRated);
    toggleTopRatedEl.setAttribute('aria-pressed', String(state.topRated));

    toggleHasPhotoEl.classList.toggle('is-active', state.hasPhoto);
    toggleHasPhotoEl.setAttribute('aria-pressed', String(state.hasPhoto));

    if (toggleHasVideoEl) {
      toggleHasVideoEl.classList.toggle('is-active', state.hasVideo);
      toggleHasVideoEl.setAttribute('aria-pressed', String(state.hasVideo));
    }
  }

  function renderActiveFilterPills() {
    const pills = [];
    if (state.filter !== 'all') {
      pills.push({ key: 'filter', label: state.filter === 'visited' ? 'Status: Visited' : 'Status: Wanna Go' });
    }
    if (state.area !== 'all') {
      pills.push({ key: 'area', label: `Area: ${state.area}` });
    }
    if (state.category !== 'all') {
      pills.push({ key: 'category', label: `Vibe: ${state.category}` });
    }
    if (state.myRating !== 'all') {
      const labelMap = { '9': 'My Rating: 9.0+', '8': 'My Rating: 8.0+', '7': 'My Rating: 7.0+', rated: 'Rated Only', unrated: 'Unrated Only' };
      pills.push({ key: 'myRating', label: labelMap[state.myRating] || state.myRating });
    }
    if (state.googleRating !== 'all') {
      pills.push({ key: 'googleRating', label: `Google ★: ${state.googleRating}+` });
    }
    if (state.hasNotes) pills.push({ key: 'hasNotes', label: 'Has Notes' });
    if (state.topRated) pills.push({ key: 'topRated', label: 'Top Rated 8.5+' });
    if (state.hasPhoto) pills.push({ key: 'hasPhoto', label: 'With Photo' });
    if (state.hasVideo) pills.push({ key: 'hasVideo', label: 'With Video' });
    if (state.search.trim()) {
      pills.push({ key: 'search', label: `Search: “${state.search.trim()}”` });
    }

    clearFiltersBtn.hidden = pills.length === 0;
    activeFiltersBarEl.hidden = pills.length === 0;

    if (mobileFiltersCountEl && mobileFiltersToggleEl) {
      const panelCount =
        (state.area !== 'all' ? 1 : 0) +
        (state.myRating !== 'all' ? 1 : 0) +
        (state.googleRating !== 'all' ? 1 : 0) +
        (state.sort !== 'featured' ? 1 : 0);
      mobileFiltersCountEl.textContent = String(panelCount);
      mobileFiltersCountEl.hidden = panelCount === 0;
      mobileFiltersToggleEl.classList.toggle('has-active', panelCount > 0);
    }

    if (!pills.length) {
      activeFiltersBarEl.innerHTML = '';
      return;
    }

    activeFiltersBarEl.innerHTML = pills.map((pill) => `
      <button type="button" class="active-pill" data-remove-filter="${escapeHtml(pill.key)}" title="Remove filter">
        <span>${escapeHtml(pill.label)}</span>
        <span aria-hidden="true">×</span>
      </button>
    `).join('');
  }

  function updateStatsAndSelectors() {
    const all = Store.getPlaces();
    const visited = all.filter((p) => p.visited);
    const wishlist = all.filter((p) => !p.visited);
    const rated = all.filter((p) => typeof p.rating === 'number');
    const avg = rated.length
      ? (rated.reduce((sum, p) => sum + p.rating, 0) / rated.length).toFixed(1)
      : '—';

    countAllEl.textContent = all.length;
    countVisitedEl.textContent = visited.length;
    countWishlistEl.textContent = wishlist.length;
    avgStickerEl.textContent = `AVG ${avg}/10`;

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.filter === state.filter));
    });

    // Populate Area dropdown with counts
    const areaCounts = new Map();
    for (const p of all) {
      areaCounts.set(p.area, (areaCounts.get(p.area) || 0) + 1);
    }
    const sortedAreas = [...areaCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const currentArea = state.area;
    areaSelectEl.innerHTML = `<option value="all">Area: All BLR (${all.length})</option>` +
      sortedAreas.map(([area, count]) =>
        `<option value="${escapeHtml(area)}">${escapeHtml(area)} (${count})</option>`
      ).join('');
    if ([...areaSelectEl.options].some((o) => o.value === currentArea)) {
      areaSelectEl.value = currentArea;
    } else {
      state.area = 'all';
    }

    // Populate Category chips
    const catCounts = new Map();
    for (const p of all) {
      catCounts.set(p.category, (catCounts.get(p.category) || 0) + 1);
    }
    const chips = [
      { key: 'all', label: `All Vibes (${all.length})` },
      ...Store.CATEGORIES.filter((c) => catCounts.has(c)).map((c) => ({
        key: c,
        label: `${c} (${catCounts.get(c)})`
      }))
    ];

    categoryStripEl.innerHTML = chips.map((chip) => `
      <button
        type="button"
        class="vibe-chip ${state.category === chip.key ? 'is-active' : ''}"
        data-category="${escapeHtml(chip.key)}"
      >${escapeHtml(chip.label)}</button>
    `).join('');

    syncQuickToggleUI();
  }

  function renderGrid() {
    const allCount = Store.getPlaces().length;
    const list = getFilteredPlaces();
    renderActiveFilterPills();

    resultsCountEl.innerHTML = list.length === allCount
      ? `Showing <strong>${list.length}</strong> spots`
      : `Showing <strong>${list.length}</strong> of <strong>${allCount}</strong> spots`;

    if (!list.length) {
      gridEl.innerHTML = `
        <div class="empty-state ink-panel">
          <h2>No spots match these filters</h2>
          <p>Try clearing a filter chip above or add a brand new Bangalore spot via the Google Maps Admin panel.</p>
          <div style="display:flex;gap:0.65rem;justify-content:center;flex-wrap:wrap;">
            <button id="empty-reset-btn" class="ink-btn ink-btn--cyan" type="button">Reset All Filters</button>
            <a href="/admin" class="ink-btn ink-btn--orange">+ Add in Admin</a>
          </div>
        </div>`;
      document.getElementById('empty-reset-btn')?.addEventListener('click', resetFilters);
      return;
    }

    gridEl.innerHTML = list.map((p) => {
      const isSelected = p.id === state.selectedId;
      const stampClass = p.visited ? 'status-stamp--visited' : 'status-stamp--wishlist';
      const stampText = p.visited ? 'VISITED' : 'WANNA GO';

      const scoreMarkup = typeof p.rating === 'number'
        ? `<span class="score-tag score-tag--rated"><span>${p.rating.toFixed(1)}/10</span></span>`
        : `<span class="score-tag score-tag--unrated"><span>—/10</span></span>`;

      const googleStarMarkup = typeof p.googleRating === 'number'
        ? `<span class="meta-sep">·</span><span class="google-star-inline">★ ${p.googleRating.toFixed(1)}</span>`
        : '';

      const noteMarkup = p.notes
        ? `<p class="card-note card-note--filled">“${escapeHtml(p.notes)}”</p>`
        : `<p class="card-note card-note--empty">+ Drop a note</p>`;

      return `
        <article
          class="place-card ${isSelected ? 'is-selected' : ''}"
          data-place-id="${escapeHtml(p.id)}"
          tabindex="0"
          role="button"
          aria-label="Open details for ${escapeHtml(p.name)}"
        >
          <button
            type="button"
            class="status-stamp ${stampClass}"
            data-toggle-visited="${escapeHtml(p.id)}"
            title="Click to toggle Visited / Wanna Go"
          >${stampText}</button>

          <div class="card-media">
            ${Store.renderPhotoMarkup(p, { showCounter: true, deferSecondary: true })}
            ${Store.normalizeVideos(p).length ? `<span class="video-badge">▶ VID</span>` : ''}
            ${scoreMarkup}
          </div>

          <div class="card-body">
            <div>
              <h2 class="card-title">${escapeHtml(p.name)}</h2>
              <p class="card-meta">
                ${escapeHtml(p.area)}<span class="meta-sep">·</span><span class="meta-cat">${escapeHtml(p.category)}</span>${googleStarMarkup}
              </p>
            </div>
            <p class="card-desc">${escapeHtml(p.description || 'Bangalore spot on your list.')}</p>
            ${noteMarkup}
          </div>
        </article>`;
    }).join('');

    Store.bindCarousels(gridEl);
  }

  function openDrawer(id) {
    state.selectedId = id;
    renderGrid();
    renderDrawerContent();
    drawerEl.classList.add('is-open');
    drawerBackdropEl.classList.add('is-open');
    drawerEl.setAttribute('aria-hidden', 'false');
    drawerBackdropEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeDrawer() {
    state.selectedId = null;
    drawerEl.classList.remove('is-open');
    drawerBackdropEl.classList.remove('is-open');
    drawerEl.setAttribute('aria-hidden', 'true');
    drawerBackdropEl.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    renderGrid();
  }

  function renderDrawerContent() {
    const place = Store.getPlaces().find((p) => p.id === state.selectedId);
    if (!place) return;

    const currentBase = typeof place.rating === 'number' ? Math.floor(place.rating) : null;
    const isHalf = typeof place.rating === 'number' && Math.abs((place.rating % 1) - 0.5) < 0.01;

    const ratingButtons = Array.from({ length: 10 }, (_, idx) => {
      const val = idx + 1;
      const active = currentBase === val;
      return `<button type="button" class="rate-btn ${active ? 'is-active' : ''}" data-rate="${val}">${val}</button>`;
    }).join('');

    const googleRatingText = typeof place.googleRating === 'number'
      ? `<span class="drawer-kicker" style="color:var(--accent-lime);">★ ${place.googleRating.toFixed(1)} Google${typeof place.userRatingCount === 'number' ? ` (${place.userRatingCount.toLocaleString()})` : ''}</span>`
      : '';

    const reviewVibeMarkup = place.reviewSummary
      ? `<div class="status-banner status-banner--ok" style="margin:0;">
           <strong style="color:var(--accent-lime);font-size:0.72rem;text-transform:uppercase;letter-spacing:0.05em;display:block;margin-bottom:0.25rem;">Google Reviews Vibe</strong>
           ${escapeHtml(place.reviewSummary)}
         </div>`
      : '';

    const photos = Store.normalizePhotos(place);
    const thumbsMarkup = photos.length > 1
      ? `<div class="drawer-thumbs">
           ${photos
             .map((src, i) => {
               const displaySrc = Store.resolveDisplaySrc ? Store.resolveDisplaySrc(src) : src;
               const keyAttr = src.startsWith('assets/') ? ` data-photo-key="${escapeHtml(src)}"` : '';
               const srcAttr = displaySrc.startsWith('data:') || !src.startsWith('assets/')
                 ? `src="${escapeHtml(displaySrc)}"`
                 : `data-src="${escapeHtml(displaySrc)}"`;
               return `
                 <button type="button" class="drawer-thumb-btn ${i === 0 ? 'is-active' : ''}" data-drawer-thumb="${i}" aria-label="View photo ${i + 1}">
                   <img ${srcAttr}${keyAttr} alt="${escapeHtml(place.name)} thumbnail ${i + 1}"${/^https?:\/\//i.test(displaySrc) ? ' referrerpolicy="no-referrer"' : ''} />
                 </button>`;
             })
             .join('')}
         </div>`
      : '';

    const photosLinkMarkup = place.photosUrl
      ? `<a href="${escapeHtml(place.photosUrl)}" target="_blank" rel="noopener noreferrer" class="ink-btn ink-btn--orange">See All on Google Photos ↗</a>`
      : '';

    drawerContentEl.innerHTML = `
      <div class="drawer-top">
        <div>
          <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
            <span class="drawer-kicker">${escapeHtml(place.category)} · ${escapeHtml(place.area)}</span>
            ${googleRatingText}
          </div>
          <h2 id="drawer-place-title" class="drawer-title">${escapeHtml(place.name)}</h2>
          ${place.address ? `<p class="drawer-address">${escapeHtml(place.address)}</p>` : ''}
        </div>
        <button id="drawer-close-btn" type="button" class="ink-btn ink-btn--ghost" aria-label="Close drawer">ESC</button>
      </div>

      <div>
        <div class="drawer-photo-frame">
          ${Store.renderPhotoMarkup(place, { showCounter: true })}
        </div>
        ${thumbsMarkup}
      </div>

      <p style="margin:0;font-size:0.9rem;color:var(--text-secondary);line-height:1.55;">
        ${escapeHtml(place.description || 'Bangalore spot on your list.')}
      </p>

      ${reviewVibeMarkup}

      <div class="drawer-links-row">
        <a href="${escapeHtml(place.mapsUrl)}" target="_blank" rel="noopener noreferrer" class="ink-btn ink-btn--cyan">
          Google Maps ↗
        </a>
        ${photosLinkMarkup}
        <a href="/admin?edit=${encodeURIComponent(place.id)}" class="ink-btn ink-btn--ghost">
          Edit in Admin
        </a>
      </div>

      <div class="drawer-section">
        <div class="drawer-row-between">
          <div>
            <p class="section-label">Visited Status</p>
            <p class="section-sub">${place.visited ? 'Checked off your BLR list' : 'Still waiting to visit'}</p>
          </div>
          <button id="drawer-toggle-visited" type="button" class="ink-btn ${place.visited ? 'ink-btn--lime' : 'ink-btn--orange'}">
            ${place.visited ? '✓ VISITED' : 'WANNA GO'}
          </button>
        </div>
      </div>

      <div class="drawer-section">
        <div class="drawer-row-between">
          <p class="section-label">Your Rating (0.5 Steps)</p>
          <div style="display:flex;align-items:center;gap:0.6rem;">
            <span id="drawer-score-display" class="score-big">
              ${typeof place.rating === 'number' ? place.rating.toFixed(1) : '—'}<small> /10</small>
            </span>
            ${typeof place.rating === 'number' ? `<button id="drawer-clear-rating" type="button" class="mini-link-btn">Clear</button>` : ''}
          </div>
        </div>

        <div class="rating-grid">${ratingButtons}</div>

        <div class="half-row">
          <button
            id="drawer-half-btn"
            type="button"
            class="ink-btn half-btn ${isHalf ? 'is-active' : ''}"
            ${place.rating === 10 ? 'disabled' : ''}
          >+0.5</button>
          <input
            id="drawer-rating-slider"
            class="hifi-slider"
            type="range"
            min="1"
            max="10"
            step="0.5"
            value="${typeof place.rating === 'number' ? place.rating : 8}"
            aria-label="Fine tune rating out of 10"
          />
        </div>
      </div>

      <div class="drawer-section">
        <div class="drawer-row-between">
          <label for="drawer-notes-input" class="section-label">My Notes</label>
          <span id="drawer-saved-flash" class="saved-flash">Saved!</span>
        </div>
        <textarea
          id="drawer-notes-input"
          class="ink-textarea"
          rows="5"
          placeholder="What to order, best time to go, parking tips, vibes..."
        >${escapeHtml(place.notes || '')}</textarea>
      </div>

      <div class="drawer-section">
        <div class="drawer-row-between">
          <p class="section-label">Videos &amp; Reels</p>
          <span class="section-sub">${Store.normalizeVideos(place).length} / ${Store.MAX_VIDEOS}</span>
        </div>
        ${Store.renderVideosMarkup(place, { removable: true })}
        ${
          Store.normalizeVideos(place).length < Store.MAX_VIDEOS
            ? `<form id="drawer-add-video-form" class="video-add-row">
                 <input id="drawer-video-input" class="ink-input" type="url" placeholder="Paste YouTube, Shorts, IG Reel, or .mp4 URL..." required />
                 <button type="submit" class="ink-btn ink-btn--cyan">+ Add</button>
               </form>`
            : ''
        }
      </div>
    `;

    bindDrawerEvents(place);
  }

  function bindDrawerEvents(place) {
    document.getElementById('drawer-close-btn')?.addEventListener('click', closeDrawer);

    const drawerCarousel = drawerContentEl.querySelector('[data-carousel]');
    const syncThumbs = (idx) => {
      drawerContentEl.querySelectorAll('[data-drawer-thumb]').forEach((btn) => {
        btn.classList.toggle('is-active', Number(btn.dataset.drawerThumb) === idx);
      });
    };
    Store.bindCarousels(drawerContentEl, syncThumbs);
    drawerContentEl.querySelectorAll('[data-drawer-thumb]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (drawerCarousel) {
          Store.setCarouselIndex(drawerCarousel, Number(btn.dataset.drawerThumb), syncThumbs);
        }
      });
    });

    document.getElementById('drawer-toggle-visited')?.addEventListener('click', () => {
      const nextVisited = !place.visited;
      Store.updatePlace(place.id, { visited: nextVisited });
      updateStatsAndSelectors();
      renderGrid();
      renderDrawerContent();
      showToast(nextVisited ? `Marked "${place.name}" Visited!` : `Moved "${place.name}" to Wanna Go`);
    });

    drawerContentEl.querySelectorAll('[data-rate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.rate);
        Store.updatePlace(place.id, { rating: val, visited: true });
        updateStatsAndSelectors();
        renderGrid();
        renderDrawerContent();
      });
    });

    document.getElementById('drawer-half-btn')?.addEventListener('click', () => {
      let nextRating;
      if (typeof place.rating !== 'number') {
        nextRating = 7.5;
      } else {
        const base = Math.floor(place.rating);
        if (base >= 10) return;
        const isHalf = Math.abs((place.rating % 1) - 0.5) < 0.01;
        nextRating = isHalf ? base : base + 0.5;
      }
      Store.updatePlace(place.id, { rating: nextRating, visited: true });
      updateStatsAndSelectors();
      renderGrid();
      renderDrawerContent();
    });

    const sliderEl = document.getElementById('drawer-rating-slider');
    const scoreDisplayEl = document.getElementById('drawer-score-display');
    sliderEl?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      Store.updatePlace(place.id, { rating: val, visited: true });
      if (scoreDisplayEl) {
        scoreDisplayEl.innerHTML = `${val.toFixed(1)}<small> /10</small>`;
      }
      updateStatsAndSelectors();
      renderGrid();
    });
    sliderEl?.addEventListener('change', () => {
      renderDrawerContent();
    });

    document.getElementById('drawer-clear-rating')?.addEventListener('click', () => {
      Store.updatePlace(place.id, { rating: null });
      updateStatsAndSelectors();
      renderGrid();
      renderDrawerContent();
    });

    const notesEl = document.getElementById('drawer-notes-input');
    const savedFlashEl = document.getElementById('drawer-saved-flash');
    let noteTimer = null;
    notesEl?.addEventListener('input', (e) => {
      Store.updatePlace(place.id, { notes: e.target.value });
      renderGrid();
      if (savedFlashEl) {
        savedFlashEl.classList.add('is-visible');
        clearTimeout(noteTimer);
        noteTimer = setTimeout(() => savedFlashEl.classList.remove('is-visible'), 1100);
      }
    });

    document.getElementById('drawer-add-video-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('drawer-video-input');
      const rawUrl = (input?.value || '').trim();
      if (!rawUrl) return;
      const next = [...Store.normalizeVideos(place), rawUrl].slice(0, Store.MAX_VIDEOS);
      Store.updatePlace(place.id, { videos: next });
      renderGrid();
      renderDrawerContent();
      showToast('Added video / reel!');
    });

    drawerContentEl.querySelectorAll('[data-remove-video]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.removeVideo);
        const next = Store.normalizeVideos(place).filter((_, i) => i !== idx);
        Store.updatePlace(place.id, { videos: next });
        renderGrid();
        renderDrawerContent();
        showToast('Removed video');
      });
    });
  }

  function resetFilters() {
    state.filter = 'all';
    state.category = 'all';
    state.area = 'all';
    state.myRating = 'all';
    state.googleRating = 'all';
    state.hasNotes = false;
    state.topRated = false;
    state.hasPhoto = false;
    state.hasVideo = false;
    state.search = '';
    searchInputEl.value = '';
    myRatingSelectEl.value = 'all';
    googleRatingSelectEl.value = 'all';
    updateStatsAndSelectors();
    renderGrid();
  }

  function triggerDownload(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // Event listeners
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter;
      updateStatsAndSelectors();
      renderGrid();
    });
  });

  categoryStripEl.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-category]');
    if (!chip) return;
    state.category = chip.dataset.category;
    updateStatsAndSelectors();
    renderGrid();
  });

  areaSelectEl.addEventListener('change', (e) => {
    state.area = e.target.value;
    renderGrid();
  });

  myRatingSelectEl.addEventListener('change', (e) => {
    state.myRating = e.target.value;
    renderGrid();
  });

  googleRatingSelectEl.addEventListener('change', (e) => {
    state.googleRating = e.target.value;
    renderGrid();
  });

  sortSelectEl.addEventListener('change', (e) => {
    state.sort = e.target.value;
    renderGrid();
  });

  searchInputEl.addEventListener('input', (e) => {
    state.search = e.target.value;
    renderGrid();
  });

  toggleHasNotesEl.addEventListener('click', () => {
    state.hasNotes = !state.hasNotes;
    syncQuickToggleUI();
    renderGrid();
  });

  toggleTopRatedEl.addEventListener('click', () => {
    state.topRated = !state.topRated;
    syncQuickToggleUI();
    renderGrid();
  });

  toggleHasPhotoEl.addEventListener('click', () => {
    state.hasPhoto = !state.hasPhoto;
    syncQuickToggleUI();
    renderGrid();
  });

  toggleHasVideoEl?.addEventListener('click', () => {
    state.hasVideo = !state.hasVideo;
    syncQuickToggleUI();
    renderGrid();
  });

  randomPickBtn.addEventListener('click', () => {
    const pool = getFilteredPlaces();
    if (!pool.length) {
      showToast('No spots in current filter to pick from!');
      return;
    }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    openDrawer(pick.id);
    showToast(`Random Pick: ${pick.name}!`);
  });

  activeFiltersBarEl.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-remove-filter]');
    if (!pill) return;
    const key = pill.dataset.removeFilter;
    if (key === 'filter') state.filter = 'all';
    if (key === 'area') state.area = 'all';
    if (key === 'category') state.category = 'all';
    if (key === 'myRating') { state.myRating = 'all'; myRatingSelectEl.value = 'all'; }
    if (key === 'googleRating') { state.googleRating = 'all'; googleRatingSelectEl.value = 'all'; }
    if (key === 'hasNotes') state.hasNotes = false;
    if (key === 'topRated') state.topRated = false;
    if (key === 'hasPhoto') state.hasPhoto = false;
    if (key === 'hasVideo') state.hasVideo = false;
    if (key === 'search') { state.search = ''; searchInputEl.value = ''; }
    updateStatsAndSelectors();
    renderGrid();
  });

  clearFiltersBtn.addEventListener('click', resetFilters);

  if (mobileFiltersToggleEl && mobileFiltersPanelEl) {
    mobileFiltersToggleEl.addEventListener('click', () => {
      const nextOpen = !mobileFiltersPanelEl.classList.contains('is-open');
      mobileFiltersPanelEl.classList.toggle('is-open', nextOpen);
      mobileFiltersToggleEl.classList.toggle('is-open', nextOpen);
      mobileFiltersToggleEl.setAttribute('aria-expanded', String(nextOpen));
    });
  }

  gridEl.addEventListener('click', (e) => {
    const toggleBtn = e.target.closest('[data-toggle-visited]');
    if (toggleBtn) {
      e.stopPropagation();
      const id = toggleBtn.dataset.toggleVisited;
      const spot = Store.getPlaces().find((p) => p.id === id);
      if (spot) {
        const nextVisited = !spot.visited;
        Store.updatePlace(id, { visited: nextVisited });
        updateStatsAndSelectors();
        renderGrid();
        if (state.selectedId === id) renderDrawerContent();
        showToast(nextVisited ? `Marked "${spot.name}" Visited!` : `Moved "${spot.name}" to Wanna Go`);
      }
      return;
    }

    const card = e.target.closest('[data-place-id]');
    if (card) {
      openDrawer(card.dataset.placeId);
    }
  });

  gridEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const card = e.target.closest('[data-place-id]');
      if (card && !e.target.closest('button')) {
        e.preventDefault();
        openDrawer(card.dataset.placeId);
      }
    }
  });

  drawerBackdropEl.addEventListener('click', closeDrawer);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (backupModalEl.classList.contains('is-open')) {
        backupModalEl.classList.remove('is-open');
      } else if (state.selectedId) {
        closeDrawer();
      }
    }
  });

  // Backup / Sync modal
  document.getElementById('open-backup-btn').addEventListener('click', () => {
    backupModalEl.classList.add('is-open');
  });
  document.getElementById('close-backup-btn').addEventListener('click', () => {
    backupModalEl.classList.remove('is-open');
  });
  backupModalEl.addEventListener('click', (e) => {
    if (e.target === backupModalEl) backupModalEl.classList.remove('is-open');
  });

  document.getElementById('download-json-btn').addEventListener('click', () => {
    const json = JSON.stringify(Store.exportForInputJson(), null, 2);
    triggerDownload('places-input.json', json, 'application/json');
    showToast('Downloaded places-input.json');
  });

  document.getElementById('download-js-btn').addEventListener('click', () => {
    const js = Store.exportAsPlacesDataJs();
    triggerDownload('places-data.js', js, 'application/javascript');
    showToast('Downloaded js/places-data.js');
  });

  document.getElementById('import-json-btn').addEventListener('click', () => {
    const raw = document.getElementById('import-json-input').value.trim();
    if (!raw) return;
    try {
      const count = Store.importPlacesJson(raw);
      document.getElementById('import-json-input').value = '';
      backupModalEl.classList.remove('is-open');
      updateStatsAndSelectors();
      renderGrid();
      showToast(`Imported ${count} spots!`);
    } catch (err) {
      alert(`Invalid JSON: ${err.message}`);
    }
  });

  document.getElementById('reset-local-btn').addEventListener('click', () => {
    if (!confirm('Reset all local browser edits back to the repo defaults?')) return;
    Store.resetAllEdits();
    backupModalEl.classList.remove('is-open');
    updateStatsAndSelectors();
    renderGrid();
    showToast('Reset to base list');
  });

  // Initial render (instant static first paint)
  updateStatsAndSelectors();
  renderGrid();

  // Hydrate live Turso SQLite data if configured on Vercel
  if (typeof Store.onSyncChange === 'function') {
    Store.onSyncChange((info) => {
      if (info && info.error) {
        showToast(info.error);
        return;
      }
      if (info && info.synced && info.enabled) {
        updateStatsAndSelectors();
        renderGrid();
        if (state.selectedId) openDrawer(state.selectedId);
      }
    });
  }
  if (typeof Store.initRemoteSync === 'function') {
    Store.initRemoteSync();
  }
})();
