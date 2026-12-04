import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: {
      allow: ['.', '../renderer', '../fixtures'].map(directory => fileURLToPath(new URL(directory, import.meta.url))),
    },
    proxy: {
      '/health': 'http://127.0.0.1:8765',
      '/api': 'http://127.0.0.1:8765',
    },
  },
})
