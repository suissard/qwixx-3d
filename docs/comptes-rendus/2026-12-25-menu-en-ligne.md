# Compte-rendu — Réorganisation du menu d’accueil « En ligne » et suppression du défilement mobile

**Date :** 25 décembre 2026  
**Branche :** `feat/menu-en-ligne`  
**Base :** `main` (`ebdc07e`, 47 tests Vitest verts)

---

## 1. Ancienne et nouvelle disposition du menu d’accueil

### Ancienne disposition (`src/ui/SetupScreen.tsx`, `src/sim/reducer.ts`)

- Mode actif par défaut au chargement : **`LOCAL`** (« 1 Téléphone »).
- Sélecteur de modes en grille `grid-cols-2 sm:grid-cols-4` :

| Ordre | Clé interne | `id` DOM | Icône | Ancien libellé | Largeur mobile |
| --- | --- | --- | --- | --- | --- |
| 1 | `LOCAL` | `tab-mode-local` | 📱 | 1 Téléphone | 1/2 (156 px à 390 px) |
| 2 | `WIFI` | `tab-mode-wifi` | 🌐 | Multi Wi-Fi | 1/2 (156 px à 390 px) |
| 3 | `OFFLINE` | `tab-mode-offline` | ✈️ | Hors-Ligne | 1/2 (156 px à 390 px) |
| 4 | `MANUAL` | `tab-mode-manual` | 📝 | Saisie | 1/2 (156 px à 390 px) |

### Nouvelle disposition

- Mode actif par défaut au chargement : **`WIFI`** (« En ligne »), initialisé dans `createInitialSetupState()` ([`src/sim/reducer.ts`](../../src/sim/reducer.ts)). Le panneau `WifiSetupPanel` (`#setup-wifi-panel`) est monté immédiatement dès le chargement.
- Clés internes (`WIFI`, `OFFLINE`, `LOCAL`, `MANUAL`) et `id` DOM (`tab-mode-*`) **strictement conservés**.
- Accessibilité : chaque onglet reste un `<button type="button">` muni d’un `aria-pressed` cohérent avec l’onglet actif.

| Ordre | Clé interne | `id` DOM | Icône | Nouveau libellé | Disposition | Largeur mesurée (390 px / 360 px) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `WIFI` | `tab-mode-wifi` | 🌐 | **En ligne** | 1re ligne, pleine largeur (`w-full`) | 338 px / 308 px |
| 2 | `OFFLINE` | `tab-mode-offline` | ✈️ | **LAN** | 2e ligne, rangée `grid-cols-3` | 110 px / 100 px |
| 3 | `LOCAL` | `tab-mode-local` | 📱 | **Local** | 2e ligne, rangée `grid-cols-3` | 110 px / 100 px |
| 4 | `MANUAL` | `tab-mode-manual` | 📝 | **Saisie** | 2e ligne, rangée `grid-cols-3` | 110 px / 100 px |

---

## 2. Verrouillage du défilement mobile et page Historique dédiée

### Suppression du défilement de page sur mobile

- Coquille plein écran `.viewport-shell` dans [`src/styles/app.css`](../../src/styles/app.css) avec repli progressif `height: 100vh; height: 100dvh;` (et classe Tailwind `h-[100dvh] overflow-hidden` sur `#setup-screen` et `#game-screen`).
- Marges et hauteurs compactées sur petit écran (`p-3 sm:p-6`, `space-y-2 sm:space-y-3.5`, `py-2 sm:py-3.5`, `text-4xl sm:text-6xl` sur le titre) afin que le menu d’accueil complet tienne confortablement dans 360×640 **sans même nécessiter de défilement interne** sur la vue par défaut « En ligne ».
- Zones internes potentiellement hautes (panneau de mode `#setup-mode-panel`, listes de joueurs `#player-inputs-list` / `#manual-player-inputs-list`, corps d’écran de jeu `#game-screen-body`) bornées par `min-h-0 overflow-y-auto` : elles ne peuvent jamais faire grandir la page.

### Page Historique dédiée (`GameJournal.tsx`)

- En jeu, `<GameJournal>` a été retiré de `<main id="game-screen">` : le journal est **absent du DOM** par défaut.
- Un bouton explicite **`📜 Historique`** (`#btn-open-journal`) a été ajouté dans l’en-tête de jeu ([`src/ui/GameHeader.tsx`](../../src/ui/GameHeader.tsx)).
- Cliquer sur « 📜 Historique » bascule dans l’état existant (`state.journalExpanded` via `toggleJournal`) vers la page dédiée `<main id="game-journal-page">` ([`src/ui/GameJournal.tsx`](../../src/ui/GameJournal.tsx)), sans aucune dépendance de routage.
- Aucun ancêtre de `#game-journal-list` ne porte `overflow: hidden` ; `#game-journal-list` porte son propre défilement (`flex-1 min-h-0 overflow-y-auto`).
- Un bouton explicite **`← Retour`** (`#btn-close-journal`) ramène directement à l’écran de jeu (`#game-screen`), avec garde dans [`src/three/DiceArena3D.tsx`](../../src/three/DiceArena3D.tsx) (`useRef(rollRequestId)`) pour ne jamais relancer les dés 3D au retour.

---

## 3. Preuve des mesures réelles (Chromium sans tête)

Les mesures ci-dessous ont été exécutées sur l’application servie par Vite dans Chromium headless via le script reproductible [`scripts/verify-mobile-layout.mjs`](../../scripts/verify-mobile-layout.mjs) (protocole CDP, zéro dépendance ajoutée) :

