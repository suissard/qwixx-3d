import { DICE_SUM_WAYS, ROW_DEFS, SCORE_TABLE } from './constants';
import { createSeededRng, normalizeDifficulty, type RngFn } from './rng';
import { getLockedCount } from './rules';
import type {
  AiDecisionState,
  AiLevel,
  CellPick,
  GamePhase,
  GameState,
  PlayerData,
  RowKey,
} from './types';

export interface ColorDieHint {
  row: RowKey;
  label: string;
  dieValue: number;
  sums: number[];
  legalSums: number[];
  legalIdxs: number[];
  hasLegalMove: boolean;
  locked: boolean;
}

export function getLegalMovesForState(state: AiDecisionState | null | undefined): CellPick[] {
  const moves: CellPick[] = [];
  if (!state || !state.player || !state.dice || !state.lockedRows) return moves;
  const { phase, player, dice, lockedRows, isActive } = state;
  if (phase !== 'PHASE_1' && phase !== 'PHASE_2') return moves;
  if (phase === 'PHASE_2' && !isActive) return moves;

  for (const rowDef of ROW_DEFS) {
    if (lockedRows[rowDef.key]) continue;
    const arr = (player.rows && player.rows[rowDef.key]) || [];
    const rightmost = arr.length === 0 ? -1 : arr[arr.length - 1];
    const sums =
      phase === 'PHASE_1'
        ? [dice.white1 + dice.white2]
        : dice.white1 === dice.white2
          ? [dice.white1 + dice[rowDef.key]]
          : [dice.white1 + dice[rowDef.key], dice.white2 + dice[rowDef.key]];

    for (const sum of sums) {
      const idx = rowDef.numbers.indexOf(sum);
      if (idx === -1) continue;
      if (idx <= rightmost) continue;
      if (idx === 10 && arr.length < 5) continue;
      moves.push({ row: rowDef.key, idx });
    }
  }
  return moves;
}

export function scoreAiMove(
  move: CellPick,
  state: AiDecisionState,
  level: AiLevel,
  rng?: RngFn | null,
): number {
  const { player, dice, lockedRows, phase, isActive, activeCrossedInPhase1 } = state;
  const rowDef = ROW_DEFS.find((r) => r.key === move.row)!;
  const arr = player.rows[move.row] || [];
  const rightmost = arr.length === 0 ? -1 : arr[arr.length - 1];
  const gap = move.idx - rightmost - 1;
  const curCount = arr.length + (player.locks && player.locks[move.row] ? 1 : 0);
  const nextCount = curCount + (move.idx === 10 ? 2 : 1);
  const pointsGain = SCORE_TABLE[Math.min(12, nextCount)] - SCORE_TABLE[Math.min(12, curCount)];
  const canCloseNow = move.idx === 10;
  const r = typeof rng === 'function' ? rng : createSeededRng(1);

  if (level === 'easy') {
    return -gap * 1.4 + pointsGain * 0.6 + (canCloseNow ? 3 : 0) + (r() - 0.5) * 2.5;
  }

  if (level === 'medium') {
    return pointsGain * 2.2 - gap * 1.85 + (canCloseNow ? 6 : 0) + (r() - 0.5) * 0.25;
  }

  let skippedProbWeight = 0;
  for (let i = rightmost + 1; i < move.idx; i++) {
    skippedProbWeight += (DICE_SUM_WAYS[rowDef.numbers[i]] || 1) / 36;
  }
  const remainingPlayableRight = Math.max(0, 9 - move.idx);
  const maxCrossWithoutClose = arr.length + 1 + remainingPlayableRight;
  const killsClosePotential = !canCloseNow && maxCrossWithoutClose < 5 && arr.length >= 1;

  let value = pointsGain * 2.4 - gap * 1.15 - skippedProbWeight * 10.5;
  if (canCloseNow) value += 15;
  if (killsClosePotential) value -= 3.5;
  if (arr.length >= 3 && move.idx >= 7 && !killsClosePotential) value += 2.5;
  if (arr.length >= 4 && move.idx >= 8 && !killsClosePotential) value += 4.0;
  if (arr.length === 0 && gap >= 2) value -= 2.2;

  if (phase === 'PHASE_1' && isActive) {
    const p2Moves = getLegalMovesForState({
      phase: 'PHASE_2',
      player,
      dice,
      lockedRows,
      isActive: true,
      activeCrossedInPhase1: false,
    });
    const hasGoodP2 = p2Moves.some((m) => {
      const rArr = player.rows[m.row] || [];
      const rm = rArr.length === 0 ? -1 : rArr[rArr.length - 1];
      return m.idx - rm - 1 <= 2;
    });
    if (!hasGoodP2 && gap <= 3) value += 3.2;
  }

  if (phase === 'PHASE_2' && !activeCrossedInPhase1) {
    const pen = player.penalties || 0;
    value += pen >= 3 ? 13 : pen === 2 ? 8.5 : 6.5;
  }

  return value + (r() - 0.5) * 0.05;
}

