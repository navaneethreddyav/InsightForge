import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const core = process.env.INSIGHTFORGE_CORE_PROXY ?? 'http://127.0.0.1:3002'
  const env = loadEnv(mode, process.cwd(), 'INSIGHTFORGE_CORE_PROXY_')
  const override = process.env.INSIGHTFORGE_CORE_PROXY_USE_LOCAL_OVERRIDE === 'false'
    ? undefined : env[`INSIGHTFORGE_CORE_PROXY_${new URL(core).port}`]
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      // Keep API requests same-origin in the browser during development.
      proxy: {
        '/api/v1': { target: override ?? core },
        '/api': {
          target: 'http://localhost:3001',
          changeOrigin: true,
        },
      },
    },
  }
})
