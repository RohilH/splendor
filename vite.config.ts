/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const workerPort = process.env.WORKER_PORT ?? '8787'

export default defineConfig({
  plugins: [react()],
  // The bot worker loads its models on demand, which needs module workers.
  worker: { format: 'es' },
  server: {
    proxy: {
      // `npm run dev` starts the local Worker next to Vite. The Host header is
      // passed on unchanged so the Worker sees a same-origin request.
      '/api': { target: `http://127.0.0.1:${workerPort}`, ws: true },
    },
  },
  test: {
    globals: true,
    environment: 'node',
    exclude: ['*.e2e.test.mjs', 'e2e.test.mjs', 'worker/**', 'node_modules/**'],
  },
})
