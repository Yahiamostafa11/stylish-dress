import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // try-on dress layers are made nightly on the VPS and uploaded to the live site; in dev read them from there
    proxy: { '/wp-content/uploads/tryon': { target: 'https://styliiiish.com', changeOrigin: true } },
  },
})
