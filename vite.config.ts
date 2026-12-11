import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev/preview convenience: proxy /api to a locally running sync server
// (python sync/sync_server.py --port 8787). Production goes through the
// Nginx reverse proxy in nginx.conf instead.
const syncProxy = {
  '/api': {
    target: process.env.VITE_SYNC_PROXY ?? 'http://127.0.0.1:8787',
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    proxy: syncProxy,
  },
  preview: {
    proxy: syncProxy,
  },
});
