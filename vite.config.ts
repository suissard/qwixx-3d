import { resolve } from 'node:path';
import fs from 'node:fs';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Keeps the legacy mono-file root `index.html` completely untouched as safety net / reference,
 * while using `app.html` as the Vite dev entry (at `/`) and emitting `dist/index.html` on build.
 * Also copies static PWA metadata/icons into `dist/` so relative links stay valid.
 */
function legacyIndexPreservationPlugin(): Plugin {
  return {
    name: 'qwixx-legacy-index-preservation',
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url) {
          const [pathname, search] = req.url.split('?');
          if (pathname === '/' || pathname === '/index.html') {
            req.url = `/app.html${search ? `?${search}` : ''}`;
          }
        }
        next();
      });
    },
    closeBundle() {
      const distDir = resolve(__dirname, 'dist');
      if (!fs.existsSync(distDir)) return;
      const appHtmlPath = resolve(distDir, 'app.html');
      const indexHtmlPath = resolve(distDir, 'index.html');
      if (fs.existsSync(appHtmlPath)) {
        let html = fs.readFileSync(appHtmlPath, 'utf8');
        // Keep relative root paths for manifest & icons so manifest icon URLs resolve under dist/icons/
        html = html
          .replace(/href="\.\/assets\/manifest-[^"]+\.webmanifest"/g, 'href="./manifest.webmanifest"')
          .replace(/href="\.\/assets\/favicon-32-[^"]+\.png"/g, 'href="./icons/favicon-32.png"')
          .replace(/href="\.\/assets\/favicon-48-[^"]+\.png"/g, 'href="./icons/favicon-48.png"')
          .replace(/href="\.\/assets\/apple-touch-icon-[^"]+\.png"/g, 'href="./icons/apple-touch-icon.png"');
        fs.writeFileSync(indexHtmlPath, html, 'utf8');
        fs.unlinkSync(appHtmlPath);
      }
      const manifestSrc = resolve(__dirname, 'manifest.webmanifest');
      if (fs.existsSync(manifestSrc)) {
        fs.copyFileSync(manifestSrc, resolve(distDir, 'manifest.webmanifest'));
      }
      const iconsSrc = resolve(__dirname, 'icons');
      const iconsDest = resolve(distDir, 'icons');
      if (fs.existsSync(iconsSrc)) {
        fs.cpSync(iconsSrc, iconsDest, { recursive: true });
      }
    },
  };
}

export default defineConfig({
  // IMPORTANT : conserver une base relative ('./') — ne PAS la passer à '/qwixx-3d/'.
  // Le même bundle dist/ doit fonctionner sans recompilation derrière Caddy (/qwixx/)
  // ET sur GitHub Pages (/qwixx-3d/). Une base absolue casserait l'une des deux cibles.
  base: './',
  plugins: [react(), tailwindcss(), legacyIndexPreservationPlugin()],
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'app.html'),
      },
    },
  },
  test: {
    environment: 'happy-dom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
