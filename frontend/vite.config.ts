import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const BACKEND = 'http://localhost:8010'

export default defineConfig({
  // GitHub Pages serves the demo under the repository's name; every other build serves the root.
  base: process.env.VITE_BASE ?? '/',
  plugins: [react()],
  build: { rolldownOptions: { input: ['index.html', 'demo.html'] } },
  // config/categories.json at the repository root is shared with the backend.
  server: { fs: { allow: ['..'] }, proxy: { '/api': BACKEND, '/health': BACKEND } },
})
