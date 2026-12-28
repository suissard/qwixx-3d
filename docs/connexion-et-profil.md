# Connexion QR Wi-Fi & Profil Joueur

Ce document décrit la machine à états d’appairage QR en mode **Multi Wi-Fi** ainsi que la gestion du profil joueur (**Mon profil**, persistance `localStorage`, journal de partie et propagation multijoueur), portés dans l’application React ([`src/net/qrSignal.ts`](../src/net/qrSignal.ts), [`src/net/netSession.ts`](../src/net/netSession.ts), [`src/sim/profile.ts`](../src/sim/profile.ts), [`src/app/GameContext.tsx`](../src/app/GameContext.tsx)) à partir de la référence [`index.html`](../index.html).

---

## 1. Machine à états d’appairage QR Wi-Fi (`createPairingMachine`)

### États (`PAIRING_STATES`)
| État | Libellé affiché | Progression | Rôle |
| :--- | :--- | :---: | :--- |
| `idle` | `Prêt` | `0 %` | État de repos avant démarrage |
| `scan` | `Scan du QR code…` | `20 %` | Caméra ouverte (`QRScanner`) |
| `decodage` | `QR lu` | `45 %` | Extraction du code salle via `extractWifiRoomCode` (`?room=XXXX` ou `XXXX`) |
| `negociation` | `Connexion en cours…` | `75 %` | Initialisation PeerJS + DataChannel + `JOIN`, délai max `12 s` (`PAIRING_NEGOTIATION_TIMEOUT_MS`) |
| `connecte` | `Connecté, préparation de la partie…` | `95 %` | Réception confirmée de `LOBBY_STATE` ou `GAME_STATE` |
| `partie` | `Dans la partie !` | `100 %` | Entrée automatique dans `#wifi-guest-lobby` ou `#game-screen` sans clic supplémentaire |
| `erreur` | `Connexion impossible` | `0 %` | Timeout (`12 s`), QR invalide, salle introuvable, `REJECT` ou coupure |

### Transitions légales (`PAIRING_TRANSITIONS`)
```
idle        -> scan | decodage | erreur
scan        -> decodage | erreur | idle
decodage    -> negociation | erreur | idle
negociation -> connecte | erreur | idle
connecte    -> partie | erreur | idle
partie      -> idle | erreur
erreur      -> scan | decodage | idle
```

### Gestion des échecs et nettoyage anti-orphelins
- Un compteur monotone `NetManager.wifiAttemptId` invalide tout callback tardif d’une ancienne tentative.
- Le minuteur de négociation (`12 000 ms`) et le minuteur de transition (`connectTransitionTimer`) sont annulés à chaque changement d’état ou appel à `cleanupWifiAttemptResources()`.
- Sur échec (`fail()`), annulation (`cancel()`) ou relance (`retry()`), `onCleanup()` ferme `QRScanner`, ferme `wifiHostConn` et détruit `peer` pour qu’aucune connexion WebRTC/PeerJS orpheline ne reste ouverte.
- Depuis `erreur`, le bouton **« Réessayer »** appelle `NetManager.retryWifiPairing()` qui déclenche `pairing.retry()` (`erreur -> scan`) et rouvre le scanner sans recharger la page.

### Retour côté hôte
- `#wifi-host-connection-status` affiche successivement `En attente de joueurs…`, `Connexion d’un joueur en cours…` (`peer.on('connection')`), puis `Joueur connecté : <émoji> <nom>` à la réception de `JOIN`.
- La liste des joueurs du salon affiche `● Joueur connecté` pour chaque invité humain connecté.

---

## 2. Profil joueur (`Mon profil`), persistance et propagation

### Stockage local (`ProfileStore`)
- **Clé `localStorage`** : `qwixx3d.profile.v1` (`PROFILE_STORAGE_KEY`).
- **Format JSON** :
  ```json
  {
    "v": 1,
    "name": "Maman",
    "emoji": "🦊",
    "avatarIdx": 0
  }
  ```
- **Restauration au chargement** (`initProfileFromStorage`) : alimente `SetupState.players[0]`, `SetupState.wifiProfile` et `SetupState.offlineProfile` avant l’affichage de l’écran d’accueil et avant `checkAutoJoinUrlParam()`. Ainsi, un lancement immédiat (« C’EST PARTI ! ») ou un scan QR (`?room=XXXX`) reprend automatiquement le profil enregistré.
- **Mode dégradé (navigation privée stricte)** : tout accès `localStorage` passe par `try/catch` ; si `localStorage` est absent ou lève une exception (`SecurityError`, `QuotaExceededError`), le jeu fonctionne normalement en mémoire sans erreur visible.

