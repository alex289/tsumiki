import { cpSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig, type Plugin } from 'vite'

// Excalidraw expects its font directories at a stable URL in dev and production.
cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts', 'public/excalidraw/fonts', {
  recursive: true,
})

// Nitro's dev server treats every request from an <img> as a static asset and answers 404.
const uploadedImages: Plugin = {
  name: 'uploaded-images',
  configureServer(server) {
    // Nitro also skips paths that other middleware is mounted on, so this checks the path itself.
    server.middlewares.use((request, response, next) => {
      if (request.url?.startsWith('/api/files/')) delete request.headers['sec-fetch-dest']
      if (request.url === '/sw.js') {
        response.setHeader('Cache-Control', 'no-cache')
        response.setHeader('X-Content-Type-Options', 'nosniff')
      }
      next()
    })
  },
}

export default defineConfig({
  resolve: { tsconfigPaths: true },
  // Requests aborted by a closing page raise the overlay, which would hide the app in e2e tests.
  server: { hmr: { overlay: !process.env.TSUMIKI_E2E } },
  plugins: [
    uploadedImages,
    tailwindcss(),
    nitro({
      plugins: ['./src/server/startup.ts'],
      routeRules: {
        '/sw.js': {
          headers: {
            'cache-control': 'no-cache',
            'x-content-type-options': 'nosniff',
          },
        },
      },
    }),
    tanstackStart(),
    viteReact(),
  ],
})
