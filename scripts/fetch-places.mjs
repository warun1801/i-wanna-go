#!/usr/bin/env node
/**
 * Bulk Google Places API (New) fetcher for "I wanna go" (BLR)
 *
 * Usage:
 *   node scripts/fetch-places.mjs              # Fetch Google Maps details & photos for all places in data/places-input.json
 *   node scripts/fetch-places.mjs --sync-only  # Regenerate js/places-data.js without calling the Google API
 *   node scripts/fetch-places.mjs --limit=10   # Fetch first 10 places only
 *   node scripts/fetch-places.mjs --only=brott # Fetch only matching slug/name
 *   node scripts/fetch-places.mjs --force      # Re-fetch all even if already enriched
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const INPUT_PATH = path.join(ROOT, 'data', 'places-input.json');
const OUTPUT_JS_PATH = path.join(ROOT, 'js', 'places-data.js');
const PHOTOS_DIR = path.join(ROOT, 'assets', 'photos');
const ENV_PATH = path.join(ROOT, '.env');

const args = process.argv.slice(2);
const SYNC_ONLY = args.includes('--sync-only');
const FORCE = args.includes('--force');
const limitArg = args.find((a) => a.startsWith('--limit='));
const LIMIT = limitArg ? Number(limitArg.split('=')[1]) : Infinity;
const onlyArg = args.find((a) => a.startsWith('--only='));
const ONLY = onlyArg ? onlyArg.split('=')[1].toLowerCase() : '';

const BLR_AREAS = [
  'Indiranagar',
  'Koramangala',
  'HSR Layout',
  'Whitefield',
  'Jayanagar',
  'JP Nagar',
  'MG Road',
  'Mahatma Gandhi Rd',
  'Church Street',
  'Brigade Road',
  'Sadashivanagar',
  'Sadashiva Nagar',
  'Malleshwaram',
  'Malleshwara',
  'Basavanagudi',
  'Ulsoor',
  'Halasuru',
  'Bellandur',
  'Richmond Town',
  'Kalyan Nagar',
  'Ashok Nagar',
  'RR Nagar',
  'Rajarajeshwari Nagar',
  'Seshadripuram',
  'Trinity',
  'Bommasandra',
  'Garudacharpalya',
  'Residency Road',
  'Lavelle Road',
  'Vasanth Nagar',
  'Frazer Town',
  'Sarjapur',
  'Marathahalli',
  'Hebbal',
  'Yelahanka',
  'Banashankari',
  'BTM Layout',
  'Domlur',
  'Cunningham Road',
  'St. Marks Road',
  'Kammanahalli',
  'Hennur',
  'Brookefield',
  'Shivajinagar',
  'Rajajinagar',
  'Electronic City',
  'Yemalur',
  'Benson Town',
  'Cooke Town',
  'Sahakarnagar',
  'New BEL Road',
  'RMV 2nd Stage',
  'HBR Layout',
  'KR Puram'
];

function inferAreaFromAddress(address = '') {
  const lower = address.toLowerCase();
  for (const area of BLR_AREAS) {
    if (lower.includes(area.toLowerCase())) {
      if (area === 'Rajarajeshwari Nagar') return 'RR Nagar';
      if (area === 'Mahatma Gandhi Rd') return 'MG Road';
      if (area === 'Sadashiva Nagar') return 'Sadashivanagar';
      if (area === 'Malleshwara') return 'Malleshwaram';
      if (area === 'Halasuru') return 'Ulsoor';
      return area;
    }
  }
  return '';
}

async function loadDotEnv() {
  try {
    const raw = await fs.readFile(ENV_PATH, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (key && !process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // .env is optional
  }
}

async function fileExists(filepath) {
  try {
    await fs.access(filepath);
    return true;
  } catch {
    return false;
  }
}

function buildMapsFallback(place) {
  if (place.mapsUrl) return place.mapsUrl;
  const q = place.searchQuery || `${place.name} ${place.area || ''} Bangalore`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

async function searchGooglePlace(query, apiKey) {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': [
        'places.id',
        'places.displayName',
        'places.editorialSummary',
        'places.generativeSummary',
        'places.reviewSummary',
        'places.shortFormattedAddress',
        'places.formattedAddress',
        'places.googleMapsUri',
        'places.googleMapsLinks',
        'places.photos',
        'places.rating',
        'places.userRatingCount',
        'places.websiteUri',
        'places.primaryTypeDisplayName'
      ].join(',')
    },
    body: JSON.stringify({
      textQuery: query,
      maxResultCount: 1,
      locationBias: {
        circle: {
          center: { latitude: 12.9716, longitude: 77.5946 },
          radius: 38000.0
        }
      }
    })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 180)}`);
  }

  const data = await res.json();
  return data.places?.[0] || null;
}

async function downloadPhoto(photoName, destPath, apiKey) {
  const metaUrl = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=900&skipHttpRedirect=true`;
  const metaRes = await fetch(metaUrl, {
    headers: { 'X-Goog-Api-Key': apiKey }
  });
  if (!metaRes.ok) {
    throw new Error(`Photo meta HTTP ${metaRes.status}`);
  }
  const meta = await metaRes.json();
  if (!meta.photoUri) {
    throw new Error('No photoUri returned');
  }
  const imgRes = await fetch(meta.photoUri);
  if (!imgRes.ok) {
    throw new Error(`Photo download HTTP ${imgRes.status}`);
  }
  const buf = Buffer.from(await imgRes.arrayBuffer());
  await fs.writeFile(destPath, buf);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  await loadDotEnv();
  await fs.mkdir(PHOTOS_DIR, { recursive: true });

  const rawInput = await fs.readFile(INPUT_PATH, 'utf8');
  const places = JSON.parse(rawInput);

  if (SYNC_ONLY) {
    const hydrated = await Promise.all(
      places.map(async (p) => {
        const localFile = path.join(PHOTOS_DIR, `${p.id}.jpg`);
        const hasLocal = await fileExists(localFile);
        return {
          ...p,
          photo: p.photo || (hasLocal ? `/assets/photos/${p.id}.jpg` : ''),
          mapsUrl: buildMapsFallback(p)
        };
      })
    );
    await writePlacesDataJs(hydrated);
    console.log(`Synced ${hydrated.length} places -> js/places-data.js (no API calls).`);
    return;
  }

  const apiKey = (process.env.GMAPS_PLACES_KEY || process.env.GOOGLE_PLACES_API_KEY || '').trim();
  if (!apiKey || apiKey === 'your_google_places_api_key_here') {
    console.error('\nMissing GOOGLE_PLACES_API_KEY / GMAPS_PLACES_KEY!');
    process.exit(1);
  }

  let fetchedCount = 0;
  let photosDownloaded = 0;
  let skippedCount = 0;
  let errorCount = 0;
  const output = [];

  const MAX_PHOTOS = 3;

  for (const place of places) {
    const existingPhotos = Array.isArray(place.photos) ? place.photos.filter(Boolean).slice(0, MAX_PHOTOS) : [];
    const legacyPhotoFile = path.join(PHOTOS_DIR, `${place.id}.jpg`);
    const hasLegacyCached = await fileExists(legacyPhotoFile);
    if (!existingPhotos.length && hasLegacyCached) {
      existingPhotos.push(`/assets/photos/${place.id}.jpg`);
    }

    const alreadyEnriched = Boolean(place.googlePlaceId) && existingPhotos.length > 0;
    const matchesOnly = !ONLY || place.id.toLowerCase().includes(ONLY) || place.name.toLowerCase().includes(ONLY);

    if (!matchesOnly || (!FORCE && alreadyEnriched) || fetchedCount >= LIMIT) {
      output.push({
        ...place,
        photo: existingPhotos[0] || place.photo || '',
        photos: existingPhotos,
        mapsUrl: buildMapsFallback(place)
      });
      skippedCount++;
      continue;
    }

    const query = place.searchQuery || `${place.name} ${place.area || ''} Bangalore`;
    process.stdout.write(`Fetching [${fetchedCount + 1}] ${place.name}... `);

    try {
      const match = await searchGooglePlace(query, apiKey);
      if (!match) {
        console.log('no match found');
        output.push({ ...place, photo: existingPhotos[0] || '', photos: existingPhotos, mapsUrl: buildMapsFallback(place) });
        fetchedCount++;
        continue;
      }

      const photoList = [...existingPhotos];
      const apiPhotos = Array.isArray(match.photos) ? match.photos.slice(0, MAX_PHOTOS) : [];
      if (apiPhotos.length && (FORCE || photoList.length === 0)) {
        photoList.length = 0;
        for (let idx = 0; idx < apiPhotos.length; idx++) {
          const photoName = apiPhotos[idx]?.name;
          if (!photoName) continue;
          const destFile = path.join(PHOTOS_DIR, `${place.id}-${idx + 1}.jpg`);
          const relPath = `/assets/photos/${place.id}-${idx + 1}.jpg`;
          if (FORCE || !(await fileExists(destFile))) {
            await downloadPhoto(photoName, destFile, apiKey);
            photosDownloaded++;
          }
          photoList.push(relPath);
        }
      }

      const fullAddress = match.formattedAddress || match.shortFormattedAddress || '';
      const inferredArea = inferAreaFromAddress(fullAddress);
      const nextArea = (!place.area || place.area === 'Bengaluru') && inferredArea
        ? inferredArea
        : place.area;

      const googleSummary =
        match.editorialSummary?.text ||
        match.generativeSummary?.overview?.text ||
        '';

      const reviewSummary = match.reviewSummary?.text?.text || '';

      const enriched = {
        ...place,
        googlePlaceId: match.id || place.googlePlaceId || '',
        googleName: match.displayName?.text || '',
        area: nextArea,
        address: match.shortFormattedAddress || fullAddress || place.address || '',
        description: googleSummary || place.description,
        reviewSummary: reviewSummary || place.reviewSummary || '',
        mapsUrl: match.googleMapsUri || buildMapsFallback(place),
        photosUrl: match.googleMapsLinks?.photosUri || place.photosUrl || '',
        websiteUrl: match.websiteUri || place.websiteUrl || '',
        googleRating: typeof match.rating === 'number' ? match.rating : place.googleRating ?? null,
        userRatingCount: typeof match.userRatingCount === 'number' ? match.userRatingCount : place.userRatingCount ?? null,
        photo: photoList[0] || '',
        photos: photoList
      };

      output.push(enriched);
      fetchedCount++;
      const ratingStr = typeof enriched.googleRating === 'number' ? `★${enriched.googleRating}` : 'no rating';
      console.log(`OK (${enriched.area}, ${ratingStr}${photoList.length ? `, ${photoList.length} photos` : ''})`);

      await sleep(120);
    } catch (err) {
      errorCount++;
      console.log(`ERROR (${err.message})`);
      output.push({
        ...place,
        photo: existingPhotos[0] || place.photo || '',
        photos: existingPhotos,
        mapsUrl: buildMapsFallback(place)
      });
      if (/API_KEY_INVALID|HTTP 401|HTTP 403/i.test(err.message)) {
        console.error('\nStopping early: Google rejected the API key or permissions.\n');
        process.exit(1);
      }
    }
  }

  await fs.writeFile(INPUT_PATH, JSON.stringify(output, null, 2) + '\n', 'utf8');
  await writePlacesDataJs(output);

  console.log(`\nDone! Fetched: ${fetchedCount}, Photos saved: ${photosDownloaded}, Skipped: ${skippedCount}, Errors: ${errorCount}`);
  console.log('Updated data/places-input.json and js/places-data.js.');
}

async function writePlacesDataJs(places) {
  const banner = '// Auto-generated from data/places-input.json by scripts/fetch-places.mjs\n';
  const content = `${banner}window.BLR_BASE_PLACES = ${JSON.stringify(places, null, 2)};\n`;
  await fs.writeFile(OUTPUT_JS_PATH, content, 'utf8');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
