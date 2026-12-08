// Local dev server: serves the site against the LOCAL Supabase (npx supabase start).
// Rewrites the production Supabase URL/key in served files on the fly, so the repo files
// stay production-ready. /api/* is mocked: no real Bosta shipments, no real Meta events.
// Usage: node scripts/dev-server.mjs   →  http://localhost:5173
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const PORT = Number(process.env.PORT) || 5173;
const PROD_HOST = 'qnqawxaktgbxewhwiikr.supabase.co';
const PROD_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFucWF3eGFrdGdieGV3aHdpaWtyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMzk3MjcsImV4cCI6MjExMTgxNTcyN30.50PDoVyLyAlaZLIS5jlsrRRpUzOWKosmqTUYrQckgKk';
// Supabase's public demo anon key, identical on every local stack.
const LOCAL_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.xml': 'application/xml', '.webmanifest': 'application/manifest+json',
};

export function toLocal(text) {
  // Storage image URLs in DB rows stay on production (read-only public images); only code paths are rewritten.
  return text
    .replaceAll(`wss://${PROD_HOST}`, 'ws://127.0.0.1:54321')
    .replaceAll(`https://${PROD_HOST}`, 'http://127.0.0.1:54321')
    .replaceAll(PROD_ANON, LOCAL_ANON)
    .replace(/connect-src 'self'/g, "connect-src 'self' http://127.0.0.1:54321 ws://127.0.0.1:54321");
}

function mockApi(req, res) {
  // shortcut: every API answers "disabled"; Phase 3 replaces this with payload-recording mocks.
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ enabled: false, configured: false, devMock: true, path: req.url }));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) return mockApi(req, res);
  let path = decodeURIComponent(url.pathname);
  if (path === '/admin') path = '/admin/';
  if (path.endsWith('/')) path += 'index.html';
  if (!extname(path)) path += '.html';
  const file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT) || /[\\/](\.git|\.env|node_modules|supabase)([\\/]|$)/.test(file.slice(ROOT.length))) {
    res.writeHead(403).end();
    return;
  }
  try {
    const type = TYPES[extname(file)] || 'application/octet-stream';
    let body = await readFile(file);
    if (/^(text|application\/(json|xml))/.test(type) || type.startsWith('text/javascript')) body = toLocal(body.toString('utf8'));
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
});

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  server.listen(PORT, () => console.log(`Rou7 dev (local DB) on http://localhost:${PORT}`));
}
