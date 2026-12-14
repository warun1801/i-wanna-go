/**
 * Admin controller for "I wanna go" (/admin)
 * Supports Google Maps search (via Vercel serverless /api/search-place),
 * direct Google Maps URL parsing fallback, live photo preview,
 * adding/editing/deleting spots, and exporting repo files.
 */
(function () {
  const Store = window.IWannaGoStore;
  const { escapeHtml } = Store;

  const pinInputEl = document.getElementById('admin-pin-input');
  const searchFormEl = document.getElementById('gmaps-search-form');
  const queryInputEl = document.getElementById('gmaps-query');
  const searchBtnEl = document.getElementById('gmaps-search-btn');
  const statusBannerEl = document.getElementById('gmaps-status');
  const candidatesEl = document.getElementById('gmaps-candidates');

  const formEl = document.getElementById('spot-form');
  const formHeadingEl = document.getElementById('form-heading');
  const formModeSubEl = document.getElementById('form-mode-sub');
  const cancelEditBtn = document.getElementById('cancel-edit-btn');
  const previewBoxEl = document.getElementById('photo-preview-box');

  const editIdEl = document.getElementById('edit-id');
  const nameEl = document.getElementById('spot-name');
  const areaEl = document.getElementById('spot-area');
  const categoryEl = document.getElementById('spot-category');
  const addressEl = document.getElementById('spot-address');
  const descEl = document.getElementById('spot-description');
  const mapsUrlEl = document.getElementById('spot-maps-url');
  const photoEl = document.getElementById('spot-photo');
  const videosEl = document.getElementById('spot-videos');
  const visitedBtnEl = document.getElementById('spot-visited-toggle');
  const ratingSliderEl = document.getElementById('spot-rating');
  const ratingReadoutEl = document.getElementById('spot-rating-readout');
  const ratingClearBtn = document.getElementById('spot-rating-clear');
  const notesEl = document.getElementById('spot-notes');
  const submitBtnEl = document.getElementById('spot-submit-btn');

  const adminFilterEl = document.getElementById('admin-filter-input');
  const adminListEl = document.getElementById('admin-spots-list');
  const adminTotalEl = document.getElementById('admin-total-count');
  const toastEl = document.getElementById('toast');

  let formVisited = false;
  let formRating = null;
  let formGoogleRating = null;
  let toastTimer = null;

  // Persist optional admin PIN for this session only
  const savedPin = sessionStorage.getItem('i_wanna_go_admin_pin') || '';
  pinInputEl.value = savedPin;
  pinInputEl.addEventListener('input', () => {
    sessionStorage.setItem('i_wanna_go_admin_pin', pinInputEl.value);
  });

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2300);
  }

  function setStatus(type, message) {
    statusBannerEl.hidden = false;
    statusBannerEl.className = `status-banner status-banner--${type}`;
    statusBannerEl.innerHTML = message;
  }

  function syncVisitedButton() {
    visitedBtnEl.textContent = formVisited ? '✓ VISITED' : 'WANNA GO';
    visitedBtnEl.className = `ink-btn ${formVisited ? 'ink-btn--lime' : 'ink-btn--orange'}`;
    visitedBtnEl.style.width = '100%';
    visitedBtnEl.style.padding = '0.62rem';
  }

  function syncRatingUI() {
    if (typeof formRating === 'number' && formRating >= 1) {
      ratingSliderEl.value = String(formRating);
      ratingReadoutEl.textContent = `${formRating.toFixed(1)} / 10`;
    } else {
      ratingSliderEl.value = '0';
      ratingReadoutEl.textContent = 'Unrated';
    }
  }

  function parsePhotoLines() {
    return photoEl.value
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3);
  }

  function parseVideoLines() {
    if (!videosEl) return [];
    return videosEl.value
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, Store.MAX_VIDEOS || 3);
  }

  function renderPreview() {
    const photos = parsePhotoLines();
    const mockPlace = {
      name: nameEl.value.trim() || 'Spot Preview',
      area: areaEl.value.trim() || 'BLR',
      category: categoryEl.value,
      photo: photos[0] || '',
      photos
    };
    previewBoxEl.innerHTML = Store.renderPhotoMarkup(mockPlace, { showCounter: true });
    Store.bindCarousels(previewBoxEl);
  }

  function resetForm() {
    editIdEl.value = '';
    nameEl.value = '';
    areaEl.value = '';
    categoryEl.value = 'Cafe & Coffee';
    addressEl.value = '';
    descEl.value = '';
    mapsUrlEl.value = '';
    photoEl.value = '';
    if (videosEl) videosEl.value = '';
    notesEl.value = '';
    formVisited = false;
    formRating = null;
    formGoogleRating = null;

    formHeadingEl.textContent = '2. Spot Details';
    formModeSubEl.textContent = 'Fill or tweak details below, then drop onto your grid.';
    submitBtnEl.textContent = '+ Add Spot to Grid';
    cancelEditBtn.hidden = true;
    syncVisitedButton();
    syncRatingUI();
    renderPreview();
  }

  function loadSpotIntoForm(place) {
    editIdEl.value = place.id;
    nameEl.value = place.name || '';
    areaEl.value = place.area || '';
    categoryEl.value = Store.CATEGORIES.includes(place.category) ? place.category : 'Dining & Kitchen';
    addressEl.value = place.address || '';
    descEl.value = place.description || '';
    mapsUrlEl.value = place.mapsUrl || '';
    photoEl.value = Store.normalizePhotos(place).join('\n');
    if (videosEl) videosEl.value = Store.normalizeVideos(place).join('\n');
    notesEl.value = place.notes || '';
    formVisited = Boolean(place.visited);
    formRating = typeof place.rating === 'number' ? place.rating : null;
    formGoogleRating = typeof place.googleRating === 'number' ? place.googleRating : null;

    formHeadingEl.textContent = `Editing: ${place.name}`;
    formModeSubEl.textContent = 'Update any field or re-fetch from Google Maps above.';
    submitBtnEl.textContent = 'Save Changes';
    cancelEditBtn.hidden = false;
    syncVisitedButton();
    syncRatingUI();
    renderPreview();
    formEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function parseLocalGoogleMapsUrl(raw) {
    try {
      const url = new URL(raw);
      if (!/(google\.[^/]+|goo\.gl)$/i.test(url.hostname)) return null;
      let extractedName = '';
      const placeMatch = url.pathname.match(/\/maps\/place\/([^/]+)/i);
      if (placeMatch && placeMatch[1]) {
        extractedName = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
      } else if (url.searchParams.get('q')) {
        extractedName = url.searchParams.get('q');
      }
      return {
        name: extractedName,
        mapsUrl: raw
      };
    } catch {
      return null;
    }
  }

  function applyCandidate(c) {
    nameEl.value = c.name || nameEl.value;
    if (c.area) areaEl.value = c.area;
    if (c.category && Store.CATEGORIES.includes(c.category)) categoryEl.value = c.category;
    if (c.address) addressEl.value = c.address;
    if (c.description) descEl.value = c.description;
    if (c.mapsUrl) mapsUrlEl.value = c.mapsUrl;
    const candidatePhotos = Store.normalizePhotos(c);
    if (candidatePhotos.length) photoEl.value = candidatePhotos.join('\n');
    if (typeof c.googleRating === 'number') formGoogleRating = c.googleRating;

    renderPreview();
    showToast(`Loaded "${c.name}" from Google Maps!`);
    nameEl.focus();
  }

  async function handleGoogleMapsSearch(e) {
    e.preventDefault();
    const q = queryInputEl.value.trim();
    if (!q) return;

    searchBtnEl.disabled = true;
    searchBtnEl.textContent = 'Searching...';
    candidatesEl.innerHTML = '';
    setStatus('ok', 'Querying Google Places API...');

    try {
      const headers = {};
      if (pinInputEl.value.trim()) {
        headers['x-admin-pin'] = pinInputEl.value.trim();
      }
      const res = await fetch(`/api/search-place?q=${encodeURIComponent(q)}`, { headers });
      const contentType = res.headers.get('content-type') || '';

      if (!contentType.includes('application/json')) {
        throw new Error('SERVERLESS_UNAVAILABLE');
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }

      const places = Array.isArray(data.places) ? data.places : [];
      if (!places.length) {
        setStatus('warn', `No Bangalore matches found for <strong>${escapeHtml(q)}</strong>. Try adding the neighborhood name.`);
        return;
      }

      setStatus('ok', `Found <strong>${places.length}</strong> match${places.length === 1 ? '' : 'es'} from Google Maps — click one to auto-fill.`);

      candidatesEl.innerHTML = places.map((c, idx) => `
        <div class="candidate-item">
          ${c.photo
            ? `<img class="candidate-thumb" src="${escapeHtml(c.photo)}" alt="${escapeHtml(c.name)}" />`
            : `<div class="candidate-thumb" style="display:flex;align-items:center;justify-content:center;font-size:0.7rem;color:var(--text-muted);">No Photo</div>`}
          <div class="candidate-info">
            <h4>${escapeHtml(c.name)} ${typeof c.googleRating === 'number' ? `<span style="color:var(--accent-lime);font-size:0.78rem;">★ ${c.googleRating.toFixed(1)}</span>` : ''}</h4>
            <p>${escapeHtml(c.address || c.area || 'Bengaluru')}</p>
            ${c.description ? `<p style="color:var(--text-secondary);margin-top:0.25rem;">${escapeHtml(c.description)}</p>` : ''}
          </div>
          <button type="button" class="ink-btn ink-btn--lime" data-pick-idx="${idx}">Use →</button>
        </div>
      `).join('');

      candidatesEl.querySelectorAll('[data-pick-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = places[Number(btn.dataset.pickIdx)];
          if (picked) applyCandidate(picked);
        });
      });
    } catch (err) {
      const parsedUrl = parseLocalGoogleMapsUrl(q);
      if (err.message === 'SERVERLESS_UNAVAILABLE') {
        if (parsedUrl) {
          if (parsedUrl.name) nameEl.value = parsedUrl.name;
          mapsUrlEl.value = parsedUrl.mapsUrl;
          renderPreview();
          setStatus(
            'warn',
            'Parsed your Google Maps link locally! To auto-fetch live Google photos &amp; descriptions, deploy on <strong>Vercel</strong> with <code>GOOGLE_PLACES_API_KEY</code> set (or run <code>vercel dev</code>).'
          );
        } else {
          nameEl.value = q;
          mapsUrlEl.value = Store.buildMapsUrl({ name: q, area: 'Bengaluru' });
          renderPreview();
          setStatus(
            'warn',
            'Google Places API proxy (<code>/api/search-place</code>) activates automatically on <strong>Vercel</strong> once <code>GOOGLE_PLACES_API_KEY</code> is added. Pre-filled the spot name &amp; Google Maps link below so you can still add it right now!'
          );
        }
      } else {
        setStatus('error', `Google Maps lookup error: <strong>${escapeHtml(err.message)}</strong>`);
      }
    } finally {
      searchBtnEl.disabled = false;
      searchBtnEl.textContent = 'Search Maps';
    }
  }

  function renderSpotsList() {
    const q = adminFilterEl.value.trim().toLowerCase();
    const all = Store.getPlaces();
    adminTotalEl.textContent = all.length;

    const filtered = q
      ? all.filter((p) => `${p.name} ${p.area} ${p.category}`.toLowerCase().includes(q))
      : all;

    if (!filtered.length) {
      adminListEl.innerHTML = `<p class="admin-sub" style="padding:1rem 0;">No spots match "${escapeHtml(q)}".</p>`;
      return;
    }

    adminListEl.innerHTML = filtered.map((p) => `
      <div class="admin-spot-row">
        <div class="admin-spot-meta">
          <h4>${escapeHtml(p.name)}</h4>
          <p>
            <span style="color:var(--accent-orange);font-weight:700;">${escapeHtml(p.area)}</span>
            · ${escapeHtml(p.category)}
            · ${p.visited ? '<span style="color:var(--accent-lime);">VISITED</span>' : 'WANNA GO'}
            ${typeof p.rating === 'number' ? `· <span style="color:var(--accent-cyan);">${p.rating.toFixed(1)}/10</span>` : ''}
          </p>
        </div>
        <div class="admin-spot-actions">
          <button type="button" class="mini-link-btn" data-edit-spot="${escapeHtml(p.id)}">Edit</button>
          <button type="button" class="mini-link-btn" style="color:var(--accent-coral);" data-delete-spot="${escapeHtml(p.id)}">Del</button>
        </div>
      </div>
    `).join('');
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

  // Event bindings
  searchFormEl.addEventListener('submit', handleGoogleMapsSearch);

  visitedBtnEl.addEventListener('click', () => {
    formVisited = !formVisited;
    syncVisitedButton();
  });

  ratingSliderEl.addEventListener('input', () => {
    const val = Number(ratingSliderEl.value);
    if (val < 1) {
      formRating = null;
    } else {
      formRating = val;
      formVisited = true;
      syncVisitedButton();
    }
    syncRatingUI();
  });

  ratingClearBtn.addEventListener('click', () => {
    formRating = null;
    syncRatingUI();
  });

  [nameEl, areaEl, categoryEl, photoEl].forEach((el) => {
    el.addEventListener('input', renderPreview);
    el.addEventListener('change', renderPreview);
  });

  cancelEditBtn.addEventListener('click', resetForm);
  document.getElementById('spot-reset-btn').addEventListener('click', resetForm);

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const photos = parsePhotoLines();
    const videos = parseVideoLines();
    const payload = {
      name: nameEl.value.trim(),
      area: areaEl.value.trim() || 'Bengaluru',
      category: categoryEl.value,
      address: addressEl.value.trim(),
      description: descEl.value.trim(),
      mapsUrl: mapsUrlEl.value.trim(),
      photo: photos[0] || '',
      photos,
      videos,
      googleRating: formGoogleRating,
      visited: formVisited,
      rating: formRating,
      notes: notesEl.value.trim()
    };

    if (!payload.name) return;

    const editingId = editIdEl.value.trim();
    if (editingId) {
      Store.updatePlace(editingId, payload);
      showToast(`Saved changes to "${payload.name}"!`);
    } else {
      Store.addPlace(payload);
      showToast(`Added "${payload.name}" to your grid!`);
    }

    resetForm();
    renderSpotsList();
  });

  adminFilterEl.addEventListener('input', renderSpotsList);

  adminListEl.addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-edit-spot]');
    if (editBtn) {
      const spot = Store.getPlaces().find((p) => p.id === editBtn.dataset.editSpot);
      if (spot) loadSpotIntoForm(spot);
      return;
    }

    const delBtn = e.target.closest('[data-delete-spot]');
    if (delBtn) {
      const id = delBtn.dataset.deleteSpot;
      const spot = Store.getPlaces().find((p) => p.id === id);
      if (!spot) return;
      if (!confirm(`Remove "${spot.name}" from your list?`)) return;
      Store.deletePlace(id);
      if (editIdEl.value === id) resetForm();
      renderSpotsList();
      showToast(`Removed "${spot.name}"`);
    }
  });

  document.getElementById('admin-download-js').addEventListener('click', () => {
    triggerDownload('places-data.js', Store.exportAsPlacesDataJs(), 'application/javascript');
    showToast('Downloaded js/places-data.js');
  });

  document.getElementById('admin-download-json').addEventListener('click', () => {
    triggerDownload('places-input.json', JSON.stringify(Store.exportForInputJson(), null, 2), 'application/json');
    showToast('Downloaded data/places-input.json');
  });

  // Bulk Google Maps feeder & enricher
  const bulkInputEl = document.getElementById('bulk-list-input');
  const bulkImportBtn = document.getElementById('bulk-import-btn');
  const bulkEnrichBtn = document.getElementById('bulk-enrich-btn');
  const bulkStatusEl = document.getElementById('bulk-status');

  function setBulkStatus(type, html) {
    bulkStatusEl.hidden = false;
    bulkStatusEl.className = `status-banner status-banner--${type}`;
    bulkStatusEl.innerHTML = html;
  }

  async function lookupSinglePlace(query) {
    const headers = {};
    if (pinInputEl.value.trim()) {
      headers['x-admin-pin'] = pinInputEl.value.trim();
    }
    const res = await fetch(`/api/search-place?q=${encodeURIComponent(query)}`, { headers });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      throw new Error('SERVERLESS_UNAVAILABLE');
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data.places?.[0] || null;
  }

  function parseLineEntry(line) {
    let text = line.trim();
    let rating = null;
    let visited = false;
    const ratingMatch = text.match(/\(?\s*(\d(?:\.\d)?|10(?:\.0)?)\s*\/\s*10\s*\)?/);
    if (ratingMatch) {
      rating = Math.round(Number(ratingMatch[1]) * 2) / 2;
      visited = true;
      text = text.replace(ratingMatch[0], '').trim();
    }
    const parts = text.split(/\s*-\s*/).map((s) => s.trim()).filter(Boolean);
    const name = parts[0] || text;
    const area = parts[1] || '';
    return { name, area, rating, visited, query: area ? `${name} ${area} Bangalore` : `${name} Bangalore` };
  }

  bulkImportBtn?.addEventListener('click', async () => {
    const lines = bulkInputEl.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) {
      setBulkStatus('warn', 'Paste at least one place name per line first.');
      return;
    }

    bulkImportBtn.disabled = true;
    bulkEnrichBtn.disabled = true;
    let added = 0;
    let apiAvailable = true;

    for (let i = 0; i < lines.length; i++) {
      const parsed = parseLineEntry(lines[i]);
      setBulkStatus('ok', `Processing <strong>${i + 1}/${lines.length}</strong>: ${escapeHtml(parsed.name)}...`);
      try {
        if (apiAvailable) {
          const match = await lookupSinglePlace(parsed.query);
          if (match) {
            const matchPhotos = Store.normalizePhotos(match);
            Store.addPlace({
              name: match.name || parsed.name,
              area: match.area || parsed.area || 'Bengaluru',
              category: match.category,
              address: match.address,
              description: match.description,
              reviewSummary: match.reviewSummary || '',
              mapsUrl: match.mapsUrl,
              photosUrl: match.photosUrl || '',
              photo: matchPhotos[0] || '',
              photos: matchPhotos,
              googleRating: match.googleRating,
              userRatingCount: match.userRatingCount,
              visited: parsed.visited,
              rating: parsed.rating,
              notes: ''
            });
            added++;
            continue;
          }
        }
      } catch (err) {
        if (err.message === 'SERVERLESS_UNAVAILABLE') {
          apiAvailable = false;
        } else {
          setBulkStatus('error', `Stopped on "${escapeHtml(parsed.name)}": ${escapeHtml(err.message)}`);
          break;
        }
      }

      Store.addPlace({
        name: parsed.name,
        area: parsed.area || 'Bengaluru',
        visited: parsed.visited,
        rating: parsed.rating
      });
      added++;
    }

    bulkInputEl.value = '';
    renderSpotsList();
    bulkImportBtn.disabled = false;
    bulkEnrichBtn.disabled = false;
    setBulkStatus(
      apiAvailable ? 'ok' : 'warn',
      apiAvailable
        ? `Added <strong>${added}</strong> spot${added === 1 ? '' : 's'} via Google Maps! Download <code>places-data.js</code> below to sync to Vercel.`
        : `Added <strong>${added}</strong> spot${added === 1 ? '' : 's'} locally (live Google Maps enrichment requires Vercel with <code>GOOGLE_PLACES_API_KEY</code>).`
    );
    showToast(`Added ${added} spots!`);
  });

  bulkEnrichBtn?.addEventListener('click', async () => {
    const missing = Store.getPlaces().filter((p) => Store.normalizePhotos(p).length === 0);
    if (!missing.length) {
      setBulkStatus('ok', 'All spots already have photos!');
      return;
    }

    bulkImportBtn.disabled = true;
    bulkEnrichBtn.disabled = true;
    let updated = 0;

    for (let i = 0; i < missing.length; i++) {
      const spot = missing[i];
      setBulkStatus('ok', `Enriching <strong>${i + 1}/${missing.length}</strong>: ${escapeHtml(spot.name)}...`);
      try {
        const query = spot.searchQuery || `${spot.name} ${spot.area || ''} Bangalore`;
        const match = await lookupSinglePlace(query);
        if (match) {
          const matchPhotos = Store.normalizePhotos(match);
          Store.updatePlace(spot.id, {
            address: match.address || spot.address,
            description: match.description || spot.description,
            reviewSummary: match.reviewSummary || spot.reviewSummary,
            mapsUrl: match.mapsUrl || spot.mapsUrl,
            photosUrl: match.photosUrl || spot.photosUrl,
            photo: matchPhotos[0] || spot.photo,
            photos: matchPhotos.length ? matchPhotos : Store.normalizePhotos(spot),
            googleRating: typeof match.googleRating === 'number' ? match.googleRating : spot.googleRating,
            userRatingCount: typeof match.userRatingCount === 'number' ? match.userRatingCount : spot.userRatingCount
          });
          updated++;
        }
      } catch (err) {
        setBulkStatus(
          err.message === 'SERVERLESS_UNAVAILABLE' ? 'warn' : 'error',
          err.message === 'SERVERLESS_UNAVAILABLE'
            ? 'Live Google Maps enrichment activates once deployed to <strong>Vercel</strong> with <code>GOOGLE_PLACES_API_KEY</code> set (or run <code>npm run fetch-places</code> locally).'
            : `Error on "${escapeHtml(spot.name)}": ${escapeHtml(err.message)}`
        );
        break;
      }
    }

    renderSpotsList();
    bulkImportBtn.disabled = false;
    bulkEnrichBtn.disabled = false;
    if (updated > 0) {
      setBulkStatus('ok', `Enriched <strong>${updated}</strong> spots with Google Maps photos &amp; details! Download <code>places-data.js</code> to save permanently.`);
      showToast(`Enriched ${updated} spots!`);
    }
  });

  // Sync status badge & Vercel Blob photo upload
  const dbSyncBadgeEl = document.getElementById('db-sync-badge');
  const uploadPhotoBtn = document.getElementById('upload-photo-btn');
  const uploadPhotoFileEl = document.getElementById('upload-photo-file');

  function updateSyncBadge(status) {
    if (!dbSyncBadgeEl || !status) return;
    if (status.enabled) {
      dbSyncBadgeEl.textContent = 'SQLITE SYNC: LIVE';
      dbSyncBadgeEl.style.background = 'var(--accent-lime)';
      dbSyncBadgeEl.style.color = '#06070A';
    } else {
      dbSyncBadgeEl.textContent = 'LOCAL MODE';
      dbSyncBadgeEl.style.background = 'var(--bg-elevated)';
      dbSyncBadgeEl.style.color = 'var(--text-secondary)';
    }
  }

  function resizeImageFileToDataUrl(file, maxW = 960) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file'));
        img.onload = () => {
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          let out = canvas.toDataURL('image/webp', 0.8);
          if (!out.startsWith('data:image/webp')) {
            out = canvas.toDataURL('image/jpeg', 0.82);
          }
          resolve(out);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  if (uploadPhotoBtn && uploadPhotoFileEl) {
    uploadPhotoBtn.addEventListener('click', () => {
      if (parsePhotoLines().length >= Store.MAX_PHOTOS) {
        showToast(`Already at max ${Store.MAX_PHOTOS} photos — remove one line first.`);
        return;
      }
      uploadPhotoFileEl.value = '';
      uploadPhotoFileEl.click();
    });

    uploadPhotoFileEl.addEventListener('change', async () => {
      const file = uploadPhotoFileEl.files?.[0];
      if (!file) return;
      uploadPhotoBtn.disabled = true;
      uploadPhotoBtn.textContent = 'Uploading...';
      try {
        const dataUrl = await resizeImageFileToDataUrl(file, 960);
        const slug = Store.slugify(nameEl.value.trim() || 'spot');
        const uploaded = await Store.uploadPhotoToBlob(dataUrl, slug);
        const current = parsePhotoLines();
        const next = [...current, uploaded.url].slice(0, Store.MAX_PHOTOS);
        photoEl.value = next.join('\n');
        renderPreview();
        showToast('Uploaded photo to Vercel Blob!');
      } catch (err) {
        setStatus('warn', escapeHtml(err.message));
        showToast(err.message);
      } finally {
        uploadPhotoBtn.disabled = false;
        uploadPhotoBtn.textContent = '+ Upload Photo';
      }
    });
  }

  const uploadVideoBtn = document.getElementById('upload-video-btn');
  const uploadVideoFileEl = document.getElementById('upload-video-file');

  if (uploadVideoBtn && uploadVideoFileEl && videosEl) {
    uploadVideoBtn.addEventListener('click', () => {
      if (parseVideoLines().length >= (Store.MAX_VIDEOS || 3)) {
        showToast(`Already at max ${Store.MAX_VIDEOS || 3} videos — remove one line first.`);
        return;
      }
      uploadVideoFileEl.value = '';
      uploadVideoFileEl.click();
    });

    uploadVideoFileEl.addEventListener('change', async () => {
      const file = uploadVideoFileEl.files?.[0];
      if (!file) return;
      if (file.size > 4 * 1024 * 1024) {
        const msg = 'Clip is over 4 MB — for longer videos, paste a YouTube, Shorts, or Instagram Reel link instead!';
        setStatus('warn', msg);
        showToast(msg);
        return;
      }
      uploadVideoBtn.disabled = true;
      uploadVideoBtn.textContent = 'Uploading...';
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('Could not read video file'));
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(file);
        });
        const slug = Store.slugify(nameEl.value.trim() || 'spot');
        const uploaded = await Store.uploadPhotoToBlob(dataUrl, slug);
        const next = [...parseVideoLines(), uploaded.url].slice(0, Store.MAX_VIDEOS || 3);
        videosEl.value = next.join('\n');
        showToast('Uploaded video clip to Vercel Blob!');
      } catch (err) {
        setStatus('warn', escapeHtml(err.message));
        showToast(err.message);
      } finally {
        uploadVideoBtn.disabled = false;
        uploadVideoBtn.textContent = '+ Upload Video';
      }
    });
  }

  // Check if opened with ?edit=<id>
  resetForm();
  renderSpotsList();
  const params = new URLSearchParams(window.location.search);
  const editParam = params.get('edit');
  if (editParam) {
    const target = Store.getPlaces().find((p) => p.id === editParam);
    if (target) loadSpotIntoForm(target);
  }

  if (typeof Store.onSyncChange === 'function') {
    Store.onSyncChange((info) => {
      updateSyncBadge(info);
      if (info && info.error) {
        showToast(info.error);
        return;
      }
      if (info && info.synced && info.enabled) {
        renderSpotsList();
        if (editParam && !editIdEl.value) {
          const target = Store.getPlaces().find((p) => p.id === editParam);
          if (target) loadSpotIntoForm(target);
        }
      }
    });
  }
  if (typeof Store.initRemoteSync === 'function') {
    Store.initRemoteSync().then(updateSyncBadge);
  }
})();
