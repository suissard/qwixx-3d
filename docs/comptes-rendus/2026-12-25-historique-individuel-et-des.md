# Compte-rendu — Historique individuel par appareil, indicateur discret des dés colorés et alignement du palmarès

**Date :** 25 décembre 2026  
**Branche :** `feat/historique-individuel-des`  
**Base :** `main` (`ab15ece`, 76 tests Vitest verts)

---

## 1. Enregistrement individuel par appareil (local ET multijoueur)

### Règle produit et implication

L’historique (`qwixx.history.v1` dans `localStorage`) est **personnel à chaque appareil** :
- chaque joueur qui termine une partie — en **Local**, **Saisie**, **LAN** (`OFFLINE`) ou **En ligne** (`WIFI`) — enregistre la partie dans son propre `localStorage`, qu’il soit hôte (`MULTI_HOST`) ou invité (`MULTI_GUEST`) ;
- **aucune fusion ni déduplication inter-appareils** : une partie jouée entre deux téléphones crée une entrée dans l’historique du téléphone A et une entrée dans l’historique du téléphone B, chacune contenant la liste complète des joueurs et leurs scores finaux ;
- en cas de reprise d’hébergement en cours de partie (`PROMOTE_TO_HOST` / `STEP_DOWN_TO_GUEST`), l’identifiant local de partie (`state.gameId`) est conservé : l’appareil n’enregistre toujours la partie qu’une seule fois à l’arrivée en `GAME_OVER`.

### Modifications effectuées

1. **Suppression de l’exclusion `MULTI_GUEST` dans [`src/app/GameContext.tsx`](../../src/app/GameContext.tsx)** :
   - la condition `if (state.mode === 'MULTI_GUEST') return;` a été supprimée de l’effet d’enregistrement automatique en fin de partie ;
   - le garde anti-doublon `recordedGameIdRef` est conservé et **n’est armé qu’après validation de la complétude de l’état final**, afin qu’un éventuel état partiel ne bloque pas l’enregistrement ultérieur d’un état complet pour le même `gameId`.
2. **Gestion d’un `gameId` local côté invité dans [`src/sim/reducer.ts`](../../src/sim/reducer.ts)** (sans modifier le protocole réseau) :
   - dans `APPLY_REMOTE_GAME_STATE`, un nouvel identifiant local (`generateGameRecordId()`) est généré lorsqu’une nouvelle partie commence (`wasSetup`, événement `GAME_START`, sortie de `GAME_OVER` vers une phase active, ou `gameId` vide) ;
   - cet identifiant reste **strictement identique** pendant toute la partie et lors de réceptions répétées de `GAME_OVER` (rediffusions, re-rendus, changement de profil), garantissant une écriture unique par partie et par appareil ;
   - les tours (`rounds`) sont également comptés localement côté invité à chaque entrée en `PHASE_1`.
3. **Validation défensive de l’état final dans [`src/sim/history.ts`](../../src/sim/history.ts)** :
   - la fonction pure `canRecordFinalGameState(state)` vérifie que `screen === 'GAME'`, `phase === 'GAME_OVER'`, `gameId` est non vide, `players` est non vide, chaque joueur possède des rangées (`red`, `yellow`, `green`, `blue`), des verrous booléens, des pénalités finies ≥ 0 et un score total fini, et qu’en mode `MULTI_GUEST` le joueur local (`state.myPlayerId`) est bien présent dans `state.players`.

### Pourquoi un invité ne reçoit pas d’état final partiel sans scores (et comment le cas reste évité)

Dans le protocole réseau existant ([`src/sim/rules.ts`](../../src/sim/rules.ts) — `buildGameStatePayload`, [`src/net/protocol.ts`](../../src/net/protocol.ts) — `deserializeGameStatePayload`), chaque message `GAME_STATE` diffusé par l’hôte est un **instantané complet et autoritaire** contenant systématiquement l’intégralité du tableau `players` (avec toutes leurs cases cochées `rows`, leurs clôtures `locks` et leurs `penalties`) : il n’existe pas de mise à jour partielle de fin de partie. Ainsi, quelle que soit la cause de fin de partie (2 rangées clôturées, 4 coups manqués ou fin déclenchée par l’hôte), l’invité reçoit les scores complets de tous les joueurs dans le même paquet `GAME_STATE` qui passe `phase` à `GAME_OVER`.

Par défense en profondeur, si un paquet `GAME_OVER` vide ou partiel (`players: []`, champs de scores invalides ou joueur local absent) parvenait malgré tout à l’invité, `canRecordFinalGameState` renvoie `false` : aucune ligne n’est écrite dans `localStorage` et `recordedGameIdRef` n’est pas verrouillé.

---

## 2. Indicateur discret des dés colorés pour le joueur actif

### Rendu et ergonomie ([`src/ui/ColorDiceIndicator.tsx`](../../src/ui/ColorDiceIndicator.tsx))

