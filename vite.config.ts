import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// web : publié sur https://eddi-eag.github.io/Zeni/ ; native : appli Android (Capacitor), servie depuis la racine
export default defineConfig(({ command, mode }) => ({
  base: command === 'build' && mode !== 'native' ? '/Zeni/' : '/',
  plugins: [
    react(),
    VitePWA({
      disable: mode === 'native', // l'appli Android a déjà tout en local
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Zeni',
        short_name: 'Zeni',
        description: 'Ton budget, épargne d’abord.',
        lang: 'fr',
        theme_color: '#0d0a1c',
        background_color: '#0d0a1c',
        display: 'standalone',
        orientation: 'portrait',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: { globPatterns: ['**/*.{js,mjs,css,html,svg,woff2}'], maximumFileSizeToCacheInBytes: 4_000_000 },
    }),
  ],
  test: { environment: 'node' },
}))