### Validation (`validatePlayerName`, `validateEmojiInput`)
- **Nom** : espaces trimés, longueur bornée à `14` caractères (`MAX_PLAYER_NAME_LENGTH`), nom vide ou blanc refusé (repli sur le nom actuel / défaut).
- **Émoji** : grille de 16 choix rapides (`QUICK_EMOJI_CHOICES`) + saisie libre acceptant tout émoji simple ou composé (ZWJ comme `👨‍👩‍👧‍👦`, `🧙‍♀️`, drapeaux `🏳️‍🌈`, modificateurs de teint `👍🏽`, keycaps) jusqu’à 3 grappes graphémiques (`Intl.Segmenter` + `EMOJI_CLUSTER_RE`). Le texte brut, les chiffres seuls et les mélanges texte+émoji sont refusés.

### Protocole réseau (`PROFILE_UPDATE`)
Construit par `buildProfileUpdateMessage` :
```json
{
  "type": "PROFILE_UPDATE",
  "playerId": 1,
  "token": "p_abc123",
  "name": "Sophie",
  "emoji": "🦉",
  "avatarIdx": 4
}
```
- **En salon (avant lancement)** :
  - L’invité envoie `PROFILE_UPDATE` à l’hôte ; l’hôte met à jour `lobbyPeers` (par `token` ou `id`) et rediffuse `LOBBY_STATE`.
  - L’hôte met à jour `lobbyPeers[0]` et rediffuse `LOBBY_STATE`.
- **En cours de partie** :
  - L’invité applique localement sans attendre puis envoie `PROFILE_UPDATE` à l’hôte ; l’hôte valide, applique via `applyProfileUpdateToGame` et diffuse `PROFILE_UPDATE` aux autres appareils (`NetManager.broadcast`).
  - L’identifiant technique du joueur (`player.id` et `player.token`) reste strictement stable : ni `rows`, ni `locks`, ni `penalties` ne sont réinitialisés.
  - Les champs `emoji` et `journal` sont également inclus dans `LOBBY_STATE` et `GAME_STATE` pour les reconnexions.

### Affichage, journal et cas limites
- **Visibilité immédiate** : `renderAll()` met à jour la barre supérieure (`#header-profile-emoji`), le bandeau des joueurs (`#players-strip`), la fiche (`#sheet-player-name`, `#sheet-avatar`), le dock d’action, le podium et le **Journal de la partie** (`#game-journal-section`).
- **Journal dynamique** : les entrées stockent `playerId` et résolvent le nom et l’émoji courants dans `GameState.players`, de sorte qu’un changement de profil en cours de partie reste cohérent sur tout le journal et ajoute une entrée `PROFILE`.
- **Homonymes** : `formatPlayerDisplayName(player, players)` ajoute `#<id+1>` uniquement lorsque deux joueurs partagent le même nom, tout en conservant des `id` et `token` distincts.
- **Changement pendant le tour d’un autre joueur** : `applyProfileUpdateToGame` ne modifie ni `GameState.phase`, ni `activePlayerIdx`, ni `viewingPlayerIdx`, ni `phase1Done`, ni `AIScheduler`.

---

## 3. Roster, reprise d’hébergement (failover) et retour en cours de partie

Porté dans [`src/net/failover.ts`](../src/net/failover.ts), [`src/net/protocol.ts`](../src/net/protocol.ts), [`src/net/netSession.ts`](../src/net/netSession.ts) et [`src/ui/FailoverBanner.tsx`](../src/ui/FailoverBanner.tsx).

### Roster des participants et étanchéité des jetons
- À chaque acceptation de `JOIN` et à chaque diffusion `LOBBY_STATE` / `GAME_STATE`, l’hôte transmet un champ `roster` listant `{ playerId, name, emoji, seat, peerId, isBot, connected, tokenHash }` pour tous les participants, plus `token` **uniquement** sur l’entrée du destinataire.
- Le `peerId` correspond à l’identifiant PeerJS réel du client (`peer.id`), ce qui permet la reprise P2P sans serveur de partie.
- **Aucun jeton d’un autre joueur ne transite jamais en clair** vers les invités. Seule son empreinte SHA-256 (`tokenHash`) figure dans le roster afin qu’un hôte promu puisse authentifier les joueurs qui reviennent ensuite avec leur jeton secret.

