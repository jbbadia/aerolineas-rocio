import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Política de seguridad (CSP) solo en la web compilada (en desarrollo Vite usa
 * scripts en línea). La web solo carga recursos propios y solo habla con su origen.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function csp(): Plugin {
  return {
    name: 'rocio-csp',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  };
}

export default defineConfig({
  // En GitHub Pages la web vive en /aerolineas-rocio/ (lo fija el workflow con BASE_PATH).
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), csp()],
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
