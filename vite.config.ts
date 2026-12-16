import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Chemins relatifs : marche sur https://<compte>.github.io/IMG-HUB/ comme ailleurs
  base: './',
  build: { target: ['chrome100', 'safari15.4', 'firefox100'], sourcemap: false },
  plugins: [
    preact(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectRegister: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Décodeur HEIC : 3 Mo, téléchargé seulement si besoin
        globIgnores: ['**/heic*', '**/*latin-ext*'],
      },
      manifest: {
        id: './',
        name: 'IMG-HUB',
        short_name: 'IMG-HUB',
        description: 'Les photos du tableau de toute la classe, rangées par matière et par cours.',
        lang: 'fr',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#e9edf5',
        theme_color: '#e9edf5',
        categories: ['education'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [{ name: 'Photos à publier', url: './#/photographier' }],
        share_target: {
          action: './partage',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { files: [{ name: 'photos', accept: ['image/*', 'video/*'] }] },
        },
      },
    }),
  ],
  test: { environment: 'node' },
});
