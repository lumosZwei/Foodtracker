import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Bissen – Kalorien-Tracker',
        short_name: 'Bissen',
        description: 'Kalorien- und Makro-Tracker',
        lang: 'de',
        start_url: '/',
        display: 'standalone',
        background_color: '#f4f4f3',
        theme_color: '#f4f4f3',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        // Seite zuerst aus dem Netz, sonst startet nach einem Deploy noch einmal die alte Version. Offline oder nach 3 s aus dem Cache.
        navigateFallback: null,
        directoryIndex: null,
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) => request.mode === 'navigate' && !url.pathname.startsWith('/api/'),
            handler: ({ request }) =>
              Promise.race([fetch(request), new Promise((_, reject) => setTimeout(reject, 3000))]).catch(() => caches.match('/index.html', { ignoreSearch: true })),
          },
        ],
        importScripts: ['push-sw.js'], // Erinnerungen
        globPatterns: ['**/*.{js,css,html,svg,png,wasm}', 'assets/figtree-latin-wght-normal*.woff2'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  server: {
    proxy: { '/api': 'http://localhost:8787' },
  },
});
