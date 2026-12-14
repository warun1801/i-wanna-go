/**
 * Vercel Serverless Function: /api/place-photo
 * Securely proxies Google Places API (New) photo media so the API key is never exposed.
 */

const PHOTO_NAME_PATTERN = /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).send('Method not allowed');
  }

  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    return res.status(503).send('GOOGLE_PLACES_API_KEY is not configured');
  }

  const photoName = String(req.query.name || '').trim();
  if (!PHOTO_NAME_PATTERN.test(photoName)) {
    return res.status(400).send('Invalid photo reference');
  }

  const requestedWidth = Number(req.query.maxWidthPx || 900);
  const maxWidthPx = Number.isFinite(requestedWidth)
    ? Math.min(1600, Math.max(200, Math.round(requestedWidth)))
    : 900;

  try {
    const metaUrl = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=${maxWidthPx}&skipHttpRedirect=true`;
    const metaRes = await fetch(metaUrl, {
      headers: { 'X-Goog-Api-Key': apiKey }
    });
    if (!metaRes.ok) {
      return res.status(metaRes.status).send('Failed to resolve Google Place photo');
    }
    const meta = await metaRes.json();
    if (!meta.photoUri) {
      return res.status(404).send('No photo URI returned');
    }
    const upstream = await fetch(meta.photoUri);

    if (!upstream.ok) {
      return res.status(upstream.status).send('Failed to load Google Place photo');
    }

    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    const arrayBuffer = await upstream.arrayBuffer();

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, s-maxage=86400, max-age=86400, stale-while-revalidate=604800');
    return res.status(200).send(Buffer.from(arrayBuffer));
  } catch (err) {
    return res.status(500).send(err.message || 'Error fetching place photo');
  }
}
