/**
 * Vercel Serverless Function: /api/search-place
 * Searches Google Places API (New) biased to Bengaluru, or resolves pasted Google Maps URLs.
 * Keeps GOOGLE_PLACES_API_KEY strictly server-side.
 */

const BLR_AREAS = [
  'Indiranagar',
  'Koramangala',
  'HSR Layout',
  'Whitefield',
  'Jayanagar',
  'JP Nagar',
  'MG Road',
  'Church Street',
  'Brigade Road',
  'Sadashivanagar',
  'Malleshwaram',
  'Basavanagudi',
  'Ulsoor',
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
  'Brookefield'
];

function inferArea(address = '') {
  const lower = address.toLowerCase();
  for (const area of BLR_AREAS) {
    if (lower.includes(area.toLowerCase())) {
      return area === 'Rajarajeshwari Nagar' ? 'RR Nagar' : area;
    }
  }
  return 'Bengaluru';
}

function inferCategory(types = [], displayName = '') {
  const joined = `${types.join(' ')} ${displayName}`.toLowerCase();
  if (/(bakery|patisserie|dessert|ice_cream|chocolate|pastry|sweet|gelato)/.test(joined)) {
    return 'Bakery & Dessert';
  }
  if (/(coffee|cafe|tea_house)/.test(joined)) {
    return 'Cafe & Coffee';
  }
  if (/(bar|pub|brewery|night_club|cocktail|wine)/.test(joined)) {
    return 'Bars & Brews';
  }
  if (/(pizza|burger|hamburger|sandwich|fast_food)/.test(joined)) {
    return 'Pizza & Burgers';
  }
  if (/(ramen|japanese|sushi|thai|chinese|korean|vietnamese|asian|tibetan|malaysian|dim_sum)/.test(joined)) {
    return 'Asian & Ramen';
  }
  if (/(indian|south_indian|north_indian|biryani|kebab|paratha|dosa|tiffin)/.test(joined)) {
    return 'Indian & Regional';
  }
  return 'Dining & Kitchen';
}

function isAllowedMapsHost(hostname) {
  return (
    hostname === 'maps.app.goo.gl' ||
    hostname === 'goo.gl' ||
    hostname === 'maps.google.com' ||
    hostname === 'www.google.com' ||
    hostname === 'google.com' ||
    hostname === 'www.google.co.in' ||
    hostname === 'google.co.in'
  );
}

async function resolveQueryFromInput(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (!isAllowedMapsHost(parsed.hostname)) {
    return trimmed;
  }

  let finalUrl = parsed;
  if (parsed.hostname === 'maps.app.goo.gl' || parsed.hostname === 'goo.gl') {
    try {
      const resp = await fetch(parsed.toString(), { method: 'GET', redirect: 'follow' });
      const resolved = new URL(resp.url);
      if (isAllowedMapsHost(resolved.hostname)) {
        finalUrl = resolved;
      }
    } catch {
      // Fallback to original URL
    }
  }

  const placeMatch = finalUrl.pathname.match(/\/maps\/place\/([^/]+)/i);
  if (placeMatch && placeMatch[1]) {
    return decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
  }
  if (finalUrl.searchParams.get('q')) {
    return finalUrl.searchParams.get('q');
  }
  return trimmed;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const expectedPin = process.env.ADMIN_PIN;
  if (expectedPin) {
    const providedPin = req.headers['x-admin-pin'];
    if (!providedPin || providedPin !== expectedPin) {
      return res.status(401).json({ error: 'Invalid or missing Admin PIN.' });
    }
  }

  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: 'GOOGLE_PLACES_API_KEY is not configured in Vercel Environment Variables yet.'
    });
  }

  const rawQuery = String(req.query.q || '').trim();
  if (!rawQuery) {
    return res.status(400).json({ error: 'Missing query parameter ?q=' });
  }

  try {
    const cleanQuery = await resolveQueryFromInput(rawQuery);
    const textQuery = /bangalore|bengaluru|blr/i.test(cleanQuery)
      ? cleanQuery
      : `${cleanQuery}, Bengaluru`;

    const googleRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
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
          'places.primaryTypeDisplayName',
          'places.types'
        ].join(',')
      },
      body: JSON.stringify({
        textQuery,
        maxResultCount: 5,
        locationBias: {
          circle: {
            center: { latitude: 12.9716, longitude: 77.5946 },
            radius: 35000.0
          }
        }
      })
    });

    if (!googleRes.ok) {
      const errText = await googleRes.text();
      return res.status(googleRes.status).json({
        error: `Google Places API error (${googleRes.status}): ${errText.slice(0, 220)}`
      });
    }

    const data = await googleRes.json();
    const places = (data.places || []).map((p) => {
      const name = p.displayName?.text || cleanQuery;
      const address = p.shortFormattedAddress || p.formattedAddress || '';
      const area = inferArea(p.formattedAddress || address);
      const category = inferCategory(p.types || [], name);
      const typeLabel = p.primaryTypeDisplayName?.text || '';
      const description =
        p.editorialSummary?.text ||
        p.generativeSummary?.overview?.text ||
        (typeLabel ? `${typeLabel} in ${area}, Bengaluru.` : `Spot in ${area}, Bengaluru.`);

      const photoNames = Array.isArray(p.photos)
        ? p.photos.slice(0, 3).map((ph) => ph.name).filter(Boolean)
        : [];
      const photos = photoNames.map(
        (name) => `/api/place-photo?name=${encodeURIComponent(name)}&maxWidthPx=900`
      );
      const photo = photos[0] || '';

      return {
        googlePlaceId: p.id || '',
        name,
        area,
        category,
        address,
        description,
        reviewSummary: p.reviewSummary?.text?.text || '',
        mapsUrl: p.googleMapsUri || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(textQuery)}`,
        photosUrl: p.googleMapsLinks?.photosUri || '',
        googleRating: typeof p.rating === 'number' ? p.rating : null,
        userRatingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
        photo,
        photos
      };
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ query: cleanQuery, places });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to query Google Places API.' });
  }
}
