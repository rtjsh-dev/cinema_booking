import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const backend = process.env.BACKEND_URL ?? 'http://localhost:3000'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // One origin for site and API, as in production: no CORS, and cookies just work.
    proxy: {
      '/api': backend,
      '/docs': backend,
      // Pictures of real films, which the API keeps its own copies of.
      '/tmdb/': backend,
    },
  },
  build: {
    // Keep the libraries in their own file, so releasing new pages does not make people download them again.
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'vendor', test: /node_modules/ }] } } },
  },
})
