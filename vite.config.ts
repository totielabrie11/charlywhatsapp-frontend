import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vite';

// Standalone dev/build config.
//
// PORT / BASE_PATH used to be required env vars set by the Replit monorepo
// tooling. In this standalone project they're optional — sane defaults are
// used so `pnpm dev` and `pnpm build` work out of the box.
const port = Number(process.env.PORT ?? 5173);
const basePath = process.env.BASE_PATH ?? '/';

// The app calls the backend via an absolute URL (VITE_API_URL, see
// src/lib/api.ts) — frontend (Vercel) and backend (Render) are on different
// domains. This dev-server proxy is a local-dev convenience only: if you
// don't set VITE_API_URL while running `pnpm dev`, relative "/api" requests
// still get forwarded to a locally running backend. It has no effect on
// `pnpm build` / the deployed app.
const apiProxyTarget = process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:5000';

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss({ optimize: false }),
    VitePWA({
      // manifest:false — index.html already links public/manifest.json
      // directly; we only want this plugin to add the missing piece
      // (a registered service worker), not generate/inject a second one.
      manifest: false,
      registerType: 'autoUpdate',
      // Default strategy (generateSW/Workbox) — no custom service worker
      // file to hand-write or maintain.
      // No runtimeCaching entries: this only precaches the app's own build
      // output (JS/CSS/HTML/images). API calls to the Render backend and
      // the Socket.IO connection are never intercepted or cached — they
      // keep going straight to the network exactly as before.
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp}'],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@assets': path.resolve(import.meta.dirname, 'attached_assets'),
    },
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    fs: {
      strict: true,
    },
    proxy: {
      '/api': {
        target: apiProxyTarget,
        changeOrigin: true,
        ws: true,
      },
    },
  },
  preview: {
    port,
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
