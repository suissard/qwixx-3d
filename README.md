# Qwixx 3D — Édition Familiale 3 Modes

Jeu de société **Qwixx** en version 3D, jouable à 2 à 5 joueurs, en un seul fichier HTML autonome.

## Les trois modes

- **📱 1 Téléphone** — la tablette ou le téléphone circule entre les joueurs
- **🌐 Multi Wi-Fi** — chaque joueur sur son appareil, appairés par QR code (PeerJS, connexion pair-à-pair)
- **✈️ Hors-Ligne** — partie sans réseau

## Jouer

**En ligne** : https://suissard.github.io/qwixx-3d/

**En local** : ouvrir `index.html` dans un navigateur. Aucun serveur, aucune compilation.

## Notes techniques

Le jeu tient dans un seul fichier (`index.html`, ~4 200 lignes, 184 Ko, sans build) mais charge
quelques dépendances depuis des CDN :

| Bibliothèque | Rôle |
| :--- | :--- |
| three.js | rendu 3D |
| cannon-es | physique des dés |
| PeerJS | mode multi Wi-Fi (WebRTC) |
| Tailwind CSS (CDN) | styles |
| lz-string | compression des états partagés |
| qrcode-generator / jsQR | appairage par QR code |

**Conséquence** : le mode « Hors-Ligne » exige un premier chargement avec réseau pour que les
CDN soient mis en cache par le navigateur. Pour un vrai fonctionnement hors-ligne dès le premier
lancement, il faudrait vendoriser ces bibliothèques dans le dépôt.

Aucune dépendance n'est installée localement, il n'y a pas de `package.json` : c'est volontaire,
le fichier doit rester ouvrable par double-clic.
