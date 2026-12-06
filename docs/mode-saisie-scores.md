# Mode « 📝 Saisie » — Saisie de scores avec de vrais dés

Ce document décrit le quatrième mode de jeu de [`index.html`](../index.html) : le mode **Saisie**, conçu pour les joueurs qui utilisent de **vrais dés physiques autour d'une table** et souhaitent confier à l'application la tenue des feuilles, le calcul des scores, l'ordre des tours et l'arbitrage des clôtures de rangées.

---

## 1. Public cible et principes de conception

- **Public** : familles ou groupes de 2 à 5 joueurs humains jouant avec une vraie boîte de dés Qwixx autour d'une table.
- **Zéro lancer virtuel** : la scène 3D (`DiceArena3D`) n'est ni utilisée ni contournée ; le flux de tour passe par une phase dédiée `MANUAL_INPUT`.
- **Pas d'IA** : tous les participants sont des joueurs humains (`isBot: false`), avec nom et émoji personnalisables (le joueur 1 reste lié à **Mon profil** et à `localStorage`).

---

## 2. Déroulement complet d'un tour (`GameState.mode === 'MANUAL'`)

```
[MANUAL_INPUT]  --validation stricte (6 dés actifs, entiers 1..6)-->  [PHASE_1]
      ^                                                                   |
      |---- "✏️ Corriger les dés" (restaure le cliché du tour) -----------|
                                                                          v
[Joueur suivant]  <--fin de tour / pénalité -5 pts--  [PHASE_2]  <--tous ont agi--
      |
      +--> (si >= 2 rangées clôturées OU 4 coups manqués) --> [GAME_OVER]
```

### Étape 1 — Saisie des dés (`MANUAL_INPUT`)
1. Le **joueur actif** saisit les valeurs individuelles des dés lus sur la table :
   - **2 dés blancs** (`white1`, `white2`) : toujours requis ;
   - **4 dés de couleur** (`red`, `yellow`, `green`, `blue`) : requis tant que la rangée correspondante n'est pas verrouillée (`lockedRows[color] === false`). Une rangée déjà verrouillée voit son dé retiré (`🔒 Retiré`).
2. L'application calcule en direct la somme des blancs (`whiteSum = white1 + white2`).
3. **Validation stricte (`validateManualDiceInput`)** :
   - chaque dé actif doit être un **entier strictement compris entre 1 et 6** ;
   - toute saisie incomplète, hors bornes `[1..6]` ou non entière est refusée avec un message explicite ;
   - un cliché complet du début du tour (`manualTurnSnapshot`) est enregistré au moment de la validation.
4. **Correction (« Corriger »)** :
   - pendant la saisie (`MANUAL_INPUT`), un bouton **« ↩️ Corriger »** annule la dernière valeur de dé saisie ;
   - pendant `PHASE_1` ou `PHASE_2`, un bouton **« ✏️ Corriger les dés »** permet de revenir sur la saisie du tour courant : il restaure `manualTurnSnapshot` (annulant toute croix ou clôture provisoire du tour) et rouvre `MANUAL_INPUT` avec les valeurs précédentes pré-remplies.

### Étape 2 — Action 1 : somme des dés blancs (`PHASE_1`)
- L'ordre de passage est déterminé **avant** l'action par `getManualPhase1Order(players, activePlayerIdx)` :
  1. le **joueur actif** en premier ;
  2. puis les autres joueurs dans l'ordre du tour (`(activePlayerIdx + offset) % N`).
- Chaque joueur, à son tour sur sa feuille mise en avant, peut cocher la case égale à `white1 + white2` dans une rangée légale ou passer.

### Étape 3 — Action 2 : blanc + couleur (`PHASE_2`)
- Seul le **joueur actif** joue, en combinant l'un des deux dés blancs avec l'un des dés de couleur encore actifs.
- S'il n'a coché **aucune case** ni en Action 1 ni en Action 2, il reçoit **1 coup manqué (`-5 pts`)**.

### Étape 4 — Joueur suivant ou fin de partie
- Si `>= 2` rangées sont verrouillées ou qu'un joueur atteint `4` coups manqués, la partie passe en `GAME_OVER` et affiche le podium.
- Sinon, `activePlayerIdx` avance au joueur suivant `(activePlayerIdx + 1) % N` et le jeu revient en `MANUAL_INPUT`.

---

## 3. Machine à états du verrouillage et règle de priorité

### Règle officielle adaptée à la table
En jeu autour d'une table, plusieurs joueurs peuvent remplir les conditions de clôture d'une même rangée (`>= 5` croix et somme égale au dernier chiffre `12` ou `2`) au cours d'un même tour de dés blancs. Ils **ne peuvent pas verrouiller simultanément**.

