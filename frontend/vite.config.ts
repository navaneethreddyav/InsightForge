import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // CORS choice (Phase 2): proxy /api same-origin to the backend instead of
    // enabling CORS on the backend. The backend has no CORS middleware
    // (known Phase 1 gap) and the fix belongs there in principle, but a dev
    // server proxy avoids touching backend code at all for a dev-only
    // concern, and never risks the backend accidentally shipping a
    // wildcard/prod CORS policy. Requests from the browser to
    // http://localhost:5173/api/* are forwarded server-side to
    // http://localhost:3001/api/*, so the browser only ever sees same-origin
    // requests and no CORS headers are needed at all.
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
})
