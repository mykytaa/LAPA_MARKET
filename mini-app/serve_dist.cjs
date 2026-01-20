#!/usr/bin/env node
/*
  Tiny static server for ./dist to avoid dev-bundler features (HMR/eval)
  that are blocked by strict CSP (e.g., Telegram WebView).
*/

const http = require('http');
const fs = require('fs');
const path = require('path');

const DIST = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT || 1234);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

function safeJoin(base, reqPath) {
  const p = path.normalize(reqPath).replace(/^([/\\])+/, '');
  const full = path.join(base, p);
  // prevent path traversal
  if (!full.startsWith(base)) return null;
  return full;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    let pathname = decodeURIComponent(url.pathname || '/');
    if (pathname === '/') pathname = '/index.html';

    const filePath = safeJoin(DIST, pathname);
    if (!filePath) return send(res, 400, 'Bad request');

    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch (_) {
      // SPA fallback
      const indexPath = path.join(DIST, 'index.html');
      if (fs.existsSync(indexPath)) {
        const html = fs.readFileSync(indexPath);
        return send(res, 200, html, { 'Content-Type': MIME['.html'] });
      }
      return send(res, 404, 'Not found');
    }

    if (stat.isDirectory()) {
      const idx = path.join(filePath, 'index.html');
      if (fs.existsSync(idx)) {
        const html = fs.readFileSync(idx);
        return send(res, 200, html, { 'Content-Type': MIME['.html'] });
      }
      return send(res, 404, 'Not found');
    }

    const ext = path.extname(filePath).toLowerCase();
    const ct = MIME[ext] || 'application/octet-stream';
    const data = fs.readFileSync(filePath);
    return send(res, 200, data, { 'Content-Type': ct });
  } catch (e) {
    return send(res, 500, `Server error: ${e.message || e}`);
  }
});

server.listen(PORT, () => {
  console.log(`[SHOP] PROD server on http://localhost:${PORT} (serving ${DIST})`);
});
