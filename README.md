# Qwixx 3D — Édition Familiale 4 Modes

Jeu de société **Qwixx** en version 3D, jouable à 2 à 5 joueurs (humains et/ou adversaires IA), en un seul fichier HTML autonome.

## Les quatre modes

- **📱 1 Téléphone** — la tablette ou le téléphone circule entre les joueurs (avec 0 à 4 adversaires IA)
- **🌐 Multi Wi-Fi** — chaque joueur sur son appareil, appairés par QR code ou code à 4 chiffres (PeerJS, connexion pair-à-pair) + ajout possible d'IA par l'hôte
- **✈️ Hors-Ligne** — partie sans réseau par Double QR Code WebRTC P2P + ajout possible d'IA par l'hôte
- **📝 Saisie** — pour les joueurs autour d'une table qui lancent de **vrais dés physiques** : vous saisissez les valeurs des dés (1 à 6) et l'application tient les feuilles persistantes, les scores en direct, l'ordre des tours et la priorité de verrouillage des rangées (2 à 5 humains, sans IA)

## Adversaires IA

Dans les trois modes, vous pouvez ajouter **1 à 4 adversaires IA** (pour 2 à 5 joueurs au total) selon trois niveaux :
- **Débutant** — joue vite les coups évidents
- **Confirmé** — arbitre entre rendement immédiat et cases sautées
- **Expert** — pondère les probabilités de dés, anticipe les clôtures de rangée et gère les coups manqués

Un bouton de vitesse (`🤖 1x` / `⚡ 2.5x`) permet d'accélérer le rythme des coups IA en cours de partie.

## Jouer

**En ligne** : https://suissard.github.io/qwixx-3d/

**Installer comme application (PWA)** :
- **Android / ordinateur (Chrome, Edge)** : ouvrez l'URL en HTTPS puis touchez **« 📲 Installer »** sur l'écran d'accueil (ou l'icône d'installation dans la barre d'adresse).
- **iPhone / iPad (Safari)** : ouvrez l'URL en HTTPS puis touchez **Partager → Sur l'écran d'accueil** (un rappel discret s'affiche sur l'écran d'accueil).
- **Hors ligne** : après un **premier chargement avec réseau**, le shell, les icônes et les bibliothèques 3D/QR sont mis en cache par le service worker (`sw.js`) : les modes *1 Téléphone*, *Hors-Ligne (Double QR)* et *Saisie* restent entièrement jouables sans connexion internet (le mode *Multi Wi-Fi* requiert un accès réseau).

**En local** : ouvrir `index.html` dans un navigateur (`file://`). Aucun serveur, aucune compilation (le service worker reste automatiquement inactif en `file://` sans erreur console).

## Auto-test intégré (`?selftest=1`)

Ouvrir `index.html?selftest=1` dans un navigateur exécute la suite d'auto-tests inline (règles officielles, bornes de score, déterminisme et légalité de `chooseMove` sur les 3 niveaux, compactage SDP et décodage QR par `jsQR`, machine à états de connexion Wi-Fi, persistance/validation du profil et propagation, mode Saisie, ainsi que la déclaration du manifest PWA, l'accessibilité des icônes et les gardes de sécurité du service worker) et affiche le rapport à l'écran. En usage normal (sans `?selftest=1`), aucun test n'est exécuté.

Voir [docs/IA-et-QR.md](docs/IA-et-QR.md) pour le diagnostic détaillé du QR hors-ligne et l'architecture de l'IA, [docs/connexion-et-profil.md](docs/connexion-et-profil.md) pour la machine à états d'appairage QR Wi-Fi et le profil joueur, [docs/mode-saisie-scores.md](docs/mode-saisie-scores.md) pour le mode Saisie avec de vrais dés, et [docs/pwa.md](docs/pwa.md) pour l'architecture PWA, les stratégies de cache et la procédure de vérification.

## Profil joueur & Stockage local

- Le panneau **👤 Mon profil** est accessible dès l'écran d'accueil et en cours de partie depuis la barre supérieure (à côté des boutons `🔊` / `📖` / `🔄`).
- Vous pouvez modifier votre nom (max 14 caractères, noms vides refusés) et choisir n'importe quel émoji (grille rapide ou saisie libre, y compris émojis composés) à tout moment, avec propagation immédiate aux autres appareils en multijoueur sans réinitialiser la fiche ni le score.
- **Clés de stockage navigateur** :
  - `localStorage` : `qwixx3d.profile.v1` — enregistre `{ v: 1, name, emoji, avatarIdx }` sur l'appareil (repli silencieux en mémoire si le stockage est bloqué).
  - `sessionStorage` : `qwixx_token_v3` — jeton technique stable utilisé pour les reconnexions multijoueur.

## Notes techniques

Le jeu tient dans un seul fichier (`index.html`, sans build) mais charge quelques dépendances depuis des CDN :

| Bibliothèque | Rôle |
| :--- | :--- |
| three.js | rendu 3D |
| cannon-es | physique des dés |
| PeerJS | mode multi Wi-Fi (WebRTC) |
| Tailwind CSS (CDN) | styles |
| lz-string | compression de secours des états partagés |
| qrcode-generator / jsQR | appairage par QR code |

**Fonctionnement hors ligne** : en contexte sécurisé (`https:` ou `localhost`), le service worker (`sw.js`) pré-cache le shell, `manifest.webmanifest`, `icons/` et les bibliothèques CDN dès le premier chargement avec réseau (navigation réseau d'abord, assets/CDN cache d'abord, appels PeerJS non interceptés). Les chargements suivants fonctionnent hors ligne sans dépendance locale.

Aucune dépendance n'est installée localement, il n'y a pas de `package.json` : c'est volontaire, le fichier doit rester ouvrable par double-clic.