- **Quatre pastilles compactes** alignées sur une seule ligne (`grid-cols-4`, hauteur fixe **30 px**), dans l’ordre du plateau : **Rouge**, **Jaune**, **Vert**, **Bleu**.
- **Placement** : inséré dans [`src/App.tsx`](../../src/App.tsx) juste entre le bandeau joueurs (`#players-strip`) et l’arène des dés (`#dice-3d-section` / `#manual-dice-section`), sans masquer les dés 3D, sans masquer les scores des joueurs et sans provoquer aucun défilement de page.
- **Contenu de chaque pastille** :
  - mini-dé coloré affichant la valeur du dé de cette couleur (ou `🔒` si la rangée est clôturée) ;
  - la ou les sommes utilisables en Action 2 : `blanc1 + couleur` (une seule valeur lorsque `blanc1 === blanc2`), ou `blanc1 + couleur / blanc2 + couleur` lorsque les deux dés blancs diffèrent.
- **Mise en évidence vs atténuation** :
  - **couleur avec au moins une case légale** (`data-legal="true"`) : pastille lumineuse avec bordure et fond teintés à la couleur de la rangée ; lorsque deux sommes sont affichées, la somme jouable est renforcée en blanc gras ;
  - **couleur sans case jouable** (`data-legal="false"`) : pastille sobrement atténuée (`opacity-40`), sans icône d’erreur ni croix rouge.
- **Visibilité (`shouldShowColorDiceIndicator`)** :
  - absent avant le lancer (`ROLL`, `ROLLING`, `MANUAL_INPUT`), en fin de partie (`GAME_OVER`), lors du tour d’un bot IA, ou sur l’appareil d’un joueur qui n’est pas le joueur actif ;
  - affiché dès le résultat du lancer (`PHASE_1`) pour le joueur actif, et maintenu affiché et figé pendant les confirmations / validations (`PHASE_1` et `PHASE_2`).

### Réutilisation stricte de la légalité existante ([`src/sim/ai.ts`](../../src/sim/ai.ts))

Aucune règle de légalité n’a été réimplémentée : `getActivePlayerColorDiceHints(state)` appelle directement `getLegalMovesForState(buildAiDecisionState(state, activePlayer, 'PHASE_2'))` (la même source de vérité déjà utilisée par le moteur de jeu et l’IA) pour déterminer les cases légales de chaque couleur (ordre croissant/décroissant, rangée déjà clôturée, règle des 5 croix minimum pour clôturer le 12 ou le 2).

---

## 3. Alignement cosmétique de la casse dans le palmarès

Dans [`src/ui/PalmaresPage.tsx`](../../src/ui/PalmaresPage.tsx), une table de correspondance est construite à partir de `computeStandings(history)` (`normalizePlayerName(name) → standing.name`). Dans la section **« Dernières parties »**, le badge du vainqueur (`🏆 …`) ainsi que les pastilles de score des joueurs résolvent leur libellé via cette table : ainsi, une partie historiquement enregistrée sous `maman` s’affiche `🏆 Maman` et `🦊 Maman` dès lors que le classement général affiche `Maman`, garantissant une orthographe unique sur toute la page.

---

## 4. Tests et vérifications

### Suite Vitest (`npm test`)

| Fichier | Couverture ajoutée / vérifiée |
| --- | --- |
| [`src/test/sim.history.test.ts`](../../src/test/sim.history.test.ts) | `canRecordFinalGameState` : acceptation d’un état final complet (`MULTI_GUEST`/local) et rejet des états vides (`players: []`), partiels (joueur local absent), hors `GAME_OVER` ou aux pénalités invalides (`NaN`). |
| [`src/test/ui.palmares.test.tsx`](../../src/test/ui.palmares.test.tsx) | Invité `MULTI_GUEST` atteignant `GAME_OVER` → 1 ligne dans son `localStorage` avec tous les scores (et 1 ligne indépendante côté hôte) ; double passage en `GAME_OVER` pour le même `gameId` → toujours 1 ligne ; partie locale inchangée (1 ligne) ; état final vide côté invité → 0 ligne ; alignement `maman` → `🏆 Maman` dans « Dernières parties ». |
| [`src/test/ui.colorDiceIndicator.test.tsx`](../../src/test/ui.colorDiceIndicator.test.tsx) | 4 pastilles dans l’ordre du plateau avec sommes exactes (blancs égaux et blancs différents) ; mise en évidence des couleurs jouables et atténuation sans erreur/croix des couleurs non jouables ; absence avant lancer / hors tour et présence figée après lancer ; concordance stricte avec `getLegalMovesForState` sur plusieurs scénarios (feuille vierge, croix avancées, règle des 5 croix pour clôturer, rangée verrouillée). |

### Mesures mobile réelles (Chromium sans tête)

| Viewport | Vue | `innerHeight` | `docScrollHeight` | Débordement page | Hauteur indicateur |
| --- | --- | ---: | ---: | :---: | ---: |
| 390×844 | Jeu avec indicateur (2 marquées, 2 atténuées) | 844 px | 844 px | ✅ Non | 30 px (`top: 139`, `arenaTop: 178`) |
| 360×640 | Jeu avec indicateur | 640 px | 640 px | ✅ Non | 30 px (aucun débordement horizontal) |
| 390×844 | Palmarès avec casse alignée | 844 px | 844 px | ✅ Non | — |

---

## 5. Captures d’écran (390×844)

### Bande discrète des dés colorés (vert & bleu jouables, rouge & jaune atténués)
![Indicateur discret des dés colorés au-dessus de l'arène 3D](./captures/indicateur-des-colores-390.png)

### Palmarès avec orthographe alignée entre classement et dernières parties
![Palmarès avec casse alignée Maman](./captures/palmares-casse-alignee-390.png)
