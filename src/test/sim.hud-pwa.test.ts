import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isSwSupportedContext, shouldSwBypassUrl } from '../pwa/guards';
import { formatPenaltyStatus } from '../sim';

describe('HUD pénalités et gardes PWA', () => {
  // Cas legacy #21
  it('HUD pénalités : formatPenaltyStatus couvre 0, 3, 4 et valeurs hors bornes sans jamais NaN', () => {
    const s0 = formatPenaltyStatus(0);
    expect(s0.count).toBe(0);
    expect(s0.state).toBe('neutral');
    expect(s0.text).toBe('❌ 0/4');

    const s3 = formatPenaltyStatus(3);
    expect(s3.count).toBe(3);
    expect(s3.state).toBe('warning');
    expect(s3.text).toBe('❌ 3/4');

    const s4 = formatPenaltyStatus(4);
    expect(s4.count).toBe(4);
    expect(s4.state).toBe('eliminated');
    expect(s4.badgeLabel).toBe('ÉLIMINÉ');

    for (const bad of [-3, 99, NaN, undefined, null, 'abc']) {
      const sb = formatPenaltyStatus(bad);
      expect(Number.isNaN(sb.count)).toBe(false);
      expect(sb.text).not.toContain('NaN');
      expect(sb.count).toBeGreaterThanOrEqual(0);
      expect(sb.count).toBeLessThanOrEqual(4);
    }

    expect(formatPenaltyStatus(-3).count).toBe(0);
    expect(formatPenaltyStatus(99).state).toBe('eliminated');
  });

  // Cas legacy #23
  it('PWA : manifest déclaré (chemins relatifs), métadonnées et icônes accessibles', () => {
    const rootDir = process.cwd();
    const appHtml = fs
      .readFileSync(path.join(rootDir, 'app.html'), 'utf8')
      .replace(/<link[^>]+fonts\.googleapis\.com[^>]*>/g, '');
    const parser = new DOMParser();
    const doc = parser.parseFromString(appHtml, 'text/html');

    const manifestLink = doc.querySelector('link[rel="manifest"]');
    expect(manifestLink).toBeTruthy();
    const rawManifestHref = manifestLink!.getAttribute('href') || '';
    expect(rawManifestHref.length).toBeGreaterThan(0);
    expect(rawManifestHref.startsWith('/')).toBe(false);

    const icon32 = doc.querySelector('link[rel="icon"][sizes="32x32"]');
    const icon48 = doc.querySelector('link[rel="icon"][sizes="48x48"]');
    const appleIcon = doc.querySelector('link[rel="apple-touch-icon"][sizes="180x180"]');
    expect(icon32).toBeTruthy();
    expect(icon48).toBeTruthy();
    expect(appleIcon).toBeTruthy();
    for (const el of [icon32!, icon48!, appleIcon!]) {
      const rawHref = el.getAttribute('href') || '';
      expect(rawHref.length).toBeGreaterThan(0);
      expect(rawHref.startsWith('/')).toBe(false);
    }

    const viewport = doc.querySelector('meta[name="viewport"]')?.getAttribute('content') || '';
    expect(viewport).toContain('viewport-fit=cover');
    expect(doc.querySelector('meta[name="theme-color"]')).toBeTruthy();
    expect(doc.querySelector('meta[name="apple-mobile-web-app-capable"][content="yes"]')).toBeTruthy();

    const manifestPath = path.resolve(rootDir, rawManifestHref);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      icons: Array<{ src: string; purpose: string }>;
    };

    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.start_url.startsWith('/')).toBe(false);
    expect(manifest.scope.startsWith('/')).toBe(false);
    expect(manifest.display).toBe('standalone');
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThanOrEqual(4);

    const purposes = new Set(manifest.icons.map((ic) => ic.purpose));
    expect(purposes.has('any')).toBe(true);
    expect(purposes.has('maskable')).toBe(true);

    for (const ic of manifest.icons) {
      expect(ic.src.startsWith('/')).toBe(false);
      const iconFile = path.resolve(path.dirname(manifestPath), ic.src);
      expect(fs.existsSync(iconFile)).toBe(true);
      const header = fs.readFileSync(iconFile).subarray(0, 8);
      // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
      expect(Array.from(header)).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    }
  });

  // Cas legacy #24
  it('PWA : contexte sécurisé SW (no-op file://) et non-interception Multi Wi-Fi', () => {
    expect(isSwSupportedContext({ protocol: 'file:', hostname: '' })).toBe(false);
    expect(isSwSupportedContext({ protocol: 'https:', hostname: 'suissard.github.io' })).toBe(true);
    expect(isSwSupportedContext({ protocol: 'http:', hostname: 'localhost' })).toBe(true);
    expect(isSwSupportedContext({ protocol: 'http:', hostname: 'example.com' })).toBe(false);
    expect(shouldSwBypassUrl('https://0.peerjs.com/peerjs/id?ts=123')).toBe(true);
    expect(shouldSwBypassUrl('https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js')).toBe(false);
  });
});
