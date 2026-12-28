import {
  AI_BOT_NAMES,
  AVATAR_PRESETS,
  buildGameStatePayload,
  buildProfileUpdateMessage,
  getAvatarPreset,
  getPlayerAvatar,
  normalizeDifficulty,
  ProfileStore,
  validateEmojiInput,
  validatePlayerName,
  type AiLevel,
  type CellPick,
  type DeviceProfile,
  type DiceFramePose,
  type GameState,
  type GameStateEvent,
  type LobbyPlayerSpec,
  type ProfileUpdateMessage,
  type RowKey,
  type SerializedGameStatePayload,
} from '../sim';
import {
  compressSignal,
  createPairingMachine,
  decompressSignal,
  extractWifiRoomCode,
  PAIRING_NEGOTIATION_TIMEOUT_MS,
  PAIRING_STATES,
  type PairingMachine,
  type PairingSnapshot,
} from './qrSignal';
import type { LobbyPeerPublic, NetMessage } from './protocol';
import {
  createBrowserTimers,
  createPeerJsFactory,
  type PeerConnectionLike,
  type PeerFactory,
  type PeerLike,
  type TimerApi,
} from './transport';

export type NetTransport = 'NONE' | 'WIFI' | 'OFFLINE';
export type NetRole = 'NONE' | 'HOST' | 'GUEST';
export type WifiSubView = 'CHOICE' | 'PAIRING' | 'HOST_LOBBY' | 'GUEST_LOBBY';
export type OfflineSubView = 'CHOICE' | 'HOST_VIEW' | 'GUEST_ANSWER' | 'GUEST_LOBBY';
export type AlertTone = 'info' | 'error' | 'success';
export type HostConnTone = 'waiting' | 'connecting' | 'connected' | 'warning';

export interface NetAlert {
  message: string;
  tone: AlertTone;
}

export interface HostConnectionStatus {
  message: string;
  tone: HostConnTone;
}

export interface PeerAdapter {
  send: (obj: NetMessage) => void;
  close: () => void;
}

export interface InternalLobbyPeer extends LobbyPlayerSpec {
  adapter?: PeerAdapter;
  send: (obj: NetMessage) => void;
  close: () => void;
}

export interface NetSessionSnapshot {
  transport: NetTransport;
  role: NetRole;
  roomCode: string;
  myPlayerId: number;
  wifiSubView: WifiSubView;
  offlineSubView: OfflineSubView;
  wifiAlert: NetAlert | null;
  offlineAlert: NetAlert | null;
  hostConnectionStatus: HostConnectionStatus;
  pairing: PairingSnapshot;
  lobbyPeers: LobbyPeerPublic[];
  offlinePairingOpen: boolean;
  currentOfferStr: string;
  currentAnswerStr: string;
}

export interface NetSessionCallbacks {
  getGameState: () => GameState;
  getWifiProfile: () => DeviceProfile;
  getOfflineProfile: () => DeviceProfile;
  onStateChange?: (snap: NetSessionSnapshot) => void;
  onToast?: (message: string, duration?: number) => void;
  onSound?: (name: 'next' | 'cross' | 'undo', combo?: number) => void;
  // Host-side game callbacks
  onHostRequestRoll?: (playerId: number) => void;
  onHostPhase1Pick?: (playerId: number, pick: CellPick | null) => void;
  onHostPhase1Confirm?: (playerId: number, pick: CellPick | null) => void;
  onHostPhase2Pick?: (playerId: number, pick: CellPick | null) => void;
  onHostPhase2Confirm?: (playerId: number, pick: CellPick | null) => void;
  onHostLockLoserAlt?: (playerId: number, row: RowKey, idx: number) => void;
  onHostPeerConnectionChange?: (token: string, connected: boolean, peerName: string, emoji: string) => void;
  onHostProfileUpdateInGame?: (msg: ProfileUpdateMessage) => void;
  // Guest-side game callbacks
  onGuestGameState?: (payload: SerializedGameStatePayload) => void;
  onGuestDiceFrame?: (frames: DiceFramePose[]) => void;
  onGuestDiceFinal?: (poses: DiceFramePose[]) => void;
  onGuestProfileUpdate?: (msg: ProfileUpdateMessage, showToast: boolean) => void;
  onGuestDisconnected?: (prevTransport: NetTransport) => void;
}

export interface NetSessionOptions {
  peerFactory?: PeerFactory | null;
  timers?: TimerApi;
  codeGenerator?: () => string;
  token?: string;
  negotiationTimeoutMs?: number;
  connectTransitionDelayMs?: number;
  callbacks: NetSessionCallbacks;
}

export class NetSession {
  transport: NetTransport = 'NONE';
  role: NetRole = 'NONE';
  roomCode = '';
  myToken = '';
  myPlayerId = 0;

  private peerFactory: PeerFactory | null;
  private timers: TimerApi;
  private codeGenerator: () => string;
  private negotiationTimeoutMs: number;
  private connectTransitionDelayMs: number;
  private callbacks: NetSessionCallbacks;

  private peer: PeerLike | null = null;
  private wifiHostConn: PeerConnectionLike | null = null;
  private wifiAttemptId = 0;
  private connectTransitionTimer: unknown = null;
  private pairing: PairingMachine;

  private pendingPc: RTCPeerConnection | null = null;
  private pendingDc: RTCDataChannel | null = null;
  private currentOfferStr = '';
  private currentAnswerStr = '';
  private offlineGuestPc: RTCPeerConnection | null = null;
  private offlineGuestDc: RTCDataChannel | null = null;
  private offlinePairingOpen = false;

