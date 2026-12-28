import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  NetSession,
  type NetSessionSnapshot,
  type PeerFactory,
  type SessionStorageLike,
  type TimerApi,
} from '../net';
import {
  AI_BOT_NAMES,
  AVATAR_PRESETS,
  buildAiDecisionState,
  buildGameRecord,
  buildProfileUpdateMessage,
  canRecordFinalGameState,
  chooseMove,
  createInitialGameState,
  createInitialSetupState,
  createSeededRng,
  DEFAULT_NAMES,
  formatLockCelebrationMessage,
  gameReducer,
  generateGameRecordId,
  getAvatarPreset,
  getPlayerAvatar,
  getRowScore,
  loadHistory,
  ProfileStore,
  recordGame,
  ROW_DEFS,
  saveHistory,
  validateEmojiInput,
  validatePlayerName,
  type AiLevel,
  type AiSpeed,
  type DeviceProfile,
  type DiceFramePose,
  type DiceValues,
  type DieKey,
  type GameState,
  type HistoryGameMode,
  type HistoryStore,
  type RngFn,
  type RowKey,
  type SetupState,
  type SetupTab,
  type StorageLike,
  type WhiteDieKey,
} from '../sim';
import type { DiceRemoteBridge } from '../three/DiceArena3D';
import { fxEngine, showFloatingPopup } from '../three/fxEngine';
import { soundEngine, vibrate } from '../three/soundEngine';

function getBrowserStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function buildInitialSetupFromStorage(): SetupState {
  const base = createInitialSetupState();
  const loaded = ProfileStore.load(getBrowserStorage());
  base.players[0] = {
    ...base.players[0],
    name: loaded.name,
    emoji: loaded.emoji,
    avatarIdx: loaded.avatarIdx,
  };
  base.wifiProfile = { name: loaded.name, emoji: loaded.emoji, avatarIdx: loaded.avatarIdx };
  base.offlineProfile = { name: loaded.name, emoji: loaded.emoji, avatarIdx: loaded.avatarIdx };
  return base;
}

