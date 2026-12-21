import { cpSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite'

// Excalidraw expects its font directories at a stable URL in dev and production.
cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts', 'public/excalidraw/fonts', {
  recursive: true,
})

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    tailwindcss(),
    nitro({ plugins: ['./src/server/startup.ts'] }),
    tanstackStart(),
    viteReact(),
  ],
})
