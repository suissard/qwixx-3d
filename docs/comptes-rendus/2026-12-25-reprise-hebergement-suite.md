# Compte-rendu — Suite reprise d’hébergement : déblocage de la partie après promotion

**Date :** 25 décembre 2026  
**Branche :** `feat/reprise-hebergement`  
**Point de départ :** commit `216e5c1` (7 commits sur `main`, 70 tests verts)

---

## 1. Causes exactes identifiées (fichiers et lignes d’origine)

La reproduction réelle à 3 joueurs sur 2 navigateurs séparés (Navigateur 1 : `Maman #1` hôte ; Navigateur 2 : onglet 1 `Maman #2` invité 1 + onglet 2 `Maman #3` invité 2, tour de `Maman #3`) a reproduit exactement le symptôme : après départ de l’hôte, l’élection converge sur `👑 Maman #2 reprend l'hébergement`, puis le clic de `Maman #3` sur **« 🎲 LANCER LES DÉS ! »** laisse la partie figée sans aucun dé même après 10 s.

L’instruction complète du code et la reproduction en Chromium réel ont mis en évidence **quatre causes conjuguées** :

1. **Tirage physique 3D bloqué par `requestAnimationFrame` lorsque l’onglet de l’hôte promu est en arrière-plan** — [`src/three/diceArenaController.ts:154-160`](../../src/three/diceArenaController.ts), `:253-299` (`roll()`), `:807-838` (`update()`).
   - Quand `Maman #3` clique « 🎲 LANCER LES DÉS ! », `REQUEST_ROLL` atteint bien `Maman #2` qui bascule en `ROLLING` (`START_ROLL`) et appelle `DiceArenaController.roll()`.
   - Cependant, dans un scénario à 2 navigateurs pour 3 joueurs (ou sur mobile quand l’onglet du nouvel hôte est masqué), `document.visibilityState === 'hidden'` suspend `requestAnimationFrame`.
   - Or, l’avancement physique Cannon-es (`this.world.step`) **et** le garde-fou de stabilisation (`elapsed > 2300`) ne s’exécutaient **que** dans la boucle `requestAnimationFrame`. Résultat : `onSettled` (`FINISH_ROLL`) ne se déclenchait jamais, figeant indéfiniment la partie sur tous les écrans.

2. **Fermeture synchrone de l’ancienne connexion hôte avant détachement dans `reconnectGuestToNewHost()`** — [`src/net/netSession.ts:1592-1610`](../../src/net/netSession.ts).
   - `this.wifiHostConn?.close()` était appelé **avant** de mettre `this.wifiHostConn = null` ou d’assigner la nouvelle connexion.
   - Si un `HOST_CLAIM` arrivait avant la détection locale de coupure, `oldConn.on('close')` voyait `this.wifiHostConn === oldConn` et relançait `handleGuestDisconnectedFromHost()` → `beginHostFailover()`, entrant en course avec la reconnexion vers le promu.
   - De plus, `reconnectGuestToNewHost()` n’avait aucun délai maximal (`reconnectTimer`) et `handleGuestPeerError()` (`:1136`) sur `peer-unavailable` ne signalait pas d’état d’erreur explicite avec bouton « Réessayer ».

3. **Durcissement par pair actif (`activePeerId`) absent sur le traitement des messages de jeu côté hôte + fenêtre asynchrone React après promotion** — [`src/net/netSession.ts:624-627`](../../src/net/netSession.ts) (`isInHostGame`), `:1368-1420` (`promoteSelfToHost`), `:2216-2266` (`JOIN`), `:2368-2401` (`REQUEST_ROLL`, `P1_PICK`, `P1_CONFIRM`, `P2_PICK`, `P2_CONFIRM`, `LOCK_LOSER_ALT`).
   - `InternalLobbyPeer` ne suivait pas `activePeerId` (et `PeerConnectionLike` n’exposait pas `conn.peer`). Les messages de jeu n’étaient pas filtrés par connexion/pair actif (`lobbySender.adapter === adapter` et `activePeerId`), et `isInHostGame()` ne tenait pas compte de la fenêtre entre `promoteSelfToHost()` et le rendu React de `PROMOTE_TO_HOST`.