### Élection déterministe, `PING`/`PONG` et compteur d’`epoch`
- En cas de perte de l’hôte Wi-Fi en cours de partie (fermeture de connexion / `iceStateChanged`, erreur réseau, ou silence heartbeat > `9 s`), chaque invité disposant d’un `GAME_STATE` autoritaire applique la même règle déterministe (`electNextHost` / `getFailoverCandidateOrder`) :
  - **Candidats** : joueurs humains du roster encore vivants/joignables (sondés par `PING`/`PONG` entre pairs sur leur `peerId` existant).
  - **Ordre** : ordre de tour à partir du siège de l’hôte perdu, en réutilisant directement `getManualPhase1Order` de [`src/sim/rules.ts`](../src/sim/rules.ts).
  - **Promotion** : le premier survivant passe en `MULTI_HOST` (`PROMOTE_TO_HOST`), conserve intégralement son dernier `GAME_STATE` (scores, coches, clôtures, pénalités, journal), reste en écoute sur son propre `peerId`, incrémente `epoch` et diffuse `HOST_CLAIM { epoch, hostPlayerId, hostPeerId, roomCode }`.
- **Anti split-brain (`resolveHostClaim`)** :
  - Tout `HOST_CLAIM` sans `epoch` entier positif ou d’`epoch` inférieur est ignoré.
  - Tout client (y compris un hôte concurrent) recevant un `HOST_CLAIM` d’`epoch` supérieur cède (`STEP_DOWN_TO_GUEST`) et se reconnecte au nouveau `hostPeerId`.
  - À `epoch` égal, l’ordre de tour depuis le siège perdu départage de façon déterministe sur tous les appareils.
- Un invité sans état de partie (en salon avant lancement) ne se promeut jamais. Si aucun pair n’est joignable, retour propre à l’écran d’accueil avec message explicite.

### Rejoindre une partie déjà commencée et persistance `sessionStorage`
- `JOIN` transporte `{ code, token?, playerId?, peerId?, name, emoji?, avatarIdx? }`.
- En cours de partie, l’hôte (initial ou promu) accepte un `JOIN` si et seulement si `token` correspond à un siège humain déjà inscrit (via la table `token → playerId` ou `hashToken(token) === tokenHash`) et actuellement absent (`connected === false`) : il restaure le siège exact, renvoie `GAME_STATE` et rediffuse la reconnexion.
- Refus explicites et distincts (`REJECT`) :
  - `GAME_ALREADY_STARTED` — « La partie a déjà démarré ! » (inconnu, sans jeton valide, ou usurpation de siège),
  - `ROOM_FULL` — « Salon complet (5 joueurs max). »,
  - `ALREADY_CONNECTED` — « Joueur déjà connecté. ».
- **Persistance `sessionStorage`** : chaque client enregistre `{ v: 1, code, token, playerId, hostPeerId, rosterPeerIds, epoch, inGame }` sous la clé versionnée `qwixx3d.roomSession.v1` (accès protégé par `try/catch`).
  - Au rechargement, l’écran d’accueil affiche l’encart **« Reprendre la partie en cours »** ; la reprise tente `hostPeerId`, `qwixx3d-<code>`, puis `rosterPeerIds` dans l’ordre (avec redirection `HOST_CLAIM` si le pair contacté est un invité).
  - En cas d’abandon volontaire (`abandonSession` / bouton « Abandonner » / « Quitter »), le jeton et la session sont effacés.

### Bandeau d’état en jeu (`FailoverBanner`)
- `⚠️ Hôte perdu — en attente de reprise` pendant l’élection ;
- `🔄 Reconnexion à la partie…` pendant la bascule vers le nouvel hôte ;
- `👑 <Nom> reprend l'hébergement` une fois la reprise stabilisée.
- Si le joueur actif est absent en `ROLL` ou `PHASE_2`, l’hôte dispose du bouton **« ⏭️ Passer absent »** (`HOST_SKIP_OFFLINE_TURN`) en complément de **« ⏭️ Passer absents »** en `PHASE_1`.
