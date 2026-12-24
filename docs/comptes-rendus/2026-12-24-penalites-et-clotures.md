# Compte-rendu — Pénalités permanentes et arbitrage déterministe des clôtures

**Date :** 24 décembre 2026  
**Branche :** `feat/penalites-et-arbitrage` (depuis `main` = `c66ae9f`)  
**Fichiers modifiés :** `index.html`, `sw.js`, `docs/comptes-rendus/2026-12-24-penalites-et-clotures.md`

---

## 1. Défauts d'origine

### 1.1 Pénalités peu visibles hors mode saisie manuelle
- Dans `index.html`, seul le joueur affiché sur la fiche active voyait ses coups manqués via `#penalty-boxes` (ligne 974, mis à jour vers 5138 et 6254).
- Les pénalités des autres joueurs n'apparaissaient que dans la vue multi-feuilles du mode saisie manuelle (`#manual-all-sheets`, ligne 6358).
- En partie locale (SOLO / bots) ou multijoueur (`MULTI_HOST` / `MULTI_GUEST`), il était donc impossible de suivre en permanence le compteur de coups manqués (`❌ n/4`) et les clôtures des adversaires alors que 4 pénalités mettent fin à la partie (ligne 5149) et que chaque coup manqué coûte 5 points (lignes 4057, 5241).

### 1.2 Clôtures simultanées sans propriétaire en Phase 1
- `GameState.phase1PendingLocks` était un simple `Set` de clés de rangées (ligne 3656), alimenté par `GameState.phase1PendingLocks.add(pick.row)` (lignes 4889 et 4986) au moment où un joueur cochait la dernière case (`idx === 10`).
- Dans `finalizePhase1()` (lignes 5015–5030), chaque rangée du `Set` passait à `GameState.lockedRows[rowKey] = true` **sans jamais renseigner `GameState.lockedBy[rowKey]`**.
- De plus, `player.locks[row] = true` était attribué immédiatement à chaque joueur qui cochait le 10, et `buildGameStatePayload()` (ligne 3484) ne sérialisait pas `lockedBy`.
- Conséquence : en cas de clôture simultanée en Phase 1, `getRowLockerName()` (ligne 4314) répondait « un autre joueur », aucun gagnant n'était désigné, et les deux joueurs recevaient le bonus de cadenas.

---

## 2. Correctifs appliqués

### 2.1 Bandeau d'état permanent des joueurs (`feat(hud)`)
- **Fonction pure `formatPenaltyStatus(n)`** : normalise toute entrée (y compris négative, supérieure à 4, `NaN` ou non numérique — jamais de `NaN`) et distingue trois états visuels :
  - `0–2` : `neutral` (`❌ n/4`) ;
  - `3` : `warning` (`⚠️ ❌ 3/4`, mise en évidence ambre) ;
  - `4` : `eliminated` (`❌ 4/4` + badge explicite `ÉLIMINÉ`, bordure rose, nom barré).
