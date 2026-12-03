import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The online demo is served under the site, e.g. /fundedgym/app/ (scripts/site/build.mjs sets it).
  base: process.env.VITE_BASE ?? '/',
  server: {
    host: true,
    port: 5173,
    proxy: { '/api': `http://127.0.0.1:${process.env.PORT ?? 8787}` },
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 1500 },
});
