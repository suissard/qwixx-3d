import { AI_BOT_NAMES, AVATAR_PRESETS, DEFAULT_NAMES, ROW_DEFS } from './constants';
import { createEmptyManualDiceDraft, validateManualDiceInput } from './manualDice';
import {
  formatPlayerDisplayName,
  getPlayerAvatar,
  ProfileStore,
  validateEmojiInput,
  validatePlayerName,
} from './profile';
import {
  applyRowLockInPlace,
  attemptManualCross,
  buildLockLoserFeedback,
  canCrossCell,
  canInteractWithViewedSheet,
  canManualCrossCell,
  clonePlayerData,
  createPlayerData,
  getLockedCount,
  getManualPhase1Order,
  getRowCrossCount,
  getRowLockerName,
  getValidCellsForCurrentPhase,
  normalizeLockedBy,
  resolveLockClaims,
} from './rules';
import type {
  CellPick,
  DiceValues,
  DieKey,
  GameEffect,
  GameMode,
  GameState,
  JournalEntry,
  JournalEntryKind,
  LockCelebrationItem,
  LockedBy,
  LockedRows,
  LockLoserFeedback,
  ManualTurnSnapshot,
  Phase1Record,
  PlayerData,
  ProfileUpdateMessage,
  RowKey,
  SetupPlayerConfig,
  SetupState,
  WhiteDieKey,
} from './types';

export function createInitialSetupState(): SetupState {
  return {
    tab: 'LOCAL',
    count: 2,
    aiSpeed: 'normal',
    players: [
      { name: DEFAULT_NAMES[0], emoji: AVATAR_PRESETS[0].emoji, avatarIdx: 0, isBot: false, botLevel: 'medium' },
      { name: DEFAULT_NAMES[1], emoji: AVATAR_PRESETS[1].emoji, avatarIdx: 1, isBot: false, botLevel: 'medium' },
      { name: DEFAULT_NAMES[2], emoji: AVATAR_PRESETS[2].emoji, avatarIdx: 2, isBot: false, botLevel: 'medium' },
      { name: DEFAULT_NAMES[3], emoji: AVATAR_PRESETS[3].emoji, avatarIdx: 3, isBot: false, botLevel: 'medium' },
      { name: DEFAULT_NAMES[4], emoji: AVATAR_PRESETS[4].emoji, avatarIdx: 4, isBot: false, botLevel: 'medium' },
    ],
    wifiProfile: { name: DEFAULT_NAMES[0], emoji: AVATAR_PRESETS[0].emoji, avatarIdx: 0 },
    offlineProfile: { name: DEFAULT_NAMES[0], emoji: AVATAR_PRESETS[0].emoji, avatarIdx: 0 },
  };
}

export function createInitialGameState(): GameState {
  return {
    screen: 'SETUP',
    mode: 'LOCAL',
    players: [],
    activePlayerIdx: 0,
    viewingPlayerIdx: 0,
    phase: 'ROLL',
    dice: { white1: 1, white2: 1, red: 1, yellow: 1, green: 1, blue: 1 },
    lockedRows: { red: false, yellow: false, green: false, blue: false },
    lockedBy: { red: null, yellow: null, green: null, blue: null },

    phase1Order: [],
    phase1Done: {},
    phase1PendingLocks: [],
    phase1ClaimSeq: 0,
    lockArbitrationNotices: {},

    activeCrossedInPhase1: false,
    phase2Pick: null,
    localTempPick: null,
    selectedWhiteDieForP2: null,
    manualDiceDraft: createEmptyManualDiceDraft(),
    manualDiceError: '',
    manualEditHistory: [],
    manualTurnSnapshot: null,
    manualRefusalMessage: '',
    victoryReason: '',
    victoryModalOpen: false,
    lastAnimatedKey: null,
    journal: [],
    journalExpanded: false,
    journalSeq: 0,
    aiSeed: 1,
    lastEffects: [],
  };
}

function appendJournal(
  journal: JournalEntry[],
  journalSeq: number,
  entry: { kind: JournalEntryKind; playerId: number | null; text: string; oldName?: string; oldEmoji?: string },
): { journal: JournalEntry[]; journalSeq: number } {
  const nextSeq = journalSeq + 1;
  const item: JournalEntry = {
    id: `j_${nextSeq}`,
    kind: entry.kind,
    playerId: entry.playerId,
    text: entry.text,
    oldName: entry.oldName,
    oldEmoji: entry.oldEmoji,
  };
  const next = [...journal, item];
  return {
    journal: next.length > 40 ? next.slice(-40) : next,
    journalSeq: nextSeq,
  };
}

function clonePhase1Done(
  done: Record<number, Phase1Record>,
): Record<number, Phase1Record> {
  const out: Record<number, Phase1Record> = {};
  for (const [k, v] of Object.entries(done)) {
    out[Number(k)] = { acted: v.acted, pick: v.pick ? { ...v.pick } : null };
  }
  return out;
}

function createManualSnapshot(state: GameState): ManualTurnSnapshot {
  return {
    players: state.players.map(clonePlayerData),
    activePlayerIdx: state.activePlayerIdx,
    lockedRows: { ...state.lockedRows },
    lockedBy: normalizeLockedBy(state.lockedBy),
    activeCrossedInPhase1: state.activeCrossedInPhase1,
    journalLength: state.journal.length,
    dice: { ...state.dice },
  };
}

