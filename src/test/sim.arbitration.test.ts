import { describe, expect, it } from 'vitest';
import {
  applyRowLockInPlace,
  buildGameStatePayload,
  buildLockLoserFeedback,
  canCrossCell,
  canManualCrossCell,
  createInitialGameState,
  createPlayerData,
  formatLockCelebrationMessage,
  gameReducer,
  getManualPhase1Order,
  getRowLockerName,
  normalizeLockedBy,
  resolveLockClaims,
  type GameState,
  type ManualRulesStateView,
} from '../sim';

describe('Arbitrage déterministe des clôtures et persistance lockedBy', () => {
  // Cas legacy #17
  it('Arbitrage clôture : 2 joueurs sur la même rangée -> le lanceur gagne, le perdant garde sa croix du 10', () => {
    const p0 = createPlayerData(0, 'Maman', 0);
    const p1 = createPlayerData(1, 'Papa', 1);
    p0.rows.red = [0, 1, 2, 3, 4];
    p1.rows.red = [0, 1, 2, 3, 4];

    let state: GameState = {
      ...createInitialGameState(),
      screen: 'GAME',
      mode: 'LOCAL',
      players: [p0, p1],
      activePlayerIdx: 1, // Papa lance les dés
      viewingPlayerIdx: 0, // Maman confirme en premier
      dice: { white1: 6, white2: 6, red: 2, yellow: 3, green: 4, blue: 5 },
      phase: 'PHASE_1',
      phase1Order: getManualPhase1Order([p0, p1], 1),
      phase1Done: { 0: { acted: false, pick: { row: 'red', idx: 10 } }, 1: { acted: false, pick: null } },
    };

    // Maman (non active) confirme en premier, puis Papa (lanceur) confirme
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' });
    state = {
      ...state,
      viewingPlayerIdx: 1,
      phase1Done: {
        ...state.phase1Done,
        1: { acted: false, pick: { row: 'red', idx: 10 } },
      },
    };
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' });

    const finalMaman = state.players[0];
    const finalPapa = state.players[1];

    expect(state.lockedRows.red).toBe(true);
    expect(state.lockedBy.red).toBe(1);
    expect(finalPapa.locks.red).toBe(true);
    expect(finalMaman.rows.red).toContain(10);
    expect(finalMaman.locks.red).toBe(false);
    expect(canCrossCell(finalMaman, 'red', 10, state.lockedRows)).toBe(false);
    expect(canManualCrossCell(state, finalMaman, 'red', 10)).toBe(false);
    expect(
      state.journal.some((e) => e.kind === 'LOCK' && e.text.includes('Ligne rouge clôturée par Papa')),
    ).toBe(true);
    expect(
      formatLockCelebrationMessage([
        { row: 'red', label: 'Rouge', winnerId: 1, winnerName: 'Papa' },
      ]),
    ).toContain('🔒 Ligne rouge clôturée par Papa');
  });

  // Cas legacy #18
  it('Arbitrage clôture : 3 joueurs, ordre d’arrivée ≠ ordre de tour -> suit l’ordre de tour', () => {
    const players = [
      createPlayerData(0, 'Maman', 0),
      createPlayerData(1, 'Papa', 1),
      createPlayerData(2, 'Léo', 2),
    ];

    // activePlayerIdx = 1 -> ordre de tour : 1 (Papa), 2 (Léo), 0 (Maman)
    const res1 = resolveLockClaims(
      [
        { row: 'red', playerId: 0, seq: 1 },
        { row: 'red', playerId: 2, seq: 2 },
        { row: 'red', playerId: 1, seq: 3 },
      ],
      players,
      1,
    );
    expect(res1).toHaveLength(1);
    expect(res1[0].winnerId).toBe(1);
    expect(res1[0].losers).toEqual([2, 0]);

    // Cas où le lanceur (1) ne réclame pas : Léo (2) doit battre Maman (0)
    const res2 = resolveLockClaims(
      [
        { row: 'blue', playerId: 0, seq: 1 },
        { row: 'blue', playerId: 2, seq: 2 },
      ],
      players,
      1,
    );
    expect(res2[0].winnerId).toBe(2);
    expect(res2[0].losers).toEqual([0]);
  });

  // Cas legacy #19
  it('Arbitrage clôture : perdant avec autre coup légal vs perdant sans autre coup', () => {
    const winner = createPlayerData(0, 'Maman', 0);
    const loserWithAlt = createPlayerData(1, 'Papa', 1);
    const loserNoAlt = createPlayerData(2, 'Léo', 2);

    winner.rows.red = [0, 1, 2, 3, 4, 10];
    winner.locks.red = true;
    loserWithAlt.rows.red = [0, 1, 2, 3, 4, 10];
    loserWithAlt.rows.yellow = [0, 1, 2, 3, 4]; // Peut encore cocher Jaune 12 (idx 10)
    loserNoAlt.rows.red = [0, 1, 2, 3, 4, 10];
    loserNoAlt.rows.yellow = [0, 1]; // < 5 croix
    loserNoAlt.rows.green = [0]; // 12 déjà coché
    loserNoAlt.rows.blue = [0]; // 12 déjà coché

    const st: ManualRulesStateView = {
      players: [winner, loserWithAlt, loserNoAlt],
      activePlayerIdx: 0,
      phase: 'PHASE_1',
      dice: { white1: 6, white2: 6, red: 2, yellow: 3, green: 4, blue: 5 },
      lockedRows: { red: true, yellow: false, green: false, blue: false },
      lockedBy: { red: 0, yellow: null, green: null, blue: null },
    };

    const fbWithAlt = buildLockLoserFeedback(st, 'red', 0, 1, 'PHASE_1');
    expect(fbWithAlt.hasAlternative).toBe(true);
    expect(fbWithAlt.remainingMoves.length).toBeGreaterThanOrEqual(1);
    expect(fbWithAlt.remainingMoves.some((m) => m.row === 'yellow' && m.idx === 10)).toBe(true);

    const fbNoAlt = buildLockLoserFeedback(st, 'red', 0, 2, 'PHASE_1');
    expect(fbNoAlt.hasAlternative).toBe(false);
    expect(fbNoAlt.remainingMoves).toHaveLength(0);
    expect(fbNoAlt.message).toContain('aucune autre case jouable ce tour');
  });

  // Cas legacy #20
  it('Arbitrage clôture : lockedBy survit à la sérialisation/désérialisation et compatibilité état ancien', () => {
    const p0 = createPlayerData(0, 'Maman', 0);
    const p1 = createPlayerData(1, 'Papa', 1);
    const state: GameState = {
      ...createInitialGameState(),
      players: [p0, p1],
      activePlayerIdx: 0,
    };

    applyRowLockInPlace(state, 'red', 1);
    expect(state.lockedBy.red).toBe(1);

    const payload = buildGameStatePayload(state, 0);
    const roundTrip = JSON.parse(JSON.stringify(payload)) as typeof payload;
    expect(roundTrip.lockedBy.red).toBe(1);
    expect(normalizeLockedBy(roundTrip.lockedBy).red).toBe(1);

    // Compatibilité ascendante sans lockedBy
    const legacyState = {
      players: [p0, p1],
      lockedRows: { red: true, yellow: false, green: false, blue: false },
    };
    expect(normalizeLockedBy(undefined)).toEqual({
      red: null,
      yellow: null,
      green: null,
      blue: null,
    });
    expect(getRowLockerName(legacyState, 'red')).toBe('un autre joueur');
  });
});
