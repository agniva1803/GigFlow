import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * `vite preview` (used by the end-to-end tests) serves the built app with the SAME security headers Vercel
 * will send in production, read straight from vercel.json. A policy that would break the site therefore
 * breaks the browser tests first, not the live site. Only the API address is swapped in: production allows
 * *.onrender.com, the local test API is http://localhost:<port>.
 */
const previewHeaders = (): Record<string, string> => {
  const rule = (JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')).headers ?? [])[0]
  const out: Record<string, string> = {}
  const api = process.env.VITE_API_URL ? new URL(process.env.VITE_API_URL).origin : null
  for (const h of rule?.headers ?? []) {
    out[h.key] = h.key === 'Content-Security-Policy' && api ? String(h.value).replace('https://*.onrender.com', api) : h.value
  }
  return out
}

export default defineConfig({
  plugins: [react()],
  preview: { headers: previewHeaders() },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
})
