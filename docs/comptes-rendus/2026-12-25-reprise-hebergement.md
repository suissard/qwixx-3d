# Compte-rendu — Reprise d’hébergement (failover) et retour en partie démarrée

**Date :** 25 décembre 2026  
**Branche :** `feat/reprise-hebergement`  
**Base :** `main` (60 tests Vitest verts, après fusion du palmarès)

---

## 1. Protocole de reprise d’hébergement

Toute la logique pure (hachage SHA-256 synchrone, construction du roster sans fuite de jeton, élection déterministe, arbitrage `HOST_CLAIM`/`epoch`, persistance `sessionStorage`) est isolée dans [`src/net/failover.ts`](../../src/net/failover.ts) et câblée dans [`src/net/protocol.ts`](../../src/net/protocol.ts), [`src/net/netSession.ts`](../../src/net/netSession.ts), [`src/sim/reducer.ts`](../../src/sim/reducer.ts) et [`src/app/GameContext.tsx`](../../src/app/GameContext.tsx).

### 1.1 Messages réseau

| Message | Direction | Champs principaux | Rôle |
| :--- | :--- | :--- | :--- |
| `JOIN` | Invité / Revenant → Hôte | `{ code?, token?, playerId?, peerId?, name, emoji?, avatarIdx? }` | Inscription en salon ou restauration de siège en partie démarrée ; transporte le `peerId` PeerJS réel du client |
| `LOBBY_STATE` / `GAME_STATE` | Hôte → Invité | `…`, `hostEpoch`, `hostPlayerId`, `hostPeerId`, `roster: RosterEntry[]` | Diffuse l’état courant et la table des participants `{ playerId, name, emoji, seat, peerId, isBot, connected, tokenHash, token? }` |
| `PING` / `PONG` | Pair ↔ Pair | `{ ts, epoch, fromPlayerId?, fromPeerId?, playerId?, peerId?, hostPlayerId?, hostPeerId? }` | Détection de silence hôte (heartbeat) et vérification de vivacité des candidats pendant l’élection |
| `HOST_CLAIM` | Promu → Pairs | `{ epoch, hostPlayerId, hostPeerId, roomCode? }` | Annonce la prise d’hébergement sur le `peerId` du promu ; sert aussi de redirection si un revenant contacte un invité |
| `REJECT` | Hôte → Client | `{ reason, code?: 'GAME_ALREADY_STARTED' \| 'ROOM_FULL' \| 'ALREADY_CONNECTED' \| 'INVALID_ROOM' }` | Refus explicite et distinct sans effet sur l’état de la partie |

### 1.2 Règle d’élection déterministe et détection de présence

Dès qu’un invité en cours de partie Wi-Fi perd l’hôte (fermeture DataChannel / `iceStateChanged`, erreur pair, ou silence heartbeat > `9 s`), chaque client exécute la même procédure :

1. **Garde d’état autoritaire** : un invité sans `GAME_STATE` valide (`screen !== 'GAME'` ou `< 2` joueurs, par exemple encore en salon) **ne se promeut jamais** ; il retourne proprement à l’accueil.
2. **Candidats éligibles** (`getFailoverCandidateOrder` / `electNextHost`) :
   - Les entrées du `roster` sont triées par `seat` (jamais par ordre d’arrivée réseau).
   - L’ordre de priorité réutilise directement **`getManualPhase1Order(sortedRoster, lostHostSeat)`** de [`src/sim/rules.ts`](../../src/sim/rules.ts) :
     - 3 joueurs, hôte perdu au siège 0 → ordre `[1, 2]` → **siège 1** reprend ;
     - 3 joueurs, hôte perdu au siège 2 → ordre `[0, 1]` → **siège 0** reprend.
   - Les bots (`isBot: true`) et les pairs sans `peerId` sont exclus.
3. **Sonde `PING`/`PONG` entre invités** :
   - Chaque invité garde son instance `Peer` ouverte avec `peer.on('connection')` actif dès l’entrée dans la salle.
   - Le premier candidat survivant dans l’ordre de tour se promeut immédiatement.
   - Les candidats de rang inférieur sondent le candidat prioritaire devant eux par `PING` (`failoverProbeTimeoutMs = 2500 ms`). Si ce candidat répond `PONG` ou diffuse `HOST_CLAIM`, ils se reconnectent à lui ; s’il est injoignable (`peer-unavailable` ou timeout), ils le marquent absent et ré-exécutent `electNextHost` jusqu’à convergence.
   - Un délai global (`failoverReconnectTimeoutMs = 8000 ms`) garantit un retour propre à l’accueil avec message explicite si aucun pair n’est joignable (aucun écran figé).
