import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// relative base so the build works on GitHub Pages under /<repo>/
export default defineConfig({
  base: './',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate', // a new version replaces the old one the next time the app opens online
      includeAssets: ['favicon.svg', 'icon.svg'],
      manifest: {
        name: 'Language learning: Dutch',
        short_name: 'Dutch',
        description: 'Dutch words with spaced repetition',
        lang: 'en',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#f6f5f2',
        theme_color: '#1f4fd1',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,json,mp3}'], maximumFileSizeToCacheInBytes: 3_000_000 },
    }),
  ],
})
