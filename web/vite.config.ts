import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // En GitHub Pages la web vive en /aerolineas-rocio/ (lo fija el workflow con BASE_PATH).
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  server: {
    port: 5173,
    // En desarrollo el frontend reenvía /api al backend: las claves nunca salen del servidor.
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
  build: { sourcemap: false, target: 'es2022' },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
