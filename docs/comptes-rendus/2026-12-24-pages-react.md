# Compte-rendu — Déploiement GitHub Pages de l'application React + Vite

**Date** : 24 décembre 2026  
**Branche** : `feat/react-vite`  
**Objectif** : aligner `.github/workflows/pages.yml` sur la nouvelle application React + Vite + TypeScript et prouver localement le fonctionnement du bundle `dist/` sous le sous-chemin `/qwixx-3d/`.

---

## 1. Le défaut constaté

Après la migration vers React + Vite + TypeScript, le workflow `.github/workflows/pages.yml` était resté figé sur l'ancienne architecture mono-fichier :

```yaml
- name: Préparer l'artefact statique
  run: |
    mkdir -p _site
    cp index.html _site/
    [ -d assets ] && cp -r assets _site/ || true
    touch _site/.nojekyll
```

Conséquences :
- Aucun `npm ci` ni `npm run build` : GitHub Pages aurait continué à publier l'ancien `index.html` mono-fichier de référence au lieu de `dist/`.
- Aucun `npm test` : une régression pouvait être déployée sans blocage.
- Un répertoire `_site/` intermédiaire était bricolé à la main au lieu de téléverser directement `dist/`.

---

## 2. Corrections apportées

1. **`.github/workflows/pages.yml`** :
   - conservation de `permissions`, `concurrency`, `environment` et `actions/configure-pages@v5` (`enablement: true`) ;
   - ajout de `actions/setup-node@v4` avec `node-version: 22` et `cache: npm` ;
   - `npm ci` (respect strict de `package-lock.json`) ;
   - `npm test` **avant** le build (les 30 tests Vitest bloquent la publication en cas d'échec) ;
   - `npm run build` ;
   - ajout d'une étape de garde (`Vérifier l'artefact dist/`) avant l'upload : présence de `dist/index.html`, d'au moins un `.js` et un `.css` dans `dist/assets/`, et absence de référence absolue `"/assets/"` (ou `'/assets/'`) dans `dist/index.html` ;
   - `actions/upload-pages-artifact@v3` pointé directement sur `path: dist` (suppression de `_site/`).
2. **`vite.config.ts`** :
   - `base: './'` conservé tel quel et documenté par un commentaire explicite : le même artefact `dist/` doit fonctionner sans recompilation derrière Caddy (`/qwixx/`) **et** sur GitHub Pages (`/qwixx-3d/`).
3. **Vérification PWA & chemins relatifs** :
   - `dist/index.html` référence uniquement des chemins relatifs (`./manifest.webmanifest`, `./icons/favicon-32.png`, `./icons/favicon-48.png`, `./icons/apple-touch-icon.png`, `./assets/index-*.js`, `./assets/index-*.css`) et les polices externes Google Fonts (`https://fonts.googleapis.com/...`).
   - `dist/manifest.webmanifest` déclare `start_url: "./"`, `scope: "./"` et 4 icônes relatives (`./icons/icon-192.png`, `./icons/icon-512.png`, `./icons/maskable-192.png`, `./icons/maskable-512.png`), toutes présentes dans `dist/icons/`.
   - Aucun enregistrement de service worker (`sw.js` reste uniquement pour le legacy racine et n'est référencé nulle part dans `src/` ni `dist/`).
   - Le fichier `index.html` racine (legacy) est conservé intact.
4. **`README.md`** :
   - ajout de la section **Déploiement** détaillant la publication depuis `main`, l'URL attendue `https://suissard.github.io/qwixx-3d/` et la contrainte de base relative (`./`) pour les deux cibles.

---

## 3. Preuves locales (commandes et sorties réelles)

### 3.1 Chaîne complète `npm ci && npm run lint && npm test && npm run build`

Commande :
```bash
npm ci && npm run lint && npm test && npm run build
```

Sortie réelle (résumé exact) :
```text
added 280 packages, and audited 287 packages in 4s

> qwixx-3d@2.0.0 lint
> eslint .

> qwixx-3d@2.0.0 test
> vitest run

 Test Files  12 passed (12)
      Tests  30 passed (30)
   Start at  20:20:17
   Duration  3.88s (transform 611ms, setup 1.35s, collect 1.51s, tests 1.75s, environment 3.43s, prepare 971ms)

> qwixx-3d@2.0.0 build
> tsc -b && vite build

vite v6.4.6 building for production...
✓ 120 modules transformed.
dist/assets/manifest-P83VXngJ.webmanifest    0.98 kB
dist/app.html                                1.69 kB │ gzip:   0.81 kB
dist/assets/favicon-32-DMIgxFLw.png          1.90 kB
dist/assets/favicon-48-D98IVg4l.png          2.99 kB
dist/assets/apple-touch-icon-t50k7skP.png   18.21 kB
dist/assets/index-CKS9pMnZ.css              72.26 kB │ gzip:  12.07 kB
dist/assets/browserSelftest-BL40RPj0.js    184.33 kB │ gzip:  67.13 kB
dist/assets/index-j5kascbz.js              897.86 kB │ gzip: 247.72 kB
✓ built in 2.46s
```

### 3.2 Garde CI et requêtes HTTP réelles sous `/qwixx-3d/`

Serveur lancé sans dépendance supplémentaire via :
```bash
npx vite preview --base /qwixx-3d/ --host 127.0.0.1 --port 4173 --strictPort
```

Sortie réelle de la garde CI et des requêtes `curl` sur les URL exactes extraites de `dist/index.html` et `dist/manifest.webmanifest` :
```text
=== 1. Garde CI sur dist/ ===
OK: dist/index.html, JS, CSS présents et aucune référence absolue /assets/

=== 2. Vérification HTTP sous /qwixx-3d/ via vite preview ===
HTTP 200 | 1648 octets | text/html | http://127.0.0.1:4173/qwixx-3d/
HTTP 200 | 897860 octets | text/javascript | http://127.0.0.1:4173/qwixx-3d/assets/index-j5kascbz.js
HTTP 200 | 72256 octets | text/css | http://127.0.0.1:4173/qwixx-3d/assets/index-CKS9pMnZ.css
HTTP 200 | 983 octets | application/manifest+json | http://127.0.0.1:4173/qwixx-3d/manifest.webmanifest
HTTP 200 | 20029 octets | image/png | http://127.0.0.1:4173/qwixx-3d/icons/icon-192.png
HTTP 200 | 1904 octets | image/png | http://127.0.0.1:4173/qwixx-3d/icons/favicon-32.png
HTTP 200 | 18207 octets | image/png | http://127.0.0.1:4173/qwixx-3d/icons/apple-touch-icon.png

=== 3. Vérification de toutes les icônes du manifest ===
start_url: ./ | scope: ./
icon: ./icons/icon-192.png | relative: true | exists in dist: true
icon: ./icons/icon-512.png | relative: true | exists in dist: true
icon: ./icons/maskable-192.png | relative: true | exists in dist: true
icon: ./icons/maskable-512.png | relative: true | exists in dist: true
```

---

## 4. Limites assumées

- **Pas de navigateur headless** : aucun binaire Chromium/Firefox ni Puppeteer n'est présent dans cet environnement (aucune dépendance npm n'a été ajoutée). Le contrôle HTTP réel sur l'ensemble des ressources référencées par `dist/index.html` et `dist/manifest.webmanifest` sous `/qwixx-3d/`, combiné aux 30 tests Vitest (dont les tests UI/E2E et `?selftest=1`), suffit pour valider la résolution des chemins relatifs et l'intégrité du bundle ; l'exécution réelle dans un navigateur sous `github.io` reste à constater après déploiement.
- **Non déployé, non vérifié sur `github.io`** : aucun `git push` n'a été exécuté. Le workflow `.github/workflows/pages.yml` s'exécutera automatiquement lors du prochain push (ou merge) sur `main`.
