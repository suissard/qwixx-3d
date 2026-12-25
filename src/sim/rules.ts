import { AVATAR_PRESETS, ROW_DEFS, ROW_KEYS, SCORE_TABLE } from './constants';
import {
  formatPlayerDisplayName,
  getAvatarPreset,
  validateEmojiInput,
  validatePlayerName,
} from './profile';
import { normalizeDifficulty } from './rng';
import type {
  AiLevel,
  CellPick,
  GamePhase,
  GameState,
  GameStateEvent,
  LockCelebrationItem,
  LockClaim,
  LockedBy,
  LockedRows,
  LockLoserFeedback,
  LockResolution,
  ManualRulesStateView,
  PenaltyStatus,
  Phase1Record,
  PlayerData,
  RowKey,
  SerializedGameStatePayload,
} from './types';

export interface CreatePlayerOptions {
  emoji?: string;
  isBot?: boolean;
  botLevel?: AiLevel | string;
}

export function createPlayerData(
  id: number,
  name: string,
  avatarIdx: number,
  token: string | null = null,
  opts: CreatePlayerOptions = {},
): PlayerData {
  const safeIdx = Math.abs(Number(avatarIdx) || 0) % AVATAR_PRESETS.length;
  const emRes = validateEmojiInput(opts.emoji, getAvatarPreset(safeIdx).emoji);
  return {
    id,
    name: validatePlayerName(name, `Joueur ${id + 1}`).value,
    emoji: emRes.value,
    avatarIdx: safeIdx,
    isBot: Boolean(opts.isBot),
    botLevel: normalizeDifficulty(opts.botLevel || 'medium'),
    token,
    connected: true,
    rows: { red: [], yellow: [], green: [], blue: [] },
    locks: { red: false, yellow: false, green: false, blue: false },
    penalties: 0,
  };
}

export function clonePlayerData(p: PlayerData): PlayerData {
  return {
    ...p,
    rows: {
      red: [...p.rows.red],
      yellow: [...p.rows.yellow],
      green: [...p.rows.green],
      blue: [...p.rows.blue],
    },
    locks: { ...p.locks },
  };
}

export function getRowCrossCount(
  player: Pick<PlayerData, 'rows' | 'locks'>,
  rowKey: RowKey,
  tempPick: CellPick | null = null,
): number {
  let count = player.rows[rowKey].length + (player.locks[rowKey] ? 1 : 0);
  if (tempPick && tempPick.row === rowKey) {
    count += 1;
    if (tempPick.idx === 10) count += 1;
  }
  return count;
}

export function getRowScore(
  player: Pick<PlayerData, 'rows' | 'locks'>,
  rowKey: RowKey,
  tempPick: CellPick | null = null,
): number {
  return SCORE_TABLE[Math.min(12, getRowCrossCount(player, rowKey, tempPick))];
}

export function getTotalScore(
  player: Pick<PlayerData, 'rows' | 'locks' | 'penalties'>,
  tempPick: CellPick | null = null,
): number {
  let sum = 0;
  ROW_DEFS.forEach((r) => {
    sum += getRowScore(player, r.key, tempPick);
  });
  return sum - player.penalties * 5;
}

export function getRightmostCrossIdx(player: Pick<PlayerData, 'rows'>, rowKey: RowKey): number {
  const arr = player.rows[rowKey];
  return arr.length === 0 ? -1 : arr[arr.length - 1];
}

export function canCrossCell(
  player: Pick<PlayerData, 'rows'>,
  rowKey: RowKey,
  idx: number,
  lockedRows: LockedRows,
): boolean {
  if (lockedRows[rowKey]) return false;
  if (idx <= getRightmostCrossIdx(player, rowKey)) return false;
  if (idx === 10 && player.rows[rowKey].length < 5) return false;
  return true;
}

export function getLockedCount(lockedRows: LockedRows): number {
  return Object.values(lockedRows).filter(Boolean).length;
}

