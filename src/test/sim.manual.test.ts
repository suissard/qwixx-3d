import { describe, expect, it } from 'vitest';
import {
  attemptManualCross,
  canManualCrossCell,
  createInitialGameState,
  createPlayerData,
  evaluateManualPassState,
  gameReducer,
  getManualLockPriorityList,
  getManualPhase1Order,
  resolveManualSimultaneousLockClaims,
  validateManualDiceInput,
  type GameState,
  type LockedBy,
  type ManualRulesStateView,
} from '../sim';

describe('Mode Saisie — validation, ordre des tours, verrouillage et passer', () => {
  // Cas legacy #12
  it('Saisie : validation des dés (bornes 1–6, non entiers/incomplets refusés) et somme des blancs', () => {
    const ok = validateManualDiceInput({
      white1: 3,
      white2: 5,
      red: 2,
      yellow: 6,
      green: 1,
      blue: 4,
    });
    expect(ok.valid).toBe(true);
    expect(ok.whiteSum).toBe(8);
    expect(ok.dice?.red).toBe(2);

    expect(
      validateManualDiceInput({ white1: 0, white2: 4, red: 2, yellow: 3, green: 5, blue: 6 })
        .valid,
    ).toBe(false);
    expect(
      validateManualDiceInput({ white1: 3, white2: 7, red: 2, yellow: 3, green: 5, blue: 6 })
        .valid,
    ).toBe(false);
    expect(
      validateManualDiceInput({ white1: -1, white2: 4, red: 2, yellow: 3, green: 5, blue: 6 })
        .valid,
    ).toBe(false);
    expect(
      validateManualDiceInput({ white1: 3.5, white2: 4, red: 2, yellow: 3, green: 5, blue: 6 })
        .valid,
    ).toBe(false);
    expect(
      validateManualDiceInput({ white1: '2.5', white2: 4, red: 2, yellow: 3, green: 5, blue: 6 })
        .valid,
    ).toBe(false);
    expect(
      validateManualDiceInput({ white1: 'abc', white2: 4, red: 2, yellow: 3, green: 5, blue: 6 })
        .valid,
    ).toBe(false);
    expect(
      validateManualDiceInput({ white1: 3, white2: 4, red: 2, yellow: 3, green: 5, blue: null })
        .valid,
    ).toBe(false);
    expect(
      validateManualDiceInput({ white1: 3, white2: 4, red: 2, yellow: 3, green: 5 }).valid,
    ).toBe(false);

    const withLockedRow = validateManualDiceInput(
      { white1: 6, white2: 6, red: null, yellow: 2, green: 3, blue: 4 },
      { red: true, yellow: false, green: false, blue: false },
    );
    expect(withLockedRow.valid).toBe(true);
    expect(withLockedRow.whiteSum).toBe(12);
  });

  // Cas legacy #13
  it('Saisie : ordre des tours (actif -> autres dans l’ordre -> joueur suivant) et correction des dés', () => {
    const players = [
      createPlayerData(0, 'Maman', 0),
      createPlayerData(1, 'Papa', 1),
      createPlayerData(2, 'Léo', 2),
      createPlayerData(3, 'Emma', 3),
    ];
    expect(getManualPhase1Order(players, 2)).toEqual([2, 3, 0, 1]);
    expect(getManualPhase1Order(players, 0)).toEqual([0, 1, 2, 3]);

    let state: GameState = {
      ...createInitialGameState(),
      screen: 'GAME',
      mode: 'MANUAL',
      players,
      activePlayerIdx: 1,
      viewingPlayerIdx: 1,
      phase: 'MANUAL_INPUT',
      manualDiceDraft: { white1: 3, white2: 4, red: 2, yellow: 5, green: 1, blue: 6 },
    };

    state = gameReducer(state, { type: 'SUBMIT_MANUAL_DICE' });
    expect(state.phase).toBe('PHASE_1');
    expect(state.phase1Order).toEqual([1, 2, 3, 0]);
    expect(state.viewingPlayerIdx).toBe(1);

    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' }); // 1 passe
    expect(state.viewingPlayerIdx).toBe(2);

    // 2 coche rouge 7 (idx 5) puis correction des dés
    state = gameReducer(state, { type: 'TAP_CELL', row: 'red', idx: 5 });
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' });
    expect(state.players[2].rows.red).toEqual([5]);

    state = gameReducer(state, { type: 'CORRECT_MANUAL_DICE' });
    expect(state.phase).toBe('MANUAL_INPUT');
    expect(state.players[2].rows.red).toEqual([]);

    // Re-validation et tour complet jusqu'au joueur suivant (2)
    state = {
      ...state,
      manualDiceDraft: { white1: 2, white2: 5, red: 3, yellow: 4, green: 6, blue: 1 },
    };
    state = gameReducer(state, { type: 'SUBMIT_MANUAL_DICE' });
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' }); // 1
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' }); // 2
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' }); // 3
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' }); // 0
    expect(state.phase).toBe('PHASE_2');
    expect(state.viewingPlayerIdx).toBe(1);

    state = gameReducer(state, { type: 'CONFIRM_PHASE_2' });
    expect(state.activePlayerIdx).toBe(2);
    expect(state.phase).toBe('MANUAL_INPUT');
  });

  // Cas legacy #14
  it('Saisie : verrouillage prioritaire (actif puis ordre du tour), refus explicite et coups restants', () => {
    const p0 = createPlayerData(0, 'Maman', 0);
    const p1 = createPlayerData(1, 'Papa', 1);
    const p2 = createPlayerData(2, 'Léo', 2);
    p0.rows.red = [0, 1, 2, 3, 4];
    p1.rows.red = [0, 1, 2, 3, 4];
    p2.rows.red = [0, 1, 2, 3, 4];
    p2.rows.yellow = [0, 1, 2, 3, 4];

    const prio = getManualLockPriorityList(
      [p0, p1, p2],
      1,
      'red',
      12,
      { red: false, yellow: false, green: false, blue: false },
    );
    expect(prio.map((x) => x.playerId)).toEqual([1, 2, 0]);

    const simState: ManualRulesStateView & { lockedBy: LockedBy } = {
      players: [p0, p1, p2],
      activePlayerIdx: 1,
      phase: 'PHASE_1',
      dice: { white1: 6, white2: 6, red: 2, yellow: 3, green: 4, blue: 5 },
      lockedRows: { red: false, yellow: false, green: false, blue: false },
      lockedBy: { red: null, yellow: null, green: null, blue: null },
      activeCrossedInPhase1: false,
    };

    const resList = resolveManualSimultaneousLockClaims(simState, [
      { playerId: 2, row: 'red', idx: 10 },
      { playerId: 1, row: 'red', idx: 10 },
    ]);

    const papaRes = resList.find((r) => r.claim.playerId === 1)!.result;
    const leoRes = resList.find((r) => r.claim.playerId === 2)!.result;
    expect(papaRes.ok).toBe(true);
    expect(papaRes.lockedRow).toBe('red');
    expect(simState.lockedBy.red).toBe(1);
    expect(leoRes.ok).toBe(false);
    expect(leoRes.reason).toBe('ROW_ALREADY_LOCKED');
    expect(leoRes.message).toContain('déjà verrouillée par Papa');
    expect(leoRes.remainingMoves.some((m) => m.row === 'yellow' && m.idx === 10)).toBe(true);

    const altRes = attemptManualCross(simState, 2, 'yellow', 10);
    expect(altRes.ok).toBe(true);
    expect(altRes.lockedRow).toBe('yellow');
  });

  // Cas legacy #15
  it('Saisie : le joueur qui a verrouillé peut cocher la dernière case, les autres non', () => {
    const p0 = createPlayerData(0, 'Maman', 0);
    const p1 = createPlayerData(1, 'Papa', 1);
    p0.rows.red = [0, 1, 2, 3, 4];
    p1.rows.red = [0, 1, 2, 3, 4];

    const st: ManualRulesStateView & { lockedBy: LockedBy } = {
      players: [p0, p1],
      activePlayerIdx: 0,
      phase: 'PHASE_1',
      dice: { white1: 6, white2: 6, red: 3, yellow: 4, green: 5, blue: 2 },
      lockedRows: { red: true, yellow: false, green: false, blue: false },
      lockedBy: { red: 0, yellow: null, green: null, blue: null },
      activeCrossedInPhase1: false,
    };

    expect(canManualCrossCell(st, p0, 'red', 10)).toBe(true);
    expect(canManualCrossCell(st, p0, 'red', 5)).toBe(false);
    expect(canManualCrossCell(st, p1, 'red', 10)).toBe(false);

    const denied = attemptManualCross(st, 1, 'red', 10);
    expect(denied.ok).toBe(false);
    expect(denied.reason).toBe('ROW_ALREADY_LOCKED');

    const allowed = attemptManualCross(st, 0, 'red', 10);
    expect(allowed.ok).toBe(true);
    expect(p0.rows.red).toContain(10);
    expect(canManualCrossCell(st, p0, 'red', 10)).toBe(false);
  });

  // Cas legacy #16
  it('Saisie : détection « aucun coup possible » sur un panel de feuilles (dont feuille fermée)', () => {
    const active = createPlayerData(0, 'Maman', 0);
    const baseDice = { white1: 3, white2: 4, red: 2, yellow: 5, green: 1, blue: 6 }; // blancs = 7

    // 1. Feuille où toutes les lignes sont verrouillées par un autre
    const pAllLocked = createPlayerData(1, 'Papa', 1);
    const stAllLocked: ManualRulesStateView = {
      players: [active, pAllLocked],
      activePlayerIdx: 0,
      phase: 'PHASE_1',
      dice: baseDice,
      lockedRows: { red: true, yellow: true, green: true, blue: true },
      lockedBy: { red: 0, yellow: 0, green: 0, blue: 0 },
      activeCrossedInPhase1: false,
    };
    const passClosed = evaluateManualPassState(stAllLocked, pAllLocked);
    expect(passClosed.highlightPass).toBe(true);
    expect(passClosed.hasLegalMoves).toBe(false);
    expect(passClosed.explanation).toContain('Aucun coup possible');

    // 2. Feuille où toutes les cases au-delà du 7 sont déjà dépassées
    const pPassed7 = createPlayerData(1, 'Léo', 2);
    pPassed7.rows = { red: [6], yellow: [7], green: [6], blue: [8] };
    const stPassed: ManualRulesStateView = {
      players: [active, pPassed7],
      activePlayerIdx: 0,
      phase: 'PHASE_1',
      dice: baseDice,
      lockedRows: { red: false, yellow: false, green: false, blue: false },
      lockedBy: { red: null, yellow: null, green: null, blue: null },
      activeCrossedInPhase1: false,
    };
    expect(evaluateManualPassState(stPassed, pPassed7).highlightPass).toBe(true);

    // 3. Feuille où seule la dernière case (12) correspond mais < 5 croix
    const pLessThan5 = createPlayerData(1, 'Emma', 3);
    pLessThan5.rows = { red: [0, 1], yellow: [0, 1, 2], green: [10], blue: [10] };
    const st12: ManualRulesStateView = {
      players: [active, pLessThan5],
      activePlayerIdx: 0,
      phase: 'PHASE_1',
      dice: { white1: 6, white2: 6, red: 1, yellow: 1, green: 1, blue: 1 },
      lockedRows: { red: false, yellow: false, green: true, blue: true },
      lockedBy: { red: null, yellow: null, green: 0, blue: 0 },
      activeCrossedInPhase1: false,
    };
    expect(evaluateManualPassState(st12, pLessThan5).highlightPass).toBe(true);

    // 4. Phase 2 avec coups impossibles -> mise en avant + avertissement coup manqué
    active.rows = { red: [9], yellow: [9], green: [9], blue: [9] };
    const stP2Blocked: ManualRulesStateView = {
      players: [active, pAllLocked],
      activePlayerIdx: 0,
      phase: 'PHASE_2',
      dice: { white1: 1, white2: 2, red: 2, yellow: 3, green: 5, blue: 6 },
      lockedRows: { red: false, yellow: false, green: false, blue: false },
      lockedBy: { red: null, yellow: null, green: null, blue: null },
      activeCrossedInPhase1: false,
    };
    const passP2 = evaluateManualPassState(stP2Blocked, active);
    expect(passP2.highlightPass).toBe(true);
    expect(passP2.willTakePenalty).toBe(true);

    // 5. Feuille avec au moins un coup légal -> bouton Passer discret
    const pHasMove = createPlayerData(1, 'Chloé', 4);
    const stOpen: ManualRulesStateView = {
      players: [active, pHasMove],
      activePlayerIdx: 0,
      phase: 'PHASE_1',
      dice: baseDice,
      lockedRows: { red: false, yellow: false, green: false, blue: false },
      lockedBy: { red: null, yellow: null, green: null, blue: null },
      activeCrossedInPhase1: false,
    };
    const passDiscreet = evaluateManualPassState(stOpen, pHasMove);
    expect(passDiscreet.hasLegalMoves).toBe(true);
    expect(passDiscreet.highlightPass).toBe(false);
  });
});
