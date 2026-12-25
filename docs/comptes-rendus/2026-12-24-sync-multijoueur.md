# Compte-rendu — Correction de la synchronisation multijoueur en partie

**Date :** 24 décembre 2026  
**Branche :** `feat/react-vite`  
**Point de départ :** `0de486a` (42 tests Vitest verts, multijoueur porté)

---

## 1. Cause exacte du défaut constaté

### 1.1 Rupture principale — la coche (`tapCell`) en Action 1 (`PHASE_1`) ne transitait pas par le réseau

Lors de la reproduction manuelle (étapes 5 et 6), les deux camps se trouvaient en **`PHASE_1`** (« Action 1 : Dés blancs = 8 (Tous ensemble !) ») :

1. **Côté invité — [`src/app/GameContext.tsx`](../../src/app/GameContext.tsx) (lignes 1074-1085 avant correctif)** :
   ```ts
   dispatch({ type: 'TAP_CELL', row, idx });

   if (cur.mode === 'MULTI_GUEST' && cur.phase === 'PHASE_2') {
     const session = netSessionRef.current;
     if (session) {
       session.sendToHost({
         type: 'P2_PICK',
         token: session.getToken(),
         pick: isToggleOff ? null : { row, idx },
       });
     }
   }
   ```
   `tapCell` n’émettait une intention réseau (`P2_PICK`) **qu’en `PHASE_2`**, jamais en `PHASE_1`. De même, `undoPick` (lignes 1087-1096) n’émettait rien en `PHASE_1`.

2. **Côté hôte — [`src/sim/reducer.ts`](../../src/sim/reducer.ts) (lignes 1113-1145 avant correctif)** :
   ```ts
   const isHostP2 = state.mode === 'MULTI_HOST' && state.phase === 'PHASE_2';
   return {
     ...state,
     localTempPick: pick,
     phase2Pick: isHostP2 ? pick : state.phase2Pick,
     ...
     lastNetEvents: isHostP2 ? [null] : [],
   };
   ```
   En `PHASE_1`, `TAP_CELL` ne renseignait pas `phase1Done[player.id].pick` et renvoyait `lastNetEvents: []` : aucune rediffusion `GAME_STATE` n’était déclenchée côté hôte.

3. **Affichage du bandeau joueurs — [`src/ui/PlayerStatusStrip.tsx`](../../src/ui/PlayerStatusStrip.tsx) (lignes 54-55 avant correctif)** :
   ```ts
   const tempPick = isViewing ? currentTempPick : null;
   const score = getTotalScore(p, tempPick);
   ```
   Chaque camp mettait immédiatement à jour sa propre pastille à **`1 pts`** grâce à son `localTempPick` local (avec croix dessinée, son, particules et popup `+1 pts !`), tandis que l’autre camp ne recevait rien (et même en `PHASE_2`, où `phase2Pick` était pourtant diffusé, la pastille d’un joueur non affiché ignorait `phase2Pick`). Résultat exact de la divergence symétrique observée :
   - étape 5 : invité `Maman #2 (Moi) 1 pts`, hôte `Maman #2 0 pts` ;
   - étape 6 : hôte `Maman #1 (Moi) 1 pts / Maman #2 0 pts`, invité `Maman #1 0 pts / Maman #2 (Moi) 1 pts`.

### 1.2 Failles complémentaires relevées sur la boucle de synchronisation

L’audit complet du chemin `GameContext` → `reducer` → `NetSession` → `GameContext` a également mis en évidence trois défauts réels sur la synchronisation :

1. **Perte potentielle de rediffusion sous batching React 19 ([`src/sim/reducer.ts`](../../src/sim/reducer.ts) ligne 701 + [`src/app/GameContext.tsx`](../../src/app/GameContext.tsx) lignes 396-404 avant correctif)** :
   `gameReducer` effaçait `state.lastNetEvents` à `[]` à chaque action suivante. Si une action locale (`SELECT_VIEWING_PLAYER`, `TOGGLE_JOURNAL`, etc.) était batchée dans le même commit qu’une transition réseau hôte avant l’exécution du `useEffect([state])`, les événements réseau étaient effacés sans être diffusés.
2. **Absence de réconciliation sur coup illégal proposé par l’invité ([`src/sim/reducer.ts`](../../src/sim/reducer.ts) lignes 483, 1439, 1505 avant correctif)** :
   Sur refus autoritaire d’un `P1_CONFIRM`, `P2_PICK` ou `P2_CONFIRM` illégal, l’hôte retournait l’état avec `lastNetEvents: []` sans rediffuser son état autoritaire : un invité ayant posé un état optimiste local (`localTempPick` ou `MULTI_MARK_LOCAL_P1_ACTED`) pouvait rester durablement désynchronisé.
