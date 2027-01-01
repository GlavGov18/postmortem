// Tiny local server: serves the built app, the engine files and your saved data.
// Listens on this computer only.
import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile, copyFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const dist = join(root, 'dist');
const engines = join(root, 'node_modules', 'stockfish', 'bin');
const dataDir = process.env.POSTMORTEM_DATA || join(root, 'data');
const dataFile = join(dataDir, 'postmortem.json');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
/** Cross-origin isolation keeps other sites out and is what allows the multi-threaded engine. */
const ISOLATE = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff' };
/** The page may only run its own code, and only talk to this server and the two sites games can be fetched from. Shared with the web version. */
export const POLICY = ["default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "style-src 'self'", "style-src-attr 'unsafe-inline'", "img-src 'self' data:", "font-src 'self'", "connect-src 'self' https://lichess.org https://api.chess.com", "base-uri 'none'", "form-action 'none'"].join('; ');
const PAGE = { ...ISOLATE, 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': `${POLICY}; frame-ancestors 'none'` };
const MAX_SAVE = 256 * 1024 * 1024;

/** One open stream per app window, so the server knows when the last one has closed. */
const windows = new Set();
let saving = Promise.resolve();

const refuse = (res, code) => { res.writeHead(code, { ...ISOLATE, 'Content-Type': 'text/plain' }); res.end(); return true; };

/** The address of this server as the browser wrote it, or null for anything else: a made-up name pointing here is an attack (DNS rebinding). */
const localHost = (req) => (/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '') ? req.headers.host : null);

/** True when a browser says another site, or another local app, is behind the request. */
function foreign(req) {
  const { origin, host } = req.headers, from = req.headers['sec-fetch-site'];
  return (origin !== undefined && origin !== `http://${host}`) || (from !== undefined && from !== 'same-origin' && from !== 'none');
}

async function save(body) {
  const data = JSON.parse(body); // refuse to overwrite good data with a broken request
  if (typeof data?.version !== 'number' || !Array.isArray(data.games)) throw new Error('not Postmortem data');
  await mkdir(dataDir, { recursive: true });
  // One backup per day, then an atomic swap so a crash cannot leave half a file.
  const backup = join(dataDir, `backup-${new Date().toISOString().slice(0, 10)}.json`);
  if (existsSync(dataFile) && !existsSync(backup)) await copyFile(dataFile, backup);
  await writeFile(dataFile + '.tmp', body);
  await rename(dataFile + '.tmp', dataFile);
}

function sendFile(res, file, cache, headers = ISOLATE) {
  stat(file).then((s) => {
    if (!s.isFile()) throw new Error('not a file');
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Content-Length': s.size, 'Cache-Control': cache, ...headers });
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }).catch(() => { res.writeHead(404, ISOLATE); res.end('Not found'); });
}

/** Handles /api and /engine. Shared with the Vite dev server. Returns true when it took the request. */
export function handleLocal(req, res) {
  const path = req.url.split('?')[0];
  if (path.startsWith('/engine/')) {
    const name = path.slice(8);
    if (!/^stockfish-19[a-z-]*\.(js|wasm)$/.test(name)) return refuse(res, 404);
    sendFile(res, join(engines, name), 'public, max-age=86400', PAGE);
    return true;
  }
  if (!path.startsWith('/api/')) return false;
  // Only this app's own page may read or change the data.
  if (!localHost(req) || foreign(req)) return refuse(res, 403);
  const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...ISOLATE }); res.end(body); };
  if (path === '/api/ping') json(200, '{"app":"postmortem"}');
  else if (path === '/api/alive') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', ...ISOLATE });
    res.write('retry: 3000\n\n');
    windows.add(res);
    res.on('close', () => windows.delete(res));
  }
  else if (path === '/api/data' && req.method === 'GET') readFile(dataFile, 'utf8').then((t) => json(200, t), (e) => json(e.code === 'ENOENT' ? 200 : 500, 'null'));
  else if (path === '/api/data' && req.method === 'PUT') {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_SAVE) { refuse(res, 413); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      saving = saving.catch(() => {}).then(() => save(Buffer.concat(chunks).toString('utf8')));
      saving.then(() => json(200, '{"ok":true}'), () => json(400, '{"ok":false}'));
    });
  } else json(404, '{}');
  return true;
}

function openWindow(url) {
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean).map((p) => join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find(existsSync);
  if (edge) spawn(edge, [`--app=${url}`], { detached: true, stdio: 'ignore' }).unref();
  else if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT || 4817);
  const open = process.argv.includes('--open');
  const url = `http://127.0.0.1:${port}/`;
  const server = createServer((req, res) => {
    if (!localHost(req)) return refuse(res, 403);
    if (handleLocal(req, res)) return;
    if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(res, 405);
    let path;
    try { path = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^[\\/]+/, ''); } catch { return refuse(res, 400); }
    const file = join(dist, path || 'index.html');
    if (!file.startsWith(dist + sep)) return refuse(res, 403);
    const target = existsSync(file) && extname(file) ? file : join(dist, 'index.html');
    sendFile(res, target, target.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache', PAGE);
  });
  server.on('error', async (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    // Already running: just open another window on it.
    const mine = await fetch(url + 'api/ping').then((r) => r.json()).then((j) => j.app === 'postmortem', () => false);
    if (mine && open) openWindow(url);
    else console.error(`Port ${port} is used by another program. Set PORT to a free one.`);
    process.exit(mine ? 0 : 1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Postmortem is running at ${url}`);
    if (!open) return;
    openWindow(url);
    // Started from the launcher: shut down shortly after the last window closes. Counting
    // checks instead of minutes keeps it running when the computer wakes from sleep.
    let empty = 0;
    setInterval(() => { empty = windows.size ? 0 : empty + 1; if (empty >= 4) saving.catch(() => {}).finally(() => process.exit(0)); }, 15_000);
  });
}
