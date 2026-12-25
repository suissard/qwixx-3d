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
