import { describe, expect, it } from 'vitest';
import {
  chooseMove,
  createPlayerData,
  createSeededRng,
  getLegalMovesForState,
  type AiDecisionState,
  type AiLevel,
  type LockedRows,
  type RowKey,
} from '../sim';

describe('Moteur Qwixx — Adversaires IA déterministes', () => {
  // Cas legacy #4
  it('IA : déterminisme strict avec graine sur les 3 niveaux', () => {
    const st: AiDecisionState = {
      phase: 'PHASE_1',
      player: {
        rows: { red: [0, 1], yellow: [2], green: [], blue: [0, 1, 2, 3, 4] },
        locks: { red: false, yellow: false, green: false, blue: false },
        penalties: 1,
      },
      dice: { white1: 2, white2: 5, red: 3, yellow: 4, green: 6, blue: 2 },
      lockedRows: { red: false, yellow: true, green: false, blue: false },
      isActive: true,
      activeCrossedInPhase1: false,
      lockedCount: 1,
    };

    for (const lvl of ['easy', 'medium', 'hard'] as const satisfies readonly AiLevel[]) {
      const a = chooseMove(st, lvl, createSeededRng(12345));
      const b = chooseMove(st, lvl, createSeededRng(12345));
      expect(a).toEqual(b);
    }
  });

  // Cas legacy #5
  it('IA : les 3 niveaux choisissent uniquement des coups légaux sur un panel de situations', () => {
    const scenarios: AiDecisionState[] = [
      {
        phase: 'PHASE_1',
        player: {
          rows: { red: [], yellow: [], green: [], blue: [] },
          locks: { red: false, yellow: false, green: false, blue: false },
          penalties: 0,
        },
        dice: { white1: 3, white2: 4, red: 2, yellow: 5, green: 1, blue: 6 },
        lockedRows: { red: false, yellow: false, green: false, blue: false },
        isActive: true,
        activeCrossedInPhase1: false,
        lockedCount: 0,
      },
      {
        phase: 'PHASE_1',
        player: {
          rows: { red: [0, 1, 2, 3, 4], yellow: [9], green: [5, 8], blue: [0, 1, 2, 3] },
          locks: { red: false, yellow: false, green: false, blue: false },
          penalties: 2,
        },
        dice: { white1: 6, white2: 6, red: 6, yellow: 6, green: 6, blue: 6 },
        lockedRows: { red: true, yellow: false, green: false, blue: false },
        isActive: false,
        activeCrossedInPhase1: false,
        lockedCount: 1,
      },
      {
        phase: 'PHASE_2',
        player: {
          rows: { red: [0, 1, 2, 3, 4], yellow: [0, 1, 2], green: [0, 1, 2, 3], blue: [8] },
          locks: { red: false, yellow: false, green: false, blue: false },
          penalties: 3,
        },
        dice: { white1: 6, white2: 1, red: 6, yellow: 4, green: 2, blue: 1 },
        lockedRows: { red: false, yellow: true, green: false, blue: false },
        isActive: true,
        activeCrossedInPhase1: false,
        lockedCount: 1,
      },
      {
        phase: 'PHASE_2',
        player: {
          rows: { red: [10], yellow: [10], green: [10], blue: [10] },
          locks: { red: true, yellow: true, green: true, blue: true },
          penalties: 0,
        },
        dice: { white1: 3, white2: 4, red: 5, yellow: 2, green: 1, blue: 6 },
        lockedRows: { red: true, yellow: true, green: false, blue: false },
        isActive: true,
        activeCrossedInPhase1: true,
        lockedCount: 2,
      },
      {
        phase: 'PHASE_2',
        player: {
          rows: { red: [0, 1], yellow: [], green: [], blue: [] },
          locks: { red: false, yellow: false, green: false, blue: false },
          penalties: 0,
        },
        dice: { white1: 2, white2: 5, red: 4, yellow: 3, green: 6, blue: 1 },
        lockedRows: { red: false, yellow: false, green: false, blue: false },
        isActive: false,
        activeCrossedInPhase1: false,
        lockedCount: 0,
      },
    ];

    for (const lvl of ['easy', 'medium', 'hard'] as const satisfies readonly AiLevel[]) {
      scenarios.forEach((st) => {
        const legal = getLegalMovesForState(st);
        for (let seed = 1; seed <= 5; seed++) {
          const move = chooseMove(st, lvl, createSeededRng(seed));
          if (move !== null) {
            expect(legal.some((m) => m.row === move.row && m.idx === move.idx)).toBe(true);
            expect(st.lockedRows[move.row]).toBe(false);
          }
        }
      });
    }
  });

  // Cas legacy #6
  it('IA : partie complète simulée à 3 bots sans aucune illégalité', () => {
    const rng = createSeededRng(2026);
    const roll = () => 1 + Math.floor(rng() * 6);
    const bots = [
      createPlayerData(0, 'B1', 0, null, { isBot: true, botLevel: 'easy' }),
      createPlayerData(1, 'B2', 1, null, { isBot: true, botLevel: 'medium' }),
      createPlayerData(2, 'B3', 2, null, { isBot: true, botLevel: 'hard' }),
    ];
    const lockedRows: LockedRows = { red: false, yellow: false, green: false, blue: false };
    let activeIdx = 0;
    let finished = false;

    for (let turn = 0; turn < 120; turn++) {
      const dice = {
        white1: roll(),
        white2: roll(),
        red: roll(),
        yellow: roll(),
        green: roll(),
        blue: roll(),
      };
      const active = bots[activeIdx];
      let ac = false;
      const p1Locks: RowKey[] = [];

      for (const p of bots) {
        const st1: AiDecisionState = {
          phase: 'PHASE_1',
          player: p,
          dice,
          lockedRows,
          isActive: p.id === active.id,
          activeCrossedInPhase1: false,
          lockedCount: Object.values(lockedRows).filter(Boolean).length,
        };
        const legal1 = getLegalMovesForState(st1);
        const pk1 = chooseMove(st1, p.botLevel, rng);
        if (pk1 !== null) {
          expect(legal1.some((m) => m.row === pk1.row && m.idx === pk1.idx)).toBe(true);
          p.rows[pk1.row].push(pk1.idx);
          if (pk1.idx === 10) {
            p.locks[pk1.row] = true;
            p1Locks.push(pk1.row);
          }
          if (p.id === active.id) ac = true;
        }
      }
      p1Locks.forEach((k) => {
        lockedRows[k] = true;
      });
      if (Object.values(lockedRows).filter(Boolean).length >= 2) {
        finished = true;
        break;
      }

      const st2: AiDecisionState = {
        phase: 'PHASE_2',
        player: active,
        dice,
        lockedRows,
        isActive: true,
        activeCrossedInPhase1: ac,
        lockedCount: Object.values(lockedRows).filter(Boolean).length,
      };
      const legal2 = getLegalMovesForState(st2);
      const pk2 = chooseMove(st2, active.botLevel, rng);
      if (pk2 !== null) {
        expect(legal2.some((m) => m.row === pk2.row && m.idx === pk2.idx)).toBe(true);
        active.rows[pk2.row].push(pk2.idx);
        if (pk2.idx === 10) {
          active.locks[pk2.row] = true;
          lockedRows[pk2.row] = true;
        }
        if (Object.values(lockedRows).filter(Boolean).length >= 2) {
          finished = true;
          break;
        }
      } else if (!ac) {
        active.penalties += 1;
        if (active.penalties >= 4) {
          finished = true;
          break;
        }
      }
      activeIdx = (activeIdx + 1) % bots.length;
    }

    expect(finished).toBe(true);
  });
});