4. **Promotion (`PROMOTE_TO_HOST`)** :
   - Le promu conserve **intégralement** son dernier `GAME_STATE` (scores, coches, clôtures, pénalités, dés, phase — une phase `ROLLING` interrompue est ramenée proprement à `ROLL` pour éviter tout blocage), bascule en `MULTI_HOST`, incrémente `epoch`, reste en écoute sur son propre `peerId` et diffuse `HOST_CLAIM`.
   - Si le joueur actif se trouve déconnecté (par exemple l’ancien hôte parti pendant son tour), le nouvel hôte dispose de **« ⏭️ Passer absents »** en Action 1 et **« ⏭️ Passer absent »** (`HOST_SKIP_OFFLINE_TURN`) en lancer / Action 2 pour poursuivre sans blocage.

### 1.3 Gestion de l’`epoch` (unicité de l’hôte)

`resolveHostClaim(current, incoming, roster, lostHostSeat)` empêche deux hôtes simultanés :
- **Claim sans `epoch` entier positif** : toujours ignoré.
- **`incoming.epoch > current.epoch`** : accepté ; un client — même déjà promu `HOST` — **cède immédiatement** (`STEP_DOWN_TO_GUEST`), ferme ses connexions invitées de l’ancien mandat et se reconnecte au nouveau `hostPeerId`.
- **`incoming.epoch < current.epoch`** : ignoré (l’hôte légitime renvoie son propre `HOST_CLAIM` pour faire céder l’ancien prétendant).
- **`incoming.epoch === current.epoch`** (course simultanée) : départage déterministe par rang dans `getManualPhase1Order(roster, lostHostSeat)`, strictement identique sur tous les clients.

---

## 2. Sécurité des jetons et périmètre non sécurisé

### Ce qui est sécurisé
- **Aucune fuite de jeton** : `buildRosterForRecipient(peers, recipientPlayerId)` n’inclut `token` **que** sur l’entrée du destinataire ; tous les autres joueurs ne reçoivent que `tokenHash` (empreinte SHA-256 préfixée `qwixx3d:token:v1:`). Vérifié sur le JSON brut des messages `LOBBY_STATE` et `GAME_STATE`.
- **Authentification après changement d’hôte** : le nouvel hôte promu n’a jamais reçu les jetons en clair des autres joueurs, mais vérifie `hashToken(msg.token) === entry.tokenHash` lorsque les invités ou l’ancien hôte reviennent via `JOIN`, puis alimente sa table locale `token → playerId`. Présenter `tokenHash` comme jeton échoue (`hashToken(tokenHash) !== tokenHash`).
- **Anti-usurpation et doublon de siège** :
  - Un `JOIN` sans jeton valide sur une partie démarrée renvoie `REJECT` (`GAME_ALREADY_STARTED` — « La partie a déjà démarré ! ») sans modifier l’état.
  - Un `JOIN` avec un `playerId` ne correspondant pas au jeton est rejeté.
  - Un `JOIN` pour un siège déjà connecté ailleurs renvoie `REJECT` (`ALREADY_CONNECTED` — « Joueur déjà connecté. ») sans expulser le joueur en ligne.
- **Effacement à l’abandon volontaire** : quitter la partie ou cliquer sur « Abandonner » appelle `abandonSession()`, effaçant la clé `qwixx3d.roomSession.v1` et le jeton de `sessionStorage`. Tout accès `sessionStorage` est protégé par `try/catch`.

### Ce qui n’est pas sécurisé (assumé en modèle P2P familial)
- **Confiance envers l’hôte courant** : comme dans l’architecture initiale, l’hôte (initial ou promu) exécute le moteur autoritaire en local ; un joueur qui modifie son propre navigateur alors qu’il devient hôte pourrait altérer l’état qu’il diffuse.
- **Stockage navigateur (`sessionStorage`)** : protège contre l’usurpation entre appareils distincts, mais reste accessible au code JavaScript exécuté dans le même onglet (pas d’authentification serveur ni de cookies `HttpOnly`).
- **Signalisation PeerJS** : la découverte par `peerId` repose sur le serveur de signalisation PeerJS public (non authentifié cryptographiquement au niveau du broker).

---

## 3. Limites connues