4. **Bandeau de reprise permanent et absence de détection d’échec côté invité** — [`src/net/netSession.ts:1414-1420`](../../src/net/netSession.ts), `:2530-2540`, [`src/ui/FailoverBanner.tsx`](../../src/ui/FailoverBanner.tsx), [`src/app/GameContext.tsx:560-572`](../../src/app/GameContext.tsx).
   - Le bandeau `👑 X reprend l'hébergement` restait affiché en permanence tant qu’on ne cliquait pas sur `✕`.
   - Un invité en échec de reconnexion n’avait pas d’état explicite `RECONNECT_FAILED` ni de bouton « Réessayer », et un clic sur « Lancer » hors ligne était silencieusement ignoré.

---

## 2. Corrections apportées

1. **Durcissement `activePeerId` & cycle de reconnexion** (`0f832e9`, `f228915`) :
   - [`src/net/transport.ts`](../../src/net/transport.ts) & [`src/net/fakeTransport.ts`](../../src/net/fakeTransport.ts) : exposition de `readonly peer?: string` sur `PeerConnectionLike` (`PeerJsConnectionAdapter` et `FakeDataConnection`).
   - [`src/net/netSession.ts`](../../src/net/netSession.ts) :
     - Suivi explicite de `activePeerId` sur chaque pair (réinitialisé à `''` pour les autres joueurs dans `promoteSelfToHost()`, mis à jour dès l’acceptation du `JOIN` avec le `peerId` réel de la connexion, effacé à la déconnexion).
     - Filtrage strict par pair actif (`lobbySender.connected && lobbySender.adapter === adapter && lobbySender.activePeerId === adapter.peerId`) sur tous les messages de jeu (`REQUEST_ROLL`, `P1_PICK`, `P1_CONFIRM`, `P2_PICK`, `P2_CONFIRM`, `LOCK_LOSER_ALT`, `PROFILE_UPDATE`) : un pair non reconnecté ou zombie est ignoré, tout en acceptant immédiatement le pair légitime reconnecté après promotion.
     - Détachement systématique `const oldConn = this.wifiHostConn; this.wifiHostConn = null;` avant `oldConn?.close()` dans `reconnectGuestToNewHost()` et `beginHostFailover()`.
     - Ajout d’un `reconnectTimer` borné dans `reconnectGuestToNewHost()`, de l’état `guestConnectedToHost` et de `handleGuestReconnectFailed()` sur `peer-unavailable` / erreur / timeout, exposant un bandeau `RECONNECT_FAILED` (`retryable: true`) et la méthode `retryHostReconnect()`.
     - Tolérance aux sondes `PING`/`PONG` asymétriques (`epoch === hostEpoch`) afin de ne pas déclarer mort prématurément un candidat prioritaire vivant.
     - Disparition automatique du bandeau `HOST_PROMOTED` dès la reprise effective du jeu (`ROLL_START` / `PHASE_1_START`) ou après stabilisation (`failoverBannerAutoDismissMs = 4500 ms`) lorsque les survivants sont reconnectés.

2. **Tirage autoritaire des dés résilient aux onglets en arrière-plan** (`9d64c47`) :
   - [`src/three/diceArenaController.ts`](../../src/three/diceArenaController.ts) : ajout d’un chien de garde `setTimeout` (`scheduleRollWatchdog()`) nettoyé dans `finishLocalRoll()` et `dispose()`. Lorsque `document.visibilityState === 'hidden'` ou que `requestAnimationFrame` est suspendu (> 300 ms), la simulation physique Cannon-es avance par paliers bornés sur l’hôte autoritaire, diffuse les poses et résout le tirage (`onFinal` + `onSettled`) sans jamais faire confiance aux invités.

