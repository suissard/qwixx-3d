# Compte-rendu — Portage React 19 + TypeScript + Vite

**Date :** 24 décembre 2026  
**Branche :** `feat/react-vite` (depuis `main` = `59d9016`)  
**Objectif :** Découper l'application mono-fichier `index.html` (8 683 lignes) et la reconstruire avec React 19 + TypeScript strict + Vite + Tailwind CSS v4 + Vitest sans modifier aucune règle du jeu, tout en conservant `index.html` et `sw.js` intacts comme référence et filet de sécurité.

---

## 1. Découpage réel

```text
app.html                            Entrée HTML Vite (remplacée en dist/index.html au build, préserve index.html legacy)
vite.config.ts                      Vite + React + Tailwind v4 + Vitest (happy-dom) + base: './' + préservation index.html
eslint.config.js                    ESLint 9 flat config (TypeScript + react-hooks + react-refresh)
tsconfig*.json                      TypeScript strict (noUnusedLocals, noUnusedParameters, noFallthroughCasesInSwitch)
src/
  main.tsx                          Point d'entrée React 19
  App.tsx                           Machine à états des écrans (accueil → partie → fin) + route ?selftest=1
  styles/app.css                    Tailwind v4 (@import "tailwindcss") + design system / animations conservées
  sim/                              Moteur 100 % pur (zéro référence à window, document, performance, three.js)
    types.ts                        Types métier et d'état
    constants.ts                    ROW_DEFS, SCORE_TABLE, AVATAR_PRESETS, AI_LEVELS, MANUAL_DIE_DEFS, etc.
    rng.ts                          createSeededRng (mulberry32 1:1), normalizeDifficulty, rollAllDiceWithRng
    profile.ts                      Validation nom/émoji (graphemes ZWJ), ProfileStore (storage injecté), homonymes
    manualDice.ts                   Validation stricte entiers 1–6 des vrais dés et somme des blancs
    rules.ts                        Coups légaux, scores [0..78], arbitrage resolveLockClaims, feedback perdant,
                                    formatPenaltyStatus, buildGameStatePayload
    ai.ts                           getLegalMovesForState, scoreAiMove, chooseMove (3 niveaux déterministes)
    reducer.ts                      Reducer immuable pur gameReducer(state, action) + effets déclaratifs
    index.ts                        Barrel export
  net/
    qrSignal.ts                     Compactage SDP Q2/LZString, buildQrMatrix (garde v23), machine à états PAIRING_STATES
  pwa/
    guards.ts                       isSwSupportedContext (no-op file://) et shouldSwBypassUrl (non-interception PeerJS)
  three/
    diceArenaController.ts          Scène Three.js + physique Cannon-es (ne lit jamais d'état global)
    DiceArena3D.tsx                 Composant React recevant phase/lockedRows/dice/rollRequestId par props
    soundEngine.ts                  Synthétiseur Web Audio API
    fxEngine.ts                     Particules, confettis et popups flottants
  app/
    GameContext.tsx                 Source unique d'état (useReducer), persistance profil, scheduler IA et effets UI
  ui/
    SetupScreen.tsx                 Écran d'accueil 4 onglets (1 Téléphone, Multi Wi-Fi, Hors-Ligne, Saisie)
    GameHeader.tsx                  Barre supérieure (logo, compteur clôtures, vitesse IA, profil, son, règles, quitter)
    PlayerStatusStrip.tsx           Bandeau joueurs permanent (2 à 5 joueurs, états 0/3/4 pénalités, ÉLIMINÉ, 🔒)
    ManualDiceSection.tsx           Saisie manuelle 1–6 des vrais dés et correction du tour
    ManualAllSheets.tsx             Feuilles persistantes de la table en direct (Mode Saisie)
    Scorecard.tsx                   Fiche de score Qwixx, cases valides pulsantes, croix animées, barème et pénalités
    GameJournal.tsx                 Journal de la partie pliable/dépliable
    ActionDock.tsx                  Barre d'actions fixe en bas d'écran
    VictoryModal.tsx                Podium final et tableau détaillé des scores
    RulesModal.tsx                  Règles officielles en 30 secondes
    ProfileModal.tsx                Édition nom (max 14) et émoji (grille rapide + composés)
    ConfirmQuitModal.tsx            Confirmation de sortie de partie
    SelfTestOverlay.tsx             Panneau ?selftest=1 (chargement dynamique lazy-loaded)
    FxCanvas.tsx, ToastBanner.tsx   Surcouches FX et notifications toast
  test/
    setup.ts                        Nettoyage React Testing Library
    browserSelftest.ts              Exécuteur navigateur des 24 cas pour ?selftest=1
    smoke.test.tsx                  Montage accueil + 4 onglets + bandeaux phase C
    sim.rules.test.ts               Cas #1, #2, #3
    sim.ai.test.ts                  Cas #4, #5, #6
    net.signal.test.ts              Cas #7, #8
    sim.profile.test.ts             Cas #9, #10, #11
    sim.manual.test.ts              Cas #12, #13, #14, #15, #16
    sim.arbitration.test.ts         Cas #17, #18, #19, #20
    sim.hud-pwa.test.ts             Cas #21, #23, #24
    ui.playerStatusStrip.test.tsx   Cas #22 (rendu React 2 à 5 joueurs)
    ui.scorecard.test.tsx           Tests composant Scorecard (scores, désactivation cases illégales, verrouillage)
    sim.e2e.test.tsx                Non-régression E2E (partie scriptée 3 tours + clôture + flux UI Saisie)
    selftest.route.test.tsx         Vérification de la route ?selftest=1
```

