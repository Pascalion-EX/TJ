import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
        allowedHosts: [
    ".trycloudflare.com",
  ],
      proxy: {
        '/socket.io': {
          target: env.API_PROXY_TARGET || 'http://127.0.0.1:5000',
          ws: true,
        },
        '/api': {
          target: env.API_PROXY_TARGET || 'http://127.0.0.1:5000',
          changeOrigin: true,
        },
      },
    },
  }
})
