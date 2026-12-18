
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api/v1/auth': {
        target: 'http://localhost:8001',
        changeOrigin: true,
      },
      '/api/v1/projects': {
        target: 'http://localhost:8002',
        changeOrigin: true,
      },
      '/api/v1/files': {
        target: 'http://localhost:8002',
        changeOrigin: true,
      },
      '/api/v1/guest': {
        target: 'http://localhost:8002',
        changeOrigin: true,
      },
      '/api/v1/recognition': {
        target: 'http://localhost:8003',
        changeOrigin: true,
      },
      '/api/v1/scores': {
        target: 'http://localhost:8004',
        changeOrigin: true,
      },
      '/api/v1/exports': {
        target: 'http://localhost:8004',
        changeOrigin: true,
      },
    },
  },
})
