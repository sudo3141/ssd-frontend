import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'
import tsconfigPaths from 'vite-tsconfig-paths'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Local backend (ssd-backend, `dotnet run` → http://localhost:5112). Proxying
// keeps API calls and the refresh-token cookie same-origin during development,
// exactly like production where edge Nginx routes /api and /hubs.
const backendUrl = process.env.CODEROOM_BACKEND_URL ?? 'http://localhost:5112'

// The TanStack Start plugin (SSR environments) breaks React hooks inside
// Vitest's jsdom tests, so component tests run with the plain React plugin.
const isVitest = process.env.VITEST === 'true'

const config = defineConfig({
  server: {
    proxy: {
      '/api': { target: backendUrl, changeOrigin: true },
      '/hubs': { target: backendUrl, changeOrigin: true, ws: true },
    },
  },
  plugins: [
    !isVitest && devtools(),
    tsconfigPaths({ projects: ['./tsconfig.json'] }),
    tailwindcss(),
    // SPA mode: the build is static files (served by Nginx), no Node SSR server.
    // Auth lives in the browser (in-memory token + refresh cookie), so SSR adds nothing.
    !isVitest && tanstackStart({ spa: { enabled: true } }),
    viteReact(),
  ],
})

export default config