```bash
CAPTURES_DIR=docs/comptes-rendus/captures timeout 90 node scripts/verify-mobile-layout.mjs
```

### Mesures avant modification (référence `ebdc07e`)

| Viewport | Écran | `window.innerHeight` | `documentElement.scrollHeight` | Débordement page |
| --- | --- | ---: | ---: | --- |
| 390×844 | Accueil (défaut `LOCAL`) | 844 px | 844 px | Non (0 px) |
| 360×640 | Accueil (défaut `LOCAL`) | 640 px | **703 px** | **Oui (+63 px)** |

### Mesures après modification (`feat/menu-en-ligne`)

| Viewport | Scénario mesuré | `innerHeight` | `scrollHeight` | `scrollHeight <= innerHeight + 1` | Détail / Contrôle |
| --- | --- | ---: | ---: | :---: | --- |
| 390×844 | Accueil — défaut **En ligne** | 844 px | **844 px** | ✅ | `#setup-wifi-panel` monté, `#setup-mode-panel` `285 / 285 px` (aucun défilement interne) |
| 390×844 | Accueil — **LAN** | 844 px | **844 px** | ✅ | Aucun défilement de page |
| 390×844 | Accueil — **Local (2 j / 5 j)** | 844 px | **844 px** | ✅ | Liste `#player-inputs-list` défilable en interne si 5 joueurs |
| 390×844 | Accueil — **Saisie (2 j)** | 844 px | **844 px** | ✅ | Aucun défilement de page |
| 390×844 | Jeu — avant ouverture Historique | 844 px | **844 px** | ✅ | `#game-journal-page` / `#game-journal-list` **absents du DOM** |
| 390×844 | **Page Historique ouverte** (40 entrées) | 844 px | **844 px** | ✅ | `#game-journal-list` : `scrollHeight = 1692 px > clientHeight = 749 px`, `overflow-y: auto`, 0 ancêtre `overflow-hidden` |
| 360×640 | Accueil — défaut **En ligne** | 640 px | **640 px** | ✅ | `#setup-wifi-panel` monté, `#setup-mode-panel` `285 / 285 px` (aucun défilement interne) |
| 360×640 | Accueil — **LAN** | 640 px | **640 px** | ✅ | Aucun défilement de page |
| 360×640 | Accueil — **Local (2 j / 5 j)** | 640 px | **640 px** | ✅ | Liste bornée, aucun défilement de page |
| 360×640 | Accueil — **Saisie (2 j)** | 640 px | **640 px** | ✅ | Aucun défilement de page |
| 360×640 | Jeu — avant ouverture Historique | 640 px | **640 px** | ✅ | Journal **absent du DOM** avant clic sur « 📜 Historique » |
| 360×640 | **Page Historique ouverte** (40 entrées) | 640 px | **640 px** | ✅ | `#game-journal-list` : `scrollHeight = 1692 px > clientHeight = 545 px`, `overflow-y: auto`, 0 ancêtre `overflow-hidden` |

### Vérifications complémentaires

- **Retour depuis l’Historique** : clic sur `#btn-close-journal` → `#game-screen` réaffiché et `#game-journal-list` absent du DOM (vérifié à 390×844 et 360×640).
- **Auto-test navigateur `?selftest=1`** : `✅ 24 / 24 tests réussis (90 ms)`.
- **Suite Vitest** : **52 tests verts** (16 fichiers ; 47 tests existants conservés + 5 nouveaux tests dans [`src/test/ui.menuAndLayout.test.tsx`](../../src/test/ui.menuAndLayout.test.tsx)).

---

## 4. Captures d’écran (largeur 390 px)

### Accueil avant (`ebdc07e`, 390×844)
![Accueil avant modification à 390 px](./captures/menu-en-ligne-avant-accueil-390.png)

### Accueil après (`feat/menu-en-ligne`, 390×844)
![Accueil après modification à 390 px](./captures/menu-en-ligne-apres-accueil-390.png)

### Page Historique ouverte (390×844, 40 événements réels)
![Page Historique ouverte à 390 px](./captures/menu-en-ligne-historique-390.png)

---

## 5. Points restant à vérifier sur appareil réel

1. **Barre d’adresse dynamique (Safari iOS / Chrome Android)** : vérifier visuellement le comportement de `100dvh` lors de la rétractation ou de la réapparition de la barre d’URL système, ainsi que les marges sûres `env(safe-area-inset-*)` sur téléphones à encoche / Dynamic Island et en mode PWA installé.
2. **Ouverture du clavier virtuel mobile** : vérifier que la saisie dans `#wifi-name-input`, `#wifi-code-input` ou les noms de joueurs `#player-inputs-list` reste visible et accessible lorsque le clavier virtuel réduit le viewport dynamique (notamment sur iOS où le viewport visuel se redimensionne différemment d’Android).
3. **Inertie tactile et geste de retour système** : tester le défilement au doigt dans `#game-journal-list` (avec 20+ événements) et dans `#player-inputs-list` (5 joueurs + IA), et vérifier qu’aucun rebond (« rubber-band ») iOS ne gêne l’utilisation du bouton « ← Retour ».
4. **Sous-vues réseau longues** (salon hôte QR + 5 joueurs ou assistant Double QR LAN sur petit écran 360×640) : valider le confort de défilement interne de `#setup-mode-panel` sur écran physique.