### États d'une rangée `rowKey ∈ {red, yellow, green, blue}`
| État | `lockedRows[rowKey]` | `lockedBy[rowKey]` | Droits sur la dernière case (`idx = 10`) |
| :--- | :---: | :---: | :--- |
| **Ouverte** | `false` | `null` | Tout joueur ayant `>= 5` croix dans cette rangée peut la cocher et devenir verrouilleur |
| **Verrouillée** | `true` | `ownerId` | **Seul** `ownerId` conserve le droit de cocher la dernière case (`idx = 10`, si non encore cochée) ; **tous les autres joueurs sont refusés** |

### Ordre de priorité (décidé avant l'action)
1. Pour une rangée donnée, `getManualLockPriorityList(players, activePlayerIdx, rowKey, whiteSum, lockedRows)` ordonne les prétendants selon `getManualPhase1Order` :
   - **Priorité 1** : joueur actif (celui qui a saisi les dés) ;
   - **Priorités 2..N** : joueurs suivants dans l'ordre du tour.
2. Contrairement au mode 1 téléphone classique qui diffère le verrouillage à la fin de l'Action 1, le mode **Saisie** applique le verrouillage **dès la confirmation du joueur prioritaire** :
   - `lockedRows[rowKey] = true`
   - `lockedBy[rowKey] = player.id`
   - `player.locks[rowKey] = true`
3. Pour une résolution groupée (`resolveManualSimultaneousLockClaims`), les demandes sont triées selon cet ordre de priorité avant application.

### Refus explicite sans blocage
Si un joueur `P` (`P.id !== ownerId`) tente malgré tout de cocher une case sur une rangée déjà verrouillée par `owner` (via l'interface sur la case correspondante ou via `attemptManualCross`) :
- la tentative est refusée avec un message lisible :
  > `Ligne <Couleur> déjà verrouillée par <Nom> — choisis une autre case`
- aucune case n'est cochée et le tour du joueur **n'est pas terminé** ;
- `remainingMoves = getManualLegalMoves(state, P, state.phase)` reste immédiatement jouable (autres couleurs ou bouton **Passer**).

### Droit du verrouilleur sur la dernière case
`canManualCrossCell(state, player, rowKey, idx)` autorise `idx === 10` lorsque :
- la rangée est ouverte et `player.rows[rowKey].length >= 5`, **ou**
- la rangée est déjà marquée `lockedRows[rowKey] === true` avec `lockedBy[rowKey] === player.id`, `player.rows[rowKey].length >= 5` et `10` pas encore présent dans `player.rows[rowKey]`.

Dans l'interface, toute rangée verrouillée affiche le cadenas fermé **🔒** accompagné du **nom du joueur** qui l'a fermée (`🔒 Verrouillée par <Nom>`).

---

## 4. Décisions d'interface : bouton « Passer » et feuilles persistantes

### Bouton « Passer » adaptatif (`evaluateManualPassState`)
- **Coups légaux disponibles (`legalMoves.length > 0`)** :
  - le bouton **« Passer »** reste présent sous forme **discrète** (style `btn-slate`, libellé sobre `⏭️ Passer`).
- **Aucun coup légal (`legalMoves.length === 0`)** :
  - le bouton devient l'**action principale** (style d'action `btn-gold`, format élargi) ;
  - il affiche une explication claire : **`Aucun coup possible — tu passes`** (avec précision `coup manqué -5 pts` en Action 2 si aucune croix n'a été posée en Action 1) ;
  - une animation d'attention douce (`passAttention`, jouée 2 fois sur `2.2 s`) attire l'œil sans clignotement permanent fatigant.

### Feuilles persistantes
- La fiche principale (`#scorecard-card`) affiche la feuille du joueur en train d'agir, mise en avant.
- Sous la fiche principale, `#manual-all-sheets` affiche en permanence les feuilles de tous les joueurs (les 4 rangées, croix, cadenas avec nom du verrouilleur, coups manqués et score total recalculé en direct), avec mise en relief visuelle de la feuille du joueur courant.

---

## 5. Cas limites couverts

- **Saisie partielle ou invalide** : valeurs vides, hors `[1..6]` (`0`, `7`, `-1`) ou décimales (`3.5`) refusées avant passage en `PHASE_1`.
- **Correction après erreur de lecture des dés** : revenir de `PHASE_1` ou `PHASE_2` vers `MANUAL_INPUT` restaure les scores, rangées, verrouillages et journal à leur état exact d'avant validation.
- **Rangée déjà verrouillée avant le lancer** : son dé couleur est retiré de la saisie et les cases de cette rangée ne sont plus jouables (sauf la dernière case pour le propriétaire si non encore cochée).
- **Feuille complètement fermée / bloquée** : `getManualLegalMoves` renvoie `[]`, le bouton **Passer** passe automatiquement en mode principal expliqué.
- **Homonymes autour de la table** : `formatPlayerDisplayName` distingue `Alex #1` et `Alex #2` dans les badges de verrouillage et les messages de refus.
