import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// The built register may only run its own scripts, load its fonts and talk to the MerchantGo API. Dev builds skip it,
// because Vite's dev server injects an inline script.
export function contentSecurityPolicy(apiBase) {
  const api = new URL(apiBase || 'https://api.merchantgo.store/api/v1').origin
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    `connect-src ${api}`,
    "object-src 'none'",
    "base-uri 'none'",
  ].join('; ')
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    react(),
    {
      name: 'remove-crossorigin',
      transformIndexHtml: (html) => html.replace(/ crossorigin/g, '')
    },
    {
      name: 'content-security-policy',
      apply: 'build',
      transformIndexHtml: (html) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(loadEnv(mode, process.cwd(), '').VITE_API_BASE_URL)}" />`)
    }
  ],
  test: {
    environment: 'happy-dom',
    globals: true,
  }
}))