  private lobbyPeers: InternalLobbyPeer[] = [];
  private wifiSubView: WifiSubView = 'CHOICE';
  private offlineSubView: OfflineSubView = 'CHOICE';
  private wifiAlert: NetAlert | null = null;
  private offlineAlert: NetAlert | null = null;
  private hostConnectionStatus: HostConnectionStatus = {
    message: 'En attente de joueurs…',
    tone: 'waiting',
  };

  constructor(options: NetSessionOptions) {
    this.peerFactory =
      options.peerFactory === undefined ? createPeerJsFactory() : options.peerFactory;
    this.timers = options.timers ?? createBrowserTimers();
    this.codeGenerator =
      options.codeGenerator ?? (() => String(Math.floor(1000 + Math.random() * 9000)));
    this.negotiationTimeoutMs = options.negotiationTimeoutMs ?? PAIRING_NEGOTIATION_TIMEOUT_MS;
    this.connectTransitionDelayMs = options.connectTransitionDelayMs ?? 350;
    this.callbacks = options.callbacks;
    if (options.token) this.myToken = options.token;

    this.pairing = createPairingMachine({
      timeoutMs: this.negotiationTimeoutMs,
      setTimer: (fn, ms) => this.timers.setTimeout(fn, ms),
      clearTimer: (id) => this.timers.clearTimeout(id),
      onCleanup: () => this.cleanupWifiAttemptResources(),
      onChange: (snap) => {
        if (snap.state === PAIRING_STATES.IDLE) {
          if (this.wifiSubView === 'PAIRING') {
            this.wifiSubView = 'CHOICE';
          }
        } else if (snap.state !== PAIRING_STATES.IN_GAME) {
          this.wifiSubView = 'PAIRING';
        }
        this.emitChange();
      },
    });
  }

