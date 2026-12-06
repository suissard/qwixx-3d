# Diagnostic QR Hors-Ligne & Conception des Adversaires IA

## 1. Sujet 1 — Diagnostic et correctif du QR code en mode Hors-Ligne

### Symptôme
En mode **Hors-Ligne** (appairage WebRTC sans serveur par double QR code), le QR affiché à l'écran était lu sans difficulté par un lecteur externe (application appareil photo d'un téléphone), mais le scanner intégré (`jsQR`) échouait à le décoder.

### Preuve & reproduction hors navigateur (Node)
Reproduction effectuée avec les versions exactes chargées en CDN (`qrcode-generator@1.4.4`, `lz-string@1.5.0`, `jsqr@1.4.0`) :

1. **Expansion/faible gain de `LZString` sur SDP** :
   - Un SDP d'offre WebRTC simple de `791` octets encodé via `LZString.compressToEncodedURIComponent(JSON.stringify({ t, s }))` produit `871` caractères (QR **Version 21**, `101×101` modules).
   - Un SDP multi-candidats (IPv4 + IPv6 + mDNS `.local`) de `1 068` octets donne `1 039` caractères (QR **Version 23**, `109×109` modules).
2. **Bug avéré de `jsQR@1.4.0` sur la Version 23** :
   - En testant systématiquement toutes les versions `1` à `40` générées par `qrcode-generator@1.4.4` (rendu exact `cellSize: 4`, quiet zone 4 modules, `{ inversionAttempts: 'dontInvert' }`), **39 versions sur 40 réussissent, et seule la Version 23 (`109×109`) échoue systématiquement**.
   - Inspection du code source de `jsQR@1.4.0` : sa table `versionNumber: 23` définit `alignmentPatternCenters: [6, 30, 54, 74, 102]` au lieu de `[6, 30, 54, 78, 102]` (norme ISO 18004, correctement respectée par `qrcode-generator@1.4.4`). Tout lecteur externe conforme décode donc la Version 23, tandis que `jsQR@1.4.0` est mathématiquement incapable de la lire dès que le SDP compressé tombe dans la plage `1 007–1 094` octets.
3. **Facteurs aggravants de la chaîne capture/affichage** :
   - **Densité excessive vs résolution** : à `101×101` ou `109×109` modules dans un carré `w-52 h-52` (`208×208 px`) filmé avec une contrainte `{ width: { ideal: 720 }, height: { ideal: 720 } }` (souvent repliée en `640×480` sur mobile), la taille effective d'un module tombe à `2,3–3,8 px/module` ; avec un léger flou optique simulé (box blur 3×3), `jsQR` échoue même sur des versions sans bug (`101×101`).
   - **Quiet zone insuffisante** : `createSvgTag({ cellSize: 4, margin: 2, scalable: true })` n'accordait que `2` unités SVG pour `cellSize: 4` (**0,5 module** au lieu des **4 modules** requis par la norme). Un QR sans marge blanche externe (`m0`) échoue sur 100 % des versions testées.
   - **Inversion de polarité** : `{ inversionAttempts: 'dontInvert' }` échoue sur un QR clair sur fond sombre (mode sombre forcé du navigateur), alors que `'attemptBoth'` le décode.

### Cause racine
La cause racine est double :
1. La sérialisation brute du SDP en JSON + `LZString` maintenait une charge autour de `870–1 050+` caractères, plaçant régulièrement le QR en **Version 23 (`109×109`)**, version rendue illisible par un bug d'alignement dans `jsQR@1.4.0` (`74` au lieu de `78`), et rendant les versions voisines (`v=21–24`) trop denses pour une capture vidéo mobile à faible résolution.
2. L'absence de quiet zone réglementaire (`0,5` module), la contrainte vidéo `720×720` et `'dontInvert'` fragilisaient le décodage sur mobile.