3. **Interface explicite d’échec de reconnexion et bouton « Réessayer »** (`2a2ceca`) :
   - [`src/ui/FailoverBanner.tsx`](../../src/ui/FailoverBanner.tsx) : style d’alerte `error` (`role="alert"`) et bouton `#btn-retry-failover-reconnect` **« 🔄 Réessayer »**.
   - [`src/app/GameContext.tsx`](../../src/app/GameContext.tsx) & [`src/App.tsx`](../../src/App.tsx) : câblage de `retryHostReconnect` et garde sur les actions invité (`requestRoll`, `confirmPhase1`, `confirmPhase2`) affichant un toast explicite au lieu d’un silence si le lien hôte est rompu.

---

## 3. Tests ajoutés (`5cc2530`)

Six nouveaux tests (passage de **70** à **76** tests Vitest verts sur `FakePeerNetwork` + `FakeTimers`, zéro connexion PeerJS réelle, zéro timer/pair orphelin) :

- [`src/test/net.failover.test.ts`](../../src/test/net.failover.test.ts) :
  - **Test 9** : après promotion, l’invité survivant se reconnecte au `peerId` du promu (`JOIN` accepté, `activePeerId` mis à jour pour l’invité reconnecté, `''` pour l’absent) et le bandeau disparaît après convergence.
  - **Test 10** : reproduction exacte du scénario (`Maman #1/#2/#3`, tour de `Maman #3`) — `REQUEST_ROLL` de l’invité reconnecté déclenche le lancer chez l’hôte promu (`ROLLING` → `FINISH_ROLL`), les dés définis sont rediffusés à l’identique et le bandeau disparaît dès la reprise.
  - **Test 11** : coches d’invité après reprise (`P1_PICK`, `P1_CONFIRM`, `P2_CONFIRM`) mettant à jour les grilles et les scores à l’identique des deux côtés.
  - **Test 12** : durcissement par `activePeerId` — un `REQUEST_ROLL` ou `P1_CONFIRM` envoyé par un pair non reconnecté ou depuis une connexion zombie (même avec un token valide) est ignoré par l’hôte promu, alors que la vraie connexion active passe.
  - **Test 13** : échec de reconnexion (`peer-unavailable`) → `guestConnectedToHost === false`, bandeau `RECONNECT_FAILED` (`tone: 'error'`, `retryable: true`) sans blocage silencieux, puis rétablissement via `retryHostReconnect()`.
- [`src/test/app.failover.test.tsx`](../../src/test/app.failover.test.tsx) :
  - Complément du scénario React 3 joueurs : vérification que le bandeau `HOST_PROMOTED` disparaît dès la reprise du jeu (lancer de Chloé).
  - **Nouveau test UI** : vérification de l’affichage du bandeau `RECONNECT_FAILED` (`role="alert"`) et du bouton cliquable **« 🔄 Réessayer »** (`#btn-retry-failover-reconnect`).

---

## 4. Vérification manuelle réelle (2 navigateurs Chromium séparés, PeerJS réel)

**Configuration** : 2 instances Chromium distinctes (sans aucun drapeau désactivant le throttling d’onglet en arrière-plan) connectées au serveur Vite local et au broker PeerJS réel :
- **Navigateur 1** : `Maman #1` (hôte, siège 0).
- **Navigateur 2** : onglet 1 = `Maman #2` (invité 1, siège 1), onglet 2 = `Maman #3` (invité 2, siège 2, onglet au premier plan).
- **Salle créée** : `2383`. Tour initial : `Maman #3`.

### Relevés texte avant / après

