import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vitest/config';

// Un seul fichier HTML : une seule webresource à déployer, une seule ressource embarquée dans la DLL.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: { target: 'es2020', outDir: 'dist', emptyOutDir: true },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    // Vitest rend vide tout fichier CSS, même lu par `?raw` : un test compare les couleurs de celui-ci à celles du graphe.
    css: { include: [/styles\.css/] },
    // Avec le cache, un fichier hors de web/ lu par `?raw` est refusé (« Denied ID ») dès qu'il change. À retirer une fois
    // corrigé dans Vitest : https://github.com/vitest-dev/vitest/issues/12329
    fsModuleCache: false,
  },
});
