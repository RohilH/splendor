/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { BRAND, DESCRIPTION, PAGE_TITLE } from './src/brand'

const workerPort = process.env.WORKER_PORT ?? '8787'

/** Puts the display name from src/brand.ts into index.html and the manifest. */
const brand = (): Plugin => {
  const file = 'manifest.webmanifest'
  const manifest = () =>
    JSON.stringify({
      name: BRAND,
      short_name: BRAND,
      description: DESCRIPTION,
      ...JSON.parse(readFileSync(new URL('./webmanifest.json', import.meta.url), 'utf8')),
    })
  return {
    name: 'brand',
    transformIndexHtml: (html) =>
      html.replaceAll('%PAGE_TITLE%', PAGE_TITLE).replaceAll('%DESCRIPTION%', DESCRIPTION).replaceAll('%BRAND%', BRAND),
    configureServer: (server) => {
      server.middlewares.use(`/${file}`, (_request, response) => {
        response.setHeader('Content-Type', 'application/manifest+json')
        response.end(manifest())
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: file, source: manifest() })
    },
  }
}

export default defineConfig({
  plugins: [react(), brand()],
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
