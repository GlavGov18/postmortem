import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error plain JS module shared with the production server
import { handleLocal } from './server.mjs';

const local: Plugin = {
  name: 'postmortem-local',
  configureServer(server) {
    server.middlewares.use((req, res, next) => { if (!handleLocal(req, res)) next(); });
  },
};

export default defineConfig({
  plugins: [react(), local],
  server: { host: '127.0.0.1', port: 4818, headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } },
  build: { target: 'es2023', chunkSizeWarningLimit: 1500 },
});
