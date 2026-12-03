import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    // Em desenvolvimento, /api vai para o backend: mesma origem, cookies funcionam sem ajustes.
    proxy: { '/api': 'http://localhost:3000' },
  },
  build: {
    sourcemap: false,
  },
});