1. **Avant départ de l’hôte** :
   - `Maman #1 (hôte, vis=visible)` : `Tour de Maman #3 • À lancer` | dock `⏳ Au tour de 🦊 Maman #3 de lancer...` | pastilles `🦊Maman #1 (Moi) 0 pts`, `🦊Maman #2 0 pts`, `🦊Maman #3🎲 0 pts`
   - `Maman #2 (invité 1, vis=hidden)` : `Tour de Maman #3 • À lancer` | dock `⏳ Au tour de 🦊 Maman #3 de lancer...` | pastilles `🦊Maman #1 0 pts`, `🦊Maman #2 (Moi) 0 pts`, `🦊Maman #3🎲 0 pts`
   - `Maman #3 (invité 2, vis=visible)` : `Tour de Maman #3 • À lancer` | dock `🎲 LANCER LES DÉS !` | pastilles `🦊Maman #1 0 pts`, `🦊Maman #2 0 pts`, `🦊Maman #3 (Moi)🎲 0 pts`

2. **Après départ de l’hôte (`about:blank`, `t+0.7 s`)** :
   - `Maman #2 (promue hôte, vis=hidden)` : bandeau **`👑 Maman #2 reprend l'hébergement`** | `Tour de Maman #3 • À lancer` | `🦊Maman #1⚠️ 0 pts`, `🦊Maman #2 (Moi) 0 pts`, `🦊Maman #3🎲 0 pts`
   - `Maman #3 (invité 2, vis=visible)` : bandeau **`👑 Maman #2 reprend l'hébergement`** | `Tour de Maman #3 • À lancer` | dock `🎲 LANCER LES DÉS !` | `🦊Maman #1⚠️ 0 pts`, `🦊Maman #2 0 pts`, `🦊Maman #3 (Moi)🎲 0 pts`

3. **`Maman #3` clique « 🎲 LANCER LES DÉS ! » (avec `Maman #2` en onglet arrière-plan `vis=hidden`)** :
   - Dés stabilisés en **`3.2 s`** sur les deux navigateurs ; **bandeau de reprise disparu (`null`)** sur les deux :
   - `Maman #2 (promue, vis=hidden)` : `Action 1 • Dés blancs (Simultané)` | dés `3+4= 7` et couleurs `6 1 1 4` | dock `⏭️ Passer les dés blancs (0/3)`
   - `Maman #3 (invité 2, vis=visible)` : `Action 1 • Dés blancs (Simultané)` | dés `3+4= 7` et couleurs `6 1 1 4` | dock `⏭️ Passer les dés blancs (0/3)`

4. **Tour complet joué (Action 1 + Action 2 + fin de tour)** :
   - Action 1 : `Maman #3` coche `red:5` (7) et valide ; `Maman #2` coche `red:5` (7), valide et clique `⏭️ Passer absents` → passage en `Action 2 • Maman #3 (Blanc + Couleur)`, scores `0 / 1 / 1 pts` identiques des deux côtés.
   - Action 2 : `Maman #3` coche `red:7` (9 = blanc 3 + rouge 6) et valide la fin du tour → passage au tour suivant (`Tour de Maman #1 • À lancer`) :
   - **`Maman #2 (promue)`** : `🦊Maman #1⚠️ 0 pts ❌ 0/4 🔒0` | `🦊Maman #2 (Moi) 1 pts ❌ 0/4 🔒0` | `🦊Maman #3 3 pts ❌ 0/4 🔒0` | dock `⏳ Au tour de 🦊 Maman #1 de lancer... ⏭️ Passer absent`
   - **`Maman #3 (invité 2)`** : `🦊Maman #1⚠️ 0 pts ❌ 0/4 🔒0` | `🦊Maman #2 1 pts ❌ 0/4 🔒0` | `🦊Maman #3 (Moi) 3 pts ❌ 0/4 🔒0` | dock `⏳ Au tour de 🦊 Maman #1 de lancer...`
   - **Convergence des scores** : `0 / 1 / 3 pts` strictement identiques sur les deux survivants.
   - **Erreurs console / exception** : `0` chez `Maman #2`, `0` chez `Maman #3`.
