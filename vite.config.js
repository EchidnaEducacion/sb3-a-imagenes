import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    // En desarrollo, para probar con los .sb3 de Rgraficos.
    fs: { allow: ['.', '../Rgraficos/software'] },
  },
});
