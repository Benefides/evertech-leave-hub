import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In development the API runs on :4000; Vite forwards /api and /auth to it.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
      '/auth': 'http://localhost:4000',
    },
  },
})
