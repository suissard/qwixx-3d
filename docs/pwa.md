# PWA & Icônes — Qwixx 3D

Ce document détaille l'architecture PWA (Progressive Web App) et l'intégration des icônes de [`index.html`](../index.html), conçues pour fonctionner de façon identique :
- à la **racine d'un domaine** (ex. `https://suissard.github.io/qwixx-3d/` ou `/`),
- sous un **sous-chemin** (ex. `/qwixx/`),
- et en **fichier local** par double-clic (`file://`, avec repli silencieux sans erreur console).

---

## 1. Icônes et métadonnées (`icons/` et `<head>`)

Les icônes situées dans [`icons/`](../icons) sont des PNG optimisés (palette 256 couleurs, fond bleu `#0b1a4a`) copiés sans réencodage :

| Fichier | Dimensions | Déclaration | Rôle |
| :--- | :---: | :--- | :--- |
| `favicon-32.png` | 32×32 | `<link rel="icon">` | Onglet navigateur |
| `favicon-48.png` | 48×48 | `<link rel="icon">` | Favicon haute densité |
| `apple-touch-icon.png` | 180×180 | `<link rel="apple-touch-icon">` | Écran d'accueil iOS / iPadOS |
| `icon-192.png` | 192×192 | `manifest.webmanifest` (`purpose: "any"`) | Icône lanceur Android / bureau |
| `icon-512.png` | 512×512 | `manifest.webmanifest` (`purpose: "any"`) | Écran de démarrage & installation |
| `maskable-192.png` | 192×192 | `manifest.webmanifest` (`purpose: "maskable"`) | Icône adaptative (zone sûre 72 %) |
| `maskable-512.png` | 512×512 | `manifest.webmanifest` (`purpose: "maskable"`) | Icône adaptative haute définition |

### Métadonnées mobiles & zones sûres (`viewport-fit=cover`)
- `viewport` inclut `viewport-fit=cover` afin d'utiliser tout l'écran sur les appareils à encoche ou Dynamic Island.
- `theme-color` et `background_color` sont alignés sur `#0b1a4a`.
- `apple-mobile-web-app-capable="yes"`, `mobile-web-app-capable="yes"`, `apple-mobile-web-app-status-bar-style="black-translucent"` et `apple-mobile-web-app-title="Qwixx 3D"` activent le mode plein écran sur iOS et Android.
- Les classes CSS `.safe-screen-pad`, `.safe-header-pad`, `.safe-bottom-dock`, `.safe-game-main` et `.safe-top-float` exploitent `env(safe-area-inset-*)` pour éviter tout chevauchement avec l'encoche supérieure ou la barre gestuelle inférieure.

---

## 2. Manifest (`manifest.webmanifest`)

[`manifest.webmanifest`](../manifest.webmanifest) déclare :
- `name` : `Qwixx 3D — Jeu de Société`
- `short_name` : `Qwixx 3D`
- `lang: "fr"`, `dir: "ltr"`
- `display: "standalone"`, `orientation: "any"`
- `background_color` et `theme_color` : `#0b1a4a`
- **`start_url: "./"` et `scope: "./"`** (relatifs, sans `/` initial), ainsi que tous les chemins `src` des icônes (`./icons/...`).

> **Pourquoi aucun chemin absolu `/...` ?**
> Un chemin commençant par `/` (ex. `/icons/icon-192.png`) résout à la racine du nom de domaine et casse dès que l'application est hébergée sous un sous-répertoire comme `/qwixx/` ou `/qwixx-3d/`. Les chemins relatifs `./...` résolvent automatiquement par rapport à l'URL du manifest et du service worker.

---

## 3. Service Worker (`sw.js`) & Stratégies de cache