/**
 * Pure deterministic AI decision function: returns a legal { row, idx } or null.
 */
export function chooseMove(
  state: AiDecisionState,
  difficulty: AiLevel | string = 'medium',
  rng: RngFn | null = null,
): CellPick | null {
  const level = normalizeDifficulty(difficulty);
  const rand = typeof rng === 'function' ? rng : createSeededRng(1);
  const legalMoves = getLegalMovesForState(state);
  if (legalMoves.length === 0) return null;

  let bestMove: CellPick | null = null;
  let bestScore = -Infinity;
  for (const m of legalMoves) {
    const s = scoreAiMove(m, state, level, rand);
    if (s > bestScore) {
      bestScore = s;
      bestMove = m;
    }
  }
  if (!bestMove) return null;

  const arr = state.player.rows[bestMove.row] || [];
  const rightmost = arr.length === 0 ? -1 : arr[arr.length - 1];
  const bestGap = bestMove.idx - rightmost - 1;

  if (level === 'easy') {
    if (state.phase === 'PHASE_2' && !state.activeCrossedInPhase1) return bestMove;
    if (bestGap <= 4) return bestMove;
    return rand() < 0.4 ? bestMove : null;
  }

  if (level === 'medium') {
    const threshold = state.phase === 'PHASE_2' && !state.activeCrossedInPhase1 ? -7.5 : 0.5;
    return bestScore > threshold ? bestMove : null;
  }

  return bestScore > 0 ? bestMove : null;
}

export function buildAiDecisionState(
  state: GameState,
  player: PlayerData,
  phase: GamePhase,
): AiDecisionState {
  const activeP = state.players[state.activePlayerIdx];
  return {
    phase,
    player: {
      rows: player.rows,
      locks: player.locks,
      penalties: player.penalties,
    },
    dice: { ...state.dice },
    lockedRows: { ...state.lockedRows },
    isActive: Boolean(activeP && activeP.id === player.id),
    activeCrossedInPhase1: Boolean(state.activeCrossedInPhase1),
    lockedCount: getLockedCount(state.lockedRows),
  };
}

/**
 * Indique si l'indicateur discret des dés colorés doit être affiché :
 * uniquement après le lancer (Action 1 ou Action 2) et lorsque le joueur actif
 * est humain. En multijoueur, réservé au joueur actif sur son propre appareil ;
 * en mode local / saisie, suit toujours le joueur actif quelle que soit la
 * feuille consultée.
 */
export function shouldShowColorDiceIndicator(state: GameState | null | undefined): boolean {
  if (!state || state.screen !== 'GAME') return false;
  if (state.phase !== 'PHASE_1' && state.phase !== 'PHASE_2') return false;
  const activePlayer = state.players[state.activePlayerIdx];
  if (!activePlayer || activePlayer.isBot) return false;
  const isMulti = state.mode === 'MULTI_HOST' || state.mode === 'MULTI_GUEST';
  if (isMulti) {
    return activePlayer.id === state.myPlayerId;
  }
  return true;
}

/**
 * Calcule les 4 pastilles et repères de dés colorés (rouge, jaune, vert, bleu
 * dans l'ordre du plateau) pour le joueur actif en réutilisant directement
 * `getLegalMovesForState` sur la phase Action 2 — sans réimplémenter la règle
 * de légalité.
 */
export function getActivePlayerColorDiceHints(state: GameState | null | undefined): ColorDieHint[] {
  if (!state) return [];
  const activePlayer = state.players[state.activePlayerIdx];
  if (!activePlayer) return [];

  const legalMoves = getLegalMovesForState(buildAiDecisionState(state, activePlayer, 'PHASE_2'));
  const { white1, white2 } = state.dice;

  return ROW_DEFS.map((rowDef) => {
    const dieValue = state.dice[rowDef.key];
    const locked = Boolean(state.lockedRows[rowDef.key]);
    const sums =
      white1 === white2 ? [white1 + dieValue] : [white1 + dieValue, white2 + dieValue];
    const legalMovesForRow = legalMoves.filter((m) => m.row === rowDef.key);
    const legalIdxs = legalMovesForRow.map((m) => m.idx);
    const legalSums = legalMovesForRow.map((m) => rowDef.numbers[m.idx]);

    return {
      row: rowDef.key,
      label: rowDef.label,
      dieValue,
      sums,
      legalSums,
      legalIdxs,
      hasLegalMove: legalMovesForRow.length > 0,
      locked,
    };
  });
}
