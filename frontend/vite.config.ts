import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    // Ca react() va tailwindcss() deu bat buoc - plugin Tailwind bien dich
    // @import 'tailwindcss' trong src/styles/tailwind.css. Khong duoc bo di.
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      // Alias "@/..." tro vao "src/..." - dung nhu trong UI goc
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        timeout: 0,
        proxyTimeout: 0,
      },
      '/uploads': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        timeout: 0,
        proxyTimeout: 0,
      },
    },
  },
})