  getToken(): string {
    if (this.myToken) return this.myToken;
    try {
      if (typeof sessionStorage !== 'undefined') {
        const saved = sessionStorage.getItem('qwixx_token_v3');
        if (saved) {
          this.myToken = saved;
          return saved;
        }
      }
    } catch {
      // Ignore storage errors in private mode
    }
    const tok = 'p_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
    this.myToken = tok;
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('qwixx_token_v3', tok);
      }
    } catch {
      // Ignore storage errors
    }
    return tok;
  }

  getLobbySpecs(): LobbyPlayerSpec[] {
    return this.lobbyPeers.map((p, idx) => ({
      id: idx,
      token: p.token,
      name: p.name,
      emoji: p.emoji,
      avatarIdx: p.avatarIdx,
      isHost: p.isHost,
      isBot: Boolean(p.isBot),
      botLevel: p.botLevel || 'medium',
      connected: p.connected,
    }));
  }

  getSnapshot(): NetSessionSnapshot {
    return {
      transport: this.transport,
      role: this.role,
      roomCode: this.roomCode,
      myPlayerId: this.myPlayerId,
      wifiSubView: this.wifiSubView,
      offlineSubView: this.offlineSubView,
      wifiAlert: this.wifiAlert ? { ...this.wifiAlert } : null,
      offlineAlert: this.offlineAlert ? { ...this.offlineAlert } : null,
      hostConnectionStatus: { ...this.hostConnectionStatus },
      pairing: this.pairing.getSnapshot(),
      lobbyPeers: this.lobbyPeers.map((p) => ({
        id: p.id,
        name: p.name,
        emoji: p.emoji || getAvatarPreset(p.avatarIdx).emoji,
        avatarIdx: p.avatarIdx,
        isHost: p.isHost,
        isBot: Boolean(p.isBot),
        botLevel: p.botLevel || 'medium',
        connected: p.connected,
      })),
      offlinePairingOpen: this.offlinePairingOpen,
      currentOfferStr: this.currentOfferStr,
      currentAnswerStr: this.currentAnswerStr,
    };
  }

  private emitChange(): void {
    this.callbacks.onStateChange?.(this.getSnapshot());
  }

  private setAlert(channel: 'WIFI' | 'OFFLINE', message: string, tone: AlertTone = 'info'): void {
    const val = message ? { message, tone } : null;
    if (channel === 'OFFLINE') this.offlineAlert = val;
    else this.wifiAlert = val;
    this.emitChange();
  }

  private setHostConnectionStatus(message: string, tone: HostConnTone = 'waiting'): void {
    this.hostConnectionStatus = { message, tone };
    this.emitChange();
  }

  getShareUrl(code: string): { url: string; isWebUrl: boolean } {
    if (typeof window !== 'undefined' && window.location) {
      const isHttp =
        window.location.protocol === 'http:' || window.location.protocol === 'https:';
      if (isHttp && window.location.host) {
        return {
          url: `${window.location.origin}${window.location.pathname}?room=${code}`,
          isWebUrl: true,
        };
      }
    }
    return { url: code, isWebUrl: false };
  }

  private isInHostGame(): boolean {
    const gs = this.callbacks.getGameState();
    return gs.mode === 'MULTI_HOST' && gs.screen === 'GAME';
  }

  private cleanupWifiAttemptResources(): void {
    this.wifiAttemptId += 1;
    if (this.connectTransitionTimer !== null) {
      this.timers.clearTimeout(this.connectTransitionTimer);
      this.connectTransitionTimer = null;
    }
    try {
      if (this.wifiHostConn) this.wifiHostConn.close();
    } catch {
      // ignore
    }
    try {
      if (this.peer) this.peer.destroy();
    } catch {
      // ignore
    }
    this.wifiHostConn = null;
    this.peer = null;
    const gs = this.callbacks.getGameState();
    if (this.role === 'GUEST' && this.transport === 'WIFI' && gs.mode !== 'MULTI_GUEST') {
      this.role = 'NONE';
      this.transport = 'NONE';
      this.roomCode = '';
    }
  }

  /* ------------------------------------------------------------
     A. MODE 2 : MULTI WI-FI (PEERJS + CODE 4 CHIFFRES)
     ------------------------------------------------------------ */

  createWifiHost(attempt = 0): void {
    if (!this.peerFactory) {
      this.setAlert(
        'WIFI',
        "PeerJS indisponible sans Internet. Passez sur l'onglet ✈️ Hors-Ligne !",
        'error',
      );
      return;
    }

    this.disconnect(false);
    this.transport = 'WIFI';
    this.role = 'HOST';
    this.myPlayerId = 0;
    const code = this.codeGenerator();
    this.roomCode = code;
    const attemptId = this.wifiAttemptId;

    this.setAlert('WIFI', 'Création de la salle Wi-Fi en cours...', 'info');

    try {
      const peer = this.peerFactory(`qwixx3d-${code}`, {
        debug: 0,
        config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },
      });
      this.peer = peer;

      peer.on('open', () => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        const prof = this.callbacks.getWifiProfile();
        this.wifiAlert = null;
        this.lobbyPeers = [
          {
            id: 0,
            token: this.getToken(),
            name: prof.name.trim() || 'Hôte',
            emoji: prof.emoji || getAvatarPreset(prof.avatarIdx).emoji,
            avatarIdx: prof.avatarIdx,
            isHost: true,
            isBot: false,
            botLevel: 'medium',
            connected: true,
            send: () => {},
            close: () => {},
          },
        ];
        this.hostConnectionStatus = { message: 'En attente de joueurs…', tone: 'waiting' };
        this.wifiSubView = 'HOST_LOBBY';
        this.callbacks.onSound?.('next');
        this.emitChange();
      });

      peer.on('connection', (conn) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        this.setHostConnectionStatus('Connexion d’un joueur en cours…', 'connecting');
        const adapter: PeerAdapter = {
          send: (obj) => {
            try {
              if (conn.open) conn.send(obj);
            } catch {
              // ignore closed channel
            }
          },
          close: () => {
            try {
              conn.close();
            } catch {
              // ignore
            }
          },
        };
        conn.on('data', (msg) => {
          if (attemptId !== this.wifiAttemptId) return;
          this.handleHostIncomingData(adapter, msg);
        });
        conn.on('close', () => {
          if (attemptId !== this.wifiAttemptId) return;
          this.handleHostPeerDisconnect(adapter);
        });
      });

      peer.on('error', (err) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        if (err && err.type === 'unavailable-id' && attempt < 5) {
          this.createWifiHost(attempt + 1);
          return;
        }
        this.cleanupWifiAttemptResources();
        this.role = 'NONE';
        this.transport = 'NONE';
        this.roomCode = '';
        this.wifiSubView = 'CHOICE';
        this.setAlert(
          'WIFI',
          'Impossible de joindre le serveur Wi-Fi. Essayez le mode ✈️ Hors-Ligne.',
          'error',
        );
      });
    } catch {
      this.role = 'NONE';
      this.transport = 'NONE';
      this.roomCode = '';
      this.wifiSubView = 'CHOICE';
      this.setAlert('WIFI', "Erreur d'initialisation WebRTC.", 'error');
    }
  }

  beginWifiQrScan(): void {
    this.disconnect(true, false);
    if (this.pairing.state !== PAIRING_STATES.IDLE) this.pairing.cancel();
    this.pairing.transition(PAIRING_STATES.SCAN, { source: 'qr' });
  }

  cancelWifiQrScan(): void {
    if (this.pairing.state === PAIRING_STATES.SCAN) {
      this.pairing.cancel();
      this.wifiSubView = 'CHOICE';
      this.emitChange();
    }
  }

  handleWifiQrPayload(raw: string, source: 'qr' | 'code' = 'qr'): void {
    if (
      this.pairing.state === PAIRING_STATES.IDLE ||
      this.pairing.state === PAIRING_STATES.ERROR ||
      this.pairing.state === PAIRING_STATES.SCAN
    ) {
      this.pairing.transition(PAIRING_STATES.DECODING, { source });
    }

    const code = extractWifiRoomCode(raw);
    if (!code) {
      this.pairing.fail('QR code non reconnu : aucun code de salle à 4 chiffres détecté.');
      return;
    }
    this.connectWifiWithCode(code);
  }

  joinWifiRoom(rawCode: string, opts: { source?: string } = {}): void {
    const source = opts.source || 'code';
    this.disconnect(false, false);
    if (this.pairing.state !== PAIRING_STATES.IDLE) this.pairing.cancel();

    const code = String(rawCode || '')
      .replace(/\D/g, '')
      .slice(0, 4);
    this.pairing.transition(PAIRING_STATES.DECODING, {
      source,
      roomCode: code,
      detail:
        code.length === 4 ? `Salle ${code} détectée, préparation…` : 'Vérification du code…',
    });

    if (code.length !== 4) {
      this.pairing.fail('Saisissez un code de salle à 4 chiffres.');
      return;
    }
    this.connectWifiWithCode(code);
  }

  connectWifiWithCode(code: string): void {
    if (!this.peerFactory) {
      this.pairing.fail("PeerJS indisponible sans Internet. Utilisez l'onglet ✈️ Hors-Ligne !");
      return;
    }

    this.cleanupWifiAttemptResources();
    const attemptId = this.wifiAttemptId;
    this.transport = 'WIFI';
    this.role = 'GUEST';
    this.roomCode = code;
    this.wifiAlert = null;
    this.pairing.transition(PAIRING_STATES.NEGOTIATING, { roomCode: code });

    try {
      const peer = this.peerFactory(undefined, {
        debug: 0,
        config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },
      });
      this.peer = peer;

      peer.on('open', () => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        const conn = peer.connect(`qwixx3d-${code}`, { reliable: true });
        this.wifiHostConn = conn;

        conn.on('open', () => {
          if (attemptId !== this.wifiAttemptId) return;
          const prof = this.callbacks.getWifiProfile();
          this.sendToHost({
            type: 'JOIN',
            token: this.getToken(),
            name: prof.name.trim() || 'Invité',
            emoji: prof.emoji || getAvatarPreset(prof.avatarIdx).emoji,
            avatarIdx: prof.avatarIdx,
          });
        });

        conn.on('data', (msg) => {
          if (attemptId !== this.wifiAttemptId) return;
          this.handleGuestIncomingData(msg);
        });

        conn.on('close', () => {
          if (attemptId !== this.wifiAttemptId) return;
          this.handleGuestDisconnectedFromHost();
        });

        conn.on('error', () => {
          if (attemptId !== this.wifiAttemptId) return;
          this.pairing.fail(`Impossible de joindre la salle ${code}.`);
        });
      });

      peer.on('error', (err) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        const msg =
          err && err.type === 'peer-unavailable'
            ? `Salle ${code} introuvable ou expirée.`
            : `Erreur réseau Wi-Fi (${err?.type || 'inconnu'}).`;
        this.pairing.fail(msg);
      });
    } catch {
      this.pairing.fail("Erreur d'initialisation WebRTC.");
    }
  }

  cancelWifiPairing(): void {
    this.pairing.cancel();
    this.wifiSubView = 'CHOICE';
    this.emitChange();
  }

  retryWifiPairing(): boolean {
    if (this.pairing.state === PAIRING_STATES.ERROR) {
      this.pairing.retry();
      return true;
    }
    this.beginWifiQrScan();
    return true;
  }

  /* ------------------------------------------------------------
     B. MODE 3 : MULTI HORS-LIGNE (DOUBLE QR P2P • WEBRTC NATIF)
     ------------------------------------------------------------ */

  private waitForIceComplete(pc: RTCPeerConnection, timeoutMs = 1500): Promise<void> {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') {
        resolve();
        return;
      }
      let done = false;
      let timerId: unknown = null;
      const finish = () => {
        if (done) return;
        done = true;
        if (timerId !== null) this.timers.clearTimeout(timerId);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      };
      const onState = () => {
        if (pc.iceGatheringState === 'complete') finish();
      };
      pc.addEventListener('icegatheringstatechange', onState);
      timerId = this.timers.setTimeout(finish, timeoutMs);
    });
  }

  initOfflineHost(): void {
    this.disconnect(false);
    this.transport = 'OFFLINE';
    this.role = 'HOST';
    this.myPlayerId = 0;
    this.roomCode = 'P2P';
    const prof = this.callbacks.getOfflineProfile();
    this.lobbyPeers = [
      {
        id: 0,
        token: this.getToken(),
        name: prof.name.trim() || 'Hôte',
        emoji: prof.emoji || getAvatarPreset(prof.avatarIdx).emoji,
        avatarIdx: prof.avatarIdx,
        isHost: true,
        isBot: false,
        botLevel: 'medium',
        connected: true,
        send: () => {},
        close: () => {},
      },
    ];
    this.offlinePairingOpen = false;
    this.offlineSubView = 'HOST_VIEW';
    this.callbacks.onSound?.('next');
    this.emitChange();
  }

  async createOfflineOfferForGuest(): Promise<void> {
    if (this.lobbyPeers.length >= 5) {
      this.setAlert('OFFLINE', 'Salon complet (5 joueurs maximum).', 'error');
      return;
    }
    this.cleanupPendingOfflinePc();
    this.setAlert('OFFLINE', 'Génération du QR Offre en cours...', 'info');

    try {
      const pc = new RTCPeerConnection({ iceServers: [] });
      const dc = pc.createDataChannel('qwixx-p2p', { ordered: true });
      this.pendingPc = pc;
      this.pendingDc = dc;

      const adapter: PeerAdapter = {
        send: (obj) => {
          try {
            if (dc.readyState === 'open') dc.send(JSON.stringify(obj));
          } catch {
            // ignore
          }
        },
        close: () => {
          try {
            dc.close();
          } catch {
            // ignore
          }
          try {
            pc.close();
          } catch {
            // ignore
          }
        },
      };

      dc.onopen = () => {
        this.pendingPc = null;
        this.pendingDc = null;
        this.offlinePairingOpen = false;
        this.setAlert('OFFLINE', '✅ Nouvel invité connecté en P2P direct !', 'success');
      };

      dc.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as unknown;
          this.handleHostIncomingData(adapter, msg);
        } catch {
          // ignore malformed JSON
        }
      };

      dc.onclose = () => this.handleHostPeerDisconnect(adapter);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this.waitForIceComplete(pc, 1500);

      if (!pc.localDescription?.sdp) {
        throw new Error('SDP local indisponible');
      }
      this.currentOfferStr = compressSignal({ t: 'O', s: pc.localDescription.sdp });
      this.offlineAlert = null;
      this.offlinePairingOpen = true;
      this.callbacks.onSound?.('next');
      this.emitChange();
    } catch {
      this.setAlert('OFFLINE', "Impossible de créer l'offre WebRTC locale.", 'error');
    }
  }

  async applyOfflineAnswerFromGuest(rawAnswer: string): Promise<void> {
    if (!this.pendingPc) {
      this.setAlert('OFFLINE', "Cliquez d'abord sur « Connecter un invité ».", 'error');
      return;
    }
    try {
      const data = decompressSignal(rawAnswer);
      if (!data || data.t !== 'A' || !data.s) {
        throw new Error('Format de réponse invalide');
      }
      await this.pendingPc.setRemoteDescription({ type: 'answer', sdp: data.s });
      this.setAlert('OFFLINE', 'Validation en cours...', 'info');
    } catch {
      this.setAlert('OFFLINE', 'QR Réponse invalide ou incomplet. Réessayez le scan.', 'error');
    }
  }

  async processOfflineOfferAsGuest(rawOffer: string): Promise<void> {
    this.disconnect(false);
    this.transport = 'OFFLINE';
    this.role = 'GUEST';
    this.roomCode = 'P2P';
    this.setAlert('OFFLINE', 'Création de votre QR Réponse...', 'info');

    try {
      const data = decompressSignal(rawOffer);
      if (!data || data.t !== 'O' || !data.s) {
        throw new Error('QR Offre non reconnu');
      }

      const pc = new RTCPeerConnection({ iceServers: [] });
      this.offlineGuestPc = pc;

      pc.ondatachannel = (ev) => {
        const dc = ev.channel;
        this.offlineGuestDc = dc;

        dc.onopen = () => {
          const prof = this.callbacks.getOfflineProfile();
          this.offlineAlert = null;
          this.sendToHost({
            type: 'JOIN',
            token: this.getToken(),
            name: prof.name.trim() || 'Invité',
            emoji: prof.emoji || getAvatarPreset(prof.avatarIdx).emoji,
            avatarIdx: prof.avatarIdx,
          });
          this.offlineSubView = 'GUEST_LOBBY';
          this.callbacks.onSound?.('cross', 2);
          this.emitChange();
        };

        dc.onmessage = (msgEv) => {
          try {
            const msg = JSON.parse(String(msgEv.data)) as unknown;
            this.handleGuestIncomingData(msg);
          } catch {
            // ignore
          }
        };

        dc.onclose = () => this.handleGuestDisconnectedFromHost();
      };

      await pc.setRemoteDescription({ type: 'offer', sdp: data.s });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await this.waitForIceComplete(pc, 1500);

      if (!pc.localDescription?.sdp) {
        throw new Error('SDP réponse indisponible');
      }
      this.currentAnswerStr = compressSignal({ t: 'A', s: pc.localDescription.sdp });
      this.offlineAlert = null;
      this.offlineSubView = 'GUEST_ANSWER';
      this.callbacks.onSound?.('next');
      this.emitChange();
    } catch {
      this.disconnect(false);
      this.offlineSubView = 'CHOICE';
      this.setAlert(
        'OFFLINE',
        "QR Offre invalide. Vérifiez que vous scannez le QR de l'hôte.",
        'error',
      );
    }
  }

  cleanupPendingOfflinePc(): void {
    try {
      if (this.pendingDc) this.pendingDc.close();
    } catch {
      // ignore
    }
    try {
      if (this.pendingPc) this.pendingPc.close();
    } catch {
      // ignore
    }
    this.pendingDc = null;
    this.pendingPc = null;
    this.currentOfferStr = '';
    this.offlinePairingOpen = false;
    this.emitChange();
  }

  /* ------------------------------------------------------------
     C. LOGIQUE PARTAGÉE HÔTE / INVITÉ (WI-FI & HORS-LIGNE)
     ------------------------------------------------------------ */

  sendToHost(obj: NetMessage): void {
    if (this.transport === 'WIFI') {
      try {
        if (this.wifiHostConn && this.wifiHostConn.open) {
          this.wifiHostConn.send(obj);
        }
      } catch {
        // ignore
      }
    } else if (this.transport === 'OFFLINE') {
      try {
        if (this.offlineGuestDc && this.offlineGuestDc.readyState === 'open') {
          this.offlineGuestDc.send(JSON.stringify(obj));
        }
      } catch {
        // ignore
      }
    }
  }

  broadcast(obj: NetMessage): void {
    this.lobbyPeers.forEach((p) => {
      if (!p.isHost && p.connected && p.send) {
        p.send(obj);
      }
    });
  }

  broadcastLobbyState(): void {
    const publicPlayers: LobbyPeerPublic[] = this.lobbyPeers.map((p) => ({
      id: p.id,
      name: p.name,
      emoji: p.emoji || getAvatarPreset(p.avatarIdx).emoji,
      avatarIdx: p.avatarIdx,
      isHost: p.isHost,
      isBot: Boolean(p.isBot),
      botLevel: p.botLevel || 'medium',
      connected: p.connected,
    }));
    this.lobbyPeers.forEach((p) => {
      if (!p.isHost && p.connected && p.send) {
        p.send({
          type: 'LOBBY_STATE',
          roomCode: this.roomCode,
          players: publicPlayers,
          myPlayerId: p.id,
        });
      }
    });
  }

  broadcastGameState(state: GameState, event: GameStateEvent | null = null): void {
    if (this.role !== 'HOST') return;
    this.lobbyPeers.forEach((p) => {
      if (!p.isHost && p.connected && p.send) {
        p.send(buildGameStatePayload(state, p.id, event, this.transport, this.roomCode));
      }
    });
  }

  broadcastDiceFrame(frames: DiceFramePose[]): void {
    if (this.role !== 'HOST') return;
    this.broadcast({ type: 'DICE_FRAME', frames });
  }

  broadcastDiceFinal(poses: DiceFramePose[]): void {
    if (this.role !== 'HOST') return;
    this.broadcast({ type: 'DICE_FINAL', poses });
  }

  addBotToLobby(level: AiLevel = 'medium'): void {
    if (this.role !== 'HOST') return;
    if (this.lobbyPeers.length >= 5) {
      this.setAlert(
        this.transport === 'OFFLINE' ? 'OFFLINE' : 'WIFI',
        'Salon complet (5 joueurs maximum).',
        'error',
      );
      return;
    }
    const usedNames = new Set(this.lobbyPeers.map((p) => p.name));
    const usedAvatars = new Set(this.lobbyPeers.map((p) => p.avatarIdx));
    const name = AI_BOT_NAMES.find((n) => !usedNames.has(n)) || `Bot ${this.lobbyPeers.length}`;
    let avatarIdx = AVATAR_PRESETS.findIndex((_, i) => !usedAvatars.has(i));
    if (avatarIdx === -1) avatarIdx = this.lobbyPeers.length % AVATAR_PRESETS.length;

    const botPeer: InternalLobbyPeer = {
      id: this.lobbyPeers.length,
      token: `bot_${Date.now().toString(36)}_${this.lobbyPeers.length}`,
      name,
      emoji: getAvatarPreset(avatarIdx).emoji,
      avatarIdx,
      isHost: false,
      isBot: true,
      botLevel: normalizeDifficulty(level),
      connected: true,
      send: () => {},
      close: () => {},
    };
    this.lobbyPeers.push(botPeer);
    this.callbacks.onSound?.('cross', this.lobbyPeers.length);
    this.broadcastLobbyState();
    this.emitChange();
  }

  removeBotFromLobby(botId: number): void {
    if (this.role !== 'HOST') return;
    this.lobbyPeers = this.lobbyPeers.filter((p) => !(p.isBot && p.id === botId));
    this.lobbyPeers.forEach((p, idx) => {
      p.id = idx;
    });
    this.callbacks.onSound?.('undo');
    this.broadcastLobbyState();
    this.emitChange();
  }

  syncHostLobbyProfile(profile: DeviceProfile): void {
    if (this.role !== 'HOST') return;
    const hostPeer = this.lobbyPeers.find((p) => p.isHost || p.id === 0);
    if (!hostPeer) return;
    hostPeer.name = profile.name;
    hostPeer.emoji = profile.emoji;
    hostPeer.avatarIdx = profile.avatarIdx;
    this.broadcastLobbyState();
    this.emitChange();
  }

  private handleHostPeerDisconnect(adapter: PeerAdapter): void {
    const peerEntry = this.lobbyPeers.find((p) => p.adapter === adapter);
    if (!peerEntry) return;
    const av = getPlayerAvatar(peerEntry);

    if (this.isInHostGame()) {
      peerEntry.connected = false;
      this.callbacks.onToast?.(`⚠️ ${av.emoji} ${peerEntry.name} s'est déconnecté`, 2200);
      this.callbacks.onHostPeerConnectionChange?.(peerEntry.token, false, peerEntry.name, av.emoji);
      this.emitChange();
    } else {
      this.lobbyPeers = this.lobbyPeers.filter((p) => p.adapter !== adapter);
      this.lobbyPeers.forEach((p, idx) => {
        p.id = idx;
      });
      const hasOtherHuman = this.lobbyPeers.some((p) => !p.isHost && !p.isBot && p.connected);
      this.hostConnectionStatus = {
        message: hasOtherHuman
          ? `⚠️ ${av.emoji} ${peerEntry.name} est parti`
          : 'En attente de joueurs…',
        tone: hasOtherHuman ? 'warning' : 'waiting',
      };
      this.broadcastLobbyState();
      this.emitChange();
    }
  }

  private handleGuestDisconnectedFromHost(): void {
    if (this.role !== 'GUEST') return;
    const prevTransport = this.transport;
    if (prevTransport === 'WIFI') {
      if (
        this.pairing.state === PAIRING_STATES.NEGOTIATING ||
        this.pairing.state === PAIRING_STATES.CONNECTED
      ) {
        this.pairing.fail("Connexion interrompue avec l'hôte.");
        return;
      }
      if (this.pairing.state !== PAIRING_STATES.IDLE) {
        this.pairing.cancel();
      }
    }
    this.role = 'NONE';
    this.transport = 'NONE';
    this.roomCode = '';
    this.lobbyPeers = [];
    if (prevTransport === 'OFFLINE') {
      this.offlineSubView = 'CHOICE';
      this.offlineAlert = { message: "Déconnecté de l'hôte.", tone: 'error' };
    } else {
      this.wifiSubView = 'CHOICE';
      this.wifiAlert = { message: 'Déconnecté de la salle.', tone: 'error' };
    }
    this.callbacks.onToast?.("⚠️ Connexion perdue avec l'hôte", 2600);
    this.callbacks.onGuestDisconnected?.(prevTransport);
    this.emitChange();
  }

  private handleHostIncomingData(adapter: PeerAdapter, rawMsg: unknown): void {
    if (!rawMsg || typeof rawMsg !== 'object' || !('type' in rawMsg)) return;
    const msg = rawMsg as NetMessage;

    if (msg.type === 'JOIN') {
      const inGame = this.isInHostGame();
      const existing = this.lobbyPeers.find((p) => p.token === msg.token);

      if (existing) {
        existing.adapter = adapter;
        existing.send = adapter.send;
        existing.close = adapter.close;
        existing.connected = true;
        if (!inGame) {
          const nameRes = validatePlayerName(msg.name, existing.name);
          existing.name = nameRes.value;
          if (typeof msg.avatarIdx === 'number') existing.avatarIdx = msg.avatarIdx;
          if (msg.emoji) {
            const emRes = validateEmojiInput(
              msg.emoji,
              existing.emoji || getAvatarPreset(existing.avatarIdx).emoji,
            );
            existing.emoji = emRes.value;
          }
        }
        const avEx = getPlayerAvatar(existing);
        this.hostConnectionStatus = {
          message: `Joueur connecté : ${avEx.emoji} ${existing.name}`,
          tone: 'connected',
        };
        if (inGame) {
          this.callbacks.onHostPeerConnectionChange?.(
            existing.token,
            true,
            existing.name,
            avEx.emoji,
          );
          const updatedState = this.callbacks.getGameState();
          adapter.send(
            buildGameStatePayload(updatedState, existing.id, null, this.transport, this.roomCode),
          );
          this.broadcastGameState(updatedState, null);
        } else {
          this.broadcastLobbyState();
        }
        this.emitChange();
        return;
      }

      if (inGame) {
        adapter.send({ type: 'REJECT', reason: 'La partie a déjà démarré !' });
        return;
      }
      if (this.lobbyPeers.length >= 5) {
        adapter.send({ type: 'REJECT', reason: 'Salon complet (5 joueurs max).' });
        return;
      }

      const avIdx =
        typeof msg.avatarIdx === 'number'
          ? msg.avatarIdx
          : this.lobbyPeers.length % AVATAR_PRESETS.length;
      const nameRes = validatePlayerName(msg.name, `Joueur ${this.lobbyPeers.length + 1}`);
      const emRes = validateEmojiInput(msg.emoji, getAvatarPreset(avIdx).emoji);
      const newToken =
        typeof msg.token === 'string' && msg.token.trim().length > 0
          ? msg.token
          : `p_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36)}`;
      const newPeer: InternalLobbyPeer = {
        id: this.lobbyPeers.length,
        token: newToken,
        name: nameRes.value,
        emoji: emRes.value,
        avatarIdx: avIdx,
        isHost: false,
        isBot: false,
        botLevel: 'medium',
        connected: true,
        adapter,
        send: adapter.send,
        close: adapter.close,
      };
      this.lobbyPeers.push(newPeer);
      this.callbacks.onSound?.('cross', this.lobbyPeers.length);
      const av = getPlayerAvatar(newPeer);
      this.hostConnectionStatus = {
        message: `Joueur connecté : ${av.emoji} ${newPeer.name}`,
        tone: 'connected',
      };
      this.callbacks.onToast?.(`🎉 ${av.emoji} ${newPeer.name} a rejoint la partie !`, 1900);
      this.broadcastLobbyState();
      this.emitChange();
      return;
    }

    if (msg.type === 'PROFILE_UPDATE') {
      const lobbySender = this.lobbyPeers.find(
        (p) =>
          (msg.token && p.token === msg.token) ||
          (typeof msg.playerId === 'number' && p.id === msg.playerId),
      );
      if (!lobbySender) return;
      const nameRes = validatePlayerName(msg.name, lobbySender.name);
      const emRes = validateEmojiInput(
        msg.emoji,
        lobbySender.emoji || getAvatarPreset(lobbySender.avatarIdx).emoji,
      );
      const nextAvatarIdx = ProfileStore.resolveAvatarIdxForEmoji(
        emRes.value,
        typeof msg.avatarIdx === 'number' ? msg.avatarIdx : lobbySender.avatarIdx,
      );
      const outMsg = buildProfileUpdateMessage({
        playerId: lobbySender.id,
        token: null,
        name: nameRes.value,
        emoji: emRes.value,
        avatarIdx: nextAvatarIdx,
      });
      lobbySender.name = outMsg.name;
      lobbySender.emoji = outMsg.emoji;
      lobbySender.avatarIdx = outMsg.avatarIdx;

      if (this.isInHostGame()) {
        this.callbacks.onHostProfileUpdateInGame?.(outMsg);
        this.broadcast(outMsg);
      } else {
        this.broadcastLobbyState();
      }
      this.emitChange();
      return;
    }

    const gs = this.callbacks.getGameState();
    if (gs.mode !== 'MULTI_HOST') return;
    if (!('token' in msg) || typeof msg.token !== 'string') return;
    const sender = gs.players.find((p) => p.token === msg.token);
    if (!sender) return;

    if (msg.type === 'REQUEST_ROLL') {
      if (gs.phase === 'ROLL' && gs.players[gs.activePlayerIdx]?.id === sender.id) {
        this.callbacks.onHostRequestRoll?.(sender.id);
      }
    } else if (msg.type === 'P1_PICK') {
      if (gs.phase === 'PHASE_1') {
        this.callbacks.onHostPhase1Pick?.(sender.id, msg.pick || null);
      }
    } else if (msg.type === 'P1_CONFIRM') {
      if (gs.phase === 'PHASE_1') {
        this.callbacks.onHostPhase1Confirm?.(sender.id, msg.pick || null);
      }
    } else if (msg.type === 'P2_PICK') {
      if (gs.phase === 'PHASE_2' && gs.players[gs.activePlayerIdx]?.id === sender.id) {
        this.callbacks.onHostPhase2Pick?.(sender.id, msg.pick || null);
      }
    } else if (msg.type === 'P2_CONFIRM') {
      if (gs.phase === 'PHASE_2' && gs.players[gs.activePlayerIdx]?.id === sender.id) {
        this.callbacks.onHostPhase2Confirm?.(sender.id, msg.pick || null);
      }
    } else if (msg.type === 'LOCK_LOSER_ALT') {
      this.callbacks.onHostLockLoserAlt?.(sender.id, msg.row, msg.idx);
    }
  }

  private handleGuestIncomingData(rawMsg: unknown): void {
    if (!rawMsg || typeof rawMsg !== 'object' || !('type' in rawMsg)) return;
    const msg = rawMsg as NetMessage;

    if (msg.type === 'REJECT') {
      const ch = this.transport === 'OFFLINE' ? 'OFFLINE' : 'WIFI';
      if (ch === 'WIFI') {
        this.pairing.fail(msg.reason || 'Connexion refusée.');
        return;
      }
      this.disconnect(false);
      this.offlineSubView = 'CHOICE';
      this.setAlert('OFFLINE', msg.reason || 'Connexion refusée.', 'error');
      return;
    }

    if (msg.type === 'LOBBY_STATE') {
      this.lobbyPeers = (msg.players || []).map((p) => ({
        ...p,
        token: '',
        send: () => {},
        close: () => {},
      }));
      if (typeof msg.myPlayerId === 'number') this.myPlayerId = msg.myPlayerId;
      if (this.transport === 'WIFI') {
        if (this.pairing.state === PAIRING_STATES.NEGOTIATING) {
          const code = this.roomCode;
          this.pairing.transition(PAIRING_STATES.CONNECTED, { roomCode: code });
          const attemptId = this.wifiAttemptId;
          this.connectTransitionTimer = this.timers.setTimeout(() => {
            this.connectTransitionTimer = null;
            if (attemptId !== this.wifiAttemptId) return;
            if (this.pairing.state === PAIRING_STATES.CONNECTED) {
              this.pairing.transition(PAIRING_STATES.IN_GAME, { roomCode: code });
              this.wifiSubView = 'GUEST_LOBBY';
              this.callbacks.onSound?.('next');
              this.emitChange();
            }
          }, this.connectTransitionDelayMs);
        }
      }
      this.emitChange();
      return;
    }

    if (msg.type === 'DICE_FRAME') {
      this.callbacks.onGuestDiceFrame?.(msg.frames);
      return;
    }

    if (msg.type === 'DICE_FINAL') {
      this.callbacks.onGuestDiceFinal?.(msg.poses);
      return;
    }

    if (msg.type === 'PROFILE_UPDATE') {
      this.callbacks.onGuestProfileUpdate?.(msg, msg.playerId !== this.myPlayerId);
      return;
    }

    if (msg.type === 'GAME_STATE') {
      if (msg.transport === 'WIFI' || msg.transport === 'OFFLINE') {
        this.transport = msg.transport;
      }
      if (msg.roomCode) this.roomCode = msg.roomCode;
      if (typeof msg.myPlayerId === 'number') this.myPlayerId = msg.myPlayerId;

      if (this.transport === 'WIFI') {
        if (this.connectTransitionTimer !== null) {
          this.timers.clearTimeout(this.connectTransitionTimer);
          this.connectTransitionTimer = null;
        }
        if (this.pairing.state === PAIRING_STATES.NEGOTIATING) {
          this.pairing.transition(PAIRING_STATES.CONNECTED, { roomCode: this.roomCode });
        }
        if (this.pairing.state === PAIRING_STATES.CONNECTED) {
          this.pairing.transition(PAIRING_STATES.IN_GAME, { roomCode: this.roomCode });
        }
      }
      this.callbacks.onGuestGameState?.(msg);
      this.emitChange();
    }
  }

  disconnect(clearAlerts = true, resetPairing = true): void {
    this.wifiAttemptId += 1;
    if (this.connectTransitionTimer !== null) {
      this.timers.clearTimeout(this.connectTransitionTimer);
      this.connectTransitionTimer = null;
    }
    if (resetPairing) {
      this.pairing.clearTimeout();
      if (this.pairing.state !== PAIRING_STATES.IDLE) {
        this.pairing.transition(PAIRING_STATES.IDLE);
      }
    }
    this.cleanupPendingOfflinePcSilent();
    try {
      if (this.wifiHostConn) this.wifiHostConn.close();
    } catch {
      // ignore
    }
    try {
      if (this.peer) this.peer.destroy();
    } catch {
      // ignore
    }
    try {
      if (this.offlineGuestDc) this.offlineGuestDc.close();
    } catch {
      // ignore
    }
    try {
      if (this.offlineGuestPc) this.offlineGuestPc.close();
    } catch {
      // ignore
    }
    for (const p of this.lobbyPeers) {
      try {
        p.close();
      } catch {
        // ignore
      }
    }

    this.peer = null;
    this.wifiHostConn = null;
    this.offlineGuestDc = null;
    this.offlineGuestPc = null;
    this.lobbyPeers = [];
    this.transport = 'NONE';
    this.role = 'NONE';
    this.roomCode = '';
    this.myPlayerId = 0;
    this.currentOfferStr = '';
    this.currentAnswerStr = '';
    this.offlinePairingOpen = false;
    this.wifiSubView = 'CHOICE';
    this.offlineSubView = 'CHOICE';
    this.hostConnectionStatus = { message: 'En attente de joueurs…', tone: 'waiting' };
    if (clearAlerts) {
      this.wifiAlert = null;
      this.offlineAlert = null;
    }
    this.emitChange();
  }

  private cleanupPendingOfflinePcSilent(): void {
    try {
      if (this.pendingDc) this.pendingDc.close();
    } catch {
      // ignore
    }
    try {
      if (this.pendingPc) this.pendingPc.close();
    } catch {
      // ignore
    }
    this.pendingDc = null;
    this.pendingPc = null;
    this.currentOfferStr = '';
    this.offlinePairingOpen = false;
  }

  /**
   * Full cleanup guaranteed to release every PeerJS peer, connection, WebRTC handle and timer.
   */
  dispose(): void {
    this.disconnect(true, true);
  }
}
