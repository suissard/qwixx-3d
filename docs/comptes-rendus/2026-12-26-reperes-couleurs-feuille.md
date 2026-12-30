# Compte-rendu — Repères des dés colorés sur la feuille et correction du mode Local

**Date :** 26 décembre 2026  
**Branche :** `feat/historique-individuel-des`  
**Base :** `dfa83a2` (`main`, 83 tests Vitest verts)

---

## 1. Cause exacte du défaut 1 (mode Local)

Dans [`src/sim/ai.ts`](../../src/sim/ai.ts) (ligne 188 avant correction, dans `shouldShowColorDiceIndicator`), la condition d’affichage hors multijoueur était :

```ts
const isMulti = state.mode === 'MULTI_HOST' || state.mode === 'MULTI_GUEST';
if (isMulti) {
  return activePlayer.id === state.myPlayerId;
}
return state.viewingPlayerIdx === state.activePlayerIdx; // ← trop restrictif
```

Lors d’une partie locale à plusieurs sur un seul appareil (`mode === 'LOCAL'` ou `'MANUAL'`), `viewingPlayerIdx` passe successivement sur chaque joueur en Action 1 (ou change lors de la consultation d’une autre fiche), alors que le joueur actif (`activePlayerIdx`) reste celui dont c’est le tour. Dès que `viewingPlayerIdx !== activePlayerIdx`, `shouldShowColorDiceIndicator` renvoyait `false` et l’indicateur disparaissait.

### Correction appliquée (`src/sim/ai.ts`)

- En mode non multijoueur (`LOCAL` et `MANUAL`), `shouldShowColorDiceIndicator` renvoie désormais `true` tant que l’on est en partie (`screen === 'GAME'`), en `PHASE_1` ou `PHASE_2`, et que le joueur actif existe et n’est pas un bot (`!activePlayer.isBot`).
- La règle multijoueur (`MULTI_HOST` / `MULTI_GUEST`) reste strictement inchangée : `activePlayer.id === state.myPlayerId` (un invité ne voit jamais les indices d’un autre joueur).

---

## 2. Rendu des repères sur la feuille (`Scorecard.tsx`)

En complément de la bande de pastilles (`ColorDiceIndicator`) qui conserve les valeurs des dés colorés et leurs sommes, [`src/ui/Scorecard.tsx`](../../src/ui/Scorecard.tsx) affiche désormais des **repères visuels directement sur les cases de la feuille** pendant **Action 1 (`PHASE_1`)** pour le **joueur actif** :

- **Apparence** : chaque case atteignable en Action 2 par le joueur actif reçoit un calque interne `<span data-color-hint-frame={r.key} aria-hidden="true">` en position absolue (`inset-[1px] rounded-[5px] sm:rounded-md border-2 border-dashed bg-transparent pointer-events-none`) avec la couleur de sa rangée à **50 % d’opacité** :
  - Rouge : `border-red-600/50`
  - Jaune : `border-yellow-600/50`
  - Vert : `border-green-600/50`
  - Bleu : `border-blue-600/50`
- **Aucun décalage de mise en page** : aucun fond ajouté (`bg-transparent`), aucune modification de la largeur/hauteur ou de la grille des boutons.
- **Inertie préservée en Action 1** : ni l’attribut `disabled`, ni le curseur, ni `onClick` ne sont modifiés — une case repérée uniquement pour l’Action 2 reste non cliquable en Action 1.
- **Distinction avec les autres états** :
  - le cadre pointillé semi-transparent se distingue nettement des cases jouables Action 1 (`.cell-valid`, halo jaune lumineux pulsant) et de la sélection temporaire (`.cell-selected-temp`, croix dessinée + halo jaune, sur laquelle le cadre pointillé est masqué pour éviter tout bruit visuel) ;
  - une case déjà cochée ou dépassée n’est jamais candidate et ne reçoit aucun repère ;
  - une rangée clôturée (`lockedRows[row] === true`) ne reçoit aucun repère ;
  - si aucune case n’est atteignable, aucun repère n’est affiché et aucune erreur n’est levée ;
  - les repères sur la feuille disparaissent automatiquement dès le passage en Action 2 (`PHASE_2`) et hors lancer (`ROLL`, `ROLLING`, `MANUAL_INPUT`, `GAME_OVER`).

---

## 3. Réutilisation stricte de la légalité existante

Aucune règle de légalité n’a été dupliquée :

- Dans [`src/sim/ai.ts`](../../src/sim/ai.ts), `ColorDieHint` a été étendu avec le champ `legalIdxs: number[]`, alimenté directement par `getActivePlayerColorDiceHints(state)` à partir de :
  ```ts
  const legalMoves = getLegalMovesForState(buildAiDecisionState(state, activePlayer, 'PHASE_2'));
  ```
