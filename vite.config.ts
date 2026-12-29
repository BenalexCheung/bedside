import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages 部署在子路径下（/<repo>/），用相对 base + HashRouter 最省心
export default defineConfig({
  base: './',
  plugins: [react()],
});
