import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Dev talks to the live site through this proxy (same origin for the browser): the live API only
    // accepts browser calls from styliiiish.com (CORS). Try-on layers are made nightly on the VPS and live there too.
    proxy: {
      '/api': { target: 'https://styliiiish.com', changeOrigin: true },
      '/wp-content/uploads/tryon': { target: 'https://styliiiish.com', changeOrigin: true },
    },
  },
})