- **Rendu unique `renderPlayerStatusStrip()`** (appuyé sur `buildPlayerStatusStripHtml()`) appelé depuis `renderHeaderAndPlayersStrip()` / `renderAll()`, couvrant tous les modes (SOLO, bots, `MULTI_HOST`, `MULTI_GUEST`, saisie manuelle, consultation d'une fiche adverse) et tous les chemins de mutation (ajout de pénalité, élimination, nouvelle partie, resynchronisation réseau).
- Chaque pastille affiche avatar, nom (et badge `IA` le cas échéant), score, `❌ n/4` et les clôtures (`🔒` avec pastilles colorées ou `🔒0`), sans aucun attribut `id` dupliqué.
- Vérifié en viewport mobile **390 × 844 px** : hauteur compacte de 59 px, aucun chevauchement avec `#locks-counter-badge` (`headerBottom = 50`, `stripTop = 50`) ni avec l'arène 3D (`stripBottom = 109`, `diceSecTop = 113`).

### 2.2 Règle d'arbitrage déterministe des clôtures (`fix(cloture)`)
- `GameState.phase1PendingLocks` est remplacé par une **liste ordonnée de réclamations** `{ row, playerId, seq }` accompagnée de `phase1ClaimSeq`.
- **Un seul résolveur partagé `resolveLockClaims(claims, players, activePlayerIdx)`** réutilise `getManualPhase1Order(players, activePlayerIdx)` :
  - priorité au **lanceur de dés** (`activePlayerIdx`), puis dans le sens horaire ;
  - indépendant de l'ordre d'arrivée des réclamations (ex. réseau ou tick simultané) ;
  - retourne `[{ row, winnerId, losers }]` pour chaque rangée réclamée.
- `resolveManualSimultaneousLockClaims()` (mode saisie manuelle) et `finalizePhase1()` (modes normaux et multi) passent désormais tous deux par `resolveLockClaims()`.
- **`applyRowLock(state, rowKey, winnerId)`** écrit systématiquement `lockedRows[rowKey] = true`, `lockedBy[rowKey] = winnerId` et `winner.locks[rowKey] = true` sur toutes les voies (clôture immédiate Phase 2, mode saisie manuelle et `finalizePhase1`).
- Le journal de partie et la célébration (`triggerLockCelebration` / `formatLockCelebrationMessage`) nomment explicitement le gagnant : `🔒 Ligne <couleur> clôturée par <Nom>`.
- **Sérialisation et compatibilité ascendante** : `lockedBy` (normalisé par `normalizeLockedBy`) et `lockArbitrationNotices` sont sérialisés dans `buildGameStatePayload()` et restaurés dans `applyRemoteGameState()`. Un état ancien sans `lockedBy` ne plante pas et retombe sur « un autre joueur ».

### 2.3 Ce que voit un perdant de clôture simultanée
- Le perdant **conserve sa croix sur la case 10** (coup légal qui compte pour son score), mais `loser.locks[row]` reste `false` et il ne peut jamais décocher ni reprendre la clôture du gagnant.
- `buildLockLoserFeedback(state, rowKey, winnerId, loserId, 'PHASE_1')` calcule les coups légaux restants pour ce tour (via `getManualLegalMoves`) :
  - **S'il reste au moins un autre coup légal** : le bandeau `#lock-loser-banner` nomme le gagnant, confirme que la croix reste valide et propose explicitement des boutons d'action (`✓ Jouer <Couleur> <Chiffre>`) tout en surlignant les cases jouables sur la feuille (cliquables, y compris en multijoueur via le message `LOCK_LOSER_ALT`).
  - **S'il ne reste aucun autre coup légal** : le bandeau affiche explicitement « `ta croix reste valide, aucune autre case jouable ce tour.` ».

---

## 3. Tests ajoutés dans `runSelfTests()` (`?selftest=1`)

Six suites de tests ont été ajoutées (portant le total à **24 tests / 188 assertions `assert`/`assertEq`**, toutes vertes) :
1. **Arbitrage clôture (2 joueurs)** : le lanceur de dés gagne malgré une confirmation postérieure ; le perdant conserve sa croix du 10 sans propriété du cadenas et ne peut pas reprendre la clôture ; le journal et la célébration nomment le gagnant.
2. **Arbitrage clôture (3 joueurs)** : des réclamations arrivées dans un ordre différent de l'ordre de tour sont classées strictement selon l'ordre de tour (y compris lorsque le lanceur ne réclame pas).
3. **Feedback perdant** : proposition explicite avec au moins un coup alternatif lorsqu'un autre coup légal existe, et message explicite « aucune autre case jouable ce tour » dans le cas contraire.
4. **Persistance de `lockedBy` et compatibilité ascendante** : `lockedBy[row]` survit à une sérialisation/désérialisation JSON (`buildGameStatePayload` + `normalizeLockedBy`), et un état ancien sans `lockedBy` se replie sur « un autre joueur ».
5. **`formatPenaltyStatus(n)`** : vérifie `0`, `3`, `4` ainsi que les valeurs hors bornes (`-3`, `99`, `NaN`, `undefined`, `null`, `'abc'`) sans jamais produire `NaN`.
6. **Bandeau joueurs (2 à 5 joueurs)** : vérifie le rendu HTML/DOM de 2 à 5 joueurs sans aucun attribut `id` dupliqué, avec les états `3/4`, `ÉLIMINÉ` et `🔒`.

---

## 4. Cache PWA

- `CACHE_VERSION` dans `sw.js` incrémenté de `qwixx3d-v1` à `qwixx3d-v2` afin d'invalider l'ancien cache et de servir la nouvelle version d'`index.html`.