Le service worker [`sw.js`](../sw.js) est enregistré via `navigator.serviceWorker.register('./sw.js', { scope: './' })` **uniquement en contexte sécurisé** (`https:` ou `http://localhost` / `127.0.0.1` / `[::1]`). Sous `file://`, `isSwSupportedContext()` renvoie `false` : aucun enregistrement n'est tenté et aucune erreur n'apparaît dans la console.

### Pré-cache lors de `install`
1. **Shell local** (`LOCAL_SHELL_ASSETS` via `cache.addAll`) :
   `./`, `./index.html`, `./manifest.webmanifest` et les 7 fichiers de `./icons/`.
2. **Bibliothèques CDN du `<head>`** (`precacheCdnAssets`) :
   - **Mode `cors`** (indispensable notamment pour les modules ES `importmap`) :
     - `https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js`
     - `https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/dist/cannon-es.js`
     - `https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js`
     - `https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js`
     - `https://cdnjs.cloudflare.com/ajax/libs/lz-string/1.5.0/lz-string.min.js`
     - `https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js`
   - **Mode `no-cors`** (ressources sans en-tête CORS, mises en cache en réponse opaque) :
     - `https://cdn.tailwindcss.com`
     - `https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap`

### Stratégies de routage (`fetch`)

| Type de requête | Stratégie | Comportement |
| :--- | :--- | :--- |
| Méthode ≠ `GET`, protocoles non-HTTP(S) | **Contournement** (`return`) | Non intercepté par le SW |
| **Appels PeerJS / signaling** (`*.peerjs.com`, `/peerjs/...`) | **Contournement** (`return`) | Non intercepté : le mode **Multi Wi-Fi** parle directement au réseau |
| **Navigations** (`mode === 'navigate'`, `index.html`, `./`) | **Réseau d'abord, cache en secours** | Tente `fetch(request)`, met à jour `./index.html` et `./` en cache si `200 OK`, sinon sert le cache (`ignoreSearch: true` pour conserver `?selftest=1` et `?room=XXXX` hors ligne) |
| **Assets statiques & CDN** (icônes, scripts, polices `.woff2`) | **Cache d'abord, mise en cache à la volée** | Sert immédiatement le cache ; sinon va sur le réseau et stocke la réponse (`ok` ou `opaque`) dans `qwixx3d-v1` |

> **Pourquoi « Réseau d'abord » sur `index.html` ?**
> Une stratégie « Cache d'abord » sur le document HTML enfermerait les utilisateurs sur une ancienne version de l'application (qui contient toute la logique de jeu) et les empêcherait de recevoir les correctifs tant que le cache n'est pas purgé.

---

## 4. Cycle de mise à jour et bouton d'installation

### Mise à jour contrôlée par l'utilisateur
1. Lorsqu'une nouvelle version de `sw.js` (ex. `CACHE_VERSION` incrémenté) est téléchargée et installée alors qu'un service worker contrôle déjà la page, `sw.js` **n'appelle pas** `self.skipWaiting()` automatiquement.
2. `PwaManager` détecte `registration.waiting` ou `updatefound` (`state === 'installed'`) et affiche le bandeau discret `#pwa-update-banner` : **« ✨ Nouvelle version disponible — Recharger »**.
3. Au clic sur **« Recharger »**, la page envoie `{ type: 'SKIP_WAITING' }` au service worker en attente.
4. `sw.js` appelle `self.skipWaiting()`, passe en `activate`, **supprime tous les caches `qwixx3d-*` obsolètes**, prend le contrôle via `self.clients.claim()`, et la page se recharge proprement sur `controllerchange`.

### Bouton d'installation (`#btn-pwa-install`)
- Sur Android / Chrome / Edge : `beforeinstallprompt` est intercepté et conservé ; le bouton discret **« 📲 Installer »** apparaît sur l'écran d'accueil.
- Sur Safari iOS : `beforeinstallprompt` n'existant pas, une aide courte s'affiche : **« 📲 Installer sur iPhone/iPad : Partager → Sur l'écran d'accueil »**.
- En mode déjà installé (`display-mode: standalone`, `fullscreen` ou `navigator.standalone === true`), ainsi que sur les navigateurs ne proposant pas l'installation (ou `file://`), la zone d'installation est automatiquement masquée.