### Correctifs appliqués & vérification
- **Compactage SDP sans perte (`Q2`)** dans `NetManager.compressSignal` / `decompressSignal` :
  - Remplacement des en-têtes/attributs WebRTC répétitifs par des jetons courts (`~v`, `~F<base64url>` pour l'empreinte SHA-256, etc.) et filtrage des candidats TCP port `9` factices lorsqu'au moins un candidat UDP est présent.
  - Offre Chrome : `941 → 357` caractères (**Version 12, `65×65`**). Réponse Firefox : `543 → 310` caractères (**Version 11, `61×61`**).
  - Rétrocompatibilité totale conservée avec l'ancien format `LZString` et le secours JSON/Base64.
- **Garde anti-Version 23** dans `NetManager.buildQrInstance` : si `qr.getModuleCount() === 109`, régénération automatique en Version `24` (`113×113`).
- **Rendu & scanner** :
  - `margin: 16` (`4 modules` pour `cellSize: 4`), conteneurs hors-ligne agrandis (`w-60 h-60 sm:w-64 sm:h-64 p-2.5 rounded-xl`).
  - `getUserMedia` avec `{ width: { ideal: 1280 }, height: { ideal: 720 } }`, recadrage sur le carré central visible du viseur (`side = min(videoWidth, videoHeight)`), intervalle de scan `~110 ms`, et `{ inversionAttempts: 'attemptBoth' }`.
- **Preuve après correctif** :
  - En simulation Node (`640×480` net, `640×480` flou `1`, `1280×720` flou `1`, `720×720` inversé) : **100 % de réussite** sur l'offre Chrome `Q2`, la réponse Firefox `Q2`, l'URL Wi-Fi (`?room=...`) et le code à 4 chiffres. La charge forcée de 1 050 caractères (basculée en Version 24) est également décodée à `1280×720` et `720×720`.

---

## 2. Sujet 2 — Adversaires IA

### Architecture & déterminisme
- **Joueur ordinaire sans triche** : chaque IA possède la même structure de fiche (`rows`, `locks`, `penalties`) que les joueurs humains, ne voit jamais les dés avant leur lancer physique 3D ni les fiches des autres joueurs.
- **Fonction pure** : toutes les décisions passent par `chooseMove(state, difficulty, rng)` (sans aucun appel à `Math.random()`).
  - `state` ne contient que l'état public courant + la feuille propre de l'IA (`{ phase, player, dice, lockedRows, isActive, activeCrossedInPhase1, lockedCount }`).
  - Le générateur pseudo-aléatoire déterministe `createSeededRng(seed)` (Mulberry32) permet de rejouer exactement les mêmes décisions pour les tests.
  - Les coups candidats sont filtrés en amont par `getLegalMovesForState(state)` qui applique strictement les règles officielles (ligne fermée interdite, ordre gauche → droite, minimum 5 croix requises pour la case de clôture `idx === 10`).

### Heuristiques par niveau
1. **Débutant (`easy`)** : privilégie le coup immédiat le plus proche (`-gap * 1.4 + pointsGain * 0.6`), avec bruit aléatoire contrôlé via `rng()` ; accepte facilement des sauts jusqu'à 4 cases ; évite le coup manqué en Action 2 s'il n'a pas coché en Action 1.
2. **Confirmé (`medium`)** : évalue le rendement net `pointsGain * 2.2 - gap * 1.85` (+ bonus de clôture `+6`) et passe en Action 1 si aucune case n'offre un rendement positif (> `0.5`). En Action 2, accepte un coup légèrement sous-optimal (`> -7.5`) uniquement pour éviter la pénalité de `-5` pts.
3. **Expert (`hard`)** :
   - Pondère les cases sautées selon la probabilité réelle des sommes de deux dés (`DICE_SUM_WAYS`, pénalisant fortement le saut des sommes centrales `6, 7, 8`).
   - Vérifie l'atteignabilité des `5` croix pour pouvoir débloquer la case de clôture (`idx === 10`), valorise les rangées proches de la fermeture (`+2.5` à `+4.0`) et la clôture immédiate (`+15`).
   - En Action 1 (s'il est joueur actif), vérifie si les dés de couleur déjà sur la table offrent un bon coup en Action 2 ; sinon, accepte plus volontiers une Action 1 modérée pour éviter une pénalité.
   - En Action 2 sans croix en Action 1, module le poids d'évitement de la pénalité selon le nombre de coups manqués déjà accumulés (`+6.5` → `+8.5` → `+13` à 3 pénalités).

Benchmark sur 100 parties simulées à 3 IA (graines `1..100`) : moyennes de **35,2 pts** (*Débutant*, 17 victoires), **42,8 pts** (*Confirmé*, 35 victoires), **49,7 pts** (*Expert*, 51 victoires).

### Intégration dans les 3 modes & réglages retenus
- **1 Téléphone (Local)** : chaque emplacement joueur (`2` à `5`) après le joueur 1 peut basculer entre `Humain` et `IA` (1 à 4 IA), avec choix du niveau (`Débutant` / `Confirmé` / `Expert`), nom et avatar automatiques modifiables via le sélecteur d'avatar existant.
- **Multi Wi-Fi & Hors-Ligne (Hôte)** : boutons **« Ajouter une IA »** (et retrait `✕`) directement dans les salons hôtes jusqu'à 5 joueurs au total ; l'état et le badge `IA` sont synchronisés vers les invités.
- **Rythme** : délai normal de **~680–720 ms** avant décision (+ ~420–440 ms pour visualiser la croix posée), et bouton de vitesse rapide **2.5x** (`~245–260 ms`, facteur `0.36`) accessible dans la configuration locale et dans la barre supérieure en partie.
