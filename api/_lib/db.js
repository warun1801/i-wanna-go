import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_PATH = path.resolve(__dirname, '../../data/places-input.json');

let cachedClient = null;
let cachedUrl = null;
let schemaReady = false;

export function isTursoConfigured() {
  return Boolean(process.env.TURSO_DATABASE_URL && process.env.TURSO_DATABASE_URL.trim());
}

export function getDb() {
  if (!isTursoConfigured()) return null;
  const url = process.env.TURSO_DATABASE_URL.trim();
  const authToken = (process.env.TURSO_AUTH_TOKEN || '').trim() || undefined;

  if (!cachedClient || cachedUrl !== url) {
    cachedClient = createClient({ url, authToken });
    cachedUrl = url;
    schemaReady = false;
  }
  return cachedClient;
}

export function verifyAdminPin(req) {
  const requiredPin = (process.env.ADMIN_PIN || '').trim();
  if (!requiredPin) return { ok: true };
  const supplied = String(req.headers['x-admin-pin'] || '').trim();
  if (supplied && supplied === requiredPin) return { ok: true };
  return { ok: false, status: 401, error: 'Admin PIN required to save changes.' };
}

export function slugify(text) {
  return (
    String(text || 'spot')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'spot'
  );
}

export function normalizePhotosList(place) {
  const raw = [];
  if (Array.isArray(place?.photos)) {
    for (const item of place.photos) {
      const s = String(item || '').trim().replace(/^\/+assets\//, 'assets/');
      if (s && !raw.includes(s)) raw.push(s);
    }
  }
  const single = String(place?.photo || '').trim().replace(/^\/+assets\//, 'assets/');
  if (single && !raw.includes(single)) {
    raw.unshift(single);
  }
  return raw.slice(0, 3);
}

export function normalizeVideosList(place) {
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
  return raw.slice(0, 3);
}

export function rowToPlace(row) {
  let photos = [];
  try {
    const parsed = JSON.parse(row.photos_json || '[]');
    if (Array.isArray(parsed)) photos = parsed.filter(Boolean).slice(0, 3);
  } catch {
    photos = [];
  }
  const photo = row.photo || photos[0] || '';
  if (photo && !photos.includes(photo)) {
    photos = [photo, ...photos].slice(0, 3);
  }

  let videos = [];
  try {
    const parsedV = JSON.parse(row.videos_json || '[]');
    if (Array.isArray(parsedV)) videos = parsedV.filter(Boolean).slice(0, 3);
  } catch {
    videos = [];
  }

  return {
    id: String(row.id),
    name: String(row.name || ''),
    area: String(row.area || 'Bengaluru'),
    category: String(row.category || 'Dining & Kitchen'),
    searchQuery: String(row.search_query || ''),
    description: String(row.description || ''),
    address: String(row.address || ''),
    photo,
    photos,
    videos,
    mapsUrl: String(row.maps_url || ''),
    photosUrl: String(row.photos_url || ''),
    reviewSummary: String(row.review_summary || ''),
    websiteUrl: String(row.website_url || ''),
    googlePlaceId: String(row.google_place_id || ''),
    googleName: String(row.google_name || ''),
    googleRating: row.google_rating !== null && row.google_rating !== undefined ? Number(row.google_rating) : null,
    userRatingCount:
      row.user_rating_count !== null && row.user_rating_count !== undefined ? Number(row.user_rating_count) : null,
    visited: Boolean(Number(row.visited)),
    rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : null,
    notes: String(row.notes || ''),
    sortOrder: Number(row.sort_order ?? 0)
  };
}

export function placeToInsertParams(place, sortOrder = 0) {
  const photos = normalizePhotosList(place);
  const videos = normalizeVideosList(place);
  const photo = photos[0] || '';
  const id = String(place.id || slugify(`${place.name}-${place.area || 'blr'}`));

  return {
    id,
    name: String(place.name || '').trim(),
    area: String(place.area || 'Bengaluru').trim(),
    category: String(place.category || 'Dining & Kitchen').trim(),
    search_query: String(place.searchQuery || `${place.name || ''} ${place.area || ''} Bangalore`).trim(),
    description: String(place.description || '').trim(),
    address: String(place.address || '').trim(),
    photo,
    photos_json: JSON.stringify(photos),
    videos_json: JSON.stringify(videos),
    maps_url: String(place.mapsUrl || '').trim(),
    photos_url: String(place.photosUrl || '').trim(),
    review_summary: String(place.reviewSummary || '').trim(),
    website_url: String(place.websiteUrl || '').trim(),
    google_place_id: String(place.googlePlaceId || '').trim(),
    google_name: String(place.googleName || '').trim(),
    google_rating: typeof place.googleRating === 'number' ? place.googleRating : null,
    user_rating_count: typeof place.userRatingCount === 'number' ? Math.round(place.userRatingCount) : null,
    visited: place.visited ? 1 : 0,
    rating: typeof place.rating === 'number' ? Number(place.rating) : null,
    notes: String(place.notes || ''),
    sort_order: Number(sortOrder)
  };
}

const INSERT_SQL = `
  INSERT INTO places (
    id, name, area, category, search_query, description, address,
    photo, photos_json, videos_json, maps_url, photos_url, review_summary, website_url,
    google_place_id, google_name, google_rating, user_rating_count,
    visited, rating, notes, sort_order
  ) VALUES (
    $id, $name, $area, $category, $search_query, $description, $address,
    $photo, $photos_json, $videos_json, $maps_url, $photos_url, $review_summary, $website_url,
    $google_place_id, $google_name, $google_rating, $user_rating_count,
    $visited, $rating, $notes, $sort_order
  )
`;

export { INSERT_SQL };

export async function ensureSchemaAndSeed(client) {
  if (schemaReady) return;

  await client.execute(`
    CREATE TABLE IF NOT EXISTS places (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      area TEXT NOT NULL DEFAULT 'Bengaluru',
      category TEXT NOT NULL DEFAULT 'Dining & Kitchen',
      search_query TEXT DEFAULT '',
      description TEXT DEFAULT '',
      address TEXT DEFAULT '',
      photo TEXT DEFAULT '',
      photos_json TEXT DEFAULT '[]',
      videos_json TEXT DEFAULT '[]',
      maps_url TEXT DEFAULT '',
      photos_url TEXT DEFAULT '',
      review_summary TEXT DEFAULT '',
      website_url TEXT DEFAULT '',
      google_place_id TEXT DEFAULT '',
      google_name TEXT DEFAULT '',
      google_rating REAL,
      user_rating_count INTEGER,
      visited INTEGER NOT NULL DEFAULT 0,
      rating REAL,
      notes TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // Safe migration for any pre-existing Turso database missing videos_json
  try {
    await client.execute("ALTER TABLE places ADD COLUMN videos_json TEXT DEFAULT '[]'");
  } catch {
    // Column already exists
  }

  const countRes = await client.execute('SELECT COUNT(*) AS cnt FROM places');
  const count = Number(countRes.rows[0]?.cnt || 0);

  if (count === 0) {
    try {
      const raw = await fs.readFile(SEED_PATH, 'utf8');
      const seedPlaces = JSON.parse(raw);
      if (Array.isArray(seedPlaces) && seedPlaces.length > 0) {
        const statements = seedPlaces.map((p, idx) => ({
          sql: INSERT_SQL,
          args: placeToInsertParams(p, idx)
        }));
        await client.batch(statements, 'write');
      }
    } catch (err) {
      console.error('Failed to auto-seed places table:', err.message);
    }
  }

  schemaReady = true;
}