function transitionToPhase1(state: GameState, dice: DiceValues, effects: GameEffect[]): GameState {
  const order = getManualPhase1Order(state.players, state.activePlayerIdx);
  const phase1Done: Record<number, Phase1Record> = {};
  order.forEach((idx) => {
    phase1Done[state.players[idx].id] = { acted: false, pick: null };
  });

  const whiteSum = dice.white1 + dice.white2;
  const roller = state.players[state.activePlayerIdx];
  const j = appendJournal(state.journal, state.journalSeq, {
    kind: 'ROLL',
    playerId: roller ? roller.id : null,
    text: `${state.mode === 'MANUAL' ? 'saisit' : 'lance'} les dés blancs = ${whiteSum} (${dice.white1}+${dice.white2})`,
  });

  effects.push({
    type: 'TOAST',
    message: `⚪ Action 1 : Dés blancs = ${whiteSum} (Pour tous)`,
    duration: 2200,
  });

  return {
    ...state,
    dice: { ...dice },
    phase: 'PHASE_1',
    phase1Order: order,
    phase1Done,
    phase1PendingLocks: [],
    phase1ClaimSeq: 0,
    lockArbitrationNotices: {},
    localTempPick: null,
    selectedWhiteDieForP2: null,
    viewingPlayerIdx: order[0] ?? state.activePlayerIdx,
    journal: j.journal,
    journalSeq: j.journalSeq,
    lastAnimatedKey: null,
    lastEffects: effects,
  };
}

function finalizePhase1State(state: GameState, effects: GameEffect[]): GameState {
  const players = state.players.map(clonePlayerData);
  const lockedRows: LockedRows = { ...state.lockedRows };
  const lockedBy: LockedBy = normalizeLockedBy(state.lockedBy);
  const lockArbitrationNotices: Record<number, LockLoserFeedback> = {
    ...state.lockArbitrationNotices,
  };
  let journal = state.journal;
  let journalSeq = state.journalSeq;
  const lockInfos: LockCelebrationItem[] = [];

  if (state.phase1PendingLocks.length > 0) {
    const resolutions = resolveLockClaims(state.phase1PendingLocks, players, state.activePlayerIdx);
    const mutableTarget = { players, lockedRows, lockedBy };

    resolutions.forEach(({ row, winnerId, losers }) => {
      applyRowLockInPlace(mutableTarget, row, winnerId);
      losers.forEach((loserId) => {
        const loser = players.find((p) => p.id === loserId);
        if (loser && loser.locks) loser.locks[row] = false;
      });
      const def = ROW_DEFS.find((r) => r.key === row);
      const label = def ? def.label : row;
      const winnerName = getRowLockerName(mutableTarget, row);
      lockInfos.push({ row, label, winnerId, winnerName });
      const j = appendJournal(journal, journalSeq, {
        kind: 'LOCK',
        playerId: null,
        text: `🔒 Ligne ${label.toLowerCase()} clôturée par ${winnerName}`,
      });
      journal = j.journal;
      journalSeq = j.journalSeq;
    });

    resolutions.forEach(({ row, winnerId, losers }) => {
      losers.forEach((loserId) => {
        const loser = players.find((p) => p.id === loserId);
        const fb = buildLockLoserFeedback(
          {
            players,
            activePlayerIdx: state.activePlayerIdx,
            phase: 'PHASE_1',
            dice: state.dice,
            lockedRows,
            lockedBy,
          },
          row,
          winnerId,
          loserId,
          'PHASE_1',
        );
        if (loser && !loser.isBot) {
          lockArbitrationNotices[loserId] = fb;
        }
      });
    });

    effects.push({ type: 'LOCK_CELEBRATION', items: lockInfos });
  }

  if (getLockedCount(lockedRows) >= 2) {
    const reason = '2 rangées clôturées !';
    const j = appendJournal(journal, journalSeq, {
      kind: 'VICTORY',
      playerId: null,
      text: `Fin de la partie : ${reason}`,
    });
    effects.push({ type: 'VICTORY_FX' });
    return {
      ...state,
      players,
      lockedRows,
      lockedBy,
      phase1PendingLocks: [],
      lockArbitrationNotices,
      phase: 'GAME_OVER',
      victoryReason: reason,
      victoryModalOpen: true,
      journal: j.journal,
      journalSeq: j.journalSeq,
      lastEffects: effects,
    };
  }

  const activeP = players[state.activePlayerIdx];
  const av = getPlayerAvatar(activeP);
  effects.push({
    type: 'TOAST',
    message: `🎨 Action 2 : ${av.emoji} ${formatPlayerDisplayName(activeP, players)} (Blanc + Couleur)`,
    duration: 2000,
  });

  return {
    ...state,
    players,
    lockedRows,
    lockedBy,
    phase1PendingLocks: [],
    lockArbitrationNotices,
    phase: 'PHASE_2',
    viewingPlayerIdx: state.activePlayerIdx,
    phase2Pick: null,
    localTempPick: null,
    selectedWhiteDieForP2: null,
    manualRefusalMessage: '',
    lastAnimatedKey: null,
    journal,
    journalSeq,
    lastEffects: effects,
  };
}

