#!/usr/bin/env node
/**
 * Minimal zero-dependency local dev server mirroring Vercel cleanUrls (/admin -> /admin.html)
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8080);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.svg']);

const API_ROUTES = new Set([
  '/api/places',
  '/api/upload-photo',
  '/api/search-place',
  '/api/place-photo'
]);

function enhanceRes(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (obj) => {
    const payload = Buffer.from(JSON.stringify(obj), 'utf8');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Length', payload.length);
    res.end(payload);
    return res;
  };
  res.send = (body) => {
    res.end(body);
    return res;
  };
  return res;
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
    let pathname = decodeURIComponent(reqUrl.pathname);

    if (API_ROUTES.has(pathname)) {
      const modPath = path.join(ROOT, `${pathname}.js`);
      const mod = await import(`file://${modPath}`);
      req.query = Object.fromEntries(reqUrl.searchParams.entries());
      await mod.default(req, enhanceRes(res));
      return;
    }

    if (pathname === '/') pathname = '/index.html';
    if (pathname === '/admin' || pathname === '/admin/') pathname = '/admin.html';

    // Prevent directory traversal
    const fullPath = path.resolve(ROOT, '.' + pathname);
    if (!fullPath.startsWith(ROOT)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      return;
    }

    const raw = await fs.readFile(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    const isCode = ext === '.html' || ext === '.js' || ext === '.css' || ext === '.json';
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    const useGzip = COMPRESSIBLE.has(ext) && acceptEnc.includes('gzip') && raw.length > 1024;
    const body = useGzip ? zlib.gzipSync(raw, { level: 6 }) : raw;

    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': body.length,
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': isCode ? 'no-cache' : 'public, max-age=86400'
    };
    if (useGzip) {
      headers['Content-Encoding'] = 'gzip';
      headers['Vary'] = 'Accept-Encoding';
    }
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
    } else {
      res.end(body);
    }
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    }
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`I wanna go dev server listening at http://localhost:${PORT}`);
});
