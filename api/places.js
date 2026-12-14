/**
 * Vercel Serverless Function: /api/places
 * Full CRUD + bulk import backed by Turso (hosted SQLite / libSQL).
 * Gracefully reports { enabled: false } when TURSO_DATABASE_URL is not configured,
 * allowing local static + localStorage mode to work with zero setup.
 */
import {
  getDb,
  ensureSchemaAndSeed,
  verifyAdminPin,
  rowToPlace,
  placeToInsertParams,
  normalizePhotosList,
  normalizeVideosList,
  slugify,
  INSERT_SQL
} from './_lib/db.js';

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 2 * 1024 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  const client = getDb();
  const blobEnabled = Boolean((process.env.BLOB_READ_WRITE_TOKEN || '').trim());
  const requiresPin = Boolean((process.env.ADMIN_PIN || '').trim());

  if (!client) {
    if (req.method === 'GET') {
      return res.status(200).json({
        enabled: false,
        mode: 'local',
        blobEnabled,
        requiresPin,
        places: []
      });
    }
    return res.status(501).json({
      error: 'Turso SQLite is not configured yet (set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN).'
    });
  }

  try {
    await ensureSchemaAndSeed(client);

    // GET /api/places — public read of all spots
    if (req.method === 'GET') {
      const result = await client.execute('SELECT * FROM places ORDER BY sort_order ASC, created_at DESC');
      const places = result.rows.map(rowToPlace);
      return res.status(200).json({
        enabled: true,
        mode: 'turso',
        blobEnabled,
        requiresPin,
        places
      });
    }

    // All write methods check optional ADMIN_PIN
    const auth = verifyAdminPin(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error, requiresPin: true });
    }

    // POST /api/places — add a new spot
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const input = body.place || body;
      if (!input || !String(input.name || '').trim()) {
        return res.status(400).json({ error: 'Place name is required.' });
      }

      let id = String(input.id || slugify(`${input.name}-${input.area || 'blr'}`)).trim();
      const existing = await client.execute({ sql: 'SELECT id FROM places WHERE id = ?', args: [id] });
      if (existing.rows.length > 0) {
        id = `${id}-${Date.now().toString(36).slice(-4)}`;
      }

      const minRes = await client.execute('SELECT COALESCE(MIN(sort_order), 0) AS min_order FROM places');
      const nextSort = Number(minRes.rows[0]?.min_order ?? 0) - 1;

      const args = placeToInsertParams({ ...input, id }, nextSort);
      await client.execute({ sql: INSERT_SQL, args });

      const saved = await client.execute({ sql: 'SELECT * FROM places WHERE id = ?', args: [id] });
      return res.status(201).json({ place: rowToPlace(saved.rows[0]) });
    }

    // PATCH /api/places — update fields (visited, rating, notes, or full admin edit)
    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const id = String(body.id || '').trim();
      const patch = body.patch && typeof body.patch === 'object' ? body.patch : body;

      if (!id) {
        return res.status(400).json({ error: 'Place id is required.' });
      }

      const existing = await client.execute({ sql: 'SELECT * FROM places WHERE id = ?', args: [id] });
      if (!existing.rows.length) {
        return res.status(404).json({ error: `Place "${id}" not found.` });
      }

      const sets = [];
      const args = [];
      const push = (col, val) => {
        sets.push(`${col} = ?`);
        args.push(val);
      };

      if ('name' in patch) push('name', String(patch.name || '').trim());
      if ('area' in patch) push('area', String(patch.area || 'Bengaluru').trim());
      if ('category' in patch) push('category', String(patch.category || 'Dining & Kitchen').trim());
      if ('searchQuery' in patch) push('search_query', String(patch.searchQuery || '').trim());
      if ('description' in patch) push('description', String(patch.description || '').trim());
      if ('address' in patch) push('address', String(patch.address || '').trim());
      if ('mapsUrl' in patch) push('maps_url', String(patch.mapsUrl || '').trim());
      if ('photosUrl' in patch) push('photos_url', String(patch.photosUrl || '').trim());
      if ('reviewSummary' in patch) push('review_summary', String(patch.reviewSummary || '').trim());
      if ('websiteUrl' in patch) push('website_url', String(patch.websiteUrl || '').trim());
      if ('googlePlaceId' in patch) push('google_place_id', String(patch.googlePlaceId || '').trim());
      if ('googleName' in patch) push('google_name', String(patch.googleName || '').trim());
      if ('googleRating' in patch) {
        push('google_rating', typeof patch.googleRating === 'number' ? patch.googleRating : null);
      }
      if ('userRatingCount' in patch) {
        push('user_rating_count', typeof patch.userRatingCount === 'number' ? Math.round(patch.userRatingCount) : null);
      }
      if ('visited' in patch) push('visited', patch.visited ? 1 : 0);
      if ('rating' in patch) {
        push('rating', typeof patch.rating === 'number' ? Number(patch.rating) : null);
      }
      if ('notes' in patch) push('notes', String(patch.notes ?? ''));

      if ('photos' in patch || 'photo' in patch) {
        const photos = normalizePhotosList(patch);
        push('photo', photos[0] || '');
        push('photos_json', JSON.stringify(photos));
      }
      if ('videos' in patch || 'video' in patch) {
        const videos = normalizeVideosList(patch);
        push('videos_json', JSON.stringify(videos));
      }

      if (sets.length > 0) {
        sets.push("updated_at = datetime('now')");
        args.push(id);
        await client.execute({
          sql: `UPDATE places SET ${sets.join(', ')} WHERE id = ?`,
          args
        });
      }

      const updated = await client.execute({ sql: 'SELECT * FROM places WHERE id = ?', args: [id] });
      return res.status(200).json({ place: rowToPlace(updated.rows[0]) });
    }

    // DELETE /api/places?id=...
    if (req.method === 'DELETE') {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const id = String(reqUrl.searchParams.get('id') || '').trim();
      if (!id) {
        return res.status(400).json({ error: 'Query param "id" is required.' });
      }
      await client.execute({ sql: 'DELETE FROM places WHERE id = ?', args: [id] });
      return res.status(200).json({ deleted: id });
    }

    // PUT /api/places — bulk import/replace from JSON backup
    if (req.method === 'PUT') {
      const body = await readJsonBody(req);
      const list = Array.isArray(body) ? body : body.places;
      if (!Array.isArray(list)) {
        return res.status(400).json({ error: 'Body must contain an array of places.' });
      }

      const statements = [{ sql: 'DELETE FROM places', args: [] }];
      const seen = new Set();
      list.forEach((item, idx) => {
        if (!item || !item.name) return;
        let id = String(item.id || slugify(`${item.name}-${item.area || 'blr'}`)).trim();
        if (seen.has(id)) id = `${id}-${idx}`;
        seen.add(id);
        statements.push({
          sql: INSERT_SQL,
          args: placeToInsertParams({ ...item, id }, idx)
        });
      });

      await client.batch(statements, 'write');
      return res.status(200).json({ count: seen.size });
    }

    res.setHeader('Allow', 'GET, POST, PATCH, PUT, DELETE');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[/api/places] Error:', err);
    return res.status(500).json({ error: err.message || 'Database error' });
  }
}