export function normalizeLockedBy(raw: unknown): LockedBy {
  const base: LockedBy = { red: null, yellow: null, green: null, blue: null };
  if (!raw || typeof raw !== 'object') return base;
  const rec = raw as Record<string, unknown>;
  for (const key of ROW_KEYS) {
    const v = rec[key];
    base[key] = typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  return base;
}

export function getRowLockerName(
  state: { players?: ReadonlyArray<PlayerData>; lockedBy?: Partial<LockedBy> | null } | null | undefined,
  rowKey: RowKey,
): string {
  const ownerId = state && state.lockedBy ? state.lockedBy[rowKey] : null;
  if (ownerId === null || ownerId === undefined) return 'un autre joueur';
  const owner = (state?.players || []).find((p) => p.id === ownerId);
  return owner ? formatPlayerDisplayName(owner, state?.players || []) : 'un autre joueur';
}

export function applyRowLockInPlace(
  state: { players: PlayerData[]; lockedRows: LockedRows; lockedBy: LockedBy },
  rowKey: RowKey,
  winnerId: number | null,
): void {
  if (!state || !rowKey) return;
  if (!state.lockedRows) {
    state.lockedRows = { red: false, yellow: false, green: false, blue: false };
  }
  const normalized = normalizeLockedBy(state.lockedBy);
  if (state.lockedBy && typeof state.lockedBy === 'object') {
    for (const k of ROW_KEYS) {
      state.lockedBy[k] = normalized[k];
    }
  } else {
    state.lockedBy = normalized;
  }
  state.lockedRows[rowKey] = true;
  state.lockedBy[rowKey] =
    typeof winnerId === 'number' && Number.isFinite(winnerId) ? winnerId : null;
  const winner = (state.players || []).find((p) => p.id === winnerId);
  if (winner && winner.locks) {
    winner.locks[rowKey] = true;
  }
}

export function getManualPhase1Order(
  players: ReadonlyArray<unknown>,
  activePlayerIdx: number,
): number[] {
  const total = Array.isArray(players) ? players.length : 0;
  const order: number[] = [];
  if (total <= 0) return order;
  const safeStart = (((Number(activePlayerIdx) || 0) % total) + total) % total;
  for (let offset = 0; offset < total; offset++) {
    order.push((safeStart + offset) % total);
  }
  return order;
}

export interface LockPriorityContender {
  playerIdx: number;
  playerId: number;
  name: string;
}

export function getManualLockPriorityList(
  players: ReadonlyArray<PlayerData>,
  activePlayerIdx: number,
  rowKey: RowKey,
  whiteSum: number,
  lockedRows: Partial<LockedRows> = {},
): LockPriorityContender[] {
  if (lockedRows && lockedRows[rowKey]) return [];
  const rowDef = ROW_DEFS.find((r) => r.key === rowKey);
  if (!rowDef || rowDef.numbers[10] !== whiteSum) return [];

  const order = getManualPhase1Order(players, activePlayerIdx);
  const contenders: LockPriorityContender[] = [];
  for (const pIdx of order) {
    const p = players[pIdx];
    if (!p || !p.rows) continue;
    const arr = p.rows[rowKey] || [];
    if (arr.length >= 5 && !arr.includes(10)) {
      contenders.push({
        playerIdx: pIdx,
        playerId: p.id,
        name: formatPlayerDisplayName(p, players),
      });
    }
  }
  return contenders;
}

export function canManualCrossCell(
  state: Pick<ManualRulesStateView, 'lockedRows' | 'lockedBy'> | null | undefined,
  player: Pick<PlayerData, 'id' | 'rows'> | null | undefined,
  rowKey: RowKey,
  idx: number,
): boolean {
  if (!state || !player || !player.rows) return false;
  const arr = player.rows[rowKey] || [];
  const rightmost = arr.length === 0 ? -1 : arr[arr.length - 1];
  if (idx <= rightmost) return false;
  if (idx === 10 && arr.length < 5) return false;

  if (state.lockedRows && state.lockedRows[rowKey]) {
    const ownerId = state.lockedBy ? state.lockedBy[rowKey] : null;
    return idx === 10 && ownerId === player.id && !arr.includes(10);
  }
  return true;
}

export function getManualLegalMoves(
  state: ManualRulesStateView | null | undefined,
  player: PlayerData | null | undefined,
  phaseOverride: GamePhase | null = null,
): CellPick[] {
  const moves: CellPick[] = [];
  if (!state || !player || !state.dice) return moves;
  const phase = phaseOverride || state.phase;
  if (phase !== 'PHASE_1' && phase !== 'PHASE_2') return moves;
  const activeP = (state.players || [])[state.activePlayerIdx];
  const isActive = Boolean(activeP && activeP.id === player.id);
  if (phase === 'PHASE_2' && !isActive) return moves;

  for (const rowDef of ROW_DEFS) {
    const sums =
      phase === 'PHASE_1'
        ? [state.dice.white1 + state.dice.white2]
        : state.dice.white1 === state.dice.white2
          ? [state.dice.white1 + state.dice[rowDef.key]]
          : [state.dice.white1 + state.dice[rowDef.key], state.dice.white2 + state.dice[rowDef.key]];

    for (const sum of sums) {
      const idx = rowDef.numbers.indexOf(sum);
      if (idx !== -1 && canManualCrossCell(state, player, rowDef.key, idx)) {
        moves.push({ row: rowDef.key, idx });
      }
    }
  }
  return moves;
}

export function resolveLockClaims(
  claims: ReadonlyArray<LockClaim>,
  players: ReadonlyArray<PlayerData>,
  activePlayerIdx: number,
): LockResolution[] {
  if (!Array.isArray(claims) || claims.length === 0) return [];
  const order = getManualPhase1Order(players, activePlayerIdx);
  const rankById = new Map<number, number>();
  order.forEach((pIdx, rank) => {
    const p = players[pIdx];
    if (p) rankById.set(p.id, rank);
  });

  const byRow = new Map<RowKey, Array<{ row: RowKey; playerId: number; seq: number }>>();
  claims.forEach((c, i) => {
    if (!c || !c.row || typeof c.playerId !== 'number') return;
    if (!byRow.has(c.row)) byRow.set(c.row, []);
    byRow.get(c.row)!.push({
      row: c.row,
      playerId: c.playerId,
      seq: typeof c.seq === 'number' ? c.seq : i,
    });
  });

  const orderedRows: RowKey[] = [
    ...ROW_DEFS.map((r) => r.key).filter((k) => byRow.has(k)),
    ...[...byRow.keys()].filter((k) => !ROW_DEFS.some((r) => r.key === k)),
  ];

  return orderedRows.map((rowKey) => {
    const list = byRow.get(rowKey)!;
    const dedup = new Map<number, { row: RowKey; playerId: number; seq: number }>();
    list.forEach((item) => {
      if (!dedup.has(item.playerId) || item.seq < dedup.get(item.playerId)!.seq) {
        dedup.set(item.playerId, item);
      }
    });
    const sorted = [...dedup.values()].sort((a, b) => {
      const ra = rankById.has(a.playerId) ? rankById.get(a.playerId)! : 999;
      const rb = rankById.has(b.playerId) ? rankById.get(b.playerId)! : 999;
      if (ra !== rb) return ra - rb;
      return a.seq - b.seq;
    });
    return {
      row: rowKey,
      winnerId: sorted[0].playerId,
      losers: sorted.slice(1).map((x) => x.playerId),
    };
  });
}

export function buildLockLoserFeedback(
  state: ManualRulesStateView,
  rowKey: RowKey,
  winnerId: number,
  loserId: number,
  phaseOverride: GamePhase = 'PHASE_1',
): LockLoserFeedback {
  const rowDef = ROW_DEFS.find((r) => r.key === rowKey);
  const rowLabel = rowDef ? rowDef.label.toLowerCase() : rowKey;
  const winnerObj =
    state && Array.isArray(state.players)
      ? state.players.find((p) => p.id === winnerId)
      : null;
  const winnerName = winnerObj
    ? formatPlayerDisplayName(winnerObj, state.players)
    : getRowLockerName(state, rowKey);
  const loserObj =
    state && Array.isArray(state.players)
      ? state.players.find((p) => p.id === loserId)
      : null;
  const rawMoves = loserObj ? getManualLegalMoves(state, loserObj, phaseOverride) : [];
  const remainingMoves = rawMoves.map((m) => {
    const def = ROW_DEFS.find((r) => r.key === m.row);
    return {
      row: m.row,
      idx: m.idx,
      number: def ? def.numbers[m.idx] : m.idx,
      rowLabel: def ? def.label : m.row,
    };
  });
  const hasAlternative = remainingMoves.length > 0;
  const movesSummary = remainingMoves.map((m) => `${m.rowLabel} ${m.number}`).join(', ');
  const message = hasAlternative
    ? `🔒 Ligne ${rowLabel} clôturée par ${winnerName} — ta croix reste valide. Autre coup jouable ce tour : ${movesSummary}.`
    : `🔒 Ligne ${rowLabel} clôturée par ${winnerName} — ta croix reste valide, aucune autre case jouable ce tour.`;
  return {
    row: rowKey,
    rowLabel,
    winnerId,
    winnerName,
    loserId,
    remainingMoves,
    hasAlternative,
    consumed: false,
    message,
  };
}

export interface AttemptManualCrossResult {
  ok: boolean;
  reason?: 'INVALID_STATE' | 'INVALID_TARGET' | 'ROW_ALREADY_LOCKED' | 'ILLEGAL_MOVE';
  lockedRow?: RowKey | null;
  lockedById?: number | null;
  lockedByName?: string;
  message: string;
  remainingMoves: CellPick[];
}

export function attemptManualCross(
  state: ManualRulesStateView & { lockedBy: LockedBy },
  playerId: number,
  rowKey: RowKey,
  idx: number,
): AttemptManualCrossResult {
  if (!state || !Array.isArray(state.players)) {
    return { ok: false, reason: 'INVALID_STATE', message: 'État invalide.', remainingMoves: [] };
  }
  const player = state.players.find((p) => p.id === playerId);
  const rowDef = ROW_DEFS.find((r) => r.key === rowKey);
  if (!player || !rowDef) {
    return {
      ok: false,
      reason: 'INVALID_TARGET',
      message: 'Joueur ou rangée introuvable.',
      remainingMoves: [],
    };
  }

  if (
    state.lockedRows &&
    state.lockedRows[rowKey] &&
    (!state.lockedBy || state.lockedBy[rowKey] !== playerId)
  ) {
    const lockerName = getRowLockerName(state, rowKey);
    return {
      ok: false,
      reason: 'ROW_ALREADY_LOCKED',
      lockedById: state.lockedBy ? state.lockedBy[rowKey] : null,
      lockedByName: lockerName,
      message: `Ligne ${rowDef.label} déjà verrouillée par ${lockerName} — choisis une autre case`,
      remainingMoves: getManualLegalMoves(state, player, state.phase),
    };
  }

  const legalMoves = getManualLegalMoves(state, player, state.phase);
  const isLegal = legalMoves.some((m) => m.row === rowKey && m.idx === idx);
  if (!isLegal) {
    return {
      ok: false,
      reason: 'ILLEGAL_MOVE',
      message: 'Case non jouable pour ce tirage.',
      remainingMoves: legalMoves,
    };
  }

  player.rows[rowKey].push(idx);
  player.rows[rowKey].sort((a, b) => a - b);
  let lockedRow: RowKey | null = null;
  if (idx === 10) {
    applyRowLockInPlace(state, rowKey, playerId);
    lockedRow = rowKey;
  }

  return { ok: true, lockedRow, message: '', remainingMoves: [] };
}

export function resolveManualSimultaneousLockClaims(
  state: ManualRulesStateView & { lockedBy: LockedBy },
  claims: ReadonlyArray<LockClaim>,
): Array<{ claim: LockClaim; result: AttemptManualCrossResult }> {
  const list = Array.isArray(claims) ? claims : [];
  const resolutions = resolveLockClaims(list, state.players, state.activePlayerIdx);
  const claimLookup = new Map<string, LockClaim>();
  list.forEach((c) => {
    if (c && c.row && typeof c.playerId === 'number') {
      claimLookup.set(`${c.row}:${c.playerId}`, c);
    }
  });

  const results: Array<{ claim: LockClaim; result: AttemptManualCrossResult }> = [];
  resolutions.forEach(({ row, winnerId, losers }) => {
    const orderedIds = [winnerId, ...losers];
    orderedIds.forEach((pid) => {
      const claim = claimLookup.get(`${row}:${pid}`) || { playerId: pid, row, idx: 10 };
      results.push({
        claim,
        result: attemptManualCross(state, pid, row, claim.idx ?? 10),
      });
    });
  });
  return results;
}

export interface ManualPassState {
  hasLegalMoves: boolean;
  legalMoves: CellPick[];
  highlightPass: boolean;
  willTakePenalty: boolean;
  label: string;
  explanation: string;
}

export function evaluateManualPassState(
  state: ManualRulesStateView,
  player: PlayerData,
): ManualPassState {
  const legalMoves = getManualLegalMoves(state, player, state && state.phase);
  const hasLegalMoves = legalMoves.length > 0;
  const willTakePenalty = Boolean(
    state && state.phase === 'PHASE_2' && !state.activeCrossedInPhase1,
  );
  if (!hasLegalMoves) {
    return {
      hasLegalMoves: false,
      legalMoves,
      highlightPass: true,
      willTakePenalty,
      label: '⏭️ Passer mon tour',
      explanation: willTakePenalty
        ? 'Aucun coup possible — tu passes (coup manqué -5 pts)'
        : 'Aucun coup possible — tu passes',
    };
  }
  return {
    hasLegalMoves: true,
    legalMoves,
    highlightPass: false,
    willTakePenalty,
    label: willTakePenalty ? '⏭️ Passer (-5 pts)' : '⏭️ Passer',
    explanation: '',
  };
}

export function formatLockCelebrationMessage(
  lockItems: ReadonlyArray<LockCelebrationItem | string>,
): string {
  const items = Array.isArray(lockItems) ? lockItems : [];
  if (items.length === 0) return '🔒 Rangée clôturée ! Dé retiré !';
  const parts = items.map((item) => {
    if (item && typeof item === 'object') {
      const label = String(item.label || item.row || '').toLowerCase();
      return item.winnerName
        ? `🔒 Ligne ${label} clôturée par ${item.winnerName}`
        : `🔒 Ligne ${label} clôturée`;
    }
    return `🔒 Rangée ${String(item)} clôturée`;
  });
  return `${parts.join(' • ')} ! Dé retiré !`;
}

export function formatPenaltyStatus(n: unknown): PenaltyStatus {
  const raw = typeof n === 'boolean' || n === null || n === '' ? NaN : Number(n);
  const count = Number.isFinite(raw) ? Math.max(0, Math.min(4, Math.trunc(raw))) : 0;
  if (count >= 4) {
    return {
      count: 4,
      state: 'eliminated',
      text: '❌ 4/4',
      badgeLabel: 'ÉLIMINÉ',
      ariaLabel: '4 coups manqués sur 4 — joueur éliminé',
      pillClass: 'bg-rose-950/90 border-rose-500/80',
      penaltyClass: 'bg-rose-600/35 border-rose-400/75 text-rose-100',
    };
  }
  if (count === 3) {
    return {
      count: 3,
      state: 'warning',
      text: '❌ 3/4',
      badgeLabel: 'ALERTE',
      ariaLabel: '3 coups manqués sur 4 — alerte élimination',
      pillClass: 'bg-amber-950/55 border-amber-400/70',
      penaltyClass: 'bg-amber-500/25 border-amber-400/70 text-amber-200',
    };
  }
  return {
    count,
    state: 'neutral',
    text: `❌ ${count}/4`,
    badgeLabel: '',
    ariaLabel: `${count} coup${count > 1 ? 's' : ''} manqué${count > 1 ? 's' : ''} sur 4`,
    pillClass: '',
    penaltyClass:
      count > 0
        ? 'bg-slate-800/90 border-white/15 text-rose-300'
        : 'bg-slate-950/70 border-white/10 text-slate-300',
  };
}

export function canInteractWithViewedSheet(state: GameState): boolean {
  if (state.phase !== 'PHASE_1' && state.phase !== 'PHASE_2') return false;
  const player = state.players[state.viewingPlayerIdx];
  if (!player || player.isBot) return false;
  const isMulti = state.mode === 'MULTI_HOST' || state.mode === 'MULTI_GUEST';
  if (!isMulti) return true;

  if (player.id !== state.myPlayerId) return false;
  if (state.phase === 'PHASE_1') {
    const rec = state.phase1Done[player.id];
    return !(rec && rec.acted);
  }
  if (state.phase === 'PHASE_2') {
    const activeP = state.players[state.activePlayerIdx];
    return Boolean(activeP && player.id === activeP.id);
  }
  return false;
}

export function getCurrentTempPick(state: GameState): CellPick | null {
  const player = state.players[state.viewingPlayerIdx];
  if (!player) return null;
  const isMulti = state.mode === 'MULTI_HOST' || state.mode === 'MULTI_GUEST';

  if (isMulti) {
    if (player.id === state.myPlayerId) {
      if (
        state.phase === 'PHASE_1' &&
        !(state.phase1Done[player.id] && state.phase1Done[player.id].acted)
      ) {
        return state.localTempPick;
      }
      if (
        state.phase === 'PHASE_2' &&
        state.players[state.activePlayerIdx] &&
        player.id === state.players[state.activePlayerIdx].id
      ) {
        return state.localTempPick;
      }
    }
    if (
      state.phase === 'PHASE_1' &&
      state.phase1Done[player.id] &&
      !state.phase1Done[player.id].acted
    ) {
      return state.phase1Done[player.id].pick;
    }
    if (
      state.phase === 'PHASE_2' &&
      state.players[state.activePlayerIdx] &&
      player.id === state.players[state.activePlayerIdx].id
    ) {
      return state.phase2Pick;
    }
    return null;
  }

  if (state.phase === 'PHASE_1') {
    const rec = state.phase1Done[player.id];
    return rec ? rec.pick : null;
  }
  if (state.phase === 'PHASE_2') {
    return state.phase2Pick;
  }
  return null;
}

export function getValidCellsForCurrentPhase(
  state: GameState,
  player: PlayerData | undefined = state.players[state.viewingPlayerIdx],
): Map<string, CellPick> {
  const valid = new Map<string, CellPick>();
  if (!player || !canInteractWithViewedSheet(state)) return valid;

  const w1 = state.dice.white1;
  const w2 = state.dice.white2;
  const isManual = state.mode === 'MANUAL';
  const canCrossFn = (p: PlayerData, rowKey: RowKey, idx: number) =>
    isManual ? canManualCrossCell(state, p, rowKey, idx) : canCrossCell(p, rowKey, idx, state.lockedRows);

  if (state.phase === 'PHASE_1') {
    const whiteSum = w1 + w2;
    ROW_DEFS.forEach((r) => {
      if (!isManual && state.lockedRows[r.key]) return;
      const idx = r.numbers.indexOf(whiteSum);
      if (idx !== -1 && canCrossFn(player, r.key, idx)) {
        valid.set(`${r.key}:${idx}`, { row: r.key, idx });
      }
    });
  } else if (
    state.phase === 'PHASE_2' &&
    state.players[state.activePlayerIdx] &&
    player.id === state.players[state.activePlayerIdx].id
  ) {
    ROW_DEFS.forEach((r) => {
      if (!isManual && state.lockedRows[r.key]) return;
      const cVal = state.dice[r.key];
      const candidateSums: number[] = [];
      if (!state.selectedWhiteDieForP2 || state.selectedWhiteDieForP2 === 'white1') {
        candidateSums.push(w1 + cVal);
      }
      if (!state.selectedWhiteDieForP2 || state.selectedWhiteDieForP2 === 'white2') {
        candidateSums.push(w2 + cVal);
      }

      candidateSums.forEach((sum) => {
        const idx = r.numbers.indexOf(sum);
        if (idx !== -1 && canCrossFn(player, r.key, idx)) {
          valid.set(`${r.key}:${idx}`, { row: r.key, idx });
        }
      });
    });
  }
  return valid;
}

export function buildGameStatePayload(
  state: GameState,
  forPlayerId: number,
  event: GameStateEvent | null = null,
  transport = 'NONE',
  roomCode = '',
): SerializedGameStatePayload {
  const clonedPhase1Done: Record<number, Phase1Record> = {};
  for (const [k, v] of Object.entries(state.phase1Done || {})) {
    clonedPhase1Done[Number(k)] = {
      acted: Boolean(v.acted),
      pick: v.pick ? { row: v.pick.row, idx: v.pick.idx } : null,
    };
  }

  const clonedNotices: Record<number, LockLoserFeedback> = {};
  for (const [k, v] of Object.entries(state.lockArbitrationNotices || {})) {
    if (!v) continue;
    clonedNotices[Number(k)] = {
      ...v,
      remainingMoves: Array.isArray(v.remainingMoves)
        ? v.remainingMoves.map((m) => ({ ...m }))
        : [],
    };
  }

  return {
    type: 'GAME_STATE',
    transport,
    roomCode,
    myPlayerId: forPlayerId,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      emoji: p.emoji || getAvatarPreset(p.avatarIdx).emoji,
      avatarIdx: p.avatarIdx,
      isBot: Boolean(p.isBot),
      botLevel: p.botLevel || 'medium',
      rows: {
        red: [...p.rows.red],
        yellow: [...p.rows.yellow],
        green: [...p.rows.green],
        blue: [...p.rows.blue],
      },
      locks: { ...p.locks },
      penalties: p.penalties,
      connected: p.connected !== false,
    })),
    activePlayerIdx: state.activePlayerIdx,
    phase: state.phase,
    dice: { ...state.dice },
    lockedRows: { ...state.lockedRows },
    lockedBy: normalizeLockedBy(state.lockedBy),
    lockArbitrationNotices: clonedNotices,
    phase1Done: clonedPhase1Done,
    activeCrossedInPhase1: Boolean(state.activeCrossedInPhase1),
    phase2Pick: state.phase2Pick ? { ...state.phase2Pick } : null,
    victoryReason: state.victoryReason || '',
    journal: state.journal.slice(-40).map((entry) => ({ ...entry })),
    event,
  };
}
