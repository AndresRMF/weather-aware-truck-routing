import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  // MapLibre 6 loads its worker relative to its own module URL; prebundling breaks that path.
  optimizeDeps: { exclude: ['maplibre-gl'] },
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
  test: { environment: 'jsdom' },
})
