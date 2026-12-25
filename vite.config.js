import { defineConfig } from 'vite';

// relative base so the build works on GitHub Pages project URLs and any sub-folder
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
