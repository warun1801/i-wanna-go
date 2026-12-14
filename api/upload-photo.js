/**
 * Vercel Serverless Function: /api/upload-photo
 * Uploads an image (base64 data URI from /admin file picker, or remote image URL)
 * into Vercel Blob (free Hobby plan: 1 GB storage, 10 GB/mo transfer).
 * Requires BLOB_READ_WRITE_TOKEN env var (auto-added when you enable Vercel Blob in Vercel Dashboard).
 */
import { put } from '@vercel/blob';
import { verifyAdminPin, slugify } from './_lib/db.js';

const MAX_BYTES = 4 * 1024 * 1024; // 4 MB max per uploaded photo

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 6 * 1024 * 1024) {
        reject(new Error('Upload payload too large (max 4 MB image).'));
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function extForMime(mime = '') {
  const m = mime.toLowerCase();
  if (m.includes('webp')) return 'webp';
  if (m.includes('png')) return 'png';
  if (m.includes('avif')) return 'avif';
  if (m.includes('gif')) return 'gif';
  if (m.includes('mp4')) return 'mp4';
  if (m.includes('webm')) return 'webm';
  if (m.includes('quicktime')) return 'mov';
  return 'jpg';
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = verifyAdminPin(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, requiresPin: true });
  }

  if (!(process.env.BLOB_READ_WRITE_TOKEN || '').trim()) {
    return res.status(501).json({
      error: 'Vercel Blob is not configured yet (add a Blob store in Vercel Storage to enable direct photo/video uploads).'
    });
  }

  try {
    const body = await readJsonBody(req);
    const slug = slugify(body.slug || body.name || 'spot');

    let buffer;
    let contentType = 'image/jpeg';

    if (typeof body.dataUrl === 'string' && /^data:(image|video)\//i.test(body.dataUrl)) {
      const match = body.dataUrl.match(/^data:((?:image|video)\/[a-zA-Z0-9.+-]+);base64,(.+)$/i);
      if (!match) {
        return res.status(400).json({ error: 'Invalid base64 image or video data URI.' });
      }
      contentType = match[1].toLowerCase();
      buffer = Buffer.from(match[2], 'base64');
    } else if (typeof body.imageUrl === 'string' && /^https?:\/\//i.test(body.imageUrl)) {
      const resp = await fetch(body.imageUrl, {
        headers: { 'User-Agent': 'I-Wanna-Go-BLR/1.0' },
        redirect: 'follow',
        signal: AbortSignal.timeout(10000)
      });
      if (!resp.ok) {
        return res.status(400).json({ error: `Could not fetch remote media (HTTP ${resp.status}).` });
      }
      contentType = (resp.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
      if (!contentType.startsWith('image/') && !contentType.startsWith('video/')) {
        return res.status(400).json({ error: 'Remote URL did not return an image or video.' });
      }
      buffer = Buffer.from(await resp.arrayBuffer());
    } else {
      return res.status(400).json({ error: 'Provide either a base64 image/video dataUrl or an https URL.' });
    }

    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ error: 'Empty media payload.' });
    }
    if (buffer.length > MAX_BYTES) {
      return res.status(413).json({ error: 'File exceeds 4 MB upload limit (tip: paste YouTube/Reel links for longer videos).' });
    }

    const ext = extForMime(contentType);
    const folder = contentType.startsWith('video/') ? 'videos' : 'spots';
    const pathname = `${folder}/${slug}-${Date.now().toString(36)}.${ext}`;

    const blob = await put(pathname, buffer, {
      access: 'public',
      contentType,
      addRandomSuffix: false
    });

    return res.status(200).json({
      url: blob.url,
      pathname: blob.pathname,
      kind: contentType.startsWith('video/') ? 'video' : 'image',
      bytes: buffer.length
    });
  } catch (err) {
    console.error('[/api/upload-photo] Error:', err);
    return res.status(500).json({ error: err.message || 'Media upload failed' });
  }
}
