import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteVersionPlugin } from './scripts/vite-version-plugin.js';

export default defineConfig({
  plugins: [react(), tailwindcss(), viteVersionPlugin()],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  envPrefix: 'VITE_',
  build: {
    sourcemap: false,
    minify: 'oxc',
    reportCompressedSize: false,
    // assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        chunkFileNames: 'assets/[hash].js',
        entryFileNames: 'assets/[hash].js',
        assetFileNames: 'assets/[hash].[ext]',
        minify: {
          compress: {
            dropConsole: true,
            dropDebugger: true,
          },
        },
      },
    },
  },
});