3. **Écrasement incomplet de l’optimisme local à la réception (`APPLY_REMOTE_GAME_STATE`, [`src/sim/reducer.ts`](../../src/sim/reducer.ts) ligne 922 avant correctif)** :
   `localTempPick: phaseChanged || wasSetup ? null : state.localTempPick` conservait un `localTempPick` optimiste même si l’état autoritaire reçu de l’hôte dans la même phase l’avait refusé ou vidé.

---

## 2. Corrections apportées

Toutes les corrections préservent strictement **l’autorité exclusive de l’hôte** (validation via `src/sim/`, aucune règle calculée côté invité), la signalisation QR/appairage intacte, ainsi que les textes et couleurs visibles :

1. **Protocole & session réseau ([`src/net/protocol.ts`](../../src/net/protocol.ts), [`src/net/netSession.ts`](../../src/net/netSession.ts))** :
   - Ajout du message d’intention invité `P1_PICK` (`{ type: 'P1_PICK', token, pick }`) symétrique à `P2_PICK`, et du callback hôte `onHostPhase1Pick`.
2. **Moteur pur & autorité hôte ([`src/sim/types.ts`](../../src/sim/types.ts), [`src/sim/rules.ts`](../../src/sim/rules.ts), [`src/sim/reducer.ts`](../../src/sim/reducer.ts))** :
   - Ajout de l’action autoritaire `HOST_SET_P1_PICK` validée par `validateHostP1Pick` (somme des blancs + `canCrossCell` + joueur n’ayant pas déjà validé) ; mise à jour de `phase1Done[id].pick` et émission d’une rediffusion hôte sur `TAP_CELL` / `UNDO_PICK` hôte en `PHASE_1`.
   - Ajout d’une file de diffusion monotone (`netSeq` + `netOutbox` bornée à 32 entrées) conservée à travers les actions locales batchées et consommée dans `GameContext` via un curseur `lastBroadcastSeqRef` (aucune diffusion perdue sous batching React 19, aucun doublon en `StrictMode`).
   - Sur refus d’un coup illégal (`HOST_SET_P1_PICK`, `HOST_PROCESS_P1_CONFIRM`, `HOST_SET_P2_PICK`, `HOST_PROCESS_P2_CONFIRM`), l’état de jeu reste strictement inchangé et l’hôte réémet son état autoritaire pour réconcilier l’invité.
   - Dans `APPLY_REMOTE_GAME_STATE`, `localTempPick` côté invité est systématiquement réconcilié sur l’état autoritaire reçu de l’hôte (`phase1Done[myId].pick` en `PHASE_1`, `phase2Pick` si joueur actif en `PHASE_2`, sinon `null`).
   - Dans `getCurrentTempPick`, prise en compte de `phase1Done[player.id].pick` lors de la consultation d’une fiche adverse en `PHASE_1`.
3. **Câblage applicatif & bandeau joueurs ([`src/app/GameContext.tsx`](../../src/app/GameContext.tsx), [`src/ui/PlayerStatusStrip.tsx`](../../src/ui/PlayerStatusStrip.tsx), [`src/App.tsx`](../../src/App.tsx))** :
   - `tapCell` et `undoPick` en mode `MULTI_GUEST` envoient désormais `P1_PICK` en `PHASE_1` (en plus de `P2_PICK` en `PHASE_2`), tout en conservant l’affichage optimiste local immédiatement corrigé par la réception du `GAME_STATE` hôte.
   - `PlayerStatusStrip` affiche pour chaque joueur distant son aperçu validé par l’hôte (`phase1Done[p.id].pick` en `PHASE_1`, `phase2Pick` pour le joueur actif en `PHASE_2`).

---

## 3. Tests d’intégration ajoutés (42 → 47 tests Vitest)

Nouveau fichier [`src/test/app.multiSync.test.tsx`](../../src/test/app.multiSync.test.tsx) montant **deux arbres React réels (`GameProvider` + `Scorecard` + `ActionDock` + `PlayerStatusStrip`)** reliés par `FakePeerNetwork` + `FakeTimers` :

