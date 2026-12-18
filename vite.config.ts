import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteVersionPlugin } from './scripts/vite-version-plugin.js';

export default defineConfig({
  plugins: [react(), tailwindcss(), viteVersionPlugin()],
  build: {
    sourcemap: false, // This removes the source maps entirely
    minify: 'oxc', // Vite 8 uses Oxc for minification
  },
});
