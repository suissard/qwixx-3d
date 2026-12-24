import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';

describe('Route ?selftest=1 conservée', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
    document.head.innerHTML = '';
  });

  it('exécute les 24 auto-tests portés et affiche le panneau de résultats', async () => {
    // Prépare les métadonnées PWA dans document.head pour le cas #23 sous happy-dom
    document.head.innerHTML = `
      <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
      <link rel="manifest" href="./manifest.webmanifest" />
    `;
    window.history.replaceState({}, '', '/?selftest=1');

    // Mock minimal de fetch pour manifest.webmanifest et icônes dans happy-dom
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('manifest.webmanifest')) {
        return new Response(
          JSON.stringify({
            name: 'Qwixx 3D',
            short_name: 'Qwixx 3D',
            start_url: './',
            scope: './',
            display: 'standalone',
            icons: [
              { src: './icons/icon-192.png', purpose: 'any' },
              { src: './icons/icon-512.png', purpose: 'maskable' },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/manifest+json' } },
        );
      }
      return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    }) as typeof fetch;

    try {
      const { container } = render(<App />);
      await waitFor(
        () => {
          const sum = container.querySelector('#selftest-summary')?.textContent || '';
          expect(sum).toContain('✅ 24 / 24 tests réussis');
        },
        { timeout: 5000 },
      );
      expect(container.querySelectorAll('#selftest-results > div')).toHaveLength(24);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