- [`src/ui/Scorecard.tsx`](../../src/ui/Scorecard.tsx) consomme directement `shouldShowColorDiceIndicator(state)` et `getActivePlayerColorDiceHints(state)` pour construire l’ensemble des clés `${hint.row}:${idx}` à entourer. Toute la logique métier (sens croissant/décroissant, cases à gauche de la dernière croix, case déjà cochée, règle des 5 croix pour clôturer la 11ᵉ case `idx === 10`, rangée clôturée, dédoublonnage lorsque `white1 === white2`) provient d’une source de vérité unique.

---

## 4. Tests ajoutés (`src/test/ui.colorDiceIndicator.test.tsx`)

Six nouveaux tests ont été ajoutés (suite portée de **83 à 89 tests verts**, sans affaiblir aucun test existant) :

1. **Mode `LOCAL`, joueur actif ≠ joueur consulté** : vérifie que `shouldShowColorDiceIndicator` vaut `true`, que `getActivePlayerColorDiceHints` et `ColorDiceIndicator` sont calculés pour le joueur actif (Papa, joueur 2 ≠ `myPlayerId`), que la fiche consultée non active (Maman) ne reçoit pas les repères Action 2 de Papa, et que la fiche du joueur actif (Papa) affiche exactement ses cases Action 2.
2. **Mode `LOCAL`, tour d’un bot** : ni l’indicateur ni les repères sur la feuille ne s’affichent.
3. **Mode `MULTI_GUEST`, joueur actif ≠ moi** : rien ne s’affiche (ni indicateur, ni repères, y compris lors de la consultation de la fiche adverse).
4. **Concordance programmatique stricte avec `getLegalMovesForState(..., 'PHASE_2')`** : compare l’ensemble trié des `[data-color-hint-cell="true"]` au résultat programmatique de `getLegalMovesForState` (incluant règle des 5 croix pour `idx === 10`, croix avancées, et cas sans coup atteignable), vérifie que les cases repérées hors Action 1 restent `disabled` et inertes au clic, et contrôle les classes `border-dashed`, `bg-transparent` et `/50`.
5. **Case déjà cochée et rangée clôturée** : aucune case déjà cochée et aucune case d’une rangée verrouillée ne reçoit de repère.
6. **Disparition hors Action 1** : les repères disparaissent en `PHASE_2`, `ROLL`, `ROLLING`, `MANUAL_INPUT` et `GAME_OVER`.

---

## 5. Vérification manuelle réelle (3 joueurs en mode Local, 390×844)

Scénario rejoué dans Chromium sans tête (`vite preview`, viewport mobile **390×844**, `deviceScaleFactor: 2`) :
- Création d’une partie **Local** à **3 joueurs humains** (`Maman`, `Papa`, `Léo`).
- Premier tour complet puis passage au joueur actif **Papa** (2ᵉ joueur, distinct du premier joueur `Maman`).
- Lancer des dés de Papa : blancs `3 + 4 = 7`, dés colorés Rouge `3` (`6/7`), Jaune `4` (`7/8`), Vert `3` (`6/7`), Bleu `6` (`9/10`).
- **Action 1 — fiche de Papa (`Joueur actif`)** : les 8 cases atteignables en Action 2 (`red:4`, `red:5`, `yellow:5`, `yellow:6`, `green:5`, `green:6`, `blue:2`, `blue:3`) sont entourées d’un cadre pointillé semi-transparent (`borderStyle: dashed`, `backgroundColor: rgba(0, 0, 0, 0)`, opacité `0.5`). Les cases uniquement Action 2 (`red:4`, `yellow:6`, `green:6`, `blue:2`, `blue:3`) restent `disabled: true`.
- **Action 1 — passage à Léo (`viewingPlayerIdx ≠ activePlayerIdx`)** : la bande `#color-dice-indicator` reste affichée pour le joueur actif (Papa), et la feuille de Léo n’affiche aucun repère parasite (0 cadre pointillé).
- **Action 2 — retour sur Papa** : les cadres pointillés disparaissent (`hintedCount: 0`) et les 8 cases Action 2 passent en surbrillance cliquable (`validCount: 8`).
- **Débordement de page (390×844)** : `docScrollWidth = 390 px` (`innerWidth = 390`), `docScrollHeight = 844 px` (`innerHeight = 844`) — **aucun débordement horizontal ni vertical**.

### Captures d’écran (390×844)

#### Action 1 sur le 2ᵉ joueur actif (Papa) — cadres pointillés semi-transparents sur les 4 rangées
![Repères couleur pointillés sur la feuille du joueur actif Papa en 3 joueurs local](./captures/reperes-couleurs-feuille-3j-actif-390.png)

#### Action 1 sur un autre joueur (Léo) — indicateur haut conservé pour le joueur actif, aucun repère parasite sur la feuille
![Passage sur la feuille de Léo en Action 1 avec indicateur haut maintenu](./captures/reperes-couleurs-feuille-3j-autre-joueur-390.png)
