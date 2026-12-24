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
  AI_BOT_NAMES,
  AVATAR_PRESETS,
  buildAiDecisionState,
  buildProfileUpdateMessage,
  chooseMove,
  createInitialGameState,
  createInitialSetupState,
  createSeededRng,
  DEFAULT_NAMES,
  formatLockCelebrationMessage,
  gameReducer,
  getAvatarPreset,
  getPlayerAvatar,
  getRowScore,
  ProfileStore,
  ROW_DEFS,
  validateEmojiInput,
  validatePlayerName,
  type AiLevel,
  type AiSpeed,
  type DeviceProfile,
  type DiceValues,
  type DieKey,
  type GameState,
  type RngFn,
  type RowKey,
  type SetupState,
  type SetupTab,
  type StorageLike,
  type WhiteDieKey,
} from '../sim';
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

export interface ToastState {
  message: string;
  visible: boolean;
}

export interface GameContextValue {
  setup: SetupState;
  state: GameState;
  toast: ToastState;
  soundEnabled: boolean;
  rollRequestId: number;
  sheetEnterKey: number;
  shakeKey: number;
  rulesOpen: boolean;
  profileOpen: boolean;
  confirmQuitOpen: boolean;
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

  // Game actions
  requestRoll: (fromBot?: boolean) => void;
  finishRoll: (results: Partial<DiceValues>) => void;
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
  applyLockLoserAlt: (loserId: number, row: RowKey, idx: number) => void;
  toggleWhiteDieP2: (dieKey: WhiteDieKey) => void;
  selectViewingPlayer: (playerIdx: number) => void;
  dismissManualRefusal: () => void;
  dismissLockLoser: () => void;
  toggleJournal: () => void;
  openVictoryModal: () => void;
  returnToSetup: () => void;

  // Global UI actions
  toggleSound: () => void;
  setRulesOpen: (open: boolean) => void;
  setProfileOpen: (open: boolean) => void;
  setConfirmQuitOpen: (open: boolean) => void;
  saveDeviceProfile: (profile: DeviceProfile) => void;
  showToast: (message: string, duration?: number) => void;
}

const GameContext = createContext<GameContextValue | null>(null);

