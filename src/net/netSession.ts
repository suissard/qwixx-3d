import {
  AI_BOT_NAMES,
  AVATAR_PRESETS,
  buildGameStatePayload,
  buildProfileUpdateMessage,
  formatPlayerDisplayName,
  getAvatarPreset,
  getManualPhase1Order,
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
  type RosterEntry,
  type RowKey,
  type SerializedGameStatePayload,
} from '../sim';
import {
  buildRosterForRecipient,
  clearRoomSession,
  electNextHost,
  getBrowserSessionStorage,
  getFailoverCandidateOrder,
  hashToken,
  loadRoomSession,
  resolveHostClaim,
  saveRoomSession,
  type SavedRoomSession,
  type SessionStorageLike,
} from './failover';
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
import type { HostClaimMessage, LobbyPeerPublic, NetMessage, PingMessage, PongMessage } from './protocol';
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
export type FailoverBannerKind = 'HOST_LOST' | 'RECONNECTING' | 'HOST_PROMOTED';
export type FailoverBannerTone = 'warning' | 'info' | 'success';

const LEGACY_TOKEN_STORAGE_KEY = 'qwixx_token_v3';

export interface NetAlert {
  message: string;
  tone: AlertTone;
}

export interface HostConnectionStatus {
  message: string;
  tone: HostConnTone;
}

export interface FailoverBanner {
  kind: FailoverBannerKind;
  message: string;
  tone: FailoverBannerTone;
  hostName?: string;
}

export interface PeerAdapter {
  send: (obj: NetMessage) => void;
  close: () => void;
}

export interface InternalLobbyPeer extends LobbyPlayerSpec {
  peerId: string;
  tokenHash: string;
  adapter?: PeerAdapter;
  send: (obj: NetMessage) => void;
  close: () => void;
}

export interface NetSessionSnapshot {
  transport: NetTransport;
  role: NetRole;
  roomCode: string;
  myPlayerId: number;
  myPeerId: string;
  hostEpoch: number;
  hostPlayerId: number;
  hostPeerId: string;
  roster: RosterEntry[];
  failoverBanner: FailoverBanner | null;
  savedSession: SavedRoomSession | null;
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

export interface PromoteToHostInfo {
  myPlayerId: number;
  myToken: string;
  connectedByPlayerId: Record<number, boolean>;
  hostName: string;
  epoch: number;
}

export interface StepDownToGuestInfo {
  hostPlayerId: number;
  hostPeerId: string;
  hostName: string;
  epoch: number;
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
  onHostPeerConnectionChange?: (
    token: string,
    connected: boolean,
    peerName: string,
    emoji: string,
    playerId?: number,
  ) => void;
  onHostProfileUpdateInGame?: (msg: ProfileUpdateMessage) => void;
  // Failover callbacks
  onPromoteToHost?: (info: PromoteToHostInfo) => void;
  onStepDownToGuest?: (info: StepDownToGuestInfo) => void;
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
  sessionStorage?: SessionStorageLike | null;
  codeGenerator?: () => string;
  token?: string;
  negotiationTimeoutMs?: number;
  connectTransitionDelayMs?: number;
  enableHeartbeat?: boolean;
  heartbeatIntervalMs?: number;
  hostSilenceTimeoutMs?: number;
  failoverProbeTimeoutMs?: number;
  failoverReconnectTimeoutMs?: number;
  callbacks: NetSessionCallbacks;
}

export class NetSession {
  transport: NetTransport = 'NONE';
  role: NetRole = 'NONE';
  roomCode = '';
  myToken = '';
  myPlayerId = 0;
  myPeerId = '';
  hostEpoch = 0;
  hostPlayerId = 0;
  hostPeerId = '';

  private peerFactory: PeerFactory | null;
  private timers: TimerApi;
  private storage: SessionStorageLike | null;
  private codeGenerator: () => string;
  private negotiationTimeoutMs: number;
  private connectTransitionDelayMs: number;
  private enableHeartbeat: boolean;
  private heartbeatIntervalMs: number;
  private hostSilenceTimeoutMs: number;
  private failoverProbeTimeoutMs: number;
  private failoverReconnectTimeoutMs: number;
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
  private roster: RosterEntry[] = [];
  private tokenToPlayerId = new Map<string, number>();
  private lastAuthoritativeGameState: SerializedGameStatePayload | null = null;
  private savedSession: SavedRoomSession | null = null;
  private failoverBanner: FailoverBanner | null = null;
  private pendingPromotedHostName = '';

  // Failover & presence state
  private failoverInProgress = false;
  private failoverLostHostId = 0;
  private failoverLostHostSeat = 0;
  private failoverDeadIds = new Set<number>();
  private failoverAliveIds = new Set<number>();
  private failoverProbeTarget: RosterEntry | null = null;
  private failoverProbeConn: PeerConnectionLike | null = null;
  private failoverProbeTimer: unknown = null;
  private failoverDeadlineTimer: unknown = null;
  private auxiliaryConns = new Set<PeerConnectionLike>();

  // Resume queue (after reload)
  private resumeActive = false;
  private resumeQueue: string[] = [];
  private resumeCurrentTarget = '';
  private resumeSaved: SavedRoomSession | null = null;

  // Reconnect tracking (when yielding / following HOST_CLAIM)
  private reconnectingToHostPeerId = '';

  // Heartbeat / silence detection
  private heartbeatTimer: unknown = null;
  private silenceTimer: unknown = null;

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
    this.storage =
      options.sessionStorage === undefined ? getBrowserSessionStorage() : options.sessionStorage;
    this.codeGenerator =
      options.codeGenerator ?? (() => String(Math.floor(1000 + Math.random() * 9000)));
    this.negotiationTimeoutMs = options.negotiationTimeoutMs ?? PAIRING_NEGOTIATION_TIMEOUT_MS;
    this.connectTransitionDelayMs = options.connectTransitionDelayMs ?? 350;
    this.enableHeartbeat =
      options.enableHeartbeat === undefined ? options.timers === undefined : options.enableHeartbeat;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 3000;
    this.hostSilenceTimeoutMs = options.hostSilenceTimeoutMs ?? 9000;
    this.failoverProbeTimeoutMs = options.failoverProbeTimeoutMs ?? 2500;
    this.failoverReconnectTimeoutMs = options.failoverReconnectTimeoutMs ?? 8000;
    this.callbacks = options.callbacks;