---

## 5. Procédure de vérification manuelle

### A. Installation sur Android (Chrome / Edge)
1. Ouvrir l'application en **HTTPS** (GitHub Pages ou `/qwixx/`).
2. Vérifier sur l'écran d'accueil l'apparition du bouton **« 📲 Installer »** sous les boutons *Mon profil* et *Règles (30s)*.
3. Toucher **« 📲 Installer »** puis confirmer dans la boîte système.
4. Vérifier :
   - l'icône Qwixx 3D (dés rouge/blanc + bande 5 2 2 5 sur fond bleu `#0b1a4a`) apparaît sur le lanceur ;
   - au lancement depuis l'icône, l'application s'ouvre en **plein écran sans barre d'adresse** (`standalone`) ;
   - le bouton **« 📲 Installer »** est désormais masqué.

### B. Installation sur iOS (Safari iPhone / iPad)
1. Ouvrir l'application dans **Safari** en HTTPS.
2. Vérifier l'affichage de l'aide **« 📲 Installer sur iPhone/iPad : Partager → Sur l'écran d'accueil »**.
3. Toucher le bouton **Partager** de Safari → **Sur l'écran d'accueil** → **Ajouter**.
4. Lancer Qwixx 3D depuis l'écran d'accueil :
   - l'icône `apple-touch-icon.png` (180×180) est utilisée ;
   - la barre d'état est translucide et le contenu respecte l'encoche / Dynamic Island et l'indicateur d'accueil en bas grâce aux marges `env(safe-area-inset-*)` ;
   - l'aide d'installation iOS disparaît dans l'application lancée.

### C. Test hors ligne réel
1. **Premier chargement avec réseau** : ouvrir le jeu une première fois en HTTPS (ou `localhost`) et attendre 2 à 3 secondes que le service worker devienne `activated` (vérifiable dans DevTools → *Application* → *Service Workers* et *Cache Storage* → `qwixx3d-v1`).
2. **Couper le réseau** :
   - sur mobile : activer le **Mode Avion** (Wi-Fi et données mobiles coupés) ;
   - sur ordinateur : DevTools → *Network* → cocher **Offline** (ou couper le serveur local après installation du SW).
3. **Fermer et relancer** l'application depuis l'icône installée (ou recharger la page dans le navigateur).
4. **Ce qu'on doit voir** :
   - la page complète s'affiche sans écran d'erreur navigateur, avec les styles Tailwind et les polices ;
   - en lançant une partie **📱 1 Téléphone** (avec ou sans IA), les dés 3D s'affichent et roulent normalement (`three.js` + `cannon-es` servis depuis le cache) ;
   - les modes **✈️ Hors-Ligne (Double QR)** (`qrcode-generator` + `jsQR` + `lz-string`) et **📝 Saisie** fonctionnent intégralement sans réseau ;
   - `?selftest=1` passe au vert depuis le cache.

### D. Test de mise à jour du Service Worker
1. Avec l'application déjà ouverte et contrôlée par `qwixx3d-v1`, incrémenter `CACHE_VERSION` dans `sw.js` (ex. `'qwixx3d-v2'`) sur le serveur.
2. Recharger ou naviguer dans l'application (avec réseau actif) : le navigateur détecte le nouveau `sw.js`.
3. **Ce qu'on doit voir** :
   - le bandeau **« ✨ Nouvelle version disponible [Recharger] »** apparaît en haut de l'écran ;
   - le nouveau service worker reste en état `waiting` tant qu'on ne clique pas sur **Recharger** ;
   - au clic sur **Recharger**, la page se recharge immédiatement sur la nouvelle version et l'ancien cache `qwixx3d-v1` est supprimé de *Cache Storage*.
