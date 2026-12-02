import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const blockInternalGenAiProxy: Plugin = {
  name: 'allowlist-public-genai-dev-proxy',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const method = request.method?.toUpperCase()
      let path = request.url?.split('?')[0] ?? ''
      try {
        for (let index = 0; index < 3; index += 1) {
          const decoded = decodeURIComponent(path)
          if (decoded === path) break
          path = decoded
        }
      } catch {
        response.statusCode = 404
        response.end()
        return
      }
      path = path.replaceAll('\\', '/')
      if (!path.startsWith('/genai/')) {
        if (path === '/genai') {
          response.statusCode = 404
          response.end()
          return
        }
        next()
        return
      }
      const publicCapabilities = method === 'GET' && path === '/genai/api/v1/capabilities'
      const publicStream = method === 'POST' && path === '/genai/api/v1/questions/stream'
      if (!publicCapabilities && !publicStream) {
        response.statusCode = 404
        response.end()
        return
      }
      next()
    })
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), blockInternalGenAiProxy],
  server: {
    proxy: {
      '/genai': {
        target: 'http://localhost:8001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/genai/, ''),
      },
    },
  },
})
