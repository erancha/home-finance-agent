import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const BACKEND = 'http://localhost:8010'

export default defineConfig({
  plugins: [react()],
  // config/categories.json at the repository root is shared with the backend.
  server: { fs: { allow: ['..'] }, proxy: { '/api': BACKEND, '/health': BACKEND } },
})
