// Starts the real server on a spare port with a throwaway data folder.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';

const PORT = 4871, base = `http://127.0.0.1:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'postmortem-test-'));
let server: ChildProcess;
beforeAll(async () => {
  server = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, PORT: String(PORT), POSTMORTEM_DATA: dir }, stdio: 'pipe' });
  await new Promise<void>((ok, no) => { server.stdout!.once('data', () => ok()); server.stderr!.once('data', (d) => no(new Error(String(d)))); });
});
afterAll(async () => { const gone = new Promise((r) => server.once('exit', r)); server.kill(); await gone; rmSync(dir, { recursive: true, force: true }); });

const put = (body: string, headers = {}) => fetch(`${base}/api/data`, { method: 'PUT', body, headers });
/** fetch tidies up paths and Host headers, so the hostile requests are sent by hand. */
const raw = (path: string, headers = {}) => new Promise<{ status: number; body: string }>((ok, no) => request({ host: '127.0.0.1', port: PORT, path, headers }, (r) => { let body = ''; r.on('data', (c) => (body += c)); r.on('end', () => ok({ status: r.statusCode!, body })); }).on('error', no).end());

test('starts empty, saves, and reads back', async () => {
  expect(await (await fetch(`${base}/api/data`)).json()).toBe(null);
  expect((await put('{"version":1,"games":[1]}')).status).toBe(200);
  expect(await (await fetch(`${base}/api/data`)).json()).toEqual({ version: 1, games: [1] });
});
test('a broken save leaves the good file alone', async () => {
  expect((await put('{"version":1,"games":[1,')).status).toBe(400);
  for (const junk of ['null', '5', '[]', '{}', '{"version":1}']) expect((await put(junk)).status, junk).toBe(400);
  expect(JSON.parse(readFileSync(join(dir, 'postmortem.json'), 'utf8')).games).toEqual([1]);
});
test('many saves at once end with the last one, and one backup is kept', async () => {
  await Promise.all(Array.from({ length: 20 }, (_, i) => put(JSON.stringify({ version: 1, games: [], n: i }))));
  expect(JSON.parse(readFileSync(join(dir, 'postmortem.json'), 'utf8'))).toHaveProperty('n');
  expect(readdirSync(dir).filter((f) => f.startsWith('backup-'))).toHaveLength(1);
  expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toHaveLength(0);
});
test('other websites cannot read or change your data', async () => {
  expect((await put('{}', { Origin: 'https://example.com' })).status).toBe(403);
  expect((await raw('/api/data', { Host: 'example.com' })).status).toBe(403);
  expect((await raw('/', { Host: 'example.com' })).status).toBe(403);
  for (const origin of ['null', 'garbage', 'http://127.0.0.1:9999', `https://127.0.0.1:${PORT}`]) expect((await raw('/api/data', { Origin: origin })).status, origin).toBe(403);
  for (const site of ['cross-site', 'same-site']) expect((await raw('/api/alive', { 'Sec-Fetch-Site': site })).status, site).toBe(403);
  expect((await raw('/api/ping', { Origin: base, 'Sec-Fetch-Site': 'same-origin' })).status).toBe(200);
});
test('only engine files and the built app are served', async () => {
  expect((await raw('/engine/stockfish-19-lite-single.js')).status).toBe(200);
  for (const path of ['/engine/package.json', '/engine/..%2fpackage.json', '/engine/../package.json', '/../package.json', '/..%2fpackage.json', '/..%5cpackage.json', '/%2e%2e/%2e%2e/package.json'])
    expect((await raw(path)).body, path).not.toContain('"dependencies"');
});
test('malformed requests are refused without stopping the server', async () => {
  for (const path of ['/%', '/%zz', '//', '///', '/a%00.js', '/nul.js', '/?%', '/api/%', '/engine/%']) expect((await raw(path)).status, path).toBeLessThan(500);
  expect((await raw('/api/ping')).status).toBe(200);
  expect(server.exitCode).toBe(null);
});
test('other sites cannot frame the page, and it can only run its own code', async () => {
  const csp = (await fetch(base)).headers.get('content-security-policy') ?? '';
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval';");
  expect(csp).toContain("style-src 'self';");
  expect(csp).not.toContain('*');
});
test('the app page allows the multi-threaded engine', async () => {
  const r = await fetch(base);
  expect(r.status).toBe(200);
  expect(r.headers.get('cross-origin-opener-policy')).toBe('same-origin');
  expect(r.headers.get('cross-origin-embedder-policy')).toBe('require-corp');
});
test('the open-window stream stays open', async () => {
  const stop = new AbortController(), r = await fetch(`${base}/api/alive`, { signal: stop.signal });
  expect(r.headers.get('content-type')).toBe('text/event-stream');
  const first = await r.body!.getReader().read();
  expect(new TextDecoder().decode(first.value)).toContain('retry');
  stop.abort();
});
