import react from '@vitejs/plugin-react'
import { existsSync } from 'node:fs'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // flag images stay separate files (loaded only when shown) instead of being inlined into the JS bundle
  build: { assetsInlineLimit: (file) => (file.includes('flag-icons') ? false : undefined) },
  server: {
    // Dev talks to the live site through this proxy (same origin for the browser): the live API only
    // accepts browser calls from styliiiish.com (CORS). Try-on layers are made nightly on the VPS and live there too.
    proxy: {
      '/api': { target: 'https://styliiiish.com', changeOrigin: true },
      '/wp-content/uploads/tryon': {
        target: 'https://styliiiish.com',
        changeOrigin: true,
        // dev only: "design your dress" pieces can be tried from public/ before they're uploaded
        bypass: (req) => {
          const path = req.url.split('?')[0]
          return path.startsWith('/wp-content/uploads/tryon/parts/') && existsSync(`public${path}`) ? req.url : undefined
        },
      },
    },
  },
})
