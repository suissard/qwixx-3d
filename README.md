# Qwixx 3D — Édition Familiale 4 Modes

Jeu de société **Qwixx** en version 3D (React 19 + TypeScript strict + Vite + Tailwind CSS v4 + Three.js + Cannon-es), jouable de 2 à 5 joueurs (humains et/ou adversaires IA).

> **Migration en cours (Phase B / Phase C)** : le moteur de jeu pur (`src/sim/`), l'arène 3D (`src/three/`), l'interface React (`src/ui/`), les modes **1 Téléphone** (avec IA) et **Saisie** (vrais dés physiques) ainsi que les tests Vitest et la route `?selftest=1` sont portés sous Vite. Le multijoueur temps réel (PeerJS Wi-Fi / Double QR Hors-Ligne) et l'installation PWA de `dist/` sont réservés à la **phase C** ; le fichier mono-fichier d'origine [`index.html`](./index.html) et [`sw.js`](./sw.js) restent intacts en référence.

## Les quatre modes

- **📱 1 Téléphone** — la tablette ou le téléphone circule entre les joueurs (2 à 5 joueurs, humains + 0 à 4 adversaires IA)
- **📝 Saisie** — pour les joueurs autour d'une table qui lancent de **vrais dés physiques** : vous saisissez les valeurs des dés (1 à 6) et l'application tient les feuilles persistantes, les scores en direct, l'ordre des tours et la priorité de verrouillage des rangées (2 à 5 humains, sans IA)
- **🌐 Multi Wi-Fi** *(phase C, en cours de portage — disponible dans le legacy `index.html`)* — appairage QR code / code à 4 chiffres via PeerJS
- **✈️ Hors-Ligne** *(phase C, en cours de portage — disponible dans le legacy `index.html`)* — partie sans réseau par Double QR Code WebRTC P2P

## Développement & Build (Vite + React + TypeScript)

Prérequis : Node.js ≥ 20 et npm.

```bash
# Installer les dépendances exactes depuis le lockfile
npm ci

# Lancer le serveur de développement (http://localhost:5173/)
npm run dev

# Exécuter la suite de tests Vitest (moteur pur, signalisation QR, UI, E2E, ?selftest=1)
npm test

# Vérifier le lint ESLint
npm run lint

# Compiler TypeScript strict + produire le bundle statique dans dist/ (base: './')
npm run build

# Prévisualiser le build de production (http://localhost:4173/)
npm run preview
```

Le bundle généré dans `dist/` utilise `base: './'` afin de pouvoir être servi indifféremment à la racine (`/`) ou sous un sous-chemin (`/qwixx/`, `/qwixx-3d/`).

## Déploiement

Le workflow GitHub Actions [`.github/workflows/pages.yml`](.github/workflows/pages.yml) construit et publie automatiquement le dossier `dist/` sur GitHub Pages à chaque push sur la branche `main` (ou sur déclenchement manuel via `workflow_dispatch`) :

- **URL attendue** : `https://suissard.github.io/qwixx-3d/`
- **Pipeline** : `npm ci` → `npm test` (bloquant, 30 tests Vitest) → `npm run build` → vérification de `dist/` (`index.html`, assets `.js`/`.css`, absence de chemins absolus `"/assets/"`) → publication directe de `dist/` via `actions/upload-pages-artifact@v3` et `actions/deploy-pages@v4`.
- **Base relative obligatoire (`base: './'`)** : le même artefact `dist/` doit pouvoir être servi à la fois sur GitHub Pages sous `/qwixx-3d/` et derrière Caddy sous `/qwixx/`. Ne pas fixer `base` à `/qwixx-3d/` dans `vite.config.ts`.

## Architecture (`src/`)

```text
src/
  sim/     moteur pur (sans DOM, sans window, sans three.js) : règles, coups légaux,
           score, dés manuels, pénalités, arbitrage des clôtures, IA déterministe, RNG seedé, reducer
  net/     signalisation SDP/QR (lz-string, qrcode, jsqr) et machine à états d'appairage Wi-Fi
  three/   arène 3D Three.js + physique Cannon-es (reçoit l'état par props), audio Web Audio, particules FX
  ui/      composants React de l'interface (Accueil, bandeau joueurs, feuille de score, journal, modales)
  app/     contexte React, useReducer unique, orchestration IA et effets visuels/sonores
  pwa/     gardes de sécurité service worker (no-op file://, non-interception PeerJS)
  test/    suite Vitest (24 cas portés + tests composants + E2E) et exécuteur navigateur ?selftest=1
```

## Adversaires IA

Dans le mode **1 Téléphone**, vous pouvez ajouter **1 à 4 adversaires IA** (pour 2 à 5 joueurs au total) selon trois niveaux :
- **Débutant** — joue vite les coups évidents
- **Confirmé** — arbitre entre rendement immédiat et cases sautées
- **Expert** — pondère les probabilités de dés, anticipe les clôtures de rangée et gère les coups manqués

Un bouton de vitesse (`🤖 1x` / `⚡ 2.5x`) permet d'accélérer le rythme des coups IA en cours de partie.

## Auto-test intégré (`?selftest=1`)

Ouvrir `/?selftest=1` (en dev, sur `npm run preview`, ou dans le legacy `index.html?selftest=1`) exécute les **24 auto-tests** couvrant les règles officielles, le barème, le déterminisme IA, le compactage SDP/QR + `jsQR`, la machine à états de connexion Wi-Fi, le profil joueur, le mode Saisie, l'arbitrage des clôtures, le bandeau joueurs et les gardes PWA, et affiche le rapport à l'écran. En usage normal (sans `?selftest=1`), le module de test est chargé à la demande et n'est pas exécuté.

## Profil joueur & Stockage local

- Le panneau **👤 Mon profil** est accessible dès l'écran d'accueil et en cours de partie depuis la barre supérieure (à côté des boutons `🔊` / `📖` / `🔄`).
- Vous pouvez modifier votre nom (max 14 caractères, noms vides refusés) et choisir n'importe quel émoji (grille rapide ou saisie libre, y compris émojis composés).
- **Clé de stockage navigateur** : `localStorage['qwixx3d.profile.v1']` — enregistre `{ v: 1, name, emoji, avatarIdx }` sur l'appareil (repli silencieux en mémoire si le stockage est bloqué).

## Documentation technique

- [Compte-rendu déploiement GitHub Pages React + Vite (24/12/2026)](docs/comptes-rendus/2026-12-24-pages-react.md)
- [Compte-rendu migration React + Vite (24/12/2026)](docs/comptes-rendus/2026-12-24-react-vite.md)
- [Compte-rendu pénalités et arbitrage des clôtures](docs/comptes-rendus/2026-12-24-penalites-et-clotures.md)
- [Architecture IA et QR hors-ligne](docs/IA-et-QR.md)
- [Appairage QR Wi-Fi et profil joueur](docs/connexion-et-profil.md)
- [Mode Saisie (vrais dés physiques)](docs/mode-saisie-scores.md)
- [Architecture PWA (legacy)](docs/pwa.md)
