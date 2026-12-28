import { AI_BOT_NAMES, AVATAR_PRESETS, DEFAULT_NAMES, ROW_DEFS } from './constants';
import { generateGameRecordId } from './history';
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
  GameStateEvent,
  JournalEntry,
  JournalEntryKind,
  LobbyPlayerSpec,
  LockCelebrationItem,
  LockedBy,
  LockedRows,
  LockLoserFeedback,
  ManualTurnSnapshot,
  Phase1Record,
  PlayerData,
  ProfileUpdateMessage,
  RowKey,
  SerializedGameStatePayload,
  SetupPlayerConfig,
  SetupState,
  WhiteDieKey,
} from './types';

export function createInitialSetupState(): SetupState {
  return {
    tab: 'WIFI',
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
    gameId: '',
    rounds: 0,
    screen: 'SETUP',
    mode: 'LOCAL',
    myPlayerId: 0,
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
    lastNetEvents: [],
    netSeq: 0,
    netOutbox: [],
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
    message:
      state.mode === 'MULTI_HOST'
        ? `⚪ Action 1 : Dés blancs = ${whiteSum} (Tous ensemble !)`
        : `⚪ Action 1 : Dés blancs = ${whiteSum} (Pour tous)`,
    duration: 2200,
  });

  const myIdx = Math.max(0, state.players.findIndex((p) => p.id === state.myPlayerId));
  return {
    ...state,
    rounds: state.rounds + 1,
    dice: { ...dice },
    phase: 'PHASE_1',
    phase1Order: order,
    phase1Done,
    phase1PendingLocks: [],
    phase1ClaimSeq: 0,
    lockArbitrationNotices: {},
    localTempPick: null,
    selectedWhiteDieForP2: null,
    viewingPlayerIdx: state.mode === 'MULTI_HOST' ? myIdx : (order[0] ?? state.activePlayerIdx),
    journal: j.journal,
    journalSeq: j.journalSeq,
    lastAnimatedKey: null,
    lastEffects: effects,
    lastNetEvents: state.mode === 'MULTI_HOST' ? [{ kind: 'PHASE_1_START' }] : [],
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
  const lockedNames: string[] = [];
  const netEvents: Array<GameStateEvent | null> = [];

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
      lockedNames.push(label);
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
    if (state.mode === 'MULTI_HOST') {
      netEvents.push({ kind: 'LOCK', lockedNames, lockInfos });
    }
  }

  if (getLockedCount(lockedRows) >= 2) {
    const reason = '2 rangées clôturées !';
    const j = appendJournal(journal, journalSeq, {
      kind: 'VICTORY',
      playerId: null,
      text: `Fin de la partie : ${reason}`,
    });
    effects.push({ type: 'VICTORY_FX' });
    if (state.mode === 'MULTI_HOST') {
      netEvents.push({ kind: 'VICTORY' });
    }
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
      lastNetEvents: netEvents,
    };
  }

  const activeP = players[state.activePlayerIdx];
  const av = getPlayerAvatar(activeP);
  effects.push({
    type: 'TOAST',
    message: `🎨 Action 2 : ${av.emoji} ${formatPlayerDisplayName(activeP, players)} (Blanc + Couleur)`,
    duration: 2000,
  });
  if (state.mode === 'MULTI_HOST') {
    netEvents.push({ kind: 'PHASE_2_START' });
  }

  const myIdx = Math.max(0, players.findIndex((p) => p.id === state.myPlayerId));
  return {
    ...state,
    players,
    lockedRows,
    lockedBy,
    phase1PendingLocks: [],
    lockArbitrationNotices,
    phase: 'PHASE_2',
    viewingPlayerIdx: state.mode === 'MULTI_HOST' ? myIdx : state.activePlayerIdx,
    phase2Pick: null,
    localTempPick: null,
    selectedWhiteDieForP2: null,
    manualRefusalMessage: '',
    lastAnimatedKey: null,
    journal,
    journalSeq,
    lastEffects: effects,
    lastNetEvents: netEvents,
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
      gameId?: string;
    }
    | {
      type: 'START_MULTI_HOST_GAME';
      lobbyPeers: ReadonlyArray<LobbyPlayerSpec>;
      firstPlayerIdx: number;
      aiSeed: number;
      gameId?: string;
      myPlayerId?: number;
    }
  | {
      type: 'PROMOTE_TO_HOST';
      myPlayerId: number;
      myToken: string;
      connectedByPlayerId: Record<number, boolean>;
      hostName?: string;
    }
  | {
      type: 'STEP_DOWN_TO_GUEST';
    }
  | {
      type: 'APPLY_REMOTE_GAME_STATE';
      payload: SerializedGameStatePayload;
    }
  | { type: 'START_ROLL'; fromBot?: boolean; fromRemote?: boolean }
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
  | { type: 'HOST_SET_P1_PICK'; playerId: number; pick: CellPick | null }
  | { type: 'HOST_PROCESS_P1_CONFIRM'; playerId: number; pick: CellPick | null }
  | { type: 'HOST_SKIP_OFFLINE_P1' }
  | { type: 'HOST_SKIP_OFFLINE_TURN' }
  | { type: 'HOST_SET_P2_PICK'; playerId: number; pick: CellPick | null }
  | { type: 'HOST_PROCESS_P2_CONFIRM'; playerId: number; pick: CellPick | null }
  | { type: 'HOST_SET_PLAYER_CONNECTED'; token: string; connected: boolean; playerId?: number }
  | { type: 'MULTI_MARK_LOCAL_P1_ACTED' }
  | { type: 'MULTI_CLEAR_LOCAL_TEMP_PICK' }
  | { type: 'APPLY_LOCK_LOSER_ALT'; loserId: number; row: RowKey; idx: number }
  | { type: 'SELECT_WHITE_DIE_P2'; dieKey: WhiteDieKey }
  | { type: 'SELECT_VIEWING_PLAYER'; playerIdx: number }
  | { type: 'DISMISS_MANUAL_REFUSAL' }
  | { type: 'DISMISS_LOCK_LOSER' }
  | { type: 'TOGGLE_JOURNAL' }
  | { type: 'UPDATE_PROFILE'; msg: ProfileUpdateMessage; showToastOnChange?: boolean }
  | { type: 'SET_VICTORY_MODAL_OPEN'; open: boolean }
  | { type: 'RETURN_TO_SETUP' };