---

## 2. Ce qui a été porté vs ce qui reste dans le legacy

### Porté dans `src/` (Phase B)
- **Moteur de jeu complet et pur** (`src/sim/`) : toutes les règles officielles Qwixx, le barème `[0..78]`, les coups légaux Phase 1 / Phase 2, les pénalités (`-5 pts`, fin à 4), l'arbitrage déterministe des clôtures simultanées (`resolveLockClaims`, `lockedBy`, feedback perdant + coup alternatif), le mode Saisie manuelle (validation 1–6, ordre de tour, correction du tour avec snapshot, verrouillage prioritaire, mise en avant « Passer » sans coup légal), le profil joueur (validation + persistance) et l'IA déterministe (graine mulberry32, 3 niveaux `easy`/`medium`/`hard`).
- **Arène 3D & Audio/FX** (`src/three/`) : scène Three.js 0.160 + physique Cannon-es 0.20 empaquetées depuis npm (plus d'importmap CDN), synthétiseur Web Audio, confettis/popups.
- **Interface React complète** (`src/ui/`, `src/app/`) : accueil 4 onglets, parties locales 1 Téléphone (humains + IA avec vitesse 1x/2.5x) et Saisie (vrais dés physiques), feuilles de score, bandeau joueurs permanent, journal, modales profil/règles/quitter/podium, route `?selftest=1`.
- **Utilitaires signalisation & PWA** (`src/net/qrSignal.ts`, `src/pwa/guards.ts`) : compactage SDP Q2/LZString, matrice QR (`qrcode` npm avec garde v23) + `jsqr`, machine à états Wi-Fi `createPairingMachine`, gardes SW.
- **CSS compilé au build** : Tailwind CSS v4 via `@tailwindcss/vite` (plus aucun `<script src="https://cdn.tailwindcss.com">`).

### Conservé intact dans le legacy (Phase C)
- `index.html` (8 683 lignes) : **non modifié, non supprimé** (`git diff main -- index.html` = 0 ligne). Il reste le filet de sécurité et la référence complète pour le multijoueur réseau (`PeerJS`, `RTCPeerConnection` Double QR, `QRScanner` caméra) et le legacy `?selftest=1`.
- `sw.js` : **non modifié** (`git diff main -- sw.js` = 0 ligne). `dist/` copie `manifest.webmanifest` et `icons/`, mais n'enregistre pas encore de service worker (installation PWA de `dist/` prévue en phase C).
- Les onglets **🌐 Multi Wi-Fi** et **✈️ Hors-Ligne** de l'accueil React affichent un message explicite **« Multijoueur en cours de portage »** avec un bouton de retour vers le mode **1 Téléphone**.

---

## 3. Tableau de correspondance des 24 cas d'auto-tests

Les 24 cas (188 assertions) du harnais d'origine `runSelfTests()` ont tous été portés en Vitest sans affaiblissement, et restent également exécutables en un clic via `?selftest=1`. Six tests supplémentaires (smoke accueil, `Scorecard` × 2, E2E scripté, E2E UI Saisie, route `?selftest=1`) portent la suite Vitest à **30 tests répartis sur 12 fichiers**.

| # | Cas d'origine (`index.html?selftest=1`) | Équivalent Vitest |
| :-: | :--- | :--- |
| 1 | Règle : une ligne fermée n’accepte plus de croix | `src/test/sim.rules.test.ts` |
| 2 | Règle : ordre strict gauche -> droite et minimum 5 croix pour clôturer | `src/test/sim.rules.test.ts` |
| 3 | Score : calcul exact d’une feuille connue et bornes [0..78] | `src/test/sim.rules.test.ts` |
| 4 | IA : déterminisme strict avec graine sur les 3 niveaux | `src/test/sim.ai.test.ts` |
| 5 | IA : les 3 niveaux choisissent uniquement des coups légaux sur un panel de situations | `src/test/sim.ai.test.ts` |
| 6 | IA : partie complète simulée à 3 bots sans aucune illégalité | `src/test/sim.ai.test.ts` |
| 7 | QR Hors-Ligne : compactage SDP + décodage jsQR (normal, inversé, Wi-Fi, garde v23) | `src/test/net.signal.test.ts` |
| 8 | Connexion : machine à états (transitions légales/illégales, timeout -> erreur, réessayer -> scan) | `src/test/net.signal.test.ts` |
| 9 | Profil : persistance localStorage (écriture, relecture, clé absente, exception) | `src/test/sim.profile.test.ts` |
| 10 | Profil : validation du nom (vide refusé, max 14) et de l’émoji (texte refusé, composé accepté) | `src/test/sim.profile.test.ts` |
| 11 | Profil : propagation multi sérialisable, id stable, feuille/score préservés et noms dupliqués lisibles | `src/test/sim.profile.test.ts` |
| 12 | Saisie : validation des dés (bornes 1–6, non entiers/incomplets refusés) et somme des blancs | `src/test/sim.manual.test.ts` |
| 13 | Saisie : ordre des tours (actif -> autres dans l’ordre -> joueur suivant) et correction des dés | `src/test/sim.manual.test.ts` |
| 14 | Saisie : verrouillage prioritaire (actif puis ordre du tour), refus explicite et coups restants | `src/test/sim.manual.test.ts` |
| 15 | Saisie : le joueur qui a verrouillé peut cocher la dernière case, les autres non | `src/test/sim.manual.test.ts` |
| 16 | Saisie : détection « aucun coup possible » sur un panel de feuilles (dont feuille fermée) | `src/test/sim.manual.test.ts` |
| 17 | Arbitrage clôture : 2 joueurs sur la même rangée -> le lanceur gagne, le perdant garde sa croix du 10 | `src/test/sim.arbitration.test.ts` |
| 18 | Arbitrage clôture : 3 joueurs, ordre d’arrivée ≠ ordre de tour -> suit l’ordre de tour | `src/test/sim.arbitration.test.ts` |
| 19 | Arbitrage clôture : perdant avec autre coup légal vs perdant sans autre coup | `src/test/sim.arbitration.test.ts` |
| 20 | Arbitrage clôture : lockedBy survit à la sérialisation/désérialisation et compatibilité état ancien | `src/test/sim.arbitration.test.ts` |
| 21 | HUD pénalités : formatPenaltyStatus couvre 0, 3, 4 et valeurs hors bornes sans jamais NaN | `src/test/sim.hud-pwa.test.ts` |
| 22 | HUD bandeau joueurs : rend 2 à 5 joueurs sans identifiant DOM dupliqué | `src/test/ui.playerStatusStrip.test.tsx` |
| 23 | PWA : manifest déclaré (chemins relatifs), métadonnées et icônes accessibles | `src/test/sim.hud-pwa.test.ts` |
| 24 | PWA : contexte sécurisé SW (no-op file://) et non-interception Multi Wi-Fi | `src/test/sim.hud-pwa.test.ts` |
| + | Montage accueil + 4 onglets + messages phase C | `src/test/smoke.test.tsx` |
| + | Feuille de score : scores par rangée, désactivation des cases illégales, blocage < 5 croix | `src/test/ui.scorecard.test.tsx` (2 cas) |
| + | Partie scriptée de bout en bout (seedé → 3 tours → clôture arbitrée → fin de partie) + flux UI Saisie | `src/test/sim.e2e.test.tsx` (2 cas) |
| + | Route `?selftest=1` (exécution live des 24 cas portés dans l'overlay) | `src/test/selftest.route.test.tsx` |

---

## 4. Écarts assumés et défauts legacy relevés (non modifiés)

### Écarts assumés
- **Entrée Vite `app.html`** : pour ne pas écraser ni supprimer `index.html` d'origine à la racine, Vite utilise `app.html` en entrée (servi à `/` en dev via middleware) et renomme la sortie en `dist/index.html` au build.
- **Bibliothèque QR npm (`qrcode`)** : la pile imposée utilise `qrcode` (npm) plutôt que `qrcode-generator` (CDN). La garde anti-version 23 (`size === 109` → `version: 24`) pour `jsQR 1.4.0` est préservée à l'identique dans `buildQrMatrix()`.
- **Suppression des cas dans `index.html`** : conformément à la consigne permettant de laisser le nettoyage final pour la phase C et d'assurer qu'`index.html` demeure un filet de sécurité complet, `index.html` n'a pas été amputé.
- **PWA non active dans `dist/`** : `sw.js` n'est pas enregistré par `src/main.tsx` dans cette phase ; `dist/` inclut toutefois `manifest.webmanifest` et `icons/` pour que la route `?selftest=1` vérifie les ressources sans erreur.

### Défauts repérés dans le legacy (notés sans être corrigés dans cette phase)
1. **Bloc mort dans `renderDiceSummaryAndPhase()`** (`index.html`, lignes 6281–6290) : une branche `if (GameState.phase === 'MANUAL_INPUT')` référence une variable locale `dock` inexistante dans cette fonction ; elle n'est jamais atteinte uniquement grâce au retour anticipé `if (GameState.mode === 'MANUAL') return;` en début de fonction.
2. **Double classe `via-*` sur le logo principal** (`index.html`, ligne 367) : `from-red-400 via-amber-300 via-emerald-400 to-blue-400` fait que le second `via-emerald-400` écrase `via-amber-300` ; conservé à l'identique pour préserver la fidélité visuelle.
3. **Chevauchement temporaire du toast de début de partie** : au démarrage d'une partie, la bannière `#toast-banner` (`safe-top-float`) masque brièvement une partie des icônes de la barre supérieure pendant ~2,6 s ; comportement conservé à l'identique.

---

## 5. Captures avant / après (430 × 900 @2x = 860 × 1800 px)

| Écran | Avant (legacy `index.html`) | Après (React + Vite `dist/index.html`) |
| :--- | :---: | :---: |
| **Accueil** | ![Avant accueil](./captures/avant-accueil.png) | ![Après accueil](./captures/apres-accueil.png) |
| **Partie en cours** | ![Avant partie](./captures/avant-partie.png) | ![Après partie](./captures/apres-partie.png) |

Vérification des dimensions exactes :
```text
docs/comptes-rendus/captures/avant-accueil.png: PNG image data, 860 x 1800, 8-bit/color RGB, non-interlaced
docs/comptes-rendus/captures/apres-accueil.png: PNG image data, 860 x 1800, 8-bit/color RGB, non-interlaced
docs/comptes-rendus/captures/avant-partie.png:  PNG image data, 860 x 1800, 8-bit/color RGB, non-interlaced
docs/comptes-rendus/captures/apres-partie.png:  PNG image data, 860 x 1800, 8-bit/color RGB, non-interlaced
```

Exécution live de `?selftest=1` dans Chromium headless :
- Legacy `index.html?selftest=1` : `✅ 24 / 24 tests réussis (1896 ms)`
- Build React/Vite `dist/index.html?selftest=1` : `✅ 24 / 24 tests réussis (216 ms)`

---

## 6. Sorties réelles de vérification

### `npm test`
```text
 RUN  v3.2.7 /home/admini/jeremy-hermes/qwixx-3d

 ✓ src/test/net.signal.test.ts (2 tests) 235ms
 ✓ src/test/selftest.route.test.tsx (1 test) 443ms
 ✓ src/test/sim.e2e.test.tsx (2 tests) 606ms
 ✓ src/test/ui.scorecard.test.tsx (2 tests) 169ms
 ✓ src/test/ui.playerStatusStrip.test.tsx (1 test) 60ms
 ✓ src/test/smoke.test.tsx (1 test) 132ms
 ✓ src/test/sim.profile.test.ts (3 tests) 22ms
 ✓ src/test/sim.hud-pwa.test.ts (3 tests) 24ms
 ✓ src/test/sim.manual.test.ts (5 tests) 15ms
 ✓ src/test/sim.arbitration.test.ts (4 tests) 14ms
 ✓ src/test/sim.ai.test.ts (3 tests) 9ms
 ✓ src/test/sim.rules.test.ts (3 tests) 5ms

 Test Files  12 passed (12)
      Tests  30 passed (30)
   Duration  3.88s
```

### `npm run build` et taille de `dist/`
```text
> qwixx-3d@2.0.0 build
> tsc -b && vite build

vite v6.4.6 building for production...
✓ 120 modules transformed.
dist/assets/manifest-P83VXngJ.webmanifest    0.98 kB
dist/app.html                                1.69 kB │ gzip:   0.81 kB
dist/assets/favicon-32-DMIgxFLw.png          1.90 kB
dist/assets/favicon-48-D98IVg4l.png          2.99 kB
dist/assets/apple-touch-icon-t50k7skP.png   18.21 kB
dist/assets/index-DK89ziUV.css              72.28 kB │ gzip:  12.08 kB
dist/assets/browserSelftest-4Ntu0u9K.js    184.33 kB │ gzip:  67.13 kB
dist/assets/index-CGAHqz02.js              897.86 kB │ gzip: 247.72 kB
✓ built in 2.47s
```
`du -sh dist` : **`1,4M`** (avec `dist/index.html` renommé depuis `app.html`, `dist/manifest.webmanifest` et `dist/icons/`).

### Preuve d'exécution `npm run preview` + relevé HTTP
```http
HTTP/1.1 200 OK
Vary: Origin
Content-Type: text/html
Cache-Control: no-cache
Content-Length: 1648

<!DOCTYPE html>
<html lang="fr">
<head>
  ...
  <link rel="manifest" href="./manifest.webmanifest" />
  <script type="module" crossorigin src="./assets/index-CGAHqz02.js"></script>
  <link rel="stylesheet" crossorigin href="./assets/index-DK89ziUV.css">
</head>
```