    this.savedSession = loadRoomSession(this.storage);
    if (options.token) {
      this.myToken = options.token;
    } else if (this.savedSession?.token) {
      this.myToken = this.savedSession.token;
    }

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
    if (this.savedSession?.token) {
      this.myToken = this.savedSession.token;
      return this.myToken;
    }
    try {
      if (this.storage) {
        const saved = this.storage.getItem(LEGACY_TOKEN_STORAGE_KEY);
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
      if (this.storage) {
        this.storage.setItem(LEGACY_TOKEN_STORAGE_KEY, tok);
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

  getRoster(): RosterEntry[] {
    return this.roster.map((r) => ({ ...r }));
  }

  getSavedSession(): SavedRoomSession | null {
    return this.savedSession ? { ...this.savedSession } : null;
  }

  dismissFailoverBanner(): void {
    if (!this.failoverBanner) return;
    this.failoverBanner = null;
    this.emitChange();
  }

  getSnapshot(): NetSessionSnapshot {
    return {
      transport: this.transport,
      role: this.role,
      roomCode: this.roomCode,
      myPlayerId: this.myPlayerId,
      myPeerId: this.myPeerId,
      hostEpoch: this.hostEpoch,
      hostPlayerId: this.hostPlayerId,
      hostPeerId: this.hostPeerId,
      roster: this.roster.map((r) => ({ ...r })),
      failoverBanner: this.failoverBanner ? { ...this.failoverBanner } : null,
      savedSession: this.savedSession ? { ...this.savedSession } : null,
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
        peerId: p.peerId || undefined,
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

  private hasAuthoritativeGameState(): boolean {
    const gs = this.callbacks.getGameState();
    return gs.screen === 'GAME' && gs.players.length >= 2 && this.lastAuthoritativeGameState !== null;
  }

  private persistCurrentSession(inGame: boolean): void {
    if (this.transport !== 'WIFI' || !this.roomCode) return;
    const token = this.getToken();
    if (!token) return;

    const sortedRoster = [...this.roster].sort((a, b) => a.seat - b.seat || a.playerId - b.playerId);
    let orderedPeerIds: string[] = [];
    if (sortedRoster.length > 0) {
      const mySeatIdx = Math.max(
        0,
        sortedRoster.findIndex((r) => r.playerId === this.myPlayerId),
      );
      const order = getManualPhase1Order(sortedRoster, mySeatIdx);
      orderedPeerIds = order
        .map((idx) => sortedRoster[idx])
        .filter((r): r is RosterEntry => Boolean(r && !r.isBot && r.peerId && r.peerId !== this.myPeerId))
        .map((r) => r.peerId);
    }

    const ok = saveRoomSession(
      {
        code: this.roomCode,
        token,
        playerId: this.myPlayerId,
        hostPeerId: this.hostPeerId || `qwixx3d-${this.roomCode}`,
        rosterPeerIds: orderedPeerIds,
        epoch: this.hostEpoch,
        inGame,
      },
      this.storage,
    );
    if (ok) {
      this.savedSession = loadRoomSession(this.storage);
    }
  }

  clearSavedSession(): void {
    clearRoomSession(this.storage);
    try {
      if (this.storage) {
        if (typeof this.storage.removeItem === 'function') {
          this.storage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
        } else {
          this.storage.setItem(LEGACY_TOKEN_STORAGE_KEY, '');
        }
      }
    } catch {
      // ignore
    }
    this.savedSession = null;
    this.myToken = '';
    this.emitChange();
  }

  /**
   * Abandon volontaire d'une partie ou d'un salon : efface le token et la session enregistrée.
   */
  abandonSession(clearAlerts = true): void {
    this.clearSavedSession();
    this.disconnect(clearAlerts, true);
  }

  private clearHeartbeatTimers(): void {
    if (this.heartbeatTimer !== null) {
      this.timers.clearTimeout(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.silenceTimer !== null) {
      this.timers.clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  private clearFailoverTimersAndProbes(): void {
    if (this.failoverProbeTimer !== null) {
      this.timers.clearTimeout(this.failoverProbeTimer);
      this.failoverProbeTimer = null;
    }
    if (this.failoverDeadlineTimer !== null) {
      this.timers.clearTimeout(this.failoverDeadlineTimer);
      this.failoverDeadlineTimer = null;
    }
    try {
      this.failoverProbeConn?.close();
    } catch {
      // ignore
    }
    this.failoverProbeConn = null;
    this.failoverProbeTarget = null;
  }

  private closeAuxiliaryConns(): void {
    for (const c of [...this.auxiliaryConns]) {
      try {
        c.close();
      } catch {
        // ignore
      }
    }
    this.auxiliaryConns.clear();
  }

  private startHostHeartbeat(): void {
    this.clearHeartbeatTimers();
    if (!this.enableHeartbeat || this.role !== 'HOST' || this.transport !== 'WIFI') return;
    const attemptId = this.wifiAttemptId;
    const scheduleTick = () => {
      this.heartbeatTimer = this.timers.setTimeout(() => {
        this.heartbeatTimer = null;
        if (attemptId !== this.wifiAttemptId || this.role !== 'HOST') return;
        const ping: PingMessage = {
          type: 'PING',
          ts: Date.now(),
          epoch: this.hostEpoch,
          fromPlayerId: this.myPlayerId,
          fromPeerId: this.myPeerId,
        };
        this.broadcast(ping);
        scheduleTick();
      }, this.heartbeatIntervalMs);
    };
    scheduleTick();
  }

  private resetGuestSilenceTimer(): void {
    if (this.silenceTimer !== null) {
      this.timers.clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (
      !this.enableHeartbeat ||
      this.role !== 'GUEST' ||
      this.transport !== 'WIFI' ||
      this.failoverInProgress ||
      this.hostSilenceTimeoutMs <= 0
    ) {
      return;
    }
    const attemptId = this.wifiAttemptId;
    this.silenceTimer = this.timers.setTimeout(() => {
      this.silenceTimer = null;
      if (attemptId !== this.wifiAttemptId || this.role !== 'GUEST' || this.failoverInProgress) {
        return;
      }
      if (this.hasAuthoritativeGameState()) {
        this.beginHostFailover();
      }
    }, this.hostSilenceTimeoutMs);
  }

  private cleanupWifiAttemptResources(): void {
    this.wifiAttemptId += 1;
    if (this.connectTransitionTimer !== null) {
      this.timers.clearTimeout(this.connectTransitionTimer);
      this.connectTransitionTimer = null;
    }
    this.clearHeartbeatTimers();
    this.clearFailoverTimersAndProbes();
    this.closeAuxiliaryConns();
    this.failoverInProgress = false;
    this.resumeActive = false;
    this.resumeQueue = [];
    this.resumeCurrentTarget = '';
    this.resumeSaved = null;
    this.reconnectingToHostPeerId = '';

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
    this.hostEpoch = 0;
    this.hostPlayerId = 0;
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

      peer.on('open', (id) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        const prof = this.callbacks.getWifiProfile();
        const hostToken = this.getToken();
        this.myPeerId = id || peer.id || `qwixx3d-${code}`;
        this.hostPeerId = this.myPeerId;
        this.wifiAlert = null;
        this.lobbyPeers = [
          {
            id: 0,
            token: hostToken,
            tokenHash: hashToken(hostToken),
            peerId: this.myPeerId,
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
        this.tokenToPlayerId.clear();
        this.tokenToPlayerId.set(hostToken, 0);
        this.roster = buildRosterForRecipient(this.lobbyPeers, 0);
        this.hostConnectionStatus = { message: 'En attente de joueurs…', tone: 'waiting' };
        this.wifiSubView = 'HOST_LOBBY';
        this.callbacks.onSound?.('next');
        this.emitChange();
      });

      peer.on('connection', (conn) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        this.attachIncomingPeerConnection(attemptId, conn);
      });

      peer.on('error', (err) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        if (err && err.type === 'unavailable-id' && attempt < 5) {
          this.createWifiHost(attempt + 1);
          return;
        }
        if (err && err.type === 'peer-unavailable') {
          // Best-effort outbound HOST_CLAIM or similar on a host should not tear down the room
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

  private attachIncomingPeerConnection(attemptId: number, conn: PeerConnectionLike): void {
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

    if (this.role === 'HOST') {
      this.setHostConnectionStatus('Connexion d’un joueur en cours…', 'connecting');
    }

    conn.on('data', (rawMsg) => {
      if (attemptId !== this.wifiAttemptId) return;
      this.handleIncomingPeerData(adapter, conn, rawMsg);
    });

    conn.on('close', () => {
      if (attemptId !== this.wifiAttemptId) return;
      if (this.role === 'HOST') {
        this.handleHostPeerDisconnect(adapter);
      }
    });
  }

  private handleIncomingPeerData(
    adapter: PeerAdapter,
    conn: PeerConnectionLike,
    rawMsg: unknown,
  ): void {
    if (!rawMsg || typeof rawMsg !== 'object' || !('type' in rawMsg)) return;
    const msg = rawMsg as NetMessage;

    if (msg.type === 'PING') {
      const pong: PongMessage = {
        type: 'PONG',
        ts: msg.ts,
        epoch: this.hostEpoch,
        playerId: this.myPlayerId,
        peerId: this.myPeerId,
        hostPlayerId: this.hostPlayerId,
        hostPeerId: this.hostPeerId,
      };
      adapter.send(pong);
      return;
    }

    if (msg.type === 'HOST_CLAIM') {
      this.handleIncomingHostClaim(msg, adapter);
      return;
    }

    if (this.role === 'HOST') {
      this.handleHostIncomingData(adapter, msg);
      return;
    }

    // Invité recevant un JOIN d'un joueur qui tente de reprendre la partie : redirection vers l'hôte connu
    if (this.role === 'GUEST' && msg.type === 'JOIN') {
      if (this.hostPeerId && this.hostPeerId !== this.myPeerId && !this.failoverInProgress) {
        const redirect: HostClaimMessage = {
          type: 'HOST_CLAIM',
          epoch: Math.max(1, this.hostEpoch),
          hostPlayerId: this.hostPlayerId,
          hostPeerId: this.hostPeerId,
          roomCode: this.roomCode,
        };
        adapter.send(redirect);
        try {
          conn.close();
        } catch {
          // ignore
        }
      }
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

  /**
   * Reprend une partie Wi-Fi en cours à partir de la session stockée dans `sessionStorage`.
   * Tente l'hôte connu, puis `qwixx3d-<code>`, puis les pairs du roster dans l'ordre.
   */
  resumeSavedWifiGame(): void {
    const saved = loadRoomSession(this.storage) ?? this.savedSession;
    if (!saved || !saved.code || !saved.token) {
      this.savedSession = null;
      this.setAlert('WIFI', 'Aucune partie enregistrée à reprendre.', 'error');
      return;
    }
    if (!this.peerFactory) {
      this.setAlert(
        'WIFI',
        "PeerJS indisponible sans Internet. Passez sur l'onglet ✈️ Hors-Ligne !",
        'error',
      );
      return;
    }

    this.disconnect(false, false);
    if (this.pairing.state !== PAIRING_STATES.IDLE) this.pairing.cancel();

    this.myToken = saved.token;
    this.myPlayerId = saved.playerId;
    this.hostEpoch = saved.epoch ?? 0;

    const candidates: string[] = [];
    const pushUnique = (id?: string) => {
      if (id && !candidates.includes(id)) candidates.push(id);
    };
    pushUnique(saved.hostPeerId);
    pushUnique(`qwixx3d-${saved.code}`);
    if (Array.isArray(saved.rosterPeerIds)) {
      for (const pid of saved.rosterPeerIds) pushUnique(pid);
    }

    this.pairing.transition(PAIRING_STATES.DECODING, {
      source: 'resume',
      roomCode: saved.code,
      detail: `Reprise de la salle ${saved.code}…`,
    });

    this.cleanupWifiAttemptResources();
    const attemptId = this.wifiAttemptId;
    this.transport = 'WIFI';
    this.role = 'GUEST';
    this.roomCode = saved.code;
    this.wifiAlert = null;
    this.resumeActive = true;
    this.resumeSaved = saved;
    this.resumeQueue = candidates;
    this.failoverBanner = {
      kind: 'RECONNECTING',
      message: '🔄 Reconnexion à la partie…',
      tone: 'info',
    };
    this.pairing.transition(PAIRING_STATES.NEGOTIATING, {
      roomCode: saved.code,
      detail: '🔄 Reconnexion à la partie…',
    });

    try {
      const peer = this.peerFactory(undefined, {
        debug: 0,
        config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },
      });
      this.peer = peer;

      peer.on('open', (id) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        this.myPeerId = id || peer.id || '';
        this.tryNextResumeCandidate(attemptId);
      });

      peer.on('connection', (conn) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        this.attachIncomingPeerConnection(attemptId, conn);
      });

      peer.on('error', (err) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        this.handleGuestPeerError(attemptId, err);
      });
    } catch {
      this.failoverBanner = null;
      this.pairing.fail("Erreur d'initialisation WebRTC.");
    }
  }

  private tryNextResumeCandidate(attemptId: number): void {
    if (attemptId !== this.wifiAttemptId || !this.peer || !this.resumeActive) return;
    const nextPeerId = this.resumeQueue.shift();
    if (!nextPeerId) {
      this.resumeActive = false;
      this.resumeCurrentTarget = '';
      this.failoverBanner = null;
      this.pairing.fail(`Impossible de reprendre la salle ${this.roomCode} : aucun hôte joignable.`);
      return;
    }

    this.resumeCurrentTarget = nextPeerId;
    this.hostPeerId = nextPeerId;
    const saved = this.resumeSaved;
    const conn = this.peer.connect(nextPeerId, { reliable: true });
    this.wifiHostConn = conn;

    conn.on('open', () => {
      if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
      const prof = this.callbacks.getWifiProfile();
      this.sendToHost({
        type: 'JOIN',
        code: this.roomCode,
        token: saved?.token || this.getToken(),
        playerId: saved?.playerId,
        peerId: this.myPeerId,
        name: prof.name.trim() || 'Invité',
        emoji: prof.emoji || getAvatarPreset(prof.avatarIdx).emoji,
        avatarIdx: prof.avatarIdx,
      });
    });

    conn.on('data', (msg) => {
      if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
      this.handleGuestIncomingData(msg);
    });

    conn.on('close', () => {
      if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
      if (this.resumeActive) {
        this.wifiHostConn = null;
        this.tryNextResumeCandidate(attemptId);
        return;
      }
      this.handleGuestDisconnectedFromHost();
    });

    conn.on('error', () => {
      if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
      if (this.resumeActive) {
        this.wifiHostConn = null;
        this.tryNextResumeCandidate(attemptId);
        return;
      }
      this.handleGuestDisconnectedFromHost();
    });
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
    this.hostEpoch = 0;
    this.hostPlayerId = 0;
    this.hostPeerId = `qwixx3d-${code}`;
    this.wifiAlert = null;
    this.failoverBanner = null;
    this.pairing.transition(PAIRING_STATES.NEGOTIATING, { roomCode: code });

    try {
      const peer = this.peerFactory(undefined, {
        debug: 0,
        config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },
      });
      this.peer = peer;

      peer.on('open', (id) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        this.myPeerId = id || peer.id || '';
        const targetId = `qwixx3d-${code}`;
        this.hostPeerId = targetId;
        const conn = peer.connect(targetId, { reliable: true });
        this.wifiHostConn = conn;

        conn.on('open', () => {
          if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
          const prof = this.callbacks.getWifiProfile();
          const myTok = this.getToken();
          const savedMatch =
            this.savedSession &&
            this.savedSession.code === code &&
            this.savedSession.token === myTok
              ? this.savedSession
              : null;
          this.sendToHost({
            type: 'JOIN',
            code,
            token: myTok,
            playerId: savedMatch ? savedMatch.playerId : undefined,
            peerId: this.myPeerId,
            name: prof.name.trim() || 'Invité',
            emoji: prof.emoji || getAvatarPreset(prof.avatarIdx).emoji,
            avatarIdx: prof.avatarIdx,
          });
        });

        conn.on('data', (msg) => {
          if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
          this.handleGuestIncomingData(msg);
        });

        conn.on('close', () => {
          if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
          this.handleGuestDisconnectedFromHost();
        });

        conn.on('error', () => {
          if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
          if (this.hasAuthoritativeGameState()) {
            this.handleGuestDisconnectedFromHost();
            return;
          }
          this.pairing.fail(`Impossible de joindre la salle ${code}.`);
        });
      });

      peer.on('connection', (conn) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        this.attachIncomingPeerConnection(attemptId, conn);
      });

      peer.on('error', (err) => {
        if (attemptId !== this.wifiAttemptId || this.peer !== peer) return;
        this.handleGuestPeerError(attemptId, err);
      });
    } catch {
      this.pairing.fail("Erreur d'initialisation WebRTC.");
    }
  }

  private handleGuestPeerError(attemptId: number, err: { type?: string } | undefined): void {
    if (attemptId !== this.wifiAttemptId) return;

    // Si on est devenu hôte suite à une promotion, un peer-unavailable sortant ne casse pas la salle
    if (this.role === 'HOST') {
      if (err?.type === 'peer-unavailable') return;
      return;
    }

    // Reprise après rechargement : essayer le prochain pair du roster
    if (this.resumeActive && err?.type === 'peer-unavailable') {
      try {
        this.wifiHostConn?.close();
      } catch {
        // ignore
      }
      this.wifiHostConn = null;
      this.tryNextResumeCandidate(attemptId);
      return;
    }

    // Sonde d'élection en cours : marquer le candidat sondé comme injoignable
    if (this.failoverInProgress && this.failoverProbeTarget && err?.type === 'peer-unavailable') {
      this.handleFailoverProbeUnavailable(attemptId, this.failoverProbeTarget.playerId);
      return;
    }

    // Reconnexion vers un hôte promu qui vient lui-même de tomber
    if (this.reconnectingToHostPeerId && err?.type === 'peer-unavailable') {
      const deadHostId = this.hostPlayerId;
      this.reconnectingToHostPeerId = '';
      if (this.hasAuthoritativeGameState()) {
        this.failoverDeadIds.add(deadHostId);
        this.beginHostFailover();
        return;
      }
    }

    // Perte de l'hôte en cours de partie via erreur pair
    if (this.role === 'GUEST' && this.hasAuthoritativeGameState()) {
      this.beginHostFailover();
      return;
    }

    const msg =
      err && err.type === 'peer-unavailable'
        ? `Salle ${this.roomCode} introuvable ou expirée.`
        : `Erreur réseau Wi-Fi (${err?.type || 'inconnu'}).`;
    this.failoverBanner = null;
    this.pairing.fail(msg);
  }

  cancelWifiPairing(): void {
    this.failoverBanner = null;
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
     A-bis. REPRISE D'HÉBERGEMENT (ÉLECTION, PROMOTION, EPOCH)
     ------------------------------------------------------------ */

  private beginHostFailover(): void {
    if (this.failoverInProgress) return;
    if (this.transport !== 'WIFI' || this.role !== 'GUEST') return;
    if (!this.hasAuthoritativeGameState() || !this.peer || !this.myPeerId || this.roster.length < 2) {
      this.failFailoverAndReturnToSetup("Connexion perdue avec l'hôte.");
      return;
    }

    const attemptId = this.wifiAttemptId;
    this.failoverInProgress = true;
    this.clearHeartbeatTimers();
    this.clearFailoverTimersAndProbes();

    try {
      this.wifiHostConn?.close();
    } catch {
      // ignore
    }
    this.wifiHostConn = null;

    this.failoverLostHostId = this.hostPlayerId;
    const lostEntry = this.roster.find((r) => r.playerId === this.failoverLostHostId);
    this.failoverLostHostSeat = lostEntry ? lostEntry.seat : this.failoverLostHostId;
    this.failoverDeadIds.add(this.failoverLostHostId);
    this.failoverAliveIds = new Set<number>([this.myPlayerId]);

    this.failoverBanner = {
      kind: 'HOST_LOST',
      message: '⚠️ Hôte perdu — en attente de reprise',
      tone: 'warning',
    };
    this.emitChange();

    // Garde-fou global : jamais d'écran figé si personne n'est joignable
    this.failoverDeadlineTimer = this.timers.setTimeout(() => {
      this.failoverDeadlineTimer = null;
      if (attemptId !== this.wifiAttemptId || !this.failoverInProgress) return;
      this.failFailoverAndReturnToSetup(
        'Reprise d’hébergement impossible : aucun autre joueur joignable.',
      );
    }, this.failoverReconnectTimeoutMs);

    this.evaluateFailoverCandidates(attemptId);
  }

  private evaluateFailoverCandidates(attemptId: number): void {
    if (attemptId !== this.wifiAttemptId || !this.failoverInProgress) return;

    // Liste des joueurs potentiellement vivants : humains du roster non marqués morts
    const potentiallyAlive = new Set<number>();
    for (const r of this.roster) {
      if (r.isBot || !r.peerId) continue;
      if (this.failoverDeadIds.has(r.playerId)) continue;
      if (r.playerId === this.myPlayerId || r.connected || this.failoverAliveIds.has(r.playerId)) {
        potentiallyAlive.add(r.playerId);
      }
    }
    potentiallyAlive.add(this.myPlayerId);

    const ordered = getFailoverCandidateOrder(
      this.roster,
      this.failoverLostHostSeat,
      potentiallyAlive,
    );
    const elected = electNextHost(this.roster, this.failoverLostHostSeat, potentiallyAlive);

    if (!elected) {
      this.failFailoverAndReturnToSetup('Aucun candidat disponible pour reprendre la partie.');
      return;
    }

    if (elected.playerId === this.myPlayerId) {
      // Je suis le premier candidat survivant dans l'ordre de tour -> promotion immédiate !
      this.promoteSelfToHost();
      return;
    }

    // Sonde PING/PONG sur le candidat prioritaire devant moi
    this.probeFailoverCandidate(attemptId, elected, ordered);
  }

  private probeFailoverCandidate(
    attemptId: number,
    candidate: RosterEntry,
    _ordered: RosterEntry[],
  ): void {
    void _ordered;
    if (attemptId !== this.wifiAttemptId || !this.failoverInProgress || !this.peer) return;

    this.clearProbeOnly();
    this.failoverProbeTarget = candidate;

    const conn = this.peer.connect(candidate.peerId, { reliable: true });
    this.failoverProbeConn = conn;
    this.auxiliaryConns.add(conn);

    const onProbeTimeout = () => {
      this.failoverProbeTimer = null;
      if (attemptId !== this.wifiAttemptId || !this.failoverInProgress) return;
      if (this.failoverProbeTarget?.playerId !== candidate.playerId) return;
      this.handleFailoverProbeUnavailable(attemptId, candidate.playerId);
    };

    this.failoverProbeTimer = this.timers.setTimeout(onProbeTimeout, this.failoverProbeTimeoutMs);

    conn.on('open', () => {
      if (attemptId !== this.wifiAttemptId || this.failoverProbeConn !== conn) return;
      const ping: PingMessage = {
        type: 'PING',
        ts: Date.now(),
        epoch: this.hostEpoch,
        fromPlayerId: this.myPlayerId,
        fromPeerId: this.myPeerId,
      };
      try {
        conn.send(ping);
      } catch {
        this.handleFailoverProbeUnavailable(attemptId, candidate.playerId);
      }
    });

    conn.on('data', (rawMsg) => {
      if (attemptId !== this.wifiAttemptId || !rawMsg || typeof rawMsg !== 'object' || !('type' in rawMsg)) {
        return;
      }
      const msg = rawMsg as NetMessage;
      if (msg.type === 'HOST_CLAIM') {
        this.handleIncomingHostClaim(msg);
        return;
      }
      if (msg.type === 'PONG') {
        this.failoverAliveIds.add(candidate.playerId);
        // Si ce candidat s'est déjà promu avec un epoch supérieur, on s'y reconnecte aussitôt
        if (
          typeof msg.epoch === 'number' &&
          msg.epoch > this.hostEpoch &&
          typeof msg.hostPlayerId === 'number' &&
          msg.hostPeerId
        ) {
          this.handleIncomingHostClaim({
            type: 'HOST_CLAIM',
            epoch: msg.epoch,
            hostPlayerId: msg.hostPlayerId,
            hostPeerId: msg.hostPeerId,
            roomCode: this.roomCode,
          });
        }
      }
    });

    conn.on('error', () => {
      if (attemptId !== this.wifiAttemptId || this.failoverProbeConn !== conn) return;
      this.handleFailoverProbeUnavailable(attemptId, candidate.playerId);
    });

    conn.on('close', () => {
      this.auxiliaryConns.delete(conn);
      if (attemptId !== this.wifiAttemptId || this.failoverProbeConn !== conn) return;
      if (this.failoverInProgress && !this.failoverAliveIds.has(candidate.playerId)) {
        this.handleFailoverProbeUnavailable(attemptId, candidate.playerId);
      }
    });
  }

  private clearProbeOnly(): void {
    if (this.failoverProbeTimer !== null) {
      this.timers.clearTimeout(this.failoverProbeTimer);
      this.failoverProbeTimer = null;
    }
    if (this.failoverProbeConn) {
      this.auxiliaryConns.delete(this.failoverProbeConn);
      try {
        this.failoverProbeConn.close();
      } catch {
        // ignore
      }
      this.failoverProbeConn = null;
    }
    this.failoverProbeTarget = null;
  }

  private handleFailoverProbeUnavailable(attemptId: number, candidatePlayerId: number): void {
    if (attemptId !== this.wifiAttemptId || !this.failoverInProgress) return;
    this.clearProbeOnly();
    this.failoverDeadIds.add(candidatePlayerId);
    this.evaluateFailoverCandidates(attemptId);
  }

  private promoteSelfToHost(): void {
    const gs = this.callbacks.getGameState();
    if (!this.hasAuthoritativeGameState() || !this.peer || !this.myPeerId) {
      this.failFailoverAndReturnToSetup("Impossible de reprendre l'hébergement sans état de jeu.");
      return;
    }

    this.clearFailoverTimersAndProbes();
    this.failoverInProgress = false;

    const nextEpoch = this.hostEpoch + 1;
    this.role = 'HOST';
    this.hostEpoch = nextEpoch;
    this.hostPlayerId = this.myPlayerId;
    this.hostPeerId = this.myPeerId;

    const myToken = this.getToken();
    const myTokenHash = hashToken(myToken);
    const connectedByPlayerId: Record<number, boolean> = {};
    this.tokenToPlayerId.clear();
    this.tokenToPlayerId.set(myToken, this.myPlayerId);

    this.lobbyPeers = gs.players.map((p) => {
      const r = this.roster.find((x) => x.playerId === p.id);
      const isSelf = p.id === this.myPlayerId;
      const isConnected = p.isBot ? true : isSelf;
      connectedByPlayerId[p.id] = isConnected;
      return {
        id: p.id,
        token: isSelf ? myToken : '',
        tokenHash: isSelf ? myTokenHash : r?.tokenHash || '',
        peerId: isSelf ? this.myPeerId : r?.peerId || '',
        name: p.name,
        emoji: p.emoji || getAvatarPreset(p.avatarIdx).emoji,
        avatarIdx: p.avatarIdx,
        isHost: isSelf,
        isBot: Boolean(p.isBot),
        botLevel: p.botLevel || 'medium',
        connected: isConnected,
        send: () => {},
        close: () => {},
      };
    });

    const selfPlayer = gs.players.find((p) => p.id === this.myPlayerId);
    const hostName = selfPlayer
      ? formatPlayerDisplayName(selfPlayer, gs.players)
      : this.roster.find((r) => r.playerId === this.myPlayerId)?.name || 'Hôte';

    this.roster = buildRosterForRecipient(this.lobbyPeers, this.myPlayerId);
    this.failoverBanner = {
      kind: 'HOST_PROMOTED',
      message: `👑 ${hostName} reprend l'hébergement`,
      tone: 'success',
      hostName,
    };

    this.persistCurrentSession(true);

    this.callbacks.onPromoteToHost?.({
      myPlayerId: this.myPlayerId,
      myToken,
      connectedByPlayerId,
      hostName,
      epoch: nextEpoch,
    });

    this.broadcastHostClaim(nextEpoch);
    this.startHostHeartbeat();
    this.emitChange();
  }

  private broadcastHostClaim(epoch: number): void {
    if (!this.peer || !this.myPeerId) return;
    const attemptId = this.wifiAttemptId;
    const claim: HostClaimMessage = {
      type: 'HOST_CLAIM',
      epoch,
      hostPlayerId: this.myPlayerId,
      hostPeerId: this.myPeerId,
      roomCode: this.roomCode,
    };

    // Diffuse sur les connexions déjà établies
    this.broadcast(claim);

    // Contacte chaque autre pair humain connu du roster pour annoncer la prise d'hébergement
    for (const r of this.roster) {
      if (r.isBot || !r.peerId || r.peerId === this.myPeerId) continue;
      if (r.playerId === this.failoverLostHostId) continue;
      const existing = this.lobbyPeers.find((p) => p.id === r.playerId);
      if (existing && existing.connected && existing.adapter) continue;

      const conn = this.peer.connect(r.peerId, { reliable: true });
      this.auxiliaryConns.add(conn);
      conn.on('open', () => {
        if (attemptId !== this.wifiAttemptId) {
          try {
            conn.close();
          } catch {
            // ignore
          }
          return;
        }
        try {
          conn.send(claim);
        } catch {
          // ignore
        }
      });
      conn.on('data', (rawMsg) => {
        if (attemptId !== this.wifiAttemptId) return;
        if (rawMsg && typeof rawMsg === 'object' && 'type' in rawMsg) {
          const msg = rawMsg as NetMessage;
          if (msg.type === 'HOST_CLAIM') {
            this.handleIncomingHostClaim(msg);
          }
        }
      });
      conn.on('close', () => {
        this.auxiliaryConns.delete(conn);
      });
      conn.on('error', () => {
        this.auxiliaryConns.delete(conn);
      });
    }
  }

  /**
   * Traite un `HOST_CLAIM` entrant : seul un claim d'epoch supérieur (ou gagnant
   * le départage déterministe à epoch égal) est accepté. Un hôte perdant cède
   * immédiatement et se reconnecte au nouvel hôte.
   */
  handleIncomingHostClaim(msg: HostClaimMessage, replyAdapter?: PeerAdapter): void {
    const decision = resolveHostClaim(
      {
        epoch: this.hostEpoch,
        hostPlayerId: this.hostPlayerId,
        hostPeerId: this.hostPeerId,
      },
      msg,
      this.roster,
      this.failoverLostHostSeat,
    );

    if (decision === 'IGNORE') {
      // Si je suis l'hôte légitime (epoch supérieur ou gagnant), renvoie mon propre claim au perdant
      if (this.role === 'HOST' && this.hostEpoch > 0 && replyAdapter && msg.hostPeerId !== this.myPeerId) {
        replyAdapter.send({
          type: 'HOST_CLAIM',
          epoch: this.hostEpoch,
          hostPlayerId: this.myPlayerId,
          hostPeerId: this.myPeerId,
          roomCode: this.roomCode,
        });
      }
      return;
    }

    // Ne jamais se reconnecter à soi-même
    if (msg.hostPeerId === this.myPeerId && msg.hostPlayerId === this.myPlayerId) {
      return;
    }

    const wasHost = this.role === 'HOST';
    this.clearHeartbeatTimers();
    this.clearFailoverTimersAndProbes();
    this.closeAuxiliaryConns();
    this.failoverInProgress = false;

    if (wasHost) {
      // Ferme les connexions invitées acceptées pendant l'ancien mandat d'hôte
      for (const p of this.lobbyPeers) {
        if (!p.isHost) {
          try {
            p.close();
          } catch {
            // ignore
          }
        }
      }
    }

    const hostEntry = this.roster.find((r) => r.playerId === msg.hostPlayerId);
    const gs = this.callbacks.getGameState();
    const gsPlayer = gs.players.find((p) => p.id === msg.hostPlayerId);
    const hostName = gsPlayer
      ? formatPlayerDisplayName(gsPlayer, gs.players)
      : hostEntry?.name || `Joueur ${msg.hostPlayerId + 1}`;

    this.role = 'GUEST';
    this.hostEpoch = msg.epoch;
    this.hostPlayerId = msg.hostPlayerId;
    this.hostPeerId = msg.hostPeerId;
    this.pendingPromotedHostName = hostName;

    if (wasHost) {
      this.callbacks.onStepDownToGuest?.({
        hostPlayerId: msg.hostPlayerId,
        hostPeerId: msg.hostPeerId,
        hostName,
        epoch: msg.epoch,
      });
    }

    this.failoverBanner = {
      kind: 'RECONNECTING',
      message: '🔄 Reconnexion à la partie…',
      tone: 'info',
      hostName,
    };
    this.emitChange();

    if (replyAdapter) {
      try {
        replyAdapter.close();
      } catch {
        // ignore
      }
    }

    this.reconnectGuestToNewHost(msg.hostPeerId);
  }

  private reconnectGuestToNewHost(targetHostPeerId: string): void {
    if (!this.peer) {
      this.failFailoverAndReturnToSetup("Impossible de se reconnecter au nouvel hôte.");
      return;
    }

    const attemptId = this.wifiAttemptId;
    this.reconnectingToHostPeerId = targetHostPeerId;
    this.resumeActive = false;

    try {
      this.wifiHostConn?.close();
    } catch {
      // ignore
    }

    const conn = this.peer.connect(targetHostPeerId, { reliable: true });
    this.wifiHostConn = conn;

    conn.on('open', () => {
      if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
      const prof = this.callbacks.getWifiProfile();
      this.sendToHost({
        type: 'JOIN',
        code: this.roomCode,
        token: this.getToken(),
        playerId: this.myPlayerId,
        peerId: this.myPeerId,
        name: prof.name.trim() || 'Invité',
        emoji: prof.emoji || getAvatarPreset(prof.avatarIdx).emoji,
        avatarIdx: prof.avatarIdx,
      });
    });

    conn.on('data', (msg) => {
      if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
      this.handleGuestIncomingData(msg);
    });

    conn.on('close', () => {
      if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
      this.reconnectingToHostPeerId = '';
      this.handleGuestDisconnectedFromHost();
    });

    conn.on('error', () => {
      if (attemptId !== this.wifiAttemptId || this.wifiHostConn !== conn) return;
      this.reconnectingToHostPeerId = '';
      this.handleGuestDisconnectedFromHost();
    });
  }

  private failFailoverAndReturnToSetup(reason: string): void {
    const prevTransport = this.transport === 'OFFLINE' ? 'OFFLINE' : 'WIFI';
    this.clearHeartbeatTimers();
    this.clearFailoverTimersAndProbes();
    this.closeAuxiliaryConns();
    this.failoverInProgress = false;
    this.failoverBanner = null;
    this.reconnectingToHostPeerId = '';
    this.resumeActive = false;

    try {
      this.wifiHostConn?.close();
    } catch {
      // ignore
    }
    try {
      this.peer?.destroy();
    } catch {
      // ignore
    }
    this.wifiHostConn = null;
    this.peer = null;
    this.role = 'NONE';
    this.transport = 'NONE';
    this.roomCode = '';
    this.lobbyPeers = [];
    this.wifiSubView = 'CHOICE';
    this.wifiAlert = { message: reason, tone: 'error' };
    this.callbacks.onToast?.(`⚠️ ${reason}`, 3200);
    this.callbacks.onGuestDisconnected?.(prevTransport);
    this.emitChange();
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
    const hostToken = this.getToken();
    this.lobbyPeers = [
      {
        id: 0,
        token: hostToken,
        tokenHash: hashToken(hostToken),
        peerId: '',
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
    this.tokenToPlayerId.clear();
    this.tokenToPlayerId.set(hostToken, 0);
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
            code: 'P2P',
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
    this.roster = buildRosterForRecipient(this.lobbyPeers, this.myPlayerId);
    const publicPlayers: LobbyPeerPublic[] = this.lobbyPeers.map((p) => ({
      id: p.id,
      name: p.name,
      emoji: p.emoji || getAvatarPreset(p.avatarIdx).emoji,
      avatarIdx: p.avatarIdx,
      isHost: p.isHost,
      isBot: Boolean(p.isBot),
      botLevel: p.botLevel || 'medium',
      connected: p.connected,
      peerId: p.peerId || undefined,
    }));
    this.lobbyPeers.forEach((p) => {
      if (!p.isHost && p.connected && p.send) {
        p.send({
          type: 'LOBBY_STATE',
          roomCode: this.roomCode,
          players: publicPlayers,
          myPlayerId: p.id,
          hostEpoch: this.hostEpoch,
          hostPlayerId: this.hostPlayerId,
          hostPeerId: this.hostPeerId,
          roster: buildRosterForRecipient(this.lobbyPeers, p.id),
        });
      }
    });
  }

  private buildHostGamePayloadFor(
    state: GameState,
    recipientPlayerId: number,
    event: GameStateEvent | null,
  ): SerializedGameStatePayload {
    const payload = buildGameStatePayload(
      state,
      recipientPlayerId,
      event,
      this.transport,
      this.roomCode,
    );
    payload.hostEpoch = this.hostEpoch;
    payload.hostPlayerId = this.hostPlayerId;
    payload.hostPeerId = this.hostPeerId;
    payload.roster = buildRosterForRecipient(this.lobbyPeers, recipientPlayerId);
    return payload;
  }

  broadcastGameState(state: GameState, event: GameStateEvent | null = null): void {
    if (this.role !== 'HOST') return;
    this.roster = buildRosterForRecipient(this.lobbyPeers, this.myPlayerId);
    this.lastAuthoritativeGameState = this.buildHostGamePayloadFor(state, this.myPlayerId, event);
    this.persistCurrentSession(true);
    this.startHostHeartbeat();
    this.lobbyPeers.forEach((p) => {
      if (!p.isHost && p.connected && p.send) {
        p.send(this.buildHostGamePayloadFor(state, p.id, event));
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
      tokenHash: '',
      peerId: '',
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
      if (p.token && !p.isBot) this.tokenToPlayerId.set(p.token, idx);
    });
    this.callbacks.onSound?.('undo');
    this.broadcastLobbyState();
    this.emitChange();
  }

  syncHostLobbyProfile(profile: DeviceProfile): void {
    if (this.role !== 'HOST') return;
    const hostPeer = this.lobbyPeers.find((p) => p.isHost || p.id === this.myPlayerId);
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
      peerEntry.adapter = undefined;
      this.roster = buildRosterForRecipient(this.lobbyPeers, this.myPlayerId);
      this.callbacks.onToast?.(`⚠️ ${av.emoji} ${peerEntry.name} s'est déconnecté`, 2200);
      this.callbacks.onHostPeerConnectionChange?.(
        peerEntry.token,
        false,
        peerEntry.name,
        av.emoji,
        peerEntry.id,
      );
      this.emitChange();
    } else {
      this.lobbyPeers = this.lobbyPeers.filter((p) => p.adapter !== adapter);
      this.tokenToPlayerId.clear();
      this.lobbyPeers.forEach((p, idx) => {
        p.id = idx;
        if (p.token && !p.isBot) this.tokenToPlayerId.set(p.token, idx);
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
      // En cours de partie Wi-Fi avec un état autoritaire connu -> lancer la reprise d'hébergement !
      if (this.hasAuthoritativeGameState() && this.peer && this.roster.length >= 2) {
        this.beginHostFailover();
        return;
      }

      if (
        this.pairing.state === PAIRING_STATES.NEGOTIATING ||
        this.pairing.state === PAIRING_STATES.CONNECTED
      ) {
        this.failoverBanner = null;
        this.pairing.fail("Connexion interrompue avec l'hôte.");
        return;
      }
      if (this.pairing.state !== PAIRING_STATES.IDLE) {
        this.pairing.cancel();
      }
    }

    this.clearHeartbeatTimers();
    this.clearFailoverTimersAndProbes();
    this.role = 'NONE';
    this.transport = 'NONE';
    this.roomCode = '';
    this.lobbyPeers = [];
    this.failoverBanner = null;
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

  private findRegisteredPeerByToken(token: string | undefined): InternalLobbyPeer | undefined {
    if (typeof token !== 'string' || token.trim().length === 0) return undefined;
    const mappedId = this.tokenToPlayerId.get(token);
    if (mappedId !== undefined) {
      const byMap = this.lobbyPeers.find((p) => !p.isBot && p.id === mappedId);
      if (byMap) return byMap;
    }
    const direct = this.lobbyPeers.find((p) => !p.isBot && p.token === token);
    if (direct) return direct;
    const h = hashToken(token);
    return this.lobbyPeers.find((p) => !p.isBot && p.tokenHash === h);
  }

  private handleHostIncomingData(adapter: PeerAdapter, rawMsg: unknown): void {
    if (!rawMsg || typeof rawMsg !== 'object' || !('type' in rawMsg)) return;
    const msg = rawMsg as NetMessage;

    if (msg.type === 'JOIN') {
      if (
        typeof msg.code === 'string' &&
        msg.code.length > 0 &&
        this.roomCode &&
        this.roomCode !== 'P2P' &&
        msg.code !== this.roomCode
      ) {
        adapter.send({
          type: 'REJECT',
          code: 'INVALID_ROOM',
          reason: `Code de salle invalide (attendu : ${this.roomCode}).`,
        });
        return;
      }

      const inGame = this.isInHostGame();
      const existing = this.findRegisteredPeerByToken(msg.token);

      if (existing) {
        // Vérification anti-usurpation de siège si playerId explicite non concordant
        if (typeof msg.playerId === 'number' && msg.playerId !== existing.id) {
          adapter.send({
            type: 'REJECT',
            code: 'GAME_ALREADY_STARTED',
            reason: 'La partie a déjà démarré !',
          });
          return;
        }

        // Refus explicite si le joueur est déjà connecté ailleurs
        if (existing.connected && (existing.isHost || (existing.adapter && existing.adapter !== adapter))) {
          adapter.send({
            type: 'REJECT',
            code: 'ALREADY_CONNECTED',
            reason: 'Joueur déjà connecté.',
          });
          return;
        }

        // Restauration du siège (rejoin valide)
        if (typeof msg.token === 'string' && msg.token.trim().length > 0) {
          existing.token = msg.token;
          existing.tokenHash = hashToken(msg.token);
          this.tokenToPlayerId.set(existing.token, existing.id);
        }
        if (typeof msg.peerId === 'string' && msg.peerId.length > 0) {
          existing.peerId = msg.peerId;
        }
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
            existing.id,
          );
          const currentState = this.callbacks.getGameState();
          const syncedState: GameState = {
            ...currentState,
            players: currentState.players.map((pl) =>
              pl.id === existing.id ? { ...pl, connected: true, token: existing.token } : pl,
            ),
          };
          this.roster = buildRosterForRecipient(this.lobbyPeers, this.myPlayerId);
          this.persistCurrentSession(true);
          adapter.send(this.buildHostGamePayloadFor(syncedState, existing.id, null));
          this.broadcastGameState(syncedState, null);
        } else {
          this.broadcastLobbyState();
        }
        this.emitChange();
        return;
      }

      if (inGame) {
        adapter.send({
          type: 'REJECT',
          code: 'GAME_ALREADY_STARTED',
          reason: 'La partie a déjà démarré !',
        });
        return;
      }
      if (this.lobbyPeers.length >= 5) {
        adapter.send({
          type: 'REJECT',
          code: 'ROOM_FULL',
          reason: 'Salon complet (5 joueurs max).',
        });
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
        tokenHash: hashToken(newToken),
        peerId: typeof msg.peerId === 'string' ? msg.peerId : '',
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
      this.tokenToPlayerId.set(newToken, newPeer.id);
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
      const mappedId = msg.token ? this.tokenToPlayerId.get(msg.token) : undefined;
      const lobbySender = this.lobbyPeers.find(
        (p) =>
          (mappedId !== undefined && p.id === mappedId) ||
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
    const mappedId = this.tokenToPlayerId.get(msg.token);
    const sender =
      mappedId !== undefined
        ? gs.players.find((p) => p.id === mappedId)
        : gs.players.find((p) => p.token === msg.token);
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

    if (msg.type === 'PING') {
      this.resetGuestSilenceTimer();
      this.sendToHost({
        type: 'PONG',
        ts: msg.ts,
        epoch: this.hostEpoch,
        playerId: this.myPlayerId,
        peerId: this.myPeerId,
        hostPlayerId: this.hostPlayerId,
        hostPeerId: this.hostPeerId,
      });
      return;
    }

    if (msg.type === 'PONG') {
      this.resetGuestSilenceTimer();
      return;
    }

    if (msg.type === 'HOST_CLAIM') {
      // Si un pair contacté lors d'un resume nous redirige vers l'hôte courant
      if (this.resumeActive && msg.hostPeerId && msg.hostPeerId !== this.resumeCurrentTarget) {
        this.resumeQueue = [msg.hostPeerId, ...this.resumeQueue.filter((id) => id !== msg.hostPeerId)];
        try {
          this.wifiHostConn?.close();
        } catch {
          // ignore
        }
        return;
      }
      this.handleIncomingHostClaim(msg);
      return;
    }

    if (msg.type === 'REJECT') {
      this.resumeActive = false;
      this.reconnectingToHostPeerId = '';
      this.failoverBanner = null;
      const ch = this.transport === 'OFFLINE' ? 'OFFLINE' : 'WIFI';
      if (ch === 'WIFI') {
        if (this.pairing.state !== PAIRING_STATES.IDLE) {
          this.pairing.fail(msg.reason || 'Connexion refusée.');
        } else {
          this.failFailoverAndReturnToSetup(msg.reason || 'Connexion refusée.');
        }
        return;
      }
      this.disconnect(false);
      this.offlineSubView = 'CHOICE';
      this.setAlert('OFFLINE', msg.reason || 'Connexion refusée.', 'error');
      return;
    }

    if (msg.type === 'LOBBY_STATE') {
      this.resumeActive = false;
      this.lobbyPeers = (msg.players || []).map((p) => ({
        ...p,
        token: '',
        tokenHash: '',
        peerId: p.peerId || '',
        send: () => {},
        close: () => {},
      }));
      if (typeof msg.myPlayerId === 'number') this.myPlayerId = msg.myPlayerId;
      if (typeof msg.hostEpoch === 'number') this.hostEpoch = msg.hostEpoch;
      if (typeof msg.hostPlayerId === 'number') this.hostPlayerId = msg.hostPlayerId;
      if (typeof msg.hostPeerId === 'string' && msg.hostPeerId) this.hostPeerId = msg.hostPeerId;
      if (Array.isArray(msg.roster)) {
        this.roster = msg.roster.map((r) => ({ ...r }));
        const myEntry = msg.roster.find((r) => r.playerId === this.myPlayerId);
        if (myEntry?.token) this.myToken = myEntry.token;
      }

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
      this.resetGuestSilenceTimer();
      this.callbacks.onGuestDiceFrame?.(msg.frames);
      return;
    }

    if (msg.type === 'DICE_FINAL') {
      this.resetGuestSilenceTimer();
      this.callbacks.onGuestDiceFinal?.(msg.poses);
      return;
    }

    if (msg.type === 'PROFILE_UPDATE') {
      this.resetGuestSilenceTimer();
      this.callbacks.onGuestProfileUpdate?.(msg, msg.playerId !== this.myPlayerId);
      return;
    }

    if (msg.type === 'GAME_STATE') {
      this.resumeActive = false;
      this.reconnectingToHostPeerId = '';
      if (msg.transport === 'WIFI' || msg.transport === 'OFFLINE') {
        this.transport = msg.transport;
      }
      if (msg.roomCode) this.roomCode = msg.roomCode;
      if (typeof msg.myPlayerId === 'number') this.myPlayerId = msg.myPlayerId;
      if (typeof msg.hostEpoch === 'number') this.hostEpoch = msg.hostEpoch;
      if (typeof msg.hostPlayerId === 'number') this.hostPlayerId = msg.hostPlayerId;
      if (typeof msg.hostPeerId === 'string' && msg.hostPeerId) this.hostPeerId = msg.hostPeerId;
      if (Array.isArray(msg.roster)) {
        this.roster = msg.roster.map((r) => ({ ...r }));
        const myEntry = msg.roster.find((r) => r.playerId === this.myPlayerId);
        if (myEntry?.token) this.myToken = myEntry.token;
      }
      this.lastAuthoritativeGameState = msg;

      if (this.pendingPromotedHostName) {
        const promotedName = this.pendingPromotedHostName;
        this.pendingPromotedHostName = '';
        this.failoverBanner = {
          kind: 'HOST_PROMOTED',
          message: `👑 ${promotedName} reprend l'hébergement`,
          tone: 'success',
          hostName: promotedName,
        };
      } else if (this.failoverBanner?.kind === 'RECONNECTING') {
        this.failoverBanner = null;
      }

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
        this.persistCurrentSession(true);
        this.resetGuestSilenceTimer();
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
    this.clearHeartbeatTimers();
    this.clearFailoverTimersAndProbes();
    this.closeAuxiliaryConns();
    this.failoverInProgress = false;
    this.failoverDeadIds.clear();
    this.failoverAliveIds.clear();
    this.resumeActive = false;
    this.resumeQueue = [];
    this.resumeCurrentTarget = '';
    this.resumeSaved = null;
    this.reconnectingToHostPeerId = '';
    this.pendingPromotedHostName = '';
    this.failoverBanner = null;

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
    this.roster = [];
    this.tokenToPlayerId.clear();
    this.lastAuthoritativeGameState = null;
    this.transport = 'NONE';
    this.role = 'NONE';
    this.roomCode = '';
    this.myPlayerId = 0;
    this.myPeerId = '';
    this.hostEpoch = 0;
    this.hostPlayerId = 0;
    this.hostPeerId = '';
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
   * Préserve intentionnellement `sessionStorage` afin qu'un rechargement de page puisse reprendre la partie.
   */
  dispose(): void {
    this.disconnect(true, true);
  }
}