function copyTextSafe(text: string): boolean {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      void navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export interface ToastState {
  message: string;
  visible: boolean;
}

export interface QrScannerState {
  open: boolean;
  title: string;
  onDetected: (raw: string) => void;
  onFallbackPaste: () => void;
  onCancel?: () => void;
}

export interface PasteModalState {
  open: boolean;
  title: string;
  onSubmit: (value: string) => void;
}

export interface NetProviderOptions {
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
  failoverBannerAutoDismissMs?: number;
}

export interface GameContextValue {
  setup: SetupState;
  state: GameState;
  net: NetSessionSnapshot;
  wifiCodeInput: string;
  toast: ToastState;
  soundEnabled: boolean;
  rollRequestId: number;
  sheetEnterKey: number;
  shakeKey: number;
  rulesOpen: boolean;
  profileOpen: boolean;
  palmaresOpen: boolean;
  confirmQuitOpen: boolean;
  history: HistoryStore;
  qrScanner: QrScannerState;
  pasteModal: PasteModalState;
  storageAvailable: boolean;
  currentDeviceProfile: DeviceProfile;

  // Setup actions
  selectTab: (tab: SetupTab) => void;
  selectCount: (count: number) => void;
  cycleSetupAvatar: (playerIdx: number) => void;
  changeSetupPlayerName: (playerIdx: number, name: string) => void;
  commitSetupPlayerName: (playerIdx: number, name: string) => void;
  toggleSetupBot: (playerIdx: number) => void;
  setSetupBotLevel: (playerIdx: number, level: AiLevel) => void;
  setAiSpeed: (speed: AiSpeed) => void;
  toggleAiSpeed: () => void;
  startGame: (mode: 'LOCAL' | 'MANUAL') => void;
  startMultiHostGame: () => void;

  // Multi Wi-Fi & Offline actions
  setWifiCodeInput: (val: string) => void;
  cycleNetworkProfileAvatar: () => void;
  changeNetworkProfileName: (name: string) => void;
  commitNetworkProfileName: (name: string) => void;
  createWifiHost: () => void;
  joinWifiRoom: (code: string) => void;
  resumeSavedWifiGame: () => void;
  abandonSavedWifiGame: () => void;
  dismissFailoverBanner: () => void;
  retryHostReconnect: () => void;
  startWifiQrScan: () => void;
  cancelWifiPairing: () => void;
  retryWifiPairing: () => void;
  copyWifiShare: () => void;
  getWifiShareInfo: () => { url: string; isWebUrl: boolean };
  initOfflineHost: () => void;
  createOfflineOffer: () => void;
  cancelOfflinePair: () => void;
  copyOfflineOffer: () => void;
  scanOfflineAnswer: () => void;
  pasteOfflineAnswer: () => void;
  scanOfflineOfferAsGuest: () => void;
  copyOfflineAnswer: () => void;
  addLobbyBot: (level: AiLevel) => void;
  removeLobbyBot: (botId: number) => void;
  disconnectNetwork: () => void;
  closeQrScanner: (fromUser?: boolean) => void;
  closePasteModal: () => void;

  // Game actions
  requestRoll: (fromBot?: boolean, fromRemote?: boolean) => void;
  finishRoll: (results: Partial<DiceValues>) => void;
  emitDiceFrame: (frames: DiceFramePose[]) => void;
  emitDiceFinal: (poses: DiceFramePose[]) => void;
  registerDiceRemoteBridge: (bridge: DiceRemoteBridge | null) => void;
  setManualDie: (dieKey: DieKey, value: number) => void;
  undoManualDie: () => void;
  clearManualDice: () => void;
  submitManualDice: () => void;
  correctManualDice: () => void;
  tapCell: (row: RowKey, idx: number, el?: HTMLButtonElement) => void;
  tapManualLockedCell: (row: RowKey, idx: number) => void;
  undoPick: () => void;
  confirmPhase1: () => void;
  confirmPhase2: () => void;
  skipOfflinePhase1: () => void;
  skipOfflineTurn: () => void;
  applyLockLoserAlt: (loserId: number, row: RowKey, idx: number) => void;
  toggleWhiteDieP2: (dieKey: WhiteDieKey) => void;
  selectViewingPlayer: (playerIdx: number) => void;
  backToMySheet: () => void;
  dismissManualRefusal: () => void;
  dismissLockLoser: () => void;
  toggleJournal: () => void;
  openVictoryModal: () => void;
  returnToSetup: () => void;

  // Global UI actions
  toggleSound: () => void;
  setRulesOpen: (open: boolean) => void;
  setProfileOpen: (open: boolean) => void;
  setPalmaresOpen: (open: boolean) => void;
  setConfirmQuitOpen: (open: boolean) => void;
  saveDeviceProfile: (profile: DeviceProfile) => void;
  showToast: (message: string, duration?: number) => void;
}

const GameContext = createContext<GameContextValue | null>(null);

const CLOSED_SCANNER: QrScannerState = {
  open: false,
  title: '📷 Scanner le QR Code',
  onDetected: () => {},
  onFallbackPaste: () => {},
};

const CLOSED_PASTE: PasteModalState = {
  open: false,
  title: '📋 Coller le code de connexion',
  onSubmit: () => {},
};

export function GameProvider({
  children,
  netOptions,
  historyStorage,
}: {
  children: ReactNode;
  netOptions?: NetProviderOptions;
  historyStorage?: StorageLike | null;
}) {
  const resolveHistoryStorage = () =>
    historyStorage !== undefined ? historyStorage : getBrowserStorage();
  const historyStorageRef = useRef<StorageLike | null>(resolveHistoryStorage());
  historyStorageRef.current = resolveHistoryStorage();

  const [setup, setSetup] = useState<SetupState>(buildInitialSetupFromStorage);
  const [state, dispatch] = useReducer(gameReducer, undefined, createInitialGameState);
  const [wifiCodeInput, setWifiCodeInput] = useState('');
  const [toast, setToast] = useState<ToastState>({ message: '', visible: false });
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [rollRequestId, setRollRequestId] = useState(0);
  const [sheetEnterKey, setSheetEnterKey] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [palmaresOpen, setPalmaresOpen] = useState(false);
  const [confirmQuitOpen, setConfirmQuitOpen] = useState(false);
  const [history, setHistory] = useState<HistoryStore>(() => loadHistory(resolveHistoryStorage()));
  const [qrScanner, setQrScanner] = useState<QrScannerState>(CLOSED_SCANNER);
  const [pasteModal, setPasteModal] = useState<PasteModalState>(CLOSED_PASTE);

  const stateRef = useRef(state);
  stateRef.current = state;
  const setupRef = useRef(setup);
  setupRef.current = setup;
  const historyRef = useRef(history);
  historyRef.current = history;
  const recordedGameIdRef = useRef<string | null>(null);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiRngRef = useRef<RngFn>(createSeededRng(1));
  const aiSeedInitializedRef = useRef<number>(0);
  const diceRemoteBridgeRef = useRef<DiceRemoteBridge | null>(null);

  const showToast = useCallback((message: string, duration = 2200) => {
    setToast({ message, visible: true });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, duration);
  }, []);

  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const netSessionRef = useRef<NetSession | null>(null);
  if (!netSessionRef.current) {
    netSessionRef.current = new NetSession({
      peerFactory: netOptions?.peerFactory,
      timers: netOptions?.timers,
      sessionStorage: netOptions?.sessionStorage,
      codeGenerator: netOptions?.codeGenerator,
      token: netOptions?.token,
      negotiationTimeoutMs: netOptions?.negotiationTimeoutMs,
      connectTransitionDelayMs: netOptions?.connectTransitionDelayMs,
      enableHeartbeat: netOptions?.enableHeartbeat,
      heartbeatIntervalMs: netOptions?.heartbeatIntervalMs,
      hostSilenceTimeoutMs: netOptions?.hostSilenceTimeoutMs,
      failoverProbeTimeoutMs: netOptions?.failoverProbeTimeoutMs,
      failoverReconnectTimeoutMs: netOptions?.failoverReconnectTimeoutMs,
      failoverBannerAutoDismissMs: netOptions?.failoverBannerAutoDismissMs,
      callbacks: {
        getGameState: () => stateRef.current,
        getWifiProfile: () => setupRef.current.wifiProfile,
        getOfflineProfile: () => setupRef.current.offlineProfile,
        onStateChange: (snap) => setNetSnap(snap),
        onToast: (msg, dur) => showToastRef.current(msg, dur),
        onSound: (name, combo) => {
          soundEngine.init();
          if (name === 'next') soundEngine.playNext();
          else if (name === 'cross') soundEngine.playCross(combo ?? 1);
          else if (name === 'undo') soundEngine.playUndo();
        },
        onHostRequestRoll: () => {
          dispatch({ type: 'START_ROLL', fromRemote: true });
          setRollRequestId((id) => id + 1);
        },
        onHostPhase1Pick: (playerId, pick) => {
          dispatch({ type: 'HOST_SET_P1_PICK', playerId, pick });
        },
        onHostPhase1Confirm: (playerId, pick) => {
          dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId, pick });
        },
        onHostPhase2Pick: (playerId, pick) => {
          dispatch({ type: 'HOST_SET_P2_PICK', playerId, pick });
        },
        onHostPhase2Confirm: (playerId, pick) => {
          dispatch({ type: 'HOST_PROCESS_P2_CONFIRM', playerId, pick });
        },
        onHostLockLoserAlt: (playerId, row, idx) => {
          dispatch({ type: 'APPLY_LOCK_LOSER_ALT', loserId: playerId, row, idx });
        },
        onHostPeerConnectionChange: (token, connected, _name, _emoji, playerId) => {
          dispatch({ type: 'HOST_SET_PLAYER_CONNECTED', token, connected, playerId });
        },
        onHostProfileUpdateInGame: (msg) => {
          dispatch({ type: 'UPDATE_PROFILE', msg, showToastOnChange: true });
        },
        onPromoteToHost: ({ myPlayerId, myToken, connectedByPlayerId, hostName }) => {
          dispatch({
            type: 'PROMOTE_TO_HOST',
            myPlayerId,
            myToken,
            connectedByPlayerId,
            hostName,
          });
        },
        onStepDownToGuest: () => {
          dispatch({ type: 'STEP_DOWN_TO_GUEST' });
        },
        onGuestGameState: (payload) => {
          if (payload.event && payload.event.kind === 'ROLL_START') {
            diceRemoteBridgeRef.current?.startRemoteRoll();
          }
          dispatch({ type: 'APPLY_REMOTE_GAME_STATE', payload });
        },
        onGuestDiceFrame: (frames) => {
          diceRemoteBridgeRef.current?.applyRemoteFrames(frames);
        },
        onGuestDiceFinal: (poses) => {
          diceRemoteBridgeRef.current?.finishRemoteRoll(poses);
        },
        onGuestProfileUpdate: (msg, showToastOnChange) => {
          dispatch({ type: 'UPDATE_PROFILE', msg, showToastOnChange });
        },
        onGuestDisconnected: (prevTransport) => {
          setConfirmQuitOpen(false);
          dispatch({ type: 'RETURN_TO_SETUP' });
          setSetup((prev) => ({
            ...prev,
            tab: prevTransport === 'OFFLINE' ? 'OFFLINE' : 'WIFI',
          }));
        },
      },
    });
  }

  const [net, setNetSnap] = useState<NetSessionSnapshot>(() =>
    netSessionRef.current!.getSnapshot(),
  );

  // Full cleanup of PeerJS, WebRTC, and timers on unmount & page unload
  useEffect(() => {
    const session = netSessionRef.current;
    const onUnload = () => {
      session?.dispose();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', onUnload);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('beforeunload', onUnload);
      }
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      session?.dispose();
    };
  }, []);

  // Auto-join from ?room=XXXX query parameter (unless ?selftest=1)
  const autoJoinCheckedRef = useRef(false);
  useEffect(() => {
    if (autoJoinCheckedRef.current) return;
    autoJoinCheckedRef.current = true;
    try {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      if (params.get('selftest') === '1') return;
      const room = params.get('room');
      if (room && /^\d{4}$/.test(room)) {
        setSetup((prev) => ({ ...prev, tab: 'WIFI' }));
        setWifiCodeInput(room);
        netSessionRef.current?.joinWifiRoom(room, { source: 'qr_url' });
      }
    } catch {
      // ignore invalid URL
    }
  }, []);

  // Broadcast authoritative host transitions via monotonic outbox (immune to React 19 batching drops & StrictMode duplicates)
  const lastBroadcastSeqRef = useRef(0);
  useEffect(() => {
    if (state.mode !== 'MULTI_HOST') {
      lastBroadcastSeqRef.current = state.netSeq;
      return;
    }
    if (state.netSeq < lastBroadcastSeqRef.current) {
      lastBroadcastSeqRef.current = 0;
    }
    const session = netSessionRef.current;
    if (!session || session.role !== 'HOST') return;
    const pending = state.netOutbox.filter((item) => item.seq > lastBroadcastSeqRef.current);
    if (pending.length === 0) return;
    lastBroadcastSeqRef.current = pending[pending.length - 1].seq;
    for (const item of pending) {
      session.broadcastGameState(state, item.event);
    }
  }, [state]);

  // Re-initialize seeded AI RNG whenever a new game starts
  useEffect(() => {
    if (state.screen === 'GAME' && state.aiSeed !== aiSeedInitializedRef.current) {
      aiSeedInitializedRef.current = state.aiSeed;
      aiRngRef.current = createSeededRng(state.aiSeed);
    }
  }, [state.screen, state.aiSeed]);

  // Trigger sheet enter animation on viewing player or phase change
  const prevSheetMarkerRef = useRef('');
  useEffect(() => {
    const marker = `${state.screen}:${state.phase}:${state.viewingPlayerIdx}`;
    if (state.screen === 'GAME' && marker !== prevSheetMarkerRef.current) {
      prevSheetMarkerRef.current = marker;
      setSheetEnterKey((k) => k + 1);
    }
  }, [state.screen, state.phase, state.viewingPlayerIdx]);

  // Enregistrement automatique unique en fin de partie (chaque appareil enregistre SA partie, local et multijoueur)
  useEffect(() => {
    if (!canRecordFinalGameState(state)) return;
    const gameId = state.gameId;
    if (recordedGameIdRef.current === gameId) return;

    recordedGameIdRef.current = gameId;

    const historyMode: HistoryGameMode =
      state.mode === 'LOCAL'
        ? 'LOCAL'
        : state.mode === 'MANUAL'
          ? 'MANUAL'
          : netSessionRef.current?.transport === 'OFFLINE'
            ? 'OFFLINE'
            : 'WIFI';

    const record = buildGameRecord({
      id: gameId,
      mode: historyMode,
      players: state.players,
      rounds: state.rounds > 0 ? state.rounds : undefined,
    });
    const nextStore = recordGame(historyRef.current, record);
    historyRef.current = nextStore;
    saveHistory(nextStore, historyStorageRef.current);
    setHistory(nextStore);
  }, [state]);

  // Process one-shot side effects emitted by the pure gameReducer
  useEffect(() => {
    if (!state.lastEffects || state.lastEffects.length === 0) return;
    for (const eff of state.lastEffects) {
      switch (eff.type) {
        case 'TOAST':
          showToast(eff.message, eff.duration);
          break;
        case 'SOUND':
          soundEngine.init();
          if (eff.name === 'cross') soundEngine.playCross(eff.combo ?? 1);
          else if (eff.name === 'undo') soundEngine.playUndo();
          else if (eff.name === 'penalty') soundEngine.playPenalty();
          else if (eff.name === 'next') soundEngine.playNext();
          else if (eff.name === 'lock') soundEngine.playRowLock();
          else if (eff.name === 'victory') soundEngine.playVictory();
          else if (eff.name === 'roll') soundEngine.playRollLaunch();
          else if (eff.name === 'settled') soundEngine.playDiceSettled();
          break;
        case 'VIBRATE':
          vibrate(eff.pattern);
          break;
        case 'LOCK_CELEBRATION':
          soundEngine.playRowLock();
          vibrate([40, 30, 60, 30, 90]);
          fxEngine.fireworks(['#fde047', '#ffffff', '#ef4444', '#22c55e', '#3b82f6'], 2);
          showToast(formatLockCelebrationMessage(eff.items), 3000);
          break;
        case 'PENALTY_SHAKE': {
          setShakeKey((k) => k + 1);
          const penEl = document.getElementById('penalty-boxes');
          if (penEl) {
            const r = penEl.getBoundingClientRect();
            showFloatingPopup(r.left + r.width / 2, r.top, '-5 pts 😬', '#fb7185', 'text-2xl');
          }
          break;
        }
        case 'VICTORY_FX':
          soundEngine.playVictory();
          vibrate([50, 40, 50, 40, 120]);
          fxEngine.fireworks(['#fde047', '#ef4444', '#22c55e', '#3b82f6', '#ffffff'], 5);
          break;
      }
    }
  }, [state.lastEffects, showToast]);

  const requestRoll = useCallback(
    (fromBot = false, fromRemote = false) => {
      const cur = stateRef.current;
      if (cur.phase !== 'ROLL') return;
      const activeP = cur.players[cur.activePlayerIdx];
      if (!activeP) return;

      soundEngine.init();

      if (cur.mode === 'MULTI_GUEST') {
        if (activeP.id !== cur.myPlayerId) return;
        const session = netSessionRef.current;
        if (!session || !session.isGuestConnectedToHost()) {
          showToastRef.current("⚠️ Non connecté à l'hôte — cliquez sur Réessayer.", 2600);
          return;
        }
        session.sendToHost({ type: 'REQUEST_ROLL', token: session.getToken() });
        return;
      }

      if (cur.mode === 'MULTI_HOST' && !fromRemote && !fromBot) {
        if (activeP.id !== cur.myPlayerId) return;
      }
      if (!fromBot && !fromRemote && activeP.isBot) return;

      dispatch({ type: 'START_ROLL', fromBot, fromRemote });
      setRollRequestId((id) => id + 1);
    },
    [],
  );

  // AI turn scheduler (works in LOCAL and MULTI_HOST, disabled in MULTI_GUEST and MANUAL)
  useEffect(() => {
    if (state.screen !== 'GAME') return;
    if (state.mode !== 'LOCAL' && state.mode !== 'MULTI_HOST') return;
    if (
      state.phase === 'GAME_OVER' ||
      state.phase === 'ROLLING' ||
      state.phase === 'MANUAL_INPUT'
    ) {
      return;
    }

    const activeP = state.players[state.activePlayerIdx];
    if (!activeP) return;

    const factor = setup.aiSpeed === 'fast' ? 0.36 : 1;
    const delay = (ms: number) => Math.max(80, Math.round(ms * factor));
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const schedule = (ms: number, fn: () => void) => {
      const id = setTimeout(fn, delay(ms));
      timers.push(id);
    };

    if (state.phase === 'ROLL' && activeP.isBot) {
      schedule(720, () => {
        requestRoll(true);
      });
    } else if (state.phase === 'PHASE_1') {
      if (state.mode === 'MULTI_HOST') {
        const pendingBots = state.players.filter(
          (p) => p.isBot && state.phase1Done[p.id] && !state.phase1Done[p.id].acted,
        );
        pendingBots.forEach((bot, idx) => {
          schedule(620 + idx * 360, () => {
            const cur = stateRef.current;
            if (cur.phase !== 'PHASE_1') return;
            const rec = cur.phase1Done[bot.id];
            if (!rec || rec.acted) return;
            const pick = chooseMove(
              buildAiDecisionState(cur, bot, 'PHASE_1'),
              bot.botLevel,
              aiRngRef.current,
            );
            dispatch({ type: 'HOST_PROCESS_P1_CONFIRM', playerId: bot.id, pick });
          });
        });
      } else {
        const vp = state.players[state.viewingPlayerIdx];
        const rec = vp ? state.phase1Done[vp.id] : undefined;
        if (vp && vp.isBot && rec && !rec.acted && !rec.pick) {
          schedule(680, () => {
            const pick = chooseMove(
              buildAiDecisionState(state, vp, 'PHASE_1'),
              vp.botLevel,
              aiRngRef.current,
            );
            if (pick) {
              dispatch({ type: 'BOT_SELECT_PICK', pick });
              schedule(420, () => {
                dispatch({ type: 'CONFIRM_PHASE_1' });
              });
            } else {
              dispatch({ type: 'CONFIRM_PHASE_1' });
            }
          });
        }
      }
    } else if (
      state.phase === 'PHASE_2' &&
      activeP.isBot &&
      activeP.penalties < 4 &&
      !state.phase2Pick
    ) {
      schedule(700, () => {
        const cur = stateRef.current;
        if (cur.phase !== 'PHASE_2') return;
        const pick = chooseMove(
          buildAiDecisionState(cur, activeP, 'PHASE_2'),
          activeP.botLevel,
          aiRngRef.current,
        );
        if (cur.mode === 'MULTI_HOST') {
          if (pick) {
            dispatch({ type: 'HOST_SET_P2_PICK', playerId: activeP.id, pick });
            schedule(440, () => {
              dispatch({ type: 'HOST_PROCESS_P2_CONFIRM', playerId: activeP.id, pick });
            });
          } else {
            dispatch({ type: 'HOST_PROCESS_P2_CONFIRM', playerId: activeP.id, pick: null });
          }
        } else if (pick) {
          dispatch({ type: 'BOT_SELECT_PICK', pick });
          schedule(440, () => {
            dispatch({ type: 'CONFIRM_PHASE_2', useOverride: true, pickOverride: pick });
          });
        } else {
          dispatch({ type: 'CONFIRM_PHASE_2', useOverride: true, pickOverride: null });
        }
      });
    }

    return () => {
      timers.forEach((id) => clearTimeout(id));
    };
  }, [state, setup.aiSpeed, requestRoll]);

  const applyDeviceProfileToSetup = useCallback(
    (profile: Partial<DeviceProfile>, persist = true): DeviceProfile => {
      const def = ProfileStore.getDefault();
      const nameRes = validatePlayerName(profile.name, def.name);
      const emRes = validateEmojiInput(profile.emoji, def.emoji);
      const avatarIdx = ProfileStore.resolveAvatarIdxForEmoji(emRes.value, profile.avatarIdx);
      const clean: DeviceProfile = { name: nameRes.value, emoji: emRes.value, avatarIdx };

      setSetup((prev) => {
        const players = prev.players.map((p, idx) =>
          idx === 0
            ? { ...p, name: clean.name, emoji: clean.emoji, avatarIdx: clean.avatarIdx }
            : p,
        );
        return {
          ...prev,
          players,
          wifiProfile: { ...clean },
          offlineProfile: { ...clean },
        };
      });

      if (persist) {
        ProfileStore.save(clean, getBrowserStorage());
      }
      return clean;
    },
    [],
  );

  const saveDeviceProfile = useCallback(
    (profile: DeviceProfile) => {
      const saved = applyDeviceProfileToSetup(profile, true);
      const cur = stateRef.current;
      const session = netSessionRef.current;
      const isMulti = cur.mode === 'MULTI_HOST' || cur.mode === 'MULTI_GUEST';

      if (cur.screen === 'GAME' && cur.players.length > 0) {
        const myId = isMulti ? cur.myPlayerId : 0;
        const msg = buildProfileUpdateMessage({
          playerId: myId,
          token: isMulti && session ? session.getToken() : null,
          name: saved.name,
          emoji: saved.emoji,
          avatarIdx: saved.avatarIdx,
        });
        dispatch({ type: 'UPDATE_PROFILE', msg, showToastOnChange: false });

        if (cur.mode === 'MULTI_HOST' && session) {
          session.broadcast(msg);
        } else if (cur.mode === 'MULTI_GUEST' && session) {
          session.sendToHost(msg);
        }
      } else if (session && session.role === 'HOST') {
        session.syncHostLobbyProfile(saved);
      } else if (session && session.role === 'GUEST') {
        session.sendToHost(
          buildProfileUpdateMessage({
            playerId: session.myPlayerId,
            token: session.getToken(),
            name: saved.name,
            emoji: saved.emoji,
            avatarIdx: saved.avatarIdx,
          }),
        );
      }

      setProfileOpen(false);
      soundEngine.playNext();
      showToast(`👤 Profil mis à jour : ${saved.emoji} ${saved.name}`, 1800);
    },
    [applyDeviceProfileToSetup, showToast],
  );

  const selectTab = useCallback((tab: SetupTab) => {
    setQrScanner(CLOSED_SCANNER);
    setPasteModal(CLOSED_PASTE);
    netSessionRef.current?.disconnect();
    setSetup((prev) => ({ ...prev, tab }));
  }, []);

  const selectCount = useCallback((count: number) => {
    setSetup((prev) => ({ ...prev, count }));
  }, []);

  const cycleSetupAvatar = useCallback((playerIdx: number) => {
    setSetup((prev) => {
      const target = prev.players[playerIdx];
      if (!target) return prev;
      const nextIdx = (target.avatarIdx + 1) % AVATAR_PRESETS.length;
      const nextEmoji = getAvatarPreset(nextIdx).emoji;
      const players = prev.players.map((p, idx) =>
        idx === playerIdx ? { ...p, avatarIdx: nextIdx, emoji: nextEmoji } : p,
      );
      if (playerIdx === 0) {
        const clean = { name: target.name, emoji: nextEmoji, avatarIdx: nextIdx };
        ProfileStore.save(clean, getBrowserStorage());
        return {
          ...prev,
          players,
          wifiProfile: { ...clean },
          offlineProfile: { ...clean },
        };
      }
      return { ...prev, players };
    });
  }, []);

  const changeSetupPlayerName = useCallback((playerIdx: number, name: string) => {
    setSetup((prev) => ({
      ...prev,
      players: prev.players.map((p, idx) => (idx === playerIdx ? { ...p, name } : p)),
    }));
  }, []);

  const commitSetupPlayerName = useCallback(
    (playerIdx: number, name: string) => {
      if (playerIdx !== 0) return;
      const res = validatePlayerName(name, setupRef.current.wifiProfile.name || DEFAULT_NAMES[0]);
      applyDeviceProfileToSetup(
        {
          name: res.value,
          emoji:
            setupRef.current.players[0].emoji ||
            getAvatarPreset(setupRef.current.players[0].avatarIdx).emoji,
          avatarIdx: setupRef.current.players[0].avatarIdx,
        },
        true,
      );
    },
    [applyDeviceProfileToSetup],
  );

  const cycleNetworkProfileAvatar = useCallback(() => {
    const curProf = setupRef.current.wifiProfile;
    const nextIdx = (curProf.avatarIdx + 1) % AVATAR_PRESETS.length;
    applyDeviceProfileToSetup(
      {
        name: curProf.name,
        emoji: getAvatarPreset(nextIdx).emoji,
        avatarIdx: nextIdx,
      },
      true,
    );
  }, [applyDeviceProfileToSetup]);

  const changeNetworkProfileName = useCallback((name: string) => {
    setSetup((prev) => ({
      ...prev,
      wifiProfile: { ...prev.wifiProfile, name },
      offlineProfile: { ...prev.offlineProfile, name },
    }));
  }, []);

  const commitNetworkProfileName = useCallback(
    (name: string) => {
      const curProf = setupRef.current.wifiProfile;
      const res = validatePlayerName(name, setupRef.current.players[0].name || DEFAULT_NAMES[0]);
      applyDeviceProfileToSetup(
        {
          name: res.value,
          emoji: getPlayerAvatar(curProf).emoji,
          avatarIdx: curProf.avatarIdx,
        },
        true,
      );
    },
    [applyDeviceProfileToSetup],
  );

  const toggleSetupBot = useCallback((playerIdx: number) => {
    setSetup((prev) => {
      const target = prev.players[playerIdx];
      if (!target || playerIdx === 0) return prev;
      const nextIsBot = !target.isBot;
      let nextName = target.name;
      if (nextIsBot) {
        if (DEFAULT_NAMES.includes(target.name.trim()) || !target.name.trim()) {
          const used = new Set(prev.players.map((x, j) => (j !== playerIdx ? x.name : '')));
          nextName = AI_BOT_NAMES.find((n) => !used.has(n)) || `Bot ${playerIdx}`;
        }
      } else if (AI_BOT_NAMES.includes(target.name.trim())) {
        nextName = DEFAULT_NAMES[playerIdx] || `Joueur ${playerIdx + 1}`;
      }
      return {
        ...prev,
        players: prev.players.map((p, idx) =>
          idx === playerIdx ? { ...p, isBot: nextIsBot, name: nextName } : p,
        ),
      };
    });
  }, []);

  const setSetupBotLevel = useCallback((playerIdx: number, level: AiLevel) => {
    setSetup((prev) => ({
      ...prev,
      players: prev.players.map((p, idx) =>
        idx === playerIdx ? { ...p, botLevel: level } : p,
      ),
    }));
  }, []);

  const setAiSpeed = useCallback((speed: AiSpeed) => {
    setSetup((prev) => ({ ...prev, aiSpeed: speed }));
  }, []);

  const toggleAiSpeed = useCallback(() => {
    setSetup((prev) => {
      const next: AiSpeed = prev.aiSpeed === 'fast' ? 'normal' : 'fast';
      showToast(
        next === 'fast' ? '⚡ Vitesse IA rapide (2.5x)' : '🤖 Vitesse IA normale (1x)',
        1400,
      );
      return { ...prev, aiSpeed: next };
    });
  }, [showToast]);

  const startGame = useCallback((mode: 'LOCAL' | 'MANUAL') => {
    soundEngine.init();
    netSessionRef.current?.disconnect();
    const curSetup = setupRef.current;
    const firstPlayerIdx = Math.floor(Math.random() * curSetup.count);
    const aiSeed = Date.now() || 1;
    const gameId = generateGameRecordId();
    dispatch({
      type: 'START_GAME',
      mode,
      setupPlayers: curSetup.players,
      count: curSetup.count,
      firstPlayerIdx,
      aiSeed,
      gameId,
    });
  }, []);

  const startMultiHostGame = useCallback(() => {
    const session = netSessionRef.current;
    if (!session || session.role !== 'HOST') return;
    const specs = session.getLobbySpecs();
    if (specs.length < 2) return;
    soundEngine.init();
    const firstPlayerIdx = Math.floor(Math.random() * specs.length);
    const aiSeed = Date.now() || 1;
    const gameId = generateGameRecordId();
    dispatch({
      type: 'START_MULTI_HOST_GAME',
      lobbyPeers: specs,
      firstPlayerIdx,
      aiSeed,
      gameId,
      myPlayerId: session.myPlayerId,
    });
  }, []);

  const openPasteModal = useCallback((title: string, onSubmit: (val: string) => void) => {
    setPasteModal({ open: true, title, onSubmit });
  }, []);

  const closePasteModal = useCallback(() => {
    setPasteModal(CLOSED_PASTE);
  }, []);

  const closeQrScanner = useCallback((fromUser = false) => {
    setQrScanner((prev) => {
      if (fromUser && prev.onCancel) {
        prev.onCancel();
      }
      return CLOSED_SCANNER;
    });
  }, []);

  const openWifiQrScanner = useCallback(() => {
    setQrScanner({
      open: true,
      title: '📷 Scanner le QR Wi-Fi',
      onDetected: (raw) => {
        setQrScanner(CLOSED_SCANNER);
        netSessionRef.current?.handleWifiQrPayload(raw, 'qr');
      },
      onFallbackPaste: () => {
        setQrScanner(CLOSED_SCANNER);
        openPasteModal('📋 Coller le lien ou code de salle', (txt) => {
          netSessionRef.current?.handleWifiQrPayload(txt, 'code');
        });
      },
      onCancel: () => {
        netSessionRef.current?.cancelWifiQrScan();
      },
    });
  }, [openPasteModal]);

  const createWifiHost = useCallback(() => {
    soundEngine.init();
    netSessionRef.current?.createWifiHost();
  }, []);

  const joinWifiRoom = useCallback((code: string) => {
    soundEngine.init();
    netSessionRef.current?.joinWifiRoom(code, { source: 'code' });
  }, []);

  const resumeSavedWifiGame = useCallback(() => {
    soundEngine.init();
    netSessionRef.current?.resumeSavedWifiGame();
  }, []);

  const abandonSavedWifiGame = useCallback(() => {
    netSessionRef.current?.clearSavedSession();
  }, []);

  const dismissFailoverBanner = useCallback(() => {
    netSessionRef.current?.dismissFailoverBanner();
  }, []);

  const retryHostReconnect = useCallback(() => {
    soundEngine.init();
    netSessionRef.current?.retryHostReconnect();
  }, []);

  const startWifiQrScan = useCallback(() => {
    soundEngine.init();
    netSessionRef.current?.beginWifiQrScan();
    openWifiQrScanner();
  }, [openWifiQrScanner]);

  const cancelWifiPairing = useCallback(() => {
    setQrScanner(CLOSED_SCANNER);
    netSessionRef.current?.cancelWifiPairing();
  }, []);

  const retryWifiPairing = useCallback(() => {
    soundEngine.init();
    netSessionRef.current?.retryWifiPairing();
    openWifiQrScanner();
  }, [openWifiQrScanner]);

  const getWifiShareInfo = useCallback(() => {
    const session = netSessionRef.current;
    return session ? session.getShareUrl(session.roomCode) : { url: '', isWebUrl: false };
  }, []);

  const copyWifiShare = useCallback(() => {
    const session = netSessionRef.current;
    if (!session) return;
    const share = session.getShareUrl(session.roomCode);
    const text = share.isWebUrl ? share.url : session.roomCode;
    const ok = copyTextSafe(text);
    showToast(
      ok
        ? share.isWebUrl
          ? '📋 Lien copié !'
          : `📋 Code ${session.roomCode} copié !`
        : `Code : ${session.roomCode}`,
      1800,
    );
  }, [showToast]);

  const initOfflineHost = useCallback(() => {
    soundEngine.init();
    netSessionRef.current?.initOfflineHost();
  }, []);

  const createOfflineOffer = useCallback(() => {
    soundEngine.init();
    void netSessionRef.current?.createOfflineOfferForGuest();
  }, []);

  const cancelOfflinePair = useCallback(() => {
    netSessionRef.current?.cleanupPendingOfflinePc();
  }, []);

  const copyOfflineOffer = useCallback(() => {
    const snap = netSessionRef.current?.getSnapshot();
    const ok = copyTextSafe(snap?.currentOfferStr || '');
    showToast(ok ? '📋 Offre copiée ! Envoyez-la à l’invité.' : 'Copie impossible', 1800);
  }, [showToast]);

  const scanOfflineAnswer = useCallback(() => {
    setQrScanner({
      open: true,
      title: "📷 Scanner la Réponse de l'invité",
      onDetected: (data) => {
        setQrScanner(CLOSED_SCANNER);
        void netSessionRef.current?.applyOfflineAnswerFromGuest(data);
      },
      onFallbackPaste: () => {
        setQrScanner(CLOSED_SCANNER);
        openPasteModal("📋 Coller le code Réponse de l'invité", (txt) => {
          void netSessionRef.current?.applyOfflineAnswerFromGuest(txt);
        });
      },
    });
  }, [openPasteModal]);

  const pasteOfflineAnswer = useCallback(() => {
    openPasteModal("📋 Coller le code Réponse de l'invité", (txt) => {
      void netSessionRef.current?.applyOfflineAnswerFromGuest(txt);
    });
  }, [openPasteModal]);

  const scanOfflineOfferAsGuest = useCallback(() => {
    soundEngine.init();
    setQrScanner({
      open: true,
      title: "📷 Scanner l'Offre de l'hôte",
      onDetected: (data) => {
        setQrScanner(CLOSED_SCANNER);
        void netSessionRef.current?.processOfflineOfferAsGuest(data);
      },
      onFallbackPaste: () => {
        setQrScanner(CLOSED_SCANNER);
        openPasteModal("📋 Coller le code Offre de l'hôte", (txt) => {
          void netSessionRef.current?.processOfflineOfferAsGuest(txt);
        });
      },
    });
  }, [openPasteModal]);

  const copyOfflineAnswer = useCallback(() => {
    const snap = netSessionRef.current?.getSnapshot();
    const ok = copyTextSafe(snap?.currentAnswerStr || '');
    showToast(ok ? '📋 Réponse copiée ! Envoyez-la à l’hôte.' : 'Copie impossible', 1800);
  }, [showToast]);

  const addLobbyBot = useCallback((level: AiLevel) => {
    soundEngine.init();
    netSessionRef.current?.addBotToLobby(level);
  }, []);

  const removeLobbyBot = useCallback((botId: number) => {
    netSessionRef.current?.removeBotFromLobby(botId);
  }, []);

  const disconnectNetwork = useCallback(() => {
    setQrScanner(CLOSED_SCANNER);
    setPasteModal(CLOSED_PASTE);
    netSessionRef.current?.abandonSession();
  }, []);

  const finishRoll = useCallback((results: Partial<DiceValues>) => {
    dispatch({ type: 'FINISH_ROLL', dice: results });
  }, []);

  const emitDiceFrame = useCallback((frames: DiceFramePose[]) => {
    if (stateRef.current.mode === 'MULTI_HOST') {
      netSessionRef.current?.broadcastDiceFrame(frames);
    }
  }, []);

  const emitDiceFinal = useCallback((poses: DiceFramePose[]) => {
    if (stateRef.current.mode === 'MULTI_HOST') {
      netSessionRef.current?.broadcastDiceFinal(poses);
    }
  }, []);

  const registerDiceRemoteBridge = useCallback((bridge: DiceRemoteBridge | null) => {
    diceRemoteBridgeRef.current = bridge;
  }, []);

  const tapCell = useCallback((row: RowKey, idx: number, el?: HTMLButtonElement) => {
    soundEngine.init();
    const cur = stateRef.current;
    const player = cur.players[cur.viewingPlayerIdx];
    const isMulti = cur.mode === 'MULTI_HOST' || cur.mode === 'MULTI_GUEST';

    const isToggleOff = isMulti
      ? cur.localTempPick?.row === row && cur.localTempPick?.idx === idx
      : (cur.phase === 'PHASE_1' &&
          cur.phase1Done[player?.id ?? -1]?.pick?.row === row &&
          cur.phase1Done[player?.id ?? -1]?.pick?.idx === idx) ||
        (cur.phase === 'PHASE_2' && cur.phase2Pick?.row === row && cur.phase2Pick?.idx === idx);

    if (player && el && !isToggleOff) {
      const rowDef = ROW_DEFS.find((r) => r.key === row);
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const prevScore = getRowScore(player, row, null);
      const delta = getRowScore(player, row, { row, idx }) - prevScore;
      if (rowDef) {
        fxEngine.burst(
          cx,
          cy,
          [rowDef.hex, '#ffffff', '#fde047'],
          idx === 10 ? 45 : 24,
          idx === 10 ? 10 : 7,
        );
      }
      showFloatingPopup(
        cx,
        cy - 8,
        idx === 10 ? `🔒 +${delta} pts !` : `+${delta} pts !`,
        idx === 10 ? '#fde047' : '#ffffff',
      );
    }

    dispatch({ type: 'TAP_CELL', row, idx });

    if (cur.mode === 'MULTI_GUEST') {
      const session = netSessionRef.current;
      if (session) {
        const nextPick = isToggleOff ? null : { row, idx };
        if (cur.phase === 'PHASE_1') {
          session.sendToHost({
            type: 'P1_PICK',
            token: session.getToken(),
            pick: nextPick,
          });
        } else if (cur.phase === 'PHASE_2') {
          session.sendToHost({
            type: 'P2_PICK',
            token: session.getToken(),
            pick: nextPick,
          });
        }
      }
    }
  }, []);

  const undoPick = useCallback(() => {
    const cur = stateRef.current;
    dispatch({ type: 'UNDO_PICK' });
    if (cur.mode === 'MULTI_GUEST') {
      const session = netSessionRef.current;
      if (session) {
        if (cur.phase === 'PHASE_1') {
          session.sendToHost({ type: 'P1_PICK', token: session.getToken(), pick: null });
        } else if (cur.phase === 'PHASE_2') {
          session.sendToHost({ type: 'P2_PICK', token: session.getToken(), pick: null });
        }
      }
    }
  }, []);

  const confirmPhase1 = useCallback(() => {
    const cur = stateRef.current;
    if (cur.mode === 'MULTI_GUEST') {
      const session = netSessionRef.current;
      if (!session || !session.isGuestConnectedToHost()) {
        showToastRef.current("⚠️ Non connecté à l'hôte — cliquez sur Réessayer.", 2600);
        return;
      }
      session.sendToHost({
        type: 'P1_CONFIRM',
        token: session.getToken(),
        pick: cur.localTempPick,
      });
      dispatch({ type: 'MULTI_MARK_LOCAL_P1_ACTED' });
      return;
    }
    if (cur.mode === 'MULTI_HOST') {
      dispatch({
        type: 'HOST_PROCESS_P1_CONFIRM',
        playerId: cur.myPlayerId,
        pick: cur.localTempPick,
      });
      return;
    }
    dispatch({ type: 'CONFIRM_PHASE_1' });
  }, []);

  const confirmPhase2 = useCallback(() => {
    const cur = stateRef.current;
    if (cur.mode === 'MULTI_GUEST') {
      const activeP = cur.players[cur.activePlayerIdx];
      if (!activeP || activeP.id !== cur.myPlayerId) return;
      const session = netSessionRef.current;
      if (!session || !session.isGuestConnectedToHost()) {
        showToastRef.current("⚠️ Non connecté à l'hôte — cliquez sur Réessayer.", 2600);
        return;
      }
      session.sendToHost({
        type: 'P2_CONFIRM',
        token: session.getToken(),
        pick: cur.localTempPick,
      });
      dispatch({ type: 'MULTI_CLEAR_LOCAL_TEMP_PICK' });
      return;
    }
    if (cur.mode === 'MULTI_HOST') {
      const activeP = cur.players[cur.activePlayerIdx];
      if (!activeP || activeP.id !== cur.myPlayerId) return;
      dispatch({
        type: 'HOST_PROCESS_P2_CONFIRM',
        playerId: cur.myPlayerId,
        pick: cur.localTempPick,
      });
      return;
    }
    dispatch({ type: 'CONFIRM_PHASE_2' });
  }, []);

  const skipOfflinePhase1 = useCallback(() => {
    dispatch({ type: 'HOST_SKIP_OFFLINE_P1' });
  }, []);

  const skipOfflineTurn = useCallback(() => {
    dispatch({ type: 'HOST_SKIP_OFFLINE_TURN' });
  }, []);

  const applyLockLoserAlt = useCallback((loserId: number, row: RowKey, idx: number) => {
    const cur = stateRef.current;
    if (cur.mode === 'MULTI_GUEST') {
      if (loserId !== cur.myPlayerId) return;
      const session = netSessionRef.current;
      if (session) {
        session.sendToHost({ type: 'LOCK_LOSER_ALT', token: session.getToken(), row, idx });
      }
      return;
    }
    dispatch({ type: 'APPLY_LOCK_LOSER_ALT', loserId, row, idx });
  }, []);

  const backToMySheet = useCallback(() => {
    const cur = stateRef.current;
    const idx = cur.players.findIndex((p) => p.id === cur.myPlayerId);
    dispatch({ type: 'SELECT_VIEWING_PLAYER', playerIdx: idx >= 0 ? idx : 0 });
  }, []);

  const returnToSetup = useCallback(() => {
    setConfirmQuitOpen(false);
    setQrScanner(CLOSED_SCANNER);
    setPasteModal(CLOSED_PASTE);
    netSessionRef.current?.abandonSession();
    dispatch({ type: 'RETURN_TO_SETUP' });
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      soundEngine.enabled = next;
      if (next) {
        soundEngine.init();
        showToast('🔊 Sons activés', 1200);
      } else {
        showToast('🔇 Mode silencieux', 1200);
      }
      return next;
    });
  }, [showToast]);

  const currentDeviceProfile: DeviceProfile = (() => {
    if (state.screen === 'GAME' && state.players.length > 0) {
      const isMulti = state.mode === 'MULTI_HOST' || state.mode === 'MULTI_GUEST';
      const myId = isMulti ? state.myPlayerId : 0;
      const p = state.players.find((pl) => pl.id === myId) || state.players[0];
      if (p) {
        return {
          name: p.name,
          emoji: getPlayerAvatar(p).emoji,
          avatarIdx: p.avatarIdx,
        };
      }
    }
    return {
      name: setup.wifiProfile.name || DEFAULT_NAMES[0],
      emoji: getPlayerAvatar(setup.wifiProfile).emoji,
      avatarIdx: setup.wifiProfile.avatarIdx,
    };
  })();

  const value: GameContextValue = {
    setup,
    state,
    net,
    wifiCodeInput,
    toast,
    soundEnabled,
    rollRequestId,
    sheetEnterKey,
    shakeKey,
    rulesOpen,
    profileOpen,
    palmaresOpen,
    confirmQuitOpen,
    history,
    qrScanner,
    pasteModal,
    storageAvailable: getBrowserStorage() !== null,
    currentDeviceProfile,

    selectTab,
    selectCount,
    cycleSetupAvatar,
    changeSetupPlayerName,
    commitSetupPlayerName,
    toggleSetupBot,
    setSetupBotLevel,
    setAiSpeed,
    toggleAiSpeed,
    startGame,
    startMultiHostGame,

    setWifiCodeInput,
    cycleNetworkProfileAvatar,
    changeNetworkProfileName,
    commitNetworkProfileName,
    createWifiHost,
    joinWifiRoom,
    resumeSavedWifiGame,
    abandonSavedWifiGame,
    dismissFailoverBanner,
    retryHostReconnect,
    startWifiQrScan,
    cancelWifiPairing,
    retryWifiPairing,
    copyWifiShare,
    getWifiShareInfo,
    initOfflineHost,
    createOfflineOffer,
    cancelOfflinePair,
    copyOfflineOffer,
    scanOfflineAnswer,
    pasteOfflineAnswer,
    scanOfflineOfferAsGuest,
    copyOfflineAnswer,
    addLobbyBot,
    removeLobbyBot,
    disconnectNetwork,
    closeQrScanner,
    closePasteModal,

    requestRoll,
    finishRoll,
    emitDiceFrame,
    emitDiceFinal,
    registerDiceRemoteBridge,
    setManualDie: (dieKey, value) => dispatch({ type: 'SET_MANUAL_DIE', dieKey, value }),
    undoManualDie: () => dispatch({ type: 'UNDO_MANUAL_DIE' }),
    clearManualDice: () => dispatch({ type: 'CLEAR_MANUAL_DICE' }),
    submitManualDice: () => dispatch({ type: 'SUBMIT_MANUAL_DICE' }),
    correctManualDice: () => dispatch({ type: 'CORRECT_MANUAL_DICE' }),
    tapCell,
    tapManualLockedCell: (row, idx) => dispatch({ type: 'TAP_MANUAL_LOCKED_CELL', row, idx }),
    undoPick,
    confirmPhase1,
    confirmPhase2,
    skipOfflinePhase1,
    skipOfflineTurn,
    applyLockLoserAlt,
    toggleWhiteDieP2: (dieKey) => dispatch({ type: 'SELECT_WHITE_DIE_P2', dieKey }),
    selectViewingPlayer: (playerIdx) => dispatch({ type: 'SELECT_VIEWING_PLAYER', playerIdx }),
    backToMySheet,
    dismissManualRefusal: () => dispatch({ type: 'DISMISS_MANUAL_REFUSAL' }),
    dismissLockLoser: () => dispatch({ type: 'DISMISS_LOCK_LOSER' }),
    toggleJournal: () => dispatch({ type: 'TOGGLE_JOURNAL' }),
    openVictoryModal: () => dispatch({ type: 'SET_VICTORY_MODAL_OPEN', open: true }),
    returnToSetup,

    toggleSound,
    setRulesOpen,
    setProfileOpen,
    setPalmaresOpen,
    setConfirmQuitOpen,
    saveDeviceProfile,
    showToast,
  };

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used inside <GameProvider>');
  return ctx;
}