export function applyProfileUpdateToState(
  state: GameState,
  msg: ProfileUpdateMessage,
  options: { showToastOnChange?: boolean } = {},
): GameState {
  if (!msg || typeof msg !== 'object') return state;
  const idx = state.players.findIndex(
    (p) =>
      (typeof msg.playerId === 'number' && p.id === msg.playerId) ||
      (msg.token && p.token === msg.token),
  );
  if (idx === -1) return state;

  const target = state.players[idx];
  const oldName = target.name;
  const oldEmoji = getPlayerAvatar(target).emoji;
  const nameRes = validatePlayerName(msg.name, oldName);
  const emRes = validateEmojiInput(msg.emoji, oldEmoji);
  const nextAvatarIdx = ProfileStore.resolveAvatarIdxForEmoji(
    emRes.value,
    typeof msg.avatarIdx === 'number' ? msg.avatarIdx : target.avatarIdx,
  );
  const changed = oldName !== nameRes.value || oldEmoji !== emRes.value;

  const players = state.players.map((p, i) =>
    i === idx ? { ...p, name: nameRes.value, emoji: emRes.value, avatarIdx: nextAvatarIdx } : p,
  );

  let journal = state.journal;
  let journalSeq = state.journalSeq;
  const effects: GameEffect[] = [];

  if (changed && players.length > 0) {
    const j = appendJournal(journal, journalSeq, {
      kind: 'PROFILE',
      playerId: target.id,
      oldName,
      oldEmoji,
      text: `a changé de profil (avant : ${oldEmoji} ${oldName})`,
    });
    journal = j.journal;
    journalSeq = j.journalSeq;
    if (options.showToastOnChange) {
      effects.push({
        type: 'TOAST',
        message: `✏️ ${emRes.value} ${nameRes.value} (anciennement ${oldName})`,
        duration: 2200,
      });
    }
  }

  return {
    ...state,
    players,
    journal,
    journalSeq,
    lastEffects: effects,
  };
}

