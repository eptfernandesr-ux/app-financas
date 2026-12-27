import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { semInternet } from './scripts/sem-internet.ts'

export default defineConfig({
  // Endereços relativos, para funcionar em qualquer alojamento, mesmo dentro de uma pasta.
  base: './',
  plugins: [react(), semInternet()],
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  test: { include: ['testes/**/*.test.ts'] },
})
