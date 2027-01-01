import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error plain JS module shared with the production server
import { handleLocal, POLICY } from './server.mjs';

const local: Plugin = {
  name: 'postmortem-local',
  configureServer(server) {
    server.middlewares.use((req, res, next) => { if (!handleLocal(req, res)) next(); });
  },
};

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** The web version has no server, so the engine, the security policy and the licence texts become part of the files. */
const web: Plugin = {
  name: 'postmortem-web',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }],
  generateBundle() {
    for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm'])
      this.emitFile({ type: 'asset', fileName: `engine/${f}`, source: readFileSync(new URL(`node_modules/stockfish/bin/${f}`, import.meta.url)) });
    const version = (p: string) => JSON.parse(read(`node_modules/${p}/package.json`)).version as string;
    const texts = [['chess.js', 'LICENSE'], ['react', 'LICENSE'], ['react-dom', 'LICENSE'], ['scheduler', 'LICENSE'], ['@fontsource-variable/archivo', 'LICENSE']];
    this.emitFile({
      type: 'asset', fileName: 'licenses.txt',
      source: [
        'Postmortem is free software under the GNU General Public License, version 3 or later.\nSource code: https://github.com/GlavGov18/postmortem',
        `It includes, also under the GNU General Public License, version 3:\n- Stockfish, compiled for browsers by stockfish.js ${version('stockfish')}. Source code: https://github.com/nmrugg/stockfish.js and https://www.npmjs.com/package/stockfish/v/${version('stockfish')}\n- chessground ${version('@lichess-org/chessground')} (version 3 or later), with the "cburnett" pieces by Colin M.L. Burnett. Source code: https://github.com/lichess-org/chessground\n\nOpening names come from the npm package "chess-openings" (WTFPL).`,
        ...texts.map(([p, f]) => `${p} ${version(p)}\n\n${read(`node_modules/${p}/${f}`).trim()}`),
        read('LICENSE').trim(),
      ].join(`\n\n${'='.repeat(78)}\n\n`) + '\n',
    });
  },
};

export default defineConfig(({ mode }) => ({
  // Relative addresses, so the web version works from any folder of any site.
  base: mode === 'web' ? './' : '/',
  plugins: [react(), mode === 'web' ? web : local],
  server: { host: '127.0.0.1', port: 4818, headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } },
  build: { outDir: mode === 'web' ? 'dist-web' : 'dist', target: mode === 'web' ? ['chrome105', 'firefox110', 'safari16'] : 'es2023', chunkSizeWarningLimit: 1500 },
}));