export type GameAction =
  | {
      type: 'START_GAME';
      mode: Extract<GameMode, 'LOCAL' | 'MANUAL'>;
      setupPlayers: ReadonlyArray<SetupPlayerConfig>;
      count: number;
      firstPlayerIdx: number;
      aiSeed: number;
    }
  | { type: 'START_ROLL'; fromBot?: boolean }
  | { type: 'FINISH_ROLL'; dice: Partial<DiceValues> }
  | { type: 'SET_MANUAL_DIE'; dieKey: DieKey; value: number }
  | { type: 'UNDO_MANUAL_DIE' }
  | { type: 'CLEAR_MANUAL_DICE' }
  | { type: 'SUBMIT_MANUAL_DICE' }
  | { type: 'CORRECT_MANUAL_DICE' }
  | { type: 'TAP_CELL'; row: RowKey; idx: number }
  | { type: 'TAP_MANUAL_LOCKED_CELL'; row: RowKey; idx: number }
  | { type: 'BOT_SELECT_PICK'; pick: CellPick }
  | { type: 'UNDO_PICK' }
  | { type: 'CONFIRM_PHASE_1' }
  | { type: 'CONFIRM_PHASE_2'; pickOverride?: CellPick | null; useOverride?: boolean }
  | { type: 'APPLY_LOCK_LOSER_ALT'; loserId: number; row: RowKey; idx: number }
  | { type: 'SELECT_WHITE_DIE_P2'; dieKey: WhiteDieKey }
  | { type: 'SELECT_VIEWING_PLAYER'; playerIdx: number }
  | { type: 'DISMISS_MANUAL_REFUSAL' }
  | { type: 'DISMISS_LOCK_LOSER' }
  | { type: 'TOGGLE_JOURNAL' }
  | { type: 'UPDATE_PROFILE'; msg: ProfileUpdateMessage; showToastOnChange?: boolean }
  | { type: 'SET_VICTORY_MODAL_OPEN'; open: boolean }
  | { type: 'RETURN_TO_SETUP' };

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'START_GAME': {
      const isManual = action.mode === 'MANUAL';
      const players: PlayerData[] = [];
      for (let i = 0; i < action.count; i++) {
        const sp = action.setupPlayers[i];
        const safeName =
          isManual && sp.isBot && AI_BOT_NAMES.includes(String(sp.name || '').trim())
            ? DEFAULT_NAMES[i] || `Joueur ${i + 1}`
            : sp.name;
        players.push(
          createPlayerData(i, safeName, sp.avatarIdx, null, {
            emoji: sp.emoji,
            isBot: isManual ? false : i > 0 && Boolean(sp.isBot),
            botLevel: sp.botLevel,
          }),
        );
      }

      const safeFirst =
        players.length > 0 ? ((action.firstPlayerIdx % players.length) + players.length) % players.length : 0;
      const firstPlayer = players[safeFirst];
      const av = getPlayerAvatar(firstPlayer);
      const firstDisp = formatPlayerDisplayName(firstPlayer, players);

      const j = appendJournal([], 0, {
        kind: 'START',
        playerId: firstPlayer ? firstPlayer.id : null,
        text: 'commence la partie !',
      });

      return {
        ...createInitialGameState(),
        screen: 'GAME',
        mode: action.mode,
        players,
        activePlayerIdx: safeFirst,
        viewingPlayerIdx: safeFirst,
        phase: isManual ? 'MANUAL_INPUT' : 'ROLL',
        journal: j.journal,
        journalSeq: j.journalSeq,
        aiSeed: action.aiSeed || 1,
        lastEffects: [
          {
            type: 'TOAST',
            message: `${isManual ? '📝' : '🎲'} Tirage au sort : ${av.emoji} ${firstDisp} commence !`,
            duration: 2600,
          },
        ],
      };
    }

    case 'START_ROLL': {
      if (state.phase !== 'ROLL') return state;
      const activeP = state.players[state.activePlayerIdx];
      if (!activeP) return state;
      if (!action.fromBot && activeP.isBot) return state;
      return {
        ...state,
        phase: 'ROLLING',
        lastEffects: [],
      };
    }

    case 'FINISH_ROLL': {
      if (state.phase !== 'ROLLING') return state;
      const nextDice: DiceValues = { ...state.dice, ...action.dice };
      return transitionToPhase1(state, nextDice, []);
    }

    case 'SET_MANUAL_DIE': {
      if (state.mode !== 'MANUAL' || state.phase !== 'MANUAL_INPUT') return state;
      if (action.dieKey !== 'white1' && action.dieKey !== 'white2' && state.lockedRows[action.dieKey]) {
        return state;
      }
      const nextHistory = state.manualEditHistory.filter((k) => k !== action.dieKey);
      nextHistory.push(action.dieKey);
      return {
        ...state,
        manualDiceDraft: { ...state.manualDiceDraft, [action.dieKey]: action.value },
        manualEditHistory: nextHistory,
        manualDiceError: '',
        lastEffects: [{ type: 'SOUND', name: 'next' }],
      };
    }

    case 'UNDO_MANUAL_DIE': {
      if (state.mode !== 'MANUAL' || state.phase !== 'MANUAL_INPUT') return state;
      const nextHistory = [...state.manualEditHistory];
      const lastKey = nextHistory.pop();
      if (lastKey) {
        return {
          ...state,
          manualDiceDraft: { ...state.manualDiceDraft, [lastKey]: null },
          manualEditHistory: nextHistory,
          manualDiceError: '',
          lastEffects: [{ type: 'SOUND', name: 'undo' }],
        };
      }
      return {
        ...state,
        manualDiceDraft: createEmptyManualDiceDraft(),
        manualEditHistory: [],
        manualDiceError: '',
        lastEffects: [],
      };
    }

    case 'CLEAR_MANUAL_DICE': {
      if (state.mode !== 'MANUAL' || state.phase !== 'MANUAL_INPUT') return state;
      return {
        ...state,
        manualDiceDraft: createEmptyManualDiceDraft(),
        manualEditHistory: [],
        manualDiceError: '',
        lastEffects: [{ type: 'SOUND', name: 'undo' }],
      };
    }

    case 'SUBMIT_MANUAL_DICE': {
      if (state.mode !== 'MANUAL' || state.phase !== 'MANUAL_INPUT') return state;
      const check = validateManualDiceInput(state.manualDiceDraft, state.lockedRows);
      if (!check.valid || !check.dice) {
        return {
          ...state,
          manualDiceError: check.message,
          lastEffects: [{ type: 'SOUND', name: 'penalty' }],
        };
      }
      const withDice: GameState = {
        ...state,
        manualDiceError: '',
        manualRefusalMessage: '',
        dice: { ...check.dice },
      };
      const snap = createManualSnapshot(withDice);
      return transitionToPhase1({ ...withDice, manualTurnSnapshot: snap }, check.dice, []);
    }

    case 'CORRECT_MANUAL_DICE': {
      if (state.mode !== 'MANUAL') return state;
      if (state.phase !== 'PHASE_1' && state.phase !== 'PHASE_2') return state;
      const snap = state.manualTurnSnapshot;
      const players = snap ? snap.players.map(clonePlayerData) : state.players;
      const activePlayerIdx = snap ? snap.activePlayerIdx : state.activePlayerIdx;
      const lockedRows = snap ? { ...snap.lockedRows } : { ...state.lockedRows };
      const lockedBy = snap ? normalizeLockedBy(snap.lockedBy) : normalizeLockedBy(state.lockedBy);
      const activeCrossedInPhase1 = snap ? snap.activeCrossedInPhase1 : state.activeCrossedInPhase1;
      const journal = snap ? state.journal.slice(0, snap.journalLength) : state.journal;
      const draftBase = snap ? { ...snap.dice } : { ...state.dice };
      const manualDiceDraft = {
        white1: draftBase.white1 as number | null,
        white2: draftBase.white2 as number | null,
        red: lockedRows.red ? null : (draftBase.red as number | null),
        yellow: lockedRows.yellow ? null : (draftBase.yellow as number | null),
        green: lockedRows.green ? null : (draftBase.green as number | null),
        blue: lockedRows.blue ? null : (draftBase.blue as number | null),
      };

      return {
        ...state,
        players,
        activePlayerIdx,
        viewingPlayerIdx: activePlayerIdx,
        lockedRows,
        lockedBy,
        activeCrossedInPhase1,
        journal,
        manualDiceDraft,
        phase: 'MANUAL_INPUT',
        phase1Order: [],
        phase1Done: {},
        phase1PendingLocks: [],
        phase1ClaimSeq: 0,
        lockArbitrationNotices: {},
        phase2Pick: null,
        localTempPick: null,
        selectedWhiteDieForP2: null,
        manualDiceError: '',
        manualRefusalMessage: '',
        lastAnimatedKey: null,
        lastEffects: [
          { type: 'SOUND', name: 'undo' },
          { type: 'TOAST', message: '✏️ Corrigez les valeurs des dés puis validez.', duration: 2000 },
        ],
      };
    }

    case 'TAP_MANUAL_LOCKED_CELL': {
      if (state.mode !== 'MANUAL' || !canInteractWithViewedSheet(state)) return state;
      const player = state.players[state.viewingPlayerIdx];
      if (!player) return state;
      const attempt = attemptManualCross(
        {
          players: state.players.map(clonePlayerData),
          activePlayerIdx: state.activePlayerIdx,
          phase: state.phase,
          dice: state.dice,
          lockedRows: { ...state.lockedRows },
          lockedBy: normalizeLockedBy(state.lockedBy),
        },
        player.id,
        action.row,
        action.idx,
      );
      if (!attempt.ok) {
        return {
          ...state,
          manualRefusalMessage: attempt.message,
          lastEffects: [
            { type: 'SOUND', name: 'penalty' },
            { type: 'VIBRATE', pattern: [40, 30, 40] },
            { type: 'TOAST', message: `⚠️ ${attempt.message}`, duration: 2800 },
          ],
        };
      }
      return state;
    }

    case 'TAP_CELL': {
      if (!canInteractWithViewedSheet(state)) return state;
      const player = state.players[state.viewingPlayerIdx];
      if (!player) return state;
      const validMap = getValidCellsForCurrentPhase(state, player);
      if (!validMap.has(`${action.row}:${action.idx}`)) return state;

      const clearRefusal = state.mode === 'MANUAL' ? '' : state.manualRefusalMessage;

      if (state.phase === 'PHASE_1') {
        const phase1Done = clonePhase1Done(state.phase1Done);
        const rec = phase1Done[player.id];
        if (!rec) return state;
        if (rec.pick && rec.pick.row === action.row && rec.pick.idx === action.idx) {
          rec.pick = null;
          return {
            ...state,
            phase1Done,
            manualRefusalMessage: clearRefusal,
            lastAnimatedKey: null,
            lastEffects: [{ type: 'SOUND', name: 'undo' }],
          };
        }
        rec.pick = { row: action.row, idx: action.idx };
        const combo = getRowCrossCount(player, action.row, rec.pick);
        return {
          ...state,
          phase1Done,
          manualRefusalMessage: clearRefusal,
          lastAnimatedKey: `${player.id}:${action.row}:${action.idx}`,
          lastEffects: [
            { type: 'SOUND', name: 'cross', combo },
            { type: 'VIBRATE', pattern: action.idx === 10 ? [25, 30, 45] : 22 },
          ],
        };
      }

      if (state.phase === 'PHASE_2') {
        if (state.phase2Pick && state.phase2Pick.row === action.row && state.phase2Pick.idx === action.idx) {
          return {
            ...state,
            phase2Pick: null,
            manualRefusalMessage: clearRefusal,
            lastAnimatedKey: null,
            lastEffects: [{ type: 'SOUND', name: 'undo' }],
          };
        }
        const pick: CellPick = { row: action.row, idx: action.idx };
        const combo = getRowCrossCount(player, action.row, pick);
        return {
          ...state,
          phase2Pick: pick,
          manualRefusalMessage: clearRefusal,
          lastAnimatedKey: `${player.id}:${action.row}:${action.idx}`,
          lastEffects: [
            { type: 'SOUND', name: 'cross', combo },
            { type: 'VIBRATE', pattern: action.idx === 10 ? [25, 30, 45] : 22 },
          ],
        };
      }

      return state;
    }

    case 'BOT_SELECT_PICK': {
      const player = state.players[state.viewingPlayerIdx];
      if (!player || !player.isBot) return state;
      const combo = getRowCrossCount(player, action.pick.row, action.pick);
      if (state.phase === 'PHASE_1') {
        const phase1Done = clonePhase1Done(state.phase1Done);
        const rec = phase1Done[player.id];
        if (!rec || rec.acted) return state;
        rec.pick = { ...action.pick };
        return {
          ...state,
          phase1Done,
          lastAnimatedKey: `${player.id}:${action.pick.row}:${action.pick.idx}`,
          lastEffects: [{ type: 'SOUND', name: 'cross', combo }],
        };
      }
      if (state.phase === 'PHASE_2') {
        return {
          ...state,
          phase2Pick: { ...action.pick },
          lastAnimatedKey: `${player.id}:${action.pick.row}:${action.pick.idx}`,
          lastEffects: [{ type: 'SOUND', name: 'cross', combo }],
        };
      }
      return state;
    }

    case 'UNDO_PICK': {
      if (state.phase === 'PHASE_1') {
        const player = state.players[state.viewingPlayerIdx];
        if (!player) return state;
        const phase1Done = clonePhase1Done(state.phase1Done);
        if (phase1Done[player.id]) phase1Done[player.id].pick = null;
        return {
          ...state,
          phase1Done,
          lastAnimatedKey: null,
          lastEffects: [{ type: 'SOUND', name: 'undo' }],
        };
      }
      if (state.phase === 'PHASE_2') {
        return {
          ...state,
          phase2Pick: null,
          lastAnimatedKey: null,
          lastEffects: [{ type: 'SOUND', name: 'undo' }],
        };
      }
      return state;
    }

    case 'CONFIRM_PHASE_1': {
      if (state.phase !== 'PHASE_1') return state;
      const players = state.players.map(clonePlayerData);
      const player = players[state.viewingPlayerIdx];
      if (!player) return state;
      const phase1Done = clonePhase1Done(state.phase1Done);
      const rec = phase1Done[player.id];
      if (!rec) return state;

      const lockedRows: LockedRows = { ...state.lockedRows };
      const lockedBy: LockedBy = normalizeLockedBy(state.lockedBy);
      const phase1PendingLocks = [...state.phase1PendingLocks];
      let phase1ClaimSeq = state.phase1ClaimSeq;
      let activeCrossedInPhase1 = state.activeCrossedInPhase1;
      let journal = state.journal;
      let journalSeq = state.journalSeq;
      const effects: GameEffect[] = [];

      if (state.mode === 'MANUAL') {
        if (rec.pick) {
          const mutableTarget = {
            players,
            activePlayerIdx: state.activePlayerIdx,
            phase: state.phase,
            dice: state.dice,
            lockedRows,
            lockedBy,
          };
          const res = attemptManualCross(mutableTarget, player.id, rec.pick.row, rec.pick.idx);
          if (!res.ok) {
            rec.pick = null;
            return {
              ...state,
              phase1Done,
              manualRefusalMessage: res.message,
              lastAnimatedKey: null,
              lastEffects: [
                { type: 'SOUND', name: 'penalty' },
                { type: 'TOAST', message: `⚠️ ${res.message}`, duration: 2800 },
              ],
            };
          }
          const rowDef = ROW_DEFS.find((r) => r.key === rec.pick!.row);
          if (rowDef) {
            const j1 = appendJournal(journal, journalSeq, {
              kind: 'CROSS',
              playerId: player.id,
              text: `coche ${rowDef.numbers[rec.pick.idx]} (${rowDef.label})${res.lockedRow ? ' 🔒 (verrouillée)' : ''}`,
            });
            journal = j1.journal;
            journalSeq = j1.journalSeq;
          }
          if (res.lockedRow && rowDef) {
            const winnerName = formatPlayerDisplayName(player, players);
            const j2 = appendJournal(journal, journalSeq, {
              kind: 'LOCK',
              playerId: null,
              text: `🔒 Ligne ${rowDef.label.toLowerCase()} clôturée par ${winnerName}`,
            });
            journal = j2.journal;
            journalSeq = j2.journalSeq;
            effects.push({
              type: 'LOCK_CELEBRATION',
              items: [{ row: res.lockedRow, label: rowDef.label, winnerId: player.id, winnerName }],
            });
          }
          if (player.id === players[state.activePlayerIdx].id) {
            activeCrossedInPhase1 = true;
          }
          rec.pick = null;
        }
        rec.acted = true;
      } else {
        rec.acted = true;
        if (rec.pick) {
          const { row, idx } = rec.pick;
          player.rows[row].push(idx);
          player.rows[row].sort((a, b) => a - b);
          if (idx === 10) {
            phase1PendingLocks.push({
              row,
              playerId: player.id,
              seq: ++phase1ClaimSeq,
            });
          }
          const rowDef = ROW_DEFS.find((r) => r.key === row);
          if (rowDef) {
            const j = appendJournal(journal, journalSeq, {
              kind: 'CROSS',
              playerId: player.id,
              text: `coche ${rowDef.numbers[idx]} (${rowDef.label})`,
            });
            journal = j.journal;
            journalSeq = j.journalSeq;
          }
          if (player.id === players[state.activePlayerIdx].id) {
            activeCrossedInPhase1 = true;
          }
          rec.pick = null;
        }
      }

      const intermediate: GameState = {
        ...state,
        players,
        lockedRows,
        lockedBy,
        phase1Done,
        phase1PendingLocks,
        phase1ClaimSeq,
        activeCrossedInPhase1,
        manualRefusalMessage: '',
        journal,
        journalSeq,
      };

      const nextUnactedIdx = state.phase1Order.find(
        (pIdx) => !phase1Done[players[pIdx].id].acted,
      );
      if (nextUnactedIdx !== undefined) {
        effects.push({ type: 'SOUND', name: 'next' });
        return {
          ...intermediate,
          viewingPlayerIdx: nextUnactedIdx,
          lastAnimatedKey: null,
          lastEffects: effects,
        };
      }

      return finalizePhase1State(intermediate, effects);
    }

    case 'CONFIRM_PHASE_2': {
      if (state.phase !== 'PHASE_2') return state;
      const pick = action.useOverride ? (action.pickOverride ?? null) : state.phase2Pick;
      const players = state.players.map(clonePlayerData);
      const activePlayer = players[state.activePlayerIdx];
      if (!activePlayer) return state;
      const lockedRows: LockedRows = { ...state.lockedRows };
      const lockedBy: LockedBy = normalizeLockedBy(state.lockedBy);
      let journal = state.journal;
      let journalSeq = state.journalSeq;
      const effects: GameEffect[] = [];

      let validPick: CellPick | null = null;
      if (pick && pick.row && typeof pick.idx === 'number') {
        const rowDef = ROW_DEFS.find((r) => r.key === pick.row);
        const cVal = state.dice[pick.row];
        const sum1 = state.dice.white1 + cVal;
        const sum2 = state.dice.white2 + cVal;
        const targetNum = rowDef ? rowDef.numbers[pick.idx] : -1;
        const canCross =
          state.mode === 'MANUAL'
            ? canManualCrossCell({ lockedRows, lockedBy }, activePlayer, pick.row, pick.idx)
            : canCrossCell(activePlayer, pick.row, pick.idx, lockedRows);

        if (rowDef && (targetNum === sum1 || targetNum === sum2) && canCross) {
          validPick = pick;
        } else if (
          state.mode === 'MANUAL' &&
          lockedRows[pick.row] &&
          lockedBy[pick.row] !== activePlayer.id
        ) {
          const attempt = attemptManualCross(
            {
              players,
              activePlayerIdx: state.activePlayerIdx,
              phase: state.phase,
              dice: state.dice,
              lockedRows,
              lockedBy,
            },
            activePlayer.id,
            pick.row,
            pick.idx,
          );
          if (!attempt.ok) {
            return {
              ...state,
              manualRefusalMessage: attempt.message,
              phase2Pick: null,
              lastEffects: [
                { type: 'SOUND', name: 'penalty' },
                { type: 'TOAST', message: `⚠️ ${attempt.message}`, duration: 2800 },
              ],
            };
          }
        }
      }

      if (validPick) {
        const { row, idx } = validPick;
        activePlayer.rows[row].push(idx);
        activePlayer.rows[row].sort((a, b) => a - b);
        let lockInfo: LockCelebrationItem | null = null;
        const def = ROW_DEFS.find((r) => r.key === row);
        if (idx === 10) {
          applyRowLockInPlace({ players, lockedRows, lockedBy }, row, activePlayer.id);
          const newlyLockedName = def ? def.label : row;
          const winnerName = formatPlayerDisplayName(activePlayer, players);
          lockInfo = { row, label: newlyLockedName, winnerId: activePlayer.id, winnerName };
        }
        if (def) {
          const j1 = appendJournal(journal, journalSeq, {
            kind: 'CROSS',
            playerId: activePlayer.id,
            text: `coche ${def.numbers[idx]} (${def.label})`,
          });
          journal = j1.journal;
          journalSeq = j1.journalSeq;
        }
        if (lockInfo) {
          const j2 = appendJournal(journal, journalSeq, {
            kind: 'LOCK',
            playerId: null,
            text: `🔒 Ligne ${lockInfo.label.toLowerCase()} clôturée par ${lockInfo.winnerName}`,
          });
          journal = j2.journal;
          journalSeq = j2.journalSeq;
          effects.push({ type: 'LOCK_CELEBRATION', items: [lockInfo] });

          if (getLockedCount(lockedRows) >= 2) {
            const reason = '2 rangées clôturées !';
            const j3 = appendJournal(journal, journalSeq, {
              kind: 'VICTORY',
              playerId: null,
              text: `Fin de la partie : ${reason}`,
            });
            effects.push({ type: 'VICTORY_FX' });
            return {
              ...state,
              players,
              lockedRows,
              lockedBy,
              phase2Pick: null,
              localTempPick: null,
              phase: 'GAME_OVER',
              victoryReason: reason,
              victoryModalOpen: true,
              journal: j3.journal,
              journalSeq: j3.journalSeq,
              lastEffects: effects,
            };
          }
        }
      } else if (!state.activeCrossedInPhase1) {
        activePlayer.penalties += 1;
        effects.push({ type: 'SOUND', name: 'penalty' });
        effects.push({ type: 'VIBRATE', pattern: [60, 40, 80] });
        effects.push({ type: 'PENALTY_SHAKE' });

        const j1 = appendJournal(journal, journalSeq, {
          kind: 'PENALTY',
          playerId: activePlayer.id,
          text: 'prend un coup manqué (-5 pts)',
        });
        journal = j1.journal;
        journalSeq = j1.journalSeq;

        if (activePlayer.penalties >= 4) {
          const reason = `${formatPlayerDisplayName(activePlayer, players)} a atteint 4 coups manqués !`;
          const j2 = appendJournal(journal, journalSeq, {
            kind: 'VICTORY',
            playerId: null,
            text: `Fin de la partie : ${reason}`,
          });
          effects.push({ type: 'VICTORY_FX' });
          return {
            ...state,
            players,
            lockedRows,
            lockedBy,
            phase2Pick: null,
            localTempPick: null,
            phase: 'GAME_OVER',
            victoryReason: reason,
            victoryModalOpen: true,
            journal: j2.journal,
            journalSeq: j2.journalSeq,
            lastEffects: effects,
          };
        }
      }

      const nextActiveIdx = (state.activePlayerIdx + 1) % players.length;
      const nextP = players[nextActiveIdx];
      const nextAv = getPlayerAvatar(nextP);
      effects.push({ type: 'SOUND', name: 'next' });
      effects.push({
        type: 'TOAST',
        message: `${state.mode === 'MANUAL' ? '📝' : '🎲'} Au tour de ${nextAv.emoji} ${formatPlayerDisplayName(nextP, players)} !`,
        duration: 1800,
      });

      return {
        ...state,
        players,
        lockedRows,
        lockedBy,
        activePlayerIdx: nextActiveIdx,
        viewingPlayerIdx: nextActiveIdx,
        phase: state.mode === 'MANUAL' ? 'MANUAL_INPUT' : 'ROLL',
        activeCrossedInPhase1: false,
        phase2Pick: null,
        localTempPick: null,
        selectedWhiteDieForP2: null,
        manualDiceDraft: createEmptyManualDiceDraft(),
        manualDiceError: '',
        manualEditHistory: [],
        manualTurnSnapshot: null,
        manualRefusalMessage: '',
        lockArbitrationNotices: {},
        lastAnimatedKey: null,
        journal,
        journalSeq,
        lastEffects: effects,
      };
    }

    case 'APPLY_LOCK_LOSER_ALT': {
      const notice = state.lockArbitrationNotices[action.loserId];
      if (!notice || notice.consumed) return state;
      const players = state.players.map(clonePlayerData);
      const player = players.find((p) => p.id === action.loserId);
      if (!player) return state;
      const isAllowed = notice.remainingMoves.some(
        (m) => m.row === action.row && m.idx === action.idx,
      );
      if (!isAllowed || !canManualCrossCell(state, player, action.row, action.idx)) return state;

      const lockedRows: LockedRows = { ...state.lockedRows };
      const lockedBy: LockedBy = normalizeLockedBy(state.lockedBy);
      const nextNotices = { ...state.lockArbitrationNotices };
      delete nextNotices[action.loserId];

      player.rows[action.row].push(action.idx);
      player.rows[action.row].sort((a, b) => a - b);

      let journal = state.journal;
      let journalSeq = state.journalSeq;
      const effects: GameEffect[] = [
        { type: 'SOUND', name: 'cross', combo: getRowCrossCount(player, action.row, null) },
      ];
      const rowDef = ROW_DEFS.find((r) => r.key === action.row);
      let lockInfo: LockCelebrationItem | null = null;
      if (action.idx === 10) {
        applyRowLockInPlace({ players, lockedRows, lockedBy }, action.row, player.id);
        const winnerName = formatPlayerDisplayName(player, players);
        lockInfo = {
          row: action.row,
          label: rowDef ? rowDef.label : action.row,
          winnerId: player.id,
          winnerName,
        };
      }
      if (rowDef) {
        const j1 = appendJournal(journal, journalSeq, {
          kind: 'CROSS',
          playerId: player.id,
          text: `coche ${rowDef.numbers[action.idx]} (${rowDef.label}) (coup alternatif)`,
        });
        journal = j1.journal;
        journalSeq = j1.journalSeq;
      }
      if (lockInfo) {
        const j2 = appendJournal(journal, journalSeq, {
          kind: 'LOCK',
          playerId: null,
          text: `🔒 Ligne ${lockInfo.label.toLowerCase()} clôturée par ${lockInfo.winnerName}`,
        });
        journal = j2.journal;
        journalSeq = j2.journalSeq;
        effects.push({ type: 'LOCK_CELEBRATION', items: [lockInfo] });

        if (getLockedCount(lockedRows) >= 2) {
          const reason = '2 rangées clôturées !';
          const j3 = appendJournal(journal, journalSeq, {
            kind: 'VICTORY',
            playerId: null,
            text: `Fin de la partie : ${reason}`,
          });
          effects.push({ type: 'VICTORY_FX' });
          return {
            ...state,
            players,
            lockedRows,
            lockedBy,
            lockArbitrationNotices: nextNotices,
            phase: 'GAME_OVER',
            victoryReason: reason,
            victoryModalOpen: true,
            journal: j3.journal,
            journalSeq: j3.journalSeq,
            lastEffects: effects,
          };
        }
      }

      return {
        ...state,
        players,
        lockedRows,
        lockedBy,
        lockArbitrationNotices: nextNotices,
        journal,
        journalSeq,
        lastEffects: effects,
      };
    }

    case 'SELECT_WHITE_DIE_P2': {
      return {
        ...state,
        selectedWhiteDieForP2:
          state.selectedWhiteDieForP2 === action.dieKey ? null : action.dieKey,
        lastEffects: [{ type: 'SOUND', name: 'next' }],
      };
    }

    case 'SELECT_VIEWING_PLAYER': {
      const idx = action.playerIdx;
      if (idx < 0 || idx >= state.players.length) return state;
      if (state.mode === 'MANUAL') {
        if (state.phase === 'MANUAL_INPUT') {
          return { ...state, viewingPlayerIdx: idx, lastEffects: [] };
        }
        return state;
      }
      if (state.phase === 'PHASE_1') {
        const target = state.players[idx];
        const rec = state.phase1Done[target.id];
        if (rec && !rec.acted) {
          return { ...state, viewingPlayerIdx: idx, lastEffects: [] };
        }
        return state;
      }
      if (state.phase === 'ROLL') {
        return { ...state, viewingPlayerIdx: idx, lastEffects: [] };
      }
      return state;
    }

    case 'DISMISS_MANUAL_REFUSAL':
      return { ...state, manualRefusalMessage: '', lastEffects: [] };

    case 'DISMISS_LOCK_LOSER': {
      const vp = state.players[state.viewingPlayerIdx];
      if (vp && state.lockArbitrationNotices[vp.id]) {
        const nextNotices = { ...state.lockArbitrationNotices };
        delete nextNotices[vp.id];
        return { ...state, lockArbitrationNotices: nextNotices, lastEffects: [] };
      }
      return { ...state, lockArbitrationNotices: {}, lastEffects: [] };
    }

    case 'TOGGLE_JOURNAL':
      return { ...state, journalExpanded: !state.journalExpanded, lastEffects: [] };

    case 'UPDATE_PROFILE':
      return applyProfileUpdateToState(state, action.msg, {
        showToastOnChange: action.showToastOnChange,
      });

    case 'SET_VICTORY_MODAL_OPEN':
      return { ...state, victoryModalOpen: action.open, lastEffects: [] };

    case 'RETURN_TO_SETUP':
      return {
        ...createInitialGameState(),
        screen: 'SETUP',
      };

    default:
      return state;
  }
}
