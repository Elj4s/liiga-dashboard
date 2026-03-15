import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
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