1. **Absence de serveur de persistance** : l’état de la partie n’existe que chez les pairs en ligne. Si tous les joueurs quittent en même temps — ou si le promu quitte lui aussi alors qu’aucun autre joueur joignable ne détient le `GAME_STATE` — la reprise échoue proprement avec retour à l’accueil.
2. **Durée de vie de `sessionStorage`** : selon la spécification navigateur, `sessionStorage` survit au rechargement de page et à la navigation dans le même onglet (ou à une restauration d’onglet fermé), mais n’est pas partagé entre deux onglets neufs distincts.
3. **Mode LAN Hors-Ligne (`OFFLINE`)** : sans serveur de signalisation PeerJS, la reprise automatique d’hébergement ne s’applique qu’au mode **En ligne (Wi-Fi / PeerJS)** ; en mode Hors-Ligne, une coupure hôte renvoie proprement à l’écran de choix hors-ligne.
4. **Hôte absent pendant son propre tour** : la partie ne bloque jamais grâce au bouton « ⏭️ Passer absent », mais ce passage avance simplement le tour sans appliquer de pénalité automatique au joueur absent.

---

## 4. Preuves de vérification

### 4.1 Tests automatisés (70 tests Vitest verts, 20 fichiers, 0 connexion PeerJS réelle)

- **[`src/test/net.failover.test.ts`](../../src/test/net.failover.test.ts)** (9 tests sur `FakePeerNetwork` + `FakeTimers`) :
  1. **Élection déterministe** : 3 joueurs, hôte siège 0 → siège 1 ; hôte siège 2 → siège 0 ; ordre permuté identique ; saut d’un siège mort ; exclusion des bots.
  2. **Claim / epoch** : claim sans epoch ou `NaN` ignoré, epoch inférieur ignoré, epoch supérieur fait céder l’hôte courant, départage déterministe à epoch égal, cession et reconnexion complète sur `FakePeerNetwork`.
  3. **Reprise d’état & garde anti-promotion** : scores et croix du dernier `GAME_STATE` conservés à l’identique ; un invité en salon sans `GAME_STATE` ne se promeut jamais.
  3-bis. **Détection de silence / double bascule** : bascule jusqu’en `epoch = 2` avec zéro timer/pair résiduel.
  4. **Rejoin valide après changement d’hôte** : l’ancien hôte recharge avec son `sessionStorage`, clique « Reprendre la partie », se reconnecte au nouvel hôte promu via `rosterPeerIds`, retrouve son siège 0, ses croix et continue à jouer.
  5. **Rejoin invalide** : token inconnu (`GAME_ALREADY_STARTED`), token absent, siège déjà connecté (`ALREADY_CONNECTED`), et usurpation via `tokenHash` tous rejetés sans aucun effet sur l’état.
  6. **Étanchéité des tokens** : inspection du JSON brut de tous les `GAME_STATE` et `roster` reçus par Bob et Chloé → aucun jeton étranger présent.
  7. **Persistance `sessionStorage`** : écriture/relecture `qwixx3d.roomSession.v1`, effacement sur `abandonSession()`, aucune exception lorsque le stockage lève (`SecurityError` / `QuotaExceededError`).
  8. **Échec propre sans blocage** : reprise lorsque tous les pairs sont morts → état erreur lisible, zéro pair/connexion/timer orphelin.
- **[`src/test/app.failover.test.tsx`](../../src/test/app.failover.test.tsx)** (1 test d’intégration React complet à 3 arbres `GameProvider` isolés) : vérifie le parcours complet 3 joueurs avec `FailoverBanner`, `WifiSetupPanel` (« Reprendre la partie en cours »), `PlayerStatusStrip`, `Scorecard` et `ActionDock`.
- **Non-régression** : tous les 60 tests préexistants (protocole, autorité hôte, reconnexion, palmarès, arbitrage, saisie, layout mobile, `?selftest=1`) restent 100 % verts.

### 4.2 Vérification manuelle réelle sur 3 profils Chromium distincts (PeerJS réel)

**Procédure exécutée** : 3 instances Chromium sans tête totalement isolées (3 dossiers `--user-data-dir` distincts, 3 ports CDP distincts `9331`/`9332`/`9333`) connectées à un serveur Vite local (`http://127.0.0.1:5194/`) via le serveur de signalisation PeerJS réel.  
*Note technique transparente sur l’étape 2/4* : pour tester dans un même scénario la perte brutale de l’hôte (étape 2) puis le rechargement de son onglet avec `sessionStorage` intact (étape 4), l’onglet d’Alice est déchargé vers `about:blank` à l’étape 2 (ce qui déclenche `beforeunload` → `session.dispose()`, détruit son pair PeerJS et coupe ses canaux WebRTC), puis rechargé sur l’URL de l’application à l’étape 4.