function isMultiMode(mode: GameMode): boolean {
  return mode === 'MULTI_HOST' || mode === 'MULTI_GUEST';
}

function validateHostP1Pick(state: GameState, player: PlayerData, pick: CellPick): boolean {
  const rowDef = ROW_DEFS.find((r) => r.key === pick.row);
  if (!rowDef) return false;
  if (pick.idx < 0 || pick.idx >= rowDef.numbers.length) return false;
  const whiteSum = state.dice.white1 + state.dice.white2;
  return (
    rowDef.numbers[pick.idx] === whiteSum &&
    canCrossCell(player, pick.row, pick.idx, state.lockedRows)
  );
}

function validateHostP2Pick(state: GameState, player: PlayerData, pick: CellPick): boolean {
  const rowDef = ROW_DEFS.find((r) => r.key === pick.row);
  if (!rowDef) return false;
  if (pick.idx < 0 || pick.idx >= rowDef.numbers.length) return false;
  const cVal = state.dice[pick.row];
  const sum1 = state.dice.white1 + cVal;
  const sum2 = state.dice.white2 + cVal;
  const targetNum = rowDef.numbers[pick.idx];
  return (
    (targetNum === sum1 || targetNum === sum2) &&
    canCrossCell(player, pick.row, pick.idx, state.lockedRows)
  );
}