export function GameProvider({ children }: { children: ReactNode }) {
  const [setup, setSetup] = useState<SetupState>(buildInitialSetupFromStorage);
  const [state, dispatch] = useReducer(gameReducer, undefined, createInitialGameState);
  const [toast, setToast] = useState<ToastState>({ message: '', visible: false });
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [rollRequestId, setRollRequestId] = useState(0);
  const [sheetEnterKey, setSheetEnterKey] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [confirmQuitOpen, setConfirmQuitOpen] = useState(false);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiRngRef = useRef<RngFn>(createSeededRng(1));
  const aiSeedInitializedRef = useRef<number>(0);

  const showToast = useCallback((message: string, duration = 2200) => {
    setToast({ message, visible: true });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, duration);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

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
    (fromBot = false) => {
      if (state.phase !== 'ROLL') return;
      const activeP = state.players[state.activePlayerIdx];
      if (!activeP) return;
      if (!fromBot && activeP.isBot) return;
      soundEngine.init();
      dispatch({ type: 'START_ROLL', fromBot });
      setRollRequestId((id) => id + 1);
    },
    [state.phase, state.players, state.activePlayerIdx],
  );

  // AI turn scheduler (cleanly tied to React lifecycle)
  useEffect(() => {
    if (state.screen !== 'GAME' || state.mode !== 'LOCAL') return;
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
    } else if (state.phase === 'PHASE_2' && activeP.isBot && activeP.penalties < 4 && !state.phase2Pick) {
      schedule(700, () => {
        const pick = chooseMove(
          buildAiDecisionState(state, activeP, 'PHASE_2'),
          activeP.botLevel,
          aiRngRef.current,
        );
        if (pick) {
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
  }, [
    state,
    setup.aiSpeed,
    requestRoll,
  ]);

  const applyDeviceProfileToSetup = useCallback(
    (profile: Partial<DeviceProfile>, persist = true): DeviceProfile => {
      const def = ProfileStore.getDefault();
      const nameRes = validatePlayerName(profile.name, def.name);
      const emRes = validateEmojiInput(profile.emoji, def.emoji);
      const avatarIdx = ProfileStore.resolveAvatarIdxForEmoji(emRes.value, profile.avatarIdx);
      const clean: DeviceProfile = { name: nameRes.value, emoji: emRes.value, avatarIdx };

      setSetup((prev) => {
        const players = prev.players.map((p, idx) =>
          idx === 0 ? { ...p, name: clean.name, emoji: clean.emoji, avatarIdx: clean.avatarIdx } : p,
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
      if (state.screen === 'GAME' && state.players.length > 0) {
        const msg = buildProfileUpdateMessage({
          playerId: 0,
          token: null,
          name: saved.name,
          emoji: saved.emoji,
          avatarIdx: saved.avatarIdx,
        });
        dispatch({ type: 'UPDATE_PROFILE', msg, showToastOnChange: false });
      }
      setProfileOpen(false);
      soundEngine.playNext();
      showToast(`👤 Profil mis à jour : ${saved.emoji} ${saved.name}`, 1800);
    },
    [applyDeviceProfileToSetup, state.screen, state.players.length, showToast],
  );

  const selectTab = useCallback((tab: SetupTab) => {
    setSetup((prev) => ({ ...prev, tab }));
  }, []);

  const selectCount = useCallback((count: number) => {
    setSetup((prev) => ({ ...prev, count }));
  }, []);

  const cycleSetupAvatar = useCallback(
    (playerIdx: number) => {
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
    },
    [],
  );

  const changeSetupPlayerName = useCallback((playerIdx: number, name: string) => {
    setSetup((prev) => ({
      ...prev,
      players: prev.players.map((p, idx) => (idx === playerIdx ? { ...p, name } : p)),
    }));
  }, []);

  const commitSetupPlayerName = useCallback(
    (playerIdx: number, name: string) => {
      if (playerIdx !== 0) return;
      const res = validatePlayerName(name, setup.wifiProfile.name || DEFAULT_NAMES[0]);
      applyDeviceProfileToSetup(
        {
          name: res.value,
          emoji: setup.players[0].emoji || getAvatarPreset(setup.players[0].avatarIdx).emoji,
          avatarIdx: setup.players[0].avatarIdx,
        },
        true,
      );
    },
    [applyDeviceProfileToSetup, setup.players, setup.wifiProfile.name],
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

  const startGame = useCallback(
    (mode: 'LOCAL' | 'MANUAL') => {
      soundEngine.init();
      const firstPlayerIdx = Math.floor(Math.random() * setup.count);
      const aiSeed = Date.now() || 1;
      dispatch({
        type: 'START_GAME',
        mode,
        setupPlayers: setup.players,
        count: setup.count,
        firstPlayerIdx,
        aiSeed,
      });
    },
    [setup.count, setup.players],
  );

  const finishRoll = useCallback((results: Partial<DiceValues>) => {
    dispatch({ type: 'FINISH_ROLL', dice: results });
  }, []);

  const tapCell = useCallback(
    (row: RowKey, idx: number, el?: HTMLButtonElement) => {
      soundEngine.init();
      const player = state.players[state.viewingPlayerIdx];
      if (player && el) {
        const isToggleOff =
          (state.phase === 'PHASE_1' &&
            state.phase1Done[player.id]?.pick?.row === row &&
            state.phase1Done[player.id]?.pick?.idx === idx) ||
          (state.phase === 'PHASE_2' &&
            state.phase2Pick?.row === row &&
            state.phase2Pick?.idx === idx);

        if (!isToggleOff) {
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
      }
      dispatch({ type: 'TAP_CELL', row, idx });
    },
    [state.players, state.viewingPlayerIdx, state.phase, state.phase1Done, state.phase2Pick],
  );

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
      const p = state.players.find((pl) => pl.id === 0) || state.players[0];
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
    toast,
    soundEnabled,
    rollRequestId,
    sheetEnterKey,
    shakeKey,
    rulesOpen,
    profileOpen,
    confirmQuitOpen,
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

    requestRoll,
    finishRoll,
    setManualDie: (dieKey, value) => dispatch({ type: 'SET_MANUAL_DIE', dieKey, value }),
    undoManualDie: () => dispatch({ type: 'UNDO_MANUAL_DIE' }),
    clearManualDice: () => dispatch({ type: 'CLEAR_MANUAL_DICE' }),
    submitManualDice: () => dispatch({ type: 'SUBMIT_MANUAL_DICE' }),
    correctManualDice: () => dispatch({ type: 'CORRECT_MANUAL_DICE' }),
    tapCell,
    tapManualLockedCell: (row, idx) => dispatch({ type: 'TAP_MANUAL_LOCKED_CELL', row, idx }),
    undoPick: () => dispatch({ type: 'UNDO_PICK' }),
    confirmPhase1: () => dispatch({ type: 'CONFIRM_PHASE_1' }),
    confirmPhase2: () => dispatch({ type: 'CONFIRM_PHASE_2' }),
    applyLockLoserAlt: (loserId, row, idx) =>
      dispatch({ type: 'APPLY_LOCK_LOSER_ALT', loserId, row, idx }),
    toggleWhiteDieP2: (dieKey) => dispatch({ type: 'SELECT_WHITE_DIE_P2', dieKey }),
    selectViewingPlayer: (playerIdx) => dispatch({ type: 'SELECT_VIEWING_PLAYER', playerIdx }),
    dismissManualRefusal: () => dispatch({ type: 'DISMISS_MANUAL_REFUSAL' }),
    dismissLockLoser: () => dispatch({ type: 'DISMISS_LOCK_LOSER' }),
    toggleJournal: () => dispatch({ type: 'TOGGLE_JOURNAL' }),
    openVictoryModal: () => dispatch({ type: 'SET_VICTORY_MODAL_OPEN', open: true }),
    returnToSetup: () => {
      setConfirmQuitOpen(false);
      dispatch({ type: 'RETURN_TO_SETUP' });
    },

    toggleSound,
    setRulesOpen,
    setProfileOpen,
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
