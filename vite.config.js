import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: process.env.NODE_ENV === 'production' ? '/liiga-dashboard/' : '/',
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
