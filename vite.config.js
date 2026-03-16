import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: '/liiga-dashboard/',
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'https://liiga.fi',
        changeOrigin: true,
        rewrite: (path) => path
      }
    }
  }
})