**Salle créée sur PeerJS réel : `8549`** (Alice siège 0 hôte, Bob siège 1, Chloé siège 2).

#### Relevés texte observés étape par étape

1. **Étape 1 — Partie lancée à 3, une coche chacun (`red:8`, valeur 10)** :
   - **Alice** : `🌐 8549` — `🦊Alice (Moi)🎲1 pts`, `🦊Bob 1 pts`, `🦊Chloé 1 pts` (`Terminer le tour →`)
   - **Bob** : `🌐 8549` — `🦊Alice🎲1 pts`, `🦊Bob (Moi) 1 pts`, `🦊Chloé 1 pts` (`🎨 🦊 Alice joue Blanc + Couleur...`)
   - **Chloé** : `🌐 8549` — `🦊Alice🎲1 pts`, `🦊Bob 1 pts`, `🦊Chloé (Moi) 1 pts` (`🎨 🦊 Alice joue Blanc + Couleur...`)
2. **Étape 2 — Départ de l’hôte (Alice) → reprise automatique par Bob** :
   - **Bandeau Bob** : **`👑 Bob reprend l'hébergement`** — Pastilles : `🦊Alice⚠️1 pts`, `🦊Bob (Moi) 1 pts`, `🦊Chloé 1 pts` — Dock : `🎨 🦊 Alice joue Blanc + Couleur... ⏭️ Passer absent`
   - **Bandeau Chloé** : **`👑 Bob reprend l'hébergement`** — Pastilles : `🦊Alice⚠️1 pts`, `🦊Bob 1 pts`, `🦊Chloé (Moi) 1 pts`
   - Les deux invités désignent bien le **même nouveau porteur** (`Bob`).
3. **Étape 3 — Poursuite de la partie (Bob passe le tour absent d’Alice, lance le tour 2, Chloé coche `red:9` côté invité)** :
   - **Bob (nouvel hôte)** : `🦊Alice⚠️1 pts`, `🦊Bob (Moi) 1 pts`, **`🦊Chloé✅3 pts`** (`⏭️ Passer les dés blancs (1/3)`)
   - **Chloé (invitée)** : `🦊Alice⚠️1 pts`, `🦊Bob 1 pts`, **`🦊Chloé (Moi)✅3 pts`** (`✅ Validé ! En attente (1/3)...`)
   - L’état converge à l’identique entre le nouvel hôte et l’invitée.
4. **Étape 4 — Rechargement de l’onglet d’Alice (ancienne hôte)** :
   - Sur l’accueil, Alice voit immédiatement l’encart : **`Reprendre la partie en cours — Salle 8549 • Siège #1 — 🔄 Reprendre la partie / ✕ Abandonner`**.
   - Après clic sur **« 🔄 Reprendre la partie »**, Alice se reconnecte à Bob (le nouvel hôte, via `rosterPeerIds`) et retrouve son siège exact :
     - **Alice** : `🌐 8549` — **`🦊Alice (Moi) 1 pts`** (sa coche rouge `10` intacte), `🦊Bob 1 pts`, `🦊Chloé✅3 pts` (`⏭️ Passer les dés blancs (1/3)`)
     - **Bob & Chloé** : l’icône `⚠️` disparaît sur `🦊Alice` (reconnectée), scores identiques `1 / 1 / 3 pts`.
5. **Auto-test `?selftest=1` dans le navigateur** :
   - **`✅ 24 / 24 tests réussis (227 ms)`**
   - **Erreurs console / `pageerror`** : `0` chez Alice, `0` chez Bob, `0` chez Chloé.

#### Captures d’écran

| Étape 2 — Bob (promu hôte) | Étape 2 — Chloé (invitée, même porteur) |
| :---: | :---: |
| ![Étape 2 Bob](./captures/failover-etape2-bob.png) | ![Étape 2 Chloé](./captures/failover-etape2-chloe.png) |

| Étape 3 — Bob après coche de Chloé (`3 pts`) | Étape 3 — Chloé (`3 pts`) |
| :---: | :---: |
| ![Étape 3 Bob](./captures/failover-etape3-bob.png) | ![Étape 3 Chloé](./captures/failover-etape3-chloe.png) |

| Étape 4 — Accueil Alice rechargée (encart Reprise) | Étape 4 — Alice revenue sur son siège (`1 pts`) |
| :---: | :---: |
| ![Étape 4 Accueil Alice](./captures/failover-etape4-alice-resume.png) | ![Étape 4 Alice restaurée](./captures/failover-etape4-alice-restored.png) |
