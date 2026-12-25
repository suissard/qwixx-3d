# Compte-rendu — Portage du mode multijoueur dans l’application React

**Date :** 24 décembre 2026  
**Branche :** `feat/react-vite`  
**Référence :** [`index.html`](../../index.html) (version mono-fichier intacte, `git diff main -- index.html` = 0 ligne)

---

## 1. Ce qui a été porté

L’intégralité du mode multijoueur de `index.html` a été portée dans l’application React + Vite + TypeScript strict, sans aucune nouvelle dépendance npm (`peerjs`, `qrcode`, `jsqr`, `lz-string` étaient déjà présents dans `package.json`) et sans modifier aucune règle du jeu ni aucun texte français.

### 1.1 Couche réseau (`src/net/`)
- **Réutilisation directe de [`src/net/qrSignal.ts`](../../src/net/qrSignal.ts)** : aucune réécriture de la compression SDP (`compressSignal` / `decompressSignal`), de la génération de matrice QR avec garde version 23 (`buildQrMatrix`), de l’extraction de code salle (`extractWifiRoomCode`) ni de la machine à états d’appairage (`createPairingMachine`, `PAIRING_STATES`).
- **[`src/net/protocol.ts`](../../src/net/protocol.ts)** : portage fidèle du protocole filaire existant — mêmes noms de types et mêmes champs (`JOIN`, `REJECT`, `LOBBY_STATE`, `REQUEST_ROLL`, `P1_CONFIRM`, `P2_PICK`, `P2_CONFIRM`, `LOCK_LOSER_ALT`, `PROFILE_UPDATE`, `DICE_FRAME`, `DICE_FINAL`, `GAME_STATE` et ses événements `GAME_START`, `ROLL_START`, `PHASE_1_START`, `LOCK`, `PHASE_2_START`, `PENALTY`, `NEXT_TURN`, `VICTORY`), sérialisation/désérialisation normalisée et génération SVG QR (`buildQrSvgString`) à partir de `buildQrMatrix`.
- **[`src/net/transport.ts`](../../src/net/transport.ts)** : abstraction injectable (`PeerFactory`, `PeerLike`, `PeerConnectionLike`, `TimerApi`) + adaptateur PeerJS réel (`createPeerJsFactory`) avec identifiant hôte `qwixx3d-XXXX` (jusqu’à 5 tentatives sur `unavailable-id`) et identifiant invité aléatoire (`new Peer(undefined, ...)`).
- **[`src/net/fakeTransport.ts`](../../src/net/fakeTransport.ts)** : simulateur PeerJS déterministe en mémoire (`FakePeerNetwork`, `FakeTimers`) avec compteurs de ressources actives (`activePeers`, `activeConnections`, `activeTimers`) permettant de tester tous les scénarios réseau en CI sans réseau, sans hasard et sans attente.
- **[`src/net/netSession.ts`](../../src/net/netSession.ts)** : portage complet de `NetManager` sans couplage DOM — gestion unifiée **Multi Wi-Fi (PeerJS)** et **Hors-Ligne (Double QR WebRTC P2P)**, salons hôte/invité, ajout/retrait d’IA dans le salon, gestion des cas dégradés (déconnexion, reconnexion par `token`, timeout 12 s, code invalide, salle pleine, partie déjà lancée, PeerJS indisponible avec le message exact « PeerJS indisponible sans Internet. Passez sur l'onglet ✈️ Hors-Ligne ! »), et nettoyage garanti par `dispose()` / `disconnect()`.

### 1.2 Autorité de l’hôte dans le moteur pur (`src/sim/`)
- **[`src/sim/types.ts`](../../src/sim/types.ts), [`src/sim/rules.ts`](../../src/sim/rules.ts), [`src/sim/reducer.ts`](../../src/sim/reducer.ts)** :
  - L’hôte (`MULTI_HOST`) exécute exclusivement les validations de règles (`START_MULTI_HOST_GAME`, `HOST_PROCESS_P1_CONFIRM`, `HOST_SKIP_OFFLINE_P1`, `HOST_SET_P2_PICK`, `HOST_PROCESS_P2_CONFIRM`, `HOST_SET_PLAYER_CONNECTED`, `APPLY_LOCK_LOSER_ALT`) et rediffuse l’état autoritaire `GAME_STATE`.
  - L’invité (`MULTI_GUEST`) n’évalue aucune règle métier : il envoie des intentions (`REQUEST_ROLL`, `P1_CONFIRM`, `P2_PICK`, `P2_CONFIRM`, `LOCK_LOSER_ALT`, `PROFILE_UPDATE`) et applique uniquement l’état reçu via `APPLY_REMOTE_GAME_STATE`.
  - Le clonage profond de `buildGameStatePayload` garantit l’absence de référence partagée.

### 1.3 Synchronisation 3D (`src/three/`)
- **[`src/three/diceArenaController.ts`](../../src/three/diceArenaController.ts) et [`src/three/DiceArena3D.tsx`](../../src/three/DiceArena3D.tsx)** : diffusion temps réel des poses 3D (`DICE_FRAME` à ~30 fps pendant le lancer de l’hôte, puis `DICE_FINAL`) et interpolation fluide côté invité (`startRemoteRoll`, `applyRemoteFrames`, `finishRemoteRoll`) via un pont impératif sans re-rendus React à 30 fps.

### 1.4 Interface utilisateur & cycle de vie (`src/ui/`, `src/app/`)
- **[`src/ui/WifiSetupPanel.tsx`](../../src/ui/WifiSetupPanel.tsx)** : remplacement complet du bandeau d’attente par les 4 sous-vues de `index.html` (`CHOICE`, `PAIRING` avec barre de progression et 4 jalons `1. Scan` → `4. Prêt`, `HOST_LOBBY` avec code à 4 chiffres, QR SVG, bouton copier, statut de connexion en direct et ajout d’IA, `GUEST_LOBBY`).
- **[`src/ui/OfflineSetupPanel.tsx`](../../src/ui/OfflineSetupPanel.tsx)** : portage des 4 sous-vues Hors-Ligne Double QR (`CHOICE`, `HOST_VIEW`, `GUEST_ANSWER`, `GUEST_LOBBY`) partageant [`src/ui/LobbyPeerList.tsx`](../../src/ui/LobbyPeerList.tsx) et [`src/ui/QrCodeSvg.tsx`](../../src/ui/QrCodeSvg.tsx).
- **[`src/ui/QrScannerModal.tsx`](../../src/ui/QrScannerModal.tsx) et [`src/ui/PasteCodeModal.tsx`](../../src/ui/PasteCodeModal.tsx)** : lecteur caméra `getUserMedia` + `jsQR` (avec arrêt garanti des pistes vidéo et `requestAnimationFrame` à la fermeture) et repli manuel copier/coller.
- **Écrans de partie** : badge réseau `#net-mode-badge` dans [`GameHeader.tsx`](../../src/ui/GameHeader.tsx), bandeau des joueurs distants et pénalités (`⚠️` si déconnecté, `(Moi)`) dans [`PlayerStatusStrip.tsx`](../../src/ui/PlayerStatusStrip.tsx), aperçu fiche adverse `#peek-banner` dans [`Scorecard.tsx`](../../src/ui/Scorecard.tsx), dock simultané Phase 1 avec bouton hôte `⏭️ Passer absents` dans [`ActionDock.tsx`](../../src/ui/ActionDock.tsx), attente de relance hôte dans [`VictoryModal.tsx`](../../src/ui/VictoryModal.tsx).
- **[`src/app/GameContext.tsx`](../../src/app/GameContext.tsx)** : auto-connexion `?room=XXXX`, planification IA en mode `MULTI_HOST`, propagation `PROFILE_UPDATE` en salon et en partie, et appel systématique à `dispose()` au démontage, au changement d’onglet, au retour à l’accueil et sur `beforeunload`.

---

## 2. Différences par rapport à `index.html` (et justifications)

| Point | Dans `index.html` | Dans l’application React (`src/`) | Justification |
| :--- | :--- | :--- | :--- |
| **Transport réseau** | Instanciation directe de `window.Peer` dans `NetManager` | Injection optionnelle `PeerFactory` + `TimerApi` (`createPeerJsFactory()` par défaut, `FakePeerNetwork` en test) | Permet des tests déterministes en CI sans réseau et une vérification exacte des fuites de pairs/connexions/timers. |
| **Refus d’un coup non-null illégal en Phase 2** | Un `P2_CONFIRM` avec `pick` invalide laissait `validPick = null` et pouvait enchaîner sur une pénalité/fin de tour | Un `P1_CONFIRM` ou `P2_CONFIRM` avec `pick !== null` illégal est refusé sans aucune mutation (lignes, pénalités, phase et tour inchangés) ; passer reste explicite avec `pick: null` | Respecte strictement l’invariant d’autorité hôte : un invité qui propose une case invalide ne modifie rien. |
| **Détection de déconnexion WebRTC** | Écoute uniquement `conn.on('close')` | Écoute `conn.on('close')` **et** `conn.on('iceStateChanged')` (`disconnected` / `failed` / `closed`) | Lors d’une fermeture brutale d’onglet ou d’une coupure Wi-Fi, la détection côté hôte est rapide au lieu d’attendre un timeout SCTP long. |
| **Vibrations sur événements distants** | `navigator.vibrate(...)` appelé inconditionnellement | Garde `navigator.userActivation?.hasBeenActive` dans [`soundEngine.ts`](../../src/three/soundEngine.ts) | Évite l’intervention console Chromium (`Blocked call to navigator.vibrate`) lors d’un lancer distant avant interaction locale. |

---

## 3. Tests ajoutés (30 → 42 tests Vitest)

Aucun test réel PeerJS n’est lancé en CI : tous les tests réseau utilisent `FakePeerNetwork` + `FakeTimers`. Les 30 tests existants et les **24 cas de `?selftest=1`** restent 100 % verts.

### [`src/test/net.multiplayer.test.ts`](../../src/test/net.multiplayer.test.ts) (8 tests)
1. **Aller-retour de protocole (`GAME_STATE`)** : compare champ par champ un état complet (joueurs, lignes, clôtures, `lockedBy`, `lockArbitrationNotices`, `phase1Done`, `phase2Pick`, pénalités, journal, événement) avant et après `serializeGameStatePayload` / `deserializeGameStatePayload`.
2. **Action d’invité appliquée par l’hôte** : `REQUEST_ROLL`, `P1_CONFIRM`, `P2_PICK`, `P2_CONFIRM` envoyés par l’invité, validés par le moteur hôte et rediffusés à l’identique sans calcul de règles côté invité.
3. **Coup illégal refusé** : propositions invalides en Phase 1 et Phase 2 (somme fausse, clôture < 5 croix, rangée verrouillée, case à gauche d’une croix existante) rejetées sans modifier lignes, pénalités ni phase ; un pass légitime (`pick: null`) reste accepté.
4. **Reconnexion** : coupure de l’invité en cours de partie (`connected: false` visible chez l’hôte), l’hôte continue à jouer sans se figer, puis reconnexion avec le même `token` → état resynchronisé identique champ par champ à celui de l’hôte (`connected: true`).
5. **Nettoyage (`dispose()`)** : vérification sur les compteurs du faux transport (`activePeers === 0`, `activeConnections === 0`, `timers.activeCount === 0`) et réutilisation immédiate du même code de salle (`4829`).
6. **Cas dégradés** : PeerJS indisponible (message exact), code invalide (< 4 chiffres), hôte muet (timeout 12 s → état erreur + nettoyage complet), connexion refusée (`REJECT`) si la partie a déjà démarré.
7. **Signalisation QR** : l’offre SDP compactée reste nettement sous la limite de taille (`< 700` caractères), évite la version 23 (109 modules), filtre le candidat TCP port 9 quand UDP est présent et se décompresse fidèlement.
8. **Pénalités & fin de partie synchronisées** : atteinte de 4 coups manqués côté hôte → `GAME_OVER`, modale victoire et motif synchronisés chez l’invité.

### [`src/test/ui.multiSetup.test.tsx`](../../src/test/ui.multiSetup.test.tsx) (4 tests)
- Écran d’hébergement Wi-Fi : code à 4 chiffres (`4829`), QR code SVG, bouton copier, statut `En attente de joueurs…`, compteur `1 / 5`, bouton lancer désactivé sous 2 joueurs, nettoyage à l’`unmount()`.
- Écran de connexion invité : champ code à 4 chiffres, bouton Rejoindre, bouton Scanner QR, erreur lisible sur salle inexistante (`Salle 9876 introuvable ou expirée.`), bouton Réessayer et retour.
- PeerJS indisponible : affichage du message exact « PeerJS indisponible sans Internet. Passez sur l'onglet ✈️ Hors-Ligne ! ».
- Synchronisation complète de deux instances React indépendantes (Hôte + Invité) sur `FakePeerNetwork` : création salle `5150` → connexion invité → passage en partie (`🌐 5150`) → bandeau joueurs avec pénalités (`❌ 0/4`) → nettoyage complet à l’`unmount()`.

---

## 4. Vérification manuelle réelle (2 fenêtres Chromium + PeerJS Cloud)

### Procédure exécutée
1. Démarrage du serveur Vite (`npx vite --host 127.0.0.1 --port 5175 --strictPort`).
2. Ouverture de **deux fenêtres Chromium isolées** (deux `browserContext` distincts : stockage local, `sessionStorage` et identités PeerJS séparés) sur `http://127.0.0.1:5175/`.
3. **Fenêtre Hôte (« Maman »)** : ouverture de l’onglet **🌐 Multi Wi-Fi** → clic sur **👑 Créer une salle (Code & QR)** → code attribué par PeerJS Cloud (`0.peerjs.com`) : **`8226`**, QR SVG généré, statut `En attente de joueurs…`.
4. **Fenêtre Invité (« Papa »)** : ouverture de l’onglet **🌐 Multi Wi-Fi** → saisie du code **`8226`** → clic sur **🔗 Rejoindre** → connexion WebRTC P2P établie. Les deux écrans affichent l’état connecté (`Joueur connecté : 🦊 Papa` / `2 / 5` côté hôte, `Connecté à la salle 8226` côté invité).
5. **Lancement et 2 tours complets** :
   - **Tour 1** (lancé par l’hôte) : dés 3D + 2D identiques sur les deux fenêtres — blancs `6 + 3 = 9`, couleurs `[3, 5, 6, 2]`. Coches validées des deux côtés (`red:7` en P1 pour les deux, `yellow:6` en P2 pour l’hôte) → scores propagés (`Maman : 2 pts`, `Papa : 1 pt`, `❌ 0/4`).
   - **Tour 2** (demandé par l’invité via `REQUEST_ROLL`, exécuté physiquement sur l’hôte et streamé) : dés 3D + 2D identiques sur les deux fenêtres — blancs `4 + 4 = 8`, couleurs `[5, 6, 1, 2]`. Coches validées (`green:4` pour l’hôte, `yellow:6` puis `yellow:8` pour l’invité) → scores propagés (`Maman : 3 pts`, `Papa : 4 pts`, `❌ 0/4`).
6. **Déconnexion de la seconde fenêtre** : fermeture de la fenêtre Invité → l’hôte ne se fige pas (journal interactif vérifié), affiche immédiatement le toast **`⚠️ 🦊 Papa s'est déconnecté`** et l’icône **`⚠️`** sur la pastille de Papa dans le bandeau joueurs.
7. **Auto-test navigateur `?selftest=1`** : ouvert sur `http://127.0.0.1:5175/?selftest=1` → **`✅ 24 / 24 tests réussis (311 ms)`**.

### Relevé de la console navigateur
- **Fenêtre Hôte** : `3` logs info, **`0` erreur rouge**, **`0` exception**.
- **Fenêtre Invité** : `3` logs info, **`0` erreur rouge**, **`0` exception**.

### Captures d’écran (Hôte et Invité)

| Salon Hôte (connecté, salle `8226`) | Salon Invité (connecté, salle `8226`) |
| :---: | :---: |
| ![Salon Hôte](./captures/multi-hote-salon.png) | ![Salon Invité](./captures/multi-invite-salon.png) |

| Tour 1 en partie — Hôte (`6 + 3 = 9`, dés 3D) | Tour 1 en partie — Invité (`6 + 3 = 9`, dés 3D streamés) |
| :---: | :---: |
| ![Partie Hôte](./captures/multi-hote-partie.png) | ![Partie Invité](./captures/multi-invite-partie.png) |

| Déconnexion de l’invité observée sur l’hôte |
| :---: |
| ![Déconnexion sur l'hôte](./captures/multi-hote-deconnexion.png) |

---

## 5. Limites honnêtes

1. **Caméra physique (`getUserMedia`) non testée sur matériel réel dans ce conteneur** : le composant [`QrScannerModal.tsx`](../../src/ui/QrScannerModal.tsx) est porté fidèlement avec `jsQR` (décodage vérifié en unitaire dans `net.signal.test.ts`) et libère ses pistes vidéo au démontage, mais l’environnement headless ne dispose pas de webcam physique ; le repli manuel (« Coller le code texte ») reste présent sur tous les parcours.
2. **Mode Hors-Ligne Double QR entre deux téléphones physiques** : la signalisation SDP/QR (`compressSignal` / `decompressSignal` / `buildQrMatrix`) et la couche `RTCPeerConnection({ iceServers: [] })` sont portées et vérifiées en unitaire, mais l’échange physique par scan caméra entre deux téléphones sur un LAN isolé n’a pas été effectué depuis ce poste.
3. **Dépendance à PeerJS Cloud pour la mise en relation Wi-Fi** : comme dans `index.html`, l’onglet **Multi Wi-Fi** utilise le serveur de signalisation public `0.peerjs.com` pour l’échange initial avant d’établir le canal WebRTC direct ; en cas d’indisponibilité de PeerJS ou sans Internet, l’utilisateur est orienté vers l’onglet **✈️ Hors-Ligne**.
4. **Taille du bundle JS** : l’ajout de `peerjs` porte le chunk principal `dist/assets/index-*.js` à ~1,23 Mo (~353 Ko gzip) ; un découpage par chunks dynamiques (`manualChunks` / `import()`) pourra être envisagé ultérieurement si nécessaire.