1. **Boucle complète d’une coche (`FakePeerNetwork`)** : clic invité sur `red:6` (valeur 8) → réception et validation hôte via `src/sim/` → rediffusion → validation `#dock-btn-confirm-p1` → vérification **champ par champ** que l’état invité égale l’état hôte (scores, `rows`, `penalties`, `locks`, `lockedBy`, `lockedRows`, `phase`, `phase1Done`, `dice`).
2. **Deux coches successives dans le même tour (reproduction exacte étapes 5 et 6 + Action 2)** : invité coche `red:6` (`1 pts` des deux côtés) puis hôte coche `yellow:6` (`Maman #1 = 1 pts` et `Maman #2 = 1 pts` des deux côtés), puis validations Action 1 et Action 2 avec états finaux strictement identiques.
3. **Coche illégale de l’invité** : `P1_PICK` illégal (`red:2` pour blancs = 8) et `P1_CONFIRM` illégal (`red:10` avec < 5 croix) refusés autoritairement par l’hôte ; aucun des deux états ne bouge et l’invité est réconcilié (`localTempPick === null`, `acted === false`, `0 pts`).
4. **Anti-régression de la divergence & batching React / `StrictMode`** : vérifie sous `<StrictMode>` qu’une action locale (`toggleJournal`) batchée dans le même commit qu’une coche hôte ne perd pas la rediffusion (`netOutbox`) et qu’aucun état optimiste divergent ne survit côté invité.
5. **Dispatch UI réel (`Scorecard` → `GameContext` → `NetSession` → Hôte → `PlayerStatusStrip`)** : espionne `NetSession.prototype.sendToHost` et `broadcastGameState`, clique sur le bouton DOM `Rouge 8` dans `<Scorecard>`, vérifie l’émission de `P1_PICK`, la mise à jour du DOM de `<PlayerStatusStrip>` chez l’hôte, puis l’annulation `#dock-btn-undo` (`P1_PICK: null`) ramenant les deux camps à `0 pts`.

---

## 4. Vérification finale sur deux sessions de navigateur réelles

### Procédure exécutée
- Serveur Vite (`vite --host 127.0.0.1 --port 5192 --strictPort`) lancé et arrêté proprement dans le script de vérification (aucun processus résiduel).
- Deux contextes Chromium totalement isolés (`browser.newContext()` distincts = deux profils, stockages et sessions WebRTC/PeerJS Cloud séparés).
- Code de salle obtenu via PeerJS Cloud : **`1144`**.

### Relevés observés étape par étape

1. **Étape 4 — Tour 1, Action 1 (Dés blancs = `4 + 5 = 9`)** :
   - Hôte : `Maman #1 (Moi) = 0 pts`, `Maman #2 = 0 pts`
   - Invité : `Maman #1 = 0 pts`, `Maman #2 (Moi) = 0 pts`
2. **Étape 5 — Invité coche `red:7` (valeur 9) sur sa feuille** :
   - Hôte : `Maman #1 (Moi) = 0 pts`, **`Maman #2 = 1 pts`**
   - Invité : `Maman #1 = 0 pts`, **`Maman #2 (Moi) = 1 pts`**
3. **Étape 6 — Hôte coche `yellow:7` (valeur 9) sur sa feuille** :
   - Hôte : **`Maman #1 (Moi) = 1 pts`**, **`Maman #2 = 1 pts`**
   - Invité : **`Maman #1 = 1 pts`**, **`Maman #2 (Moi) = 1 pts`**
4. **Validation Action 1 + Action 2 (Invité coche `red:8`, valeur 10)** :
   - Hôte : `Maman #1 (Moi) = 1 pts`, **`Maman #2 = 3 pts`** (transition synchronisée vers `Tour de Maman #1 • À lancer`)
   - Invité : `Maman #1 = 1 pts`, **`Maman #2 (Moi) = 3 pts`**
5. **Tour 2 — Seconde action de chaque côté (Hôte lance `2 + 5 = 7`, Invité coche `yellow:5`, Hôte coche `red:5`, validations)** :
   - Hôte : **`Maman #1 (Moi) = 2 pts`**, **`Maman #2 = 4 pts`** (`Action 2 • Maman #1`)
   - Invité : **`Maman #1 = 2 pts`**, **`Maman #2 (Moi) = 4 pts`** (`Action 2 • Maman #1`)
6. **Auto-test `?selftest=1` dans le navigateur** :
   - **`✅ 24 / 24 tests réussis (143 ms)`**

### Consoles navigateur
- **Fenêtre Hôte** : `0` erreur console, `0` `pageerror` (6 messages info/avertissement WebGL SwiftShader).
- **Fenêtre Invité** : `0` erreur console, `0` `pageerror` (4 messages info).

### Captures d’écran

| Étape 5 — Hôte (`Maman #2 = 1 pts`) | Étape 5 — Invité (`Maman #2 (Moi) = 1 pts`) |
| :---: | :---: |
| ![Étape 5 Hôte](./captures/sync-etape5-hote.png) | ![Étape 5 Invité](./captures/sync-etape5-invite.png) |

| Étape 6 — Hôte (`Maman #1 = 1 pts`, `Maman #2 = 1 pts`) | Étape 6 — Invité (`Maman #1 = 1 pts`, `Maman #2 = 1 pts`) |
| :---: | :---: |
| ![Étape 6 Hôte](./captures/sync-etape6-hote.png) | ![Étape 6 Invité](./captures/sync-etape6-invite.png) |

| Tour 2 après 2ᵉ action — Hôte (`2 pts` / `4 pts`) | Tour 2 après 2ᵉ action — Invité (`2 pts` / `4 pts`) |
| :---: | :---: |
| ![Tour 2 Hôte](./captures/sync-tour2-hote.png) | ![Tour 2 Invité](./captures/sync-tour2-invite.png) |