function resolvePhase2Turn(
  state: GameState,
  pick: CellPick | null,
  rejectIllegalNonNullPick: boolean,
): GameState {
  if (state.phase !== 'PHASE_2') return state;
  const players = state.players.map(clonePlayerData);
  const activePlayer = players[state.activePlayerIdx];
  if (!activePlayer) return state;
  const lockedRows: LockedRows = { ...state.lockedRows };
  const lockedBy: LockedBy = normalizeLockedBy(state.lockedBy);
  let journal = state.journal;
  let journalSeq = state.journalSeq;
  const effects: GameEffect[] = [];
  const netEvents: Array<GameStateEvent | null> = [];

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
    } else if (rejectIllegalNonNullPick) {
      return {
        ...state,
        lastEffects: [],
        lastNetEvents: state.mode === 'MULTI_HOST' ? [null] : [],
      };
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
          lastNetEvents: [],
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
      if (state.mode === 'MULTI_HOST') {
        netEvents.push({
          kind: 'LOCK',
          lockedNames: [lockInfo.label],
          lockInfos: [lockInfo],
        });
      }

      if (getLockedCount(lockedRows) >= 2) {
        const reason = '2 rangées clôturées !';
        const j3 = appendJournal(journal, journalSeq, {
          kind: 'VICTORY',
          playerId: null,
          text: `Fin de la partie : ${reason}`,
        });
        effects.push({ type: 'VICTORY_FX' });
        if (state.mode === 'MULTI_HOST') {
          netEvents.push({ kind: 'VICTORY' });
        }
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
          lastNetEvents: netEvents,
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

    if (state.mode === 'MULTI_HOST') {
      const av = getPlayerAvatar(activePlayer);
      netEvents.push({
        kind: 'PENALTY',
        actorName: `${av.emoji} ${formatPlayerDisplayName(activePlayer, players)}`,
      });
    }

    if (activePlayer.penalties >= 4) {
      const reason = `${formatPlayerDisplayName(activePlayer, players)} a atteint 4 coups manqués !`;
      const j2 = appendJournal(journal, journalSeq, {
        kind: 'VICTORY',
        playerId: null,
        text: `Fin de la partie : ${reason}`,
      });
      effects.push({ type: 'VICTORY_FX' });
      if (state.mode === 'MULTI_HOST') {
        netEvents.push({ kind: 'VICTORY' });
      }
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
        lastNetEvents: netEvents,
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
  if (state.mode === 'MULTI_HOST') {
    netEvents.push({ kind: 'NEXT_TURN' });
  }

  const myIdx = Math.max(0, players.findIndex((p) => p.id === state.myPlayerId));
  return {
    ...state,
    players,
    lockedRows,
    lockedBy,
    activePlayerIdx: nextActiveIdx,
    viewingPlayerIdx: state.mode === 'MULTI_HOST' ? myIdx : nextActiveIdx,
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
    lastNetEvents: netEvents,
  };
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  const cleanState = state.lastNetEvents.length > 0 ? { ...state, lastNetEvents: [] } : state;
  const next = reduceGameAction(cleanState, action);
  if (next.mode === 'MULTI_HOST' && next.lastNetEvents.length > 0) {
    let seq = Math.max(state.netSeq, next.netSeq);
    const appended = next.lastNetEvents.map((event) => ({ seq: ++seq, event }));
    const baseOutbox = next.netOutbox === state.netOutbox ? state.netOutbox : next.netOutbox;
    const netOutbox = [...baseOutbox, ...appended].slice(-32);
    return { ...next, netSeq: seq, netOutbox };
  }
  if (next.mode === 'MULTI_HOST' && next.netSeq < state.netSeq) {
    return { ...next, netSeq: state.netSeq, netOutbox: state.netOutbox };
  }
  return next;
}

function reduceGameAction(state: GameState, action: GameAction): GameState {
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
        gameId: action.gameId || generateGameRecordId(action.aiSeed || Date.now()),
        rounds: 0,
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

    case 'START_MULTI_HOST_GAME': {
      const players: PlayerData[] = action.lobbyPeers.map((lp, idx) =>
        createPlayerData(idx, lp.name, lp.avatarIdx, lp.token, {
          emoji: lp.emoji,
          isBot: Boolean(lp.isBot),
          botLevel: lp.botLevel || 'medium',
        }),
      );
      players.forEach((p, idx) => {
        p.connected = action.lobbyPeers[idx]?.connected !== false;
      });
      if (players.length < 2) return state;

      const safeFirst =
        ((action.firstPlayerIdx % players.length) + players.length) % players.length;
      const firstPlayer = players[safeFirst];
      const av = getPlayerAvatar(firstPlayer);
      const firstDisp = formatPlayerDisplayName(firstPlayer, players);

      const j = appendJournal([], 0, {
        kind: 'START',
        playerId: firstPlayer ? firstPlayer.id : null,
        text: 'commence la partie !',
      });

      const myId = typeof action.myPlayerId === 'number' ? action.myPlayerId : 0;
      const myIdx = Math.max(0, players.findIndex((p) => p.id === myId));

      return {
        ...createInitialGameState(),
        gameId: action.gameId || generateGameRecordId(action.aiSeed || Date.now()),
        rounds: 0,
        screen: 'GAME',
        mode: 'MULTI_HOST',
        myPlayerId: myId,
        players,
        activePlayerIdx: safeFirst,
        viewingPlayerIdx: myIdx,
        phase: 'ROLL',
        journal: j.journal,
        journalSeq: j.journalSeq,
        aiSeed: action.aiSeed || 1,
        lastEffects: [
          {
            type: 'TOAST',
            message: `🎲 Tirage au sort : ${av.emoji} ${firstDisp} commence !`,
            duration: 2600,
          },
        ],
        lastNetEvents: [{ kind: 'GAME_START', firstName: `${av.emoji} ${firstDisp}` }],
      };
    }

    case 'PROMOTE_TO_HOST': {
      if (state.screen !== 'GAME' || state.players.length < 2) return state;
      const myId = action.myPlayerId;
      const players = state.players.map((p) => ({
        ...clonePlayerData(p),
        token: p.id === myId ? action.myToken : p.token,
        connected: p.isBot
          ? true
          : typeof action.connectedByPlayerId[p.id] === 'boolean'
            ? action.connectedByPlayerId[p.id]
            : p.id === myId,
      }));
      const hostPlayer = players.find((p) => p.id === myId);
      const label =
        action.hostName ||
        (hostPlayer ? formatPlayerDisplayName(hostPlayer, players) : `Joueur ${myId + 1}`);
      const j = appendJournal(state.journal, state.journalSeq, {
        kind: 'INFO',
        playerId: myId,
        text: `👑 ${label} reprend l'hébergement`,
      });
      const safePhase = state.phase === 'ROLLING' ? 'ROLL' : state.phase;
      const myIdx = Math.max(0, players.findIndex((p) => p.id === myId));
      return {
        ...state,
        gameId: state.gameId || generateGameRecordId(),
        mode: 'MULTI_HOST',
        myPlayerId: myId,
        players,
        phase: safePhase,
        viewingPlayerIdx:
          state.viewingPlayerIdx >= 0 && state.viewingPlayerIdx < players.length
            ? state.viewingPlayerIdx
            : myIdx,
        journal: j.journal,
        journalSeq: j.journalSeq,
        lastEffects: [
          {
            type: 'TOAST',
            message: `👑 ${label} reprend l'hébergement`,
            duration: 2800,
          },
        ],
        lastNetEvents: [null],
      };
    }

    case 'STEP_DOWN_TO_GUEST': {
      if (state.screen !== 'GAME') return state;
      return {
        ...state,
        mode: 'MULTI_GUEST',
        lastEffects: [],
        lastNetEvents: [],
      };
    }

    case 'APPLY_REMOTE_GAME_STATE': {
      const msg = action.payload;
      const wasSetup = state.screen !== 'GAME';
      const prevPhase = state.phase;
      const phaseChanged = prevPhase !== msg.phase;
      const players: PlayerData[] = (msg.players || []).map((p) => ({
        id: p.id,
        name: p.name,
        emoji: p.emoji,
        avatarIdx: p.avatarIdx,
        isBot: Boolean(p.isBot),
        botLevel: p.botLevel || 'medium',
        token: null,
        connected: p.connected !== false,
        rows: {
          red: [...(p.rows?.red || [])],
          yellow: [...(p.rows?.yellow || [])],
          green: [...(p.rows?.green || [])],
          blue: [...(p.rows?.blue || [])],
        },
        locks: {
          red: Boolean(p.locks?.red),
          yellow: Boolean(p.locks?.yellow),
          green: Boolean(p.locks?.green),
          blue: Boolean(p.locks?.blue),
        },
        penalties: Number(p.penalties) || 0,
      }));

      const myId = typeof msg.myPlayerId === 'number' ? msg.myPlayerId : state.myPlayerId;
      const phase1Done = clonePhase1Done(msg.phase1Done || {});
      const lockArbitrationNotices: Record<number, LockLoserFeedback> = {};
      if (msg.lockArbitrationNotices && typeof msg.lockArbitrationNotices === 'object') {
        for (const [k, v] of Object.entries(msg.lockArbitrationNotices)) {
          if (v) {
            lockArbitrationNotices[Number(k)] = {
              ...v,
              remainingMoves: Array.isArray(v.remainingMoves)
                ? v.remainingMoves.map((m) => ({ ...m }))
                : [],
            };
          }
        }
      }

      const effects: GameEffect[] = [];
      let victoryModalOpen = state.victoryModalOpen;
      const ev = msg.event;
      if (ev && typeof ev === 'object' && 'kind' in ev) {
        if (ev.kind === 'GAME_START') {
          victoryModalOpen = false;
          effects.push({
            type: 'TOAST',
            message: `🎲 Tirage au sort : ${ev.firstName} commence !`,
            duration: 2600,
          });
        } else if (ev.kind === 'PHASE_1_START') {
          const whiteSum = msg.dice.white1 + msg.dice.white2;
          effects.push({
            type: 'TOAST',
            message: `⚪ Action 1 : Dés blancs = ${whiteSum} (Tous ensemble !)`,
            duration: 2200,
          });
        } else if (ev.kind === 'LOCK') {
          const items: LockCelebrationItem[] = Array.isArray(ev.lockInfos)
            ? ev.lockInfos
            : (ev.lockedNames || []).map((label) => ({
                row: 'red',
                label,
                winnerId: -1,
                winnerName: '',
              }));
          effects.push({ type: 'LOCK_CELEBRATION', items });
        } else if (ev.kind === 'PHASE_2_START') {
          const ap = players[msg.activePlayerIdx];
          if (ap) {
            const av = getPlayerAvatar(ap);
            effects.push({
              type: 'TOAST',
              message: `🎨 Action 2 : ${av.emoji} ${formatPlayerDisplayName(ap, players)} (Blanc + Couleur)`,
              duration: 2000,
            });
          }
        } else if (ev.kind === 'PENALTY') {
          effects.push({ type: 'SOUND', name: 'penalty' });
          effects.push({ type: 'VIBRATE', pattern: [50, 35, 70] });
          effects.push({
            type: 'TOAST',
            message: `😬 ${ev.actorName} prend un coup manqué (-5 pts) !`,
            duration: 2000,
          });
        } else if (ev.kind === 'NEXT_TURN') {
          effects.push({ type: 'SOUND', name: 'next' });
          const np = players[msg.activePlayerIdx];
          if (np) {
            const av = getPlayerAvatar(np);
            effects.push({
              type: 'TOAST',
              message: `🎲 Au tour de ${av.emoji} ${formatPlayerDisplayName(np, players)} !`,
              duration: 1800,
            });
          }
        } else if (ev.kind === 'VICTORY') {
          victoryModalOpen = true;
          effects.push({ type: 'VICTORY_FX' });
        }
      } else if (msg.phase === 'GAME_OVER' && prevPhase !== 'GAME_OVER') {
        victoryModalOpen = true;
      }

      let nextViewingIdx = state.viewingPlayerIdx;
      if (wasSetup) {
        nextViewingIdx = myId;
      } else if (
        phaseChanged &&
        (msg.phase === 'PHASE_1' || msg.phase === 'PHASE_2' || msg.phase === 'ROLL')
      ) {
        nextViewingIdx = myId;
      }
      if (nextViewingIdx < 0 || nextViewingIdx >= players.length) {
        nextViewingIdx = Math.max(0, Math.min(myId, players.length - 1));
      }

      const journal = Array.isArray(msg.journal)
        ? msg.journal.map((entry) => ({ ...entry }))
        : state.journal;

      // Reconcile optimistic local preview with the host's authoritative state
      let nextLocalTempPick: CellPick | null = null;
      if (!phaseChanged && !wasSetup) {
        if (msg.phase === 'PHASE_1') {
          const myRec = phase1Done[myId];
          nextLocalTempPick = myRec && !myRec.acted && myRec.pick ? { ...myRec.pick } : null;
        } else if (msg.phase === 'PHASE_2') {
          const activeP = players[msg.activePlayerIdx];
          nextLocalTempPick =
            activeP && activeP.id === myId && msg.phase2Pick ? { ...msg.phase2Pick } : null;
        }
      }

      const isNewRemoteGame =
        wasSetup ||
        ev?.kind === 'GAME_START' ||
        (prevPhase === 'GAME_OVER' && msg.phase !== 'GAME_OVER') ||
        !state.gameId;
      const nextGameId = isNewRemoteGame ? generateGameRecordId() : state.gameId;
      const baseRounds = isNewRemoteGame ? 0 : state.rounds;
      const nextRounds =
        ev?.kind === 'PHASE_1_START' || (phaseChanged && msg.phase === 'PHASE_1')
          ? baseRounds + 1
          : baseRounds;

      return {
        ...state,
        gameId: nextGameId,
        rounds: nextRounds,
        screen: 'GAME',
        mode: 'MULTI_GUEST',
        myPlayerId: myId,
        players,
        activePlayerIdx: msg.activePlayerIdx,
        viewingPlayerIdx: nextViewingIdx,
        phase: msg.phase,
        dice: { ...msg.dice },
        lockedRows: msg.lockedRows
          ? { ...msg.lockedRows }
          : { red: false, yellow: false, green: false, blue: false },
        lockedBy: normalizeLockedBy(msg.lockedBy),
        lockArbitrationNotices,
        phase1Done,
        activeCrossedInPhase1: Boolean(msg.activeCrossedInPhase1),
        phase2Pick: msg.phase2Pick ? { ...msg.phase2Pick } : null,
        localTempPick: nextLocalTempPick,
        selectedWhiteDieForP2: phaseChanged || wasSetup ? null : state.selectedWhiteDieForP2,
        lastAnimatedKey: phaseChanged || wasSetup ? null : state.lastAnimatedKey,
        victoryReason: msg.victoryReason || '',
        victoryModalOpen,
        journal,
        journalSeq: Math.max(state.journalSeq, journal.length),
        lastEffects: effects,
        lastNetEvents: [],
      };
    }

    case 'START_ROLL': {
      if (state.phase !== 'ROLL') return state;
      const activeP = state.players[state.activePlayerIdx];
      if (!activeP) return state;
      if (state.mode === 'MULTI_GUEST') return state;
      if (state.mode === 'MULTI_HOST' && !action.fromRemote && !action.fromBot) {
        if (activeP.id !== state.myPlayerId) return state;
      }
      if (!action.fromBot && !action.fromRemote && activeP.isBot) return state;
      return {
        ...state,
        phase: 'ROLLING',
        lastEffects: [],
        lastNetEvents: state.mode === 'MULTI_HOST' ? [{ kind: 'ROLL_START' }] : [],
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

      if (isMultiMode(state.mode)) {
        const isHostP1 = state.mode === 'MULTI_HOST' && state.phase === 'PHASE_1';
        const isHostP2 = state.mode === 'MULTI_HOST' && state.phase === 'PHASE_2';
        if (
          state.localTempPick &&
          state.localTempPick.row === action.row &&
          state.localTempPick.idx === action.idx
        ) {
          let nextPhase1Done = state.phase1Done;
          if (isHostP1 && state.phase1Done[player.id]) {
            nextPhase1Done = clonePhase1Done(state.phase1Done);
            nextPhase1Done[player.id].pick = null;
          }
          return {
            ...state,
            phase1Done: nextPhase1Done,
            localTempPick: null,
            phase2Pick: isHostP2 ? null : state.phase2Pick,
            lastAnimatedKey: null,
            lastEffects: [{ type: 'SOUND', name: 'undo' }],
            lastNetEvents: isHostP1 || isHostP2 ? [null] : [],
          };
        }
        const pick: CellPick = { row: action.row, idx: action.idx };
        const combo = getRowCrossCount(player, action.row, pick);
        let nextPhase1Done = state.phase1Done;
        if (isHostP1 && state.phase1Done[player.id]) {
          nextPhase1Done = clonePhase1Done(state.phase1Done);
          nextPhase1Done[player.id].pick = pick;
        }
        return {
          ...state,
          phase1Done: nextPhase1Done,
          localTempPick: pick,
          phase2Pick: isHostP2 ? pick : state.phase2Pick,
          lastAnimatedKey: `${player.id}:${action.row}:${action.idx}`,
          lastEffects: [
            { type: 'SOUND', name: 'cross', combo },
            { type: 'VIBRATE', pattern: action.idx === 10 ? [25, 30, 45] : 22 },
          ],
          lastNetEvents: isHostP1 || isHostP2 ? [null] : [],
        };
      }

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
      if (isMultiMode(state.mode)) {
        const isHostP1 = state.mode === 'MULTI_HOST' && state.phase === 'PHASE_1';
        const isHostP2 = state.mode === 'MULTI_HOST' && state.phase === 'PHASE_2';
        let nextPhase1Done = state.phase1Done;
        if (isHostP1 && state.phase1Done[state.myPlayerId]) {
          nextPhase1Done = clonePhase1Done(state.phase1Done);
          nextPhase1Done[state.myPlayerId].pick = null;
        }
        return {
          ...state,
          phase1Done: nextPhase1Done,
          localTempPick: null,
          phase2Pick: isHostP2 ? null : state.phase2Pick,
          lastAnimatedKey: null,
          lastEffects: [{ type: 'SOUND', name: 'undo' }],
          lastNetEvents: isHostP1 || isHostP2 ? [null] : [],
        };
      }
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
      const pick = action.useOverride ? (action.pickOverride ?? null) : state.phase2Pick;
      return resolvePhase2Turn(state, pick, false);
    }

    case 'HOST_SET_P1_PICK': {
      if (state.mode !== 'MULTI_HOST' || state.phase !== 'PHASE_1') return state;
      const player = state.players.find((p) => p.id === action.playerId);
      if (!player) return state;
      const rec = state.phase1Done[action.playerId];
      if (!rec || rec.acted) {
        return { ...state, lastEffects: [], lastNetEvents: [null] };
      }
      if (action.pick !== null && !validateHostP1Pick(state, player, action.pick)) {
        // Coup illégal proposé : refus autoritaire sans mutation, mais rediffusion pour réconcilier l'invité
        return { ...state, lastEffects: [], lastNetEvents: [null] };
      }
      const phase1Done = clonePhase1Done(state.phase1Done);
      const nextPick = action.pick ? { row: action.pick.row, idx: action.pick.idx } : null;
      phase1Done[action.playerId].pick = nextPick;
      return {
        ...state,
        phase1Done,
        localTempPick: action.playerId === state.myPlayerId ? nextPick : state.localTempPick,
        lastEffects: [],
        lastNetEvents: [null],
      };
    }

    case 'HOST_PROCESS_P1_CONFIRM': {
      if (state.mode !== 'MULTI_HOST' || state.phase !== 'PHASE_1') return state;
      const players = state.players.map(clonePlayerData);
      const player = players.find((p) => p.id === action.playerId);
      if (!player) return state;
      const phase1Done = clonePhase1Done(state.phase1Done);
      const rec = phase1Done[action.playerId];
      if (!rec || rec.acted) return state;

      const phase1PendingLocks = [...state.phase1PendingLocks];
      let phase1ClaimSeq = state.phase1ClaimSeq;
      let activeCrossedInPhase1 = state.activeCrossedInPhase1;
      let journal = state.journal;
      let journalSeq = state.journalSeq;

      if (action.pick !== null) {
        const { row, idx } = action.pick;
        const whiteSum = state.dice.white1 + state.dice.white2;
        const rowDef = ROW_DEFS.find((r) => r.key === row);
        const isLegal = Boolean(
          rowDef &&
            idx >= 0 &&
            idx < rowDef.numbers.length &&
            rowDef.numbers[idx] === whiteSum &&
            canCrossCell(player, row, idx, state.lockedRows),
        );
        if (!isLegal) {
          // Coup illégal proposé : refus autoritaire sans rien modifier, rediffusion pour réconcilier l'invité
          return { ...state, lastEffects: [], lastNetEvents: [null] };
        }
        player.rows[row].push(idx);
        player.rows[row].sort((a, b) => a - b);
        if (idx === 10) {
          phase1PendingLocks.push({
            row,
            playerId: player.id,
            seq: ++phase1ClaimSeq,
          });
        }
        const j = appendJournal(journal, journalSeq, {
          kind: 'CROSS',
          playerId: player.id,
          text: `coche ${rowDef!.numbers[idx]} (${rowDef!.label})`,
        });
        journal = j.journal;
        journalSeq = j.journalSeq;
        if (player.id === players[state.activePlayerIdx].id) {
          activeCrossedInPhase1 = true;
        }
      }

      rec.acted = true;
      rec.pick = null;

      const clearHostTemp = action.playerId === state.myPlayerId;
      const intermediate: GameState = {
        ...state,
        players,
        phase1Done,
        phase1PendingLocks,
        phase1ClaimSeq,
        activeCrossedInPhase1,
        localTempPick: clearHostTemp ? null : state.localTempPick,
        journal,
        journalSeq,
        lastEffects: clearHostTemp ? [{ type: 'SOUND', name: 'next' }] : [],
        lastNetEvents: [null],
      };

      const allActed = players.every((p) => phase1Done[p.id] && phase1Done[p.id].acted);
      if (allActed) {
        return finalizePhase1State(intermediate, [...intermediate.lastEffects]);
      }
      return intermediate;
    }

    case 'HOST_SKIP_OFFLINE_P1': {
      if (state.mode !== 'MULTI_HOST' || state.phase !== 'PHASE_1') return state;
      const phase1Done = clonePhase1Done(state.phase1Done);
      let changed = false;
      state.players.forEach((p) => {
        if (p.connected === false && phase1Done[p.id] && !phase1Done[p.id].acted) {
          phase1Done[p.id].acted = true;
          changed = true;
        }
      });
      if (!changed) return state;
      const intermediate: GameState = {
        ...state,
        phase1Done,
        lastEffects: [],
        lastNetEvents: [null],
      };
      const allActed = state.players.every((p) => phase1Done[p.id] && phase1Done[p.id].acted);
      if (allActed) {
        return finalizePhase1State(intermediate, []);
      }
      return intermediate;
    }

    case 'HOST_SKIP_OFFLINE_TURN': {
      if (state.mode !== 'MULTI_HOST') return state;
      if (state.phase !== 'ROLL' && state.phase !== 'PHASE_2') return state;
      const activeP = state.players[state.activePlayerIdx];
      if (!activeP || activeP.connected !== false || activeP.id === state.myPlayerId) return state;
      const nextActiveIdx = (state.activePlayerIdx + 1) % state.players.length;
      const nextP = state.players[nextActiveIdx];
      const nextAv = getPlayerAvatar(nextP);
      const skippedDisp = formatPlayerDisplayName(activeP, state.players);
      const j = appendJournal(state.journal, state.journalSeq, {
        kind: 'INFO',
        playerId: activeP.id,
        text: `⏭️ Tour de ${skippedDisp} passé (déconnecté)`,
      });
      const myIdx = Math.max(0, state.players.findIndex((p) => p.id === state.myPlayerId));
      return {
        ...state,
        activePlayerIdx: nextActiveIdx,
        viewingPlayerIdx: myIdx,
        phase: 'ROLL',
        activeCrossedInPhase1: false,
        phase2Pick: null,
        localTempPick: null,
        selectedWhiteDieForP2: null,
        lockArbitrationNotices: {},
        lastAnimatedKey: null,
        journal: j.journal,
        journalSeq: j.journalSeq,
        lastEffects: [
          { type: 'SOUND', name: 'next' },
          {
            type: 'TOAST',
            message: `🎲 Au tour de ${nextAv.emoji} ${formatPlayerDisplayName(nextP, state.players)} !`,
            duration: 1800,
          },
        ],
        lastNetEvents: [{ kind: 'NEXT_TURN' }],
      };
    }

    case 'HOST_SET_P2_PICK': {
      if (state.mode !== 'MULTI_HOST' || state.phase !== 'PHASE_2') return state;
      const activeP = state.players[state.activePlayerIdx];
      if (!activeP || activeP.id !== action.playerId) return state;
      if (action.pick !== null && !validateHostP2Pick(state, activeP, action.pick)) {
        return { ...state, lastEffects: [], lastNetEvents: [null] };
      }
      return {
        ...state,
        phase2Pick: action.pick ? { ...action.pick } : null,
        lastEffects: [],
        lastNetEvents: [null],
      };
    }

    case 'HOST_PROCESS_P2_CONFIRM': {
      if (state.mode !== 'MULTI_HOST' || state.phase !== 'PHASE_2') return state;
      const activeP = state.players[state.activePlayerIdx];
      if (!activeP || activeP.id !== action.playerId) return state;
      return resolvePhase2Turn(state, action.pick, true);
    }

    case 'HOST_SET_PLAYER_CONNECTED': {
      if (state.mode !== 'MULTI_HOST') return state;
      const idx =
        typeof action.playerId === 'number'
          ? state.players.findIndex((p) => p.id === action.playerId)
          : state.players.findIndex((p) => p.token === action.token);
      if (idx === -1) return state;
      const players = state.players.map((p, i) =>
        i === idx
          ? {
              ...p,
              connected: action.connected,
              token: action.connected && action.token ? action.token : p.token,
            }
          : p,
      );
      return {
        ...state,
        players,
        lastEffects: [],
        lastNetEvents: [null],
      };
    }

    case 'MULTI_MARK_LOCAL_P1_ACTED': {
      if (state.mode !== 'MULTI_GUEST' || state.phase !== 'PHASE_1') return state;
      const phase1Done = clonePhase1Done(state.phase1Done);
      if (phase1Done[state.myPlayerId]) {
        phase1Done[state.myPlayerId].acted = true;
      }
      return {
        ...state,
        phase1Done,
        localTempPick: null,
        lastEffects: [{ type: 'SOUND', name: 'next' }],
      };
    }

    case 'MULTI_CLEAR_LOCAL_TEMP_PICK': {
      return {
        ...state,
        localTempPick: null,
        lastEffects: [],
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

        const netEvents: Array<GameStateEvent | null> =
          state.mode === 'MULTI_HOST'
            ? [{ kind: 'LOCK', lockedNames: [lockInfo.label], lockInfos: [lockInfo] }]
            : [];

        if (getLockedCount(lockedRows) >= 2) {
          const reason = '2 rangées clôturées !';
          const j3 = appendJournal(journal, journalSeq, {
            kind: 'VICTORY',
            playerId: null,
            text: `Fin de la partie : ${reason}`,
          });
          effects.push({ type: 'VICTORY_FX' });
          if (state.mode === 'MULTI_HOST') netEvents.push({ kind: 'VICTORY' });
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
            lastNetEvents: netEvents,
          };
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
          lastNetEvents: netEvents,
        };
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
        lastNetEvents: state.mode === 'MULTI_HOST' ? [null] : [],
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
      if (isMultiMode(state.mode)) {
        return { ...state, viewingPlayerIdx: idx, lastEffects: [] };
      }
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
