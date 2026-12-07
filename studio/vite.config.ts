import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 30001,
    proxy: {
      '/api': 'http://127.0.0.1:30000',
      '/media': 'http://127.0.0.1:30000',
      '/exports': 'http://127.0.0.1:30000',
      '/thumbnails': 'http://127.0.0.1:30000'
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
