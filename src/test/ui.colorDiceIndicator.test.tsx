import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  buildAiDecisionState,
  createInitialGameState,
  createPlayerData,
  getActivePlayerColorDiceHints,
  getLegalMovesForState,
  ROW_KEYS,
  type DiceValues,
  type GameState,
} from '../sim';
import { ColorDiceIndicator } from '../ui/ColorDiceIndicator';

function makeGameState(overrides: Partial<GameState> = {}): GameState {
  const p0 = createPlayerData(0, 'Maman', 0, null);
  const p1 = createPlayerData(1, 'Papa', 1, null);
  return {
    ...createInitialGameState(),
    screen: 'GAME',
    mode: 'LOCAL',
    myPlayerId: 0,
    players: [p0, p1],
    activePlayerIdx: 0,
    viewingPlayerIdx: 0,
    phase: 'PHASE_1',
    dice: { white1: 2, white2: 5, red: 3, yellow: 6, green: 1, blue: 4 },
    ...overrides,
  };
}

describe('Indicateur discret des dés colorés (ColorDiceIndicator)', () => {
  it('1. rend les 4 pastilles dans l’ordre du plateau avec les bonnes sommes (blancs différents et blancs égaux)', () => {
    // Cas A : blancs différents (2 et 5)
    const stateDiff = makeGameState({
      dice: { white1: 2, white2: 5, red: 3, yellow: 6, green: 1, blue: 4 },
    });
    const { container, rerender } = render(<ColorDiceIndicator state={stateDiff} />);

    const pillsDiff = Array.from(
      container.querySelectorAll<HTMLElement>('#color-dice-indicator [data-color-hint]'),
    );
    expect(pillsDiff.map((el) => el.dataset.colorHint)).toEqual(['red', 'yellow', 'green', 'blue']);
    expect(pillsDiff.map((el) => el.dataset.dieValue)).toEqual(['3', '6', '1', '4']);
    expect(pillsDiff.map((el) => el.dataset.sums)).toEqual(['5,8', '8,11', '3,6', '6,9']);
    expect(container.querySelector('[data-color-sums="red"]')?.textContent).toBe('5/8');
    expect(container.querySelector('[data-color-sums="yellow"]')?.textContent).toBe('8/11');
    expect(container.querySelector('[data-color-sums="green"]')?.textContent).toBe('3/6');
    expect(container.querySelector('[data-color-sums="blue"]')?.textContent).toBe('6/9');

    // Cas B : blancs égaux (4 et 4) -> une seule somme par couleur
    const stateEqual = makeGameState({
      dice: { white1: 4, white2: 4, red: 2, yellow: 5, green: 3, blue: 6 },
    });
    rerender(<ColorDiceIndicator state={stateEqual} />);

    const pillsEqual = Array.from(
      container.querySelectorAll<HTMLElement>('#color-dice-indicator [data-color-hint]'),
    );
    expect(pillsEqual.map((el) => el.dataset.sums)).toEqual(['6', '9', '7', '10']);
    expect(container.querySelector('[data-color-sums="red"]')?.textContent).toBe('6');
    expect(container.querySelector('[data-color-sums="yellow"]')?.textContent).toBe('9');
    expect(container.querySelector('[data-color-sums="green"]')?.textContent).toBe('7');
    expect(container.querySelector('[data-color-sums="blue"]')?.textContent).toBe('10');
  });

  it('2. met en évidence les couleurs jouables et atténue celles sans case légale (sans erreur ni croix)', () => {
    const p0 = createPlayerData(0, 'Maman', 0, null);
    // Rouge : déjà coché jusqu'au 9 (idx 7) -> sommes 5 et 8 interdites (<= 9) -> atténué
    p0.rows.red = [7];
    // Jaune : vide -> sommes 8 et 11 jouables -> marqué
    p0.rows.yellow = [];
    // Vert (décroissant 12..2) : coché jusqu'au 3 (idx 9), < 5 croix -> somme 2 (idx 10) bloquée et somme 5 (idx 7) déjà dépassée -> atténué
    p0.rows.green = [9];
    // Bleu (décroissant 12..2) : vide -> sommes 6 et 9 jouables -> marqué
    p0.rows.blue = [];

    const state = makeGameState({
      players: [p0, createPlayerData(1, 'Papa', 1, null)],
      dice: { white1: 1, white2: 4, red: 4, yellow: 7 - 1, green: 1, blue: 5 },
    });
    // Corrige yellow à 6 (valeur de dé valide 1..6) -> sommes yellow : 7 et 10
    state.dice.yellow = 6;
    // red: 1+4=5, 4+4=8 (tous <= 9 -> illégal)
    // yellow: 1+6=7, 4+6=10 (légaux)
    // green: 1+1=2 (idx 10, <5 croix -> illégal), 4+1=5 (idx 7 <= 9 -> illégal)
    // blue: 1+5=6, 4+5=9 (légaux)

    const { container } = render(<ColorDiceIndicator state={state} />);

    const redPill = container.querySelector<HTMLElement>('[data-color-hint="red"]')!;
    const yellowPill = container.querySelector<HTMLElement>('[data-color-hint="yellow"]')!;
    const greenPill = container.querySelector<HTMLElement>('[data-color-hint="green"]')!;
    const bluePill = container.querySelector<HTMLElement>('[data-color-hint="blue"]')!;

    expect(redPill.dataset.legal).toBe('false');
    expect(redPill.className).toContain('opacity-40');
    expect(redPill.textContent).not.toMatch(/[✗✕❌]/);

    expect(greenPill.dataset.legal).toBe('false');
    expect(greenPill.className).toContain('opacity-40');
    expect(greenPill.textContent).not.toMatch(/[✗✕❌]/);

    expect(yellowPill.dataset.legal).toBe('true');
    expect(yellowPill.className).not.toContain('opacity-40');
    expect(yellowPill.className).toContain('border-yellow-300');

    expect(bluePill.dataset.legal).toBe('true');
    expect(bluePill.className).not.toContain('opacity-40');
    expect(bluePill.className).toContain('border-blue-400');
  });

  it('3. est absent avant le lancer (et hors tour du joueur) puis présent après le lancer et figé pendant les confirmations', () => {
    // Avant lancer : ROLL
    const rollState = makeGameState({ phase: 'ROLL' });
    const { container, rerender } = render(<ColorDiceIndicator state={rollState} />);
    expect(container.querySelector('#color-dice-indicator')).toBeNull();

    // Pendant le lancer : ROLLING
    rerender(<ColorDiceIndicator state={makeGameState({ phase: 'ROLLING' })} />);
    expect(container.querySelector('#color-dice-indicator')).toBeNull();

    // En saisie avant validation : MANUAL_INPUT
    rerender(<ColorDiceIndicator state={makeGameState({ mode: 'MANUAL', phase: 'MANUAL_INPUT' })} />);
    expect(container.querySelector('#color-dice-indicator')).toBeNull();

    // En fin de partie : GAME_OVER
    rerender(<ColorDiceIndicator state={makeGameState({ phase: 'GAME_OVER' })} />);
    expect(container.querySelector('#color-dice-indicator')).toBeNull();

    // Juste après le lancer : PHASE_1 -> présent pour le joueur actif
    const p1State = makeGameState({ phase: 'PHASE_1' });
    rerender(<ColorDiceIndicator state={p1State} />);
    expect(container.querySelector('#color-dice-indicator')).toBeTruthy();

    // En multijoueur : présent pour le joueur actif même après sa confirmation P1, absent pour les autres
    const multiActiveAfterConfirm = makeGameState({
      mode: 'MULTI_GUEST',
      myPlayerId: 1,
      activePlayerIdx: 1,
      viewingPlayerIdx: 1,
      phase: 'PHASE_1',
      phase1Done: { 0: { acted: false, pick: null }, 1: { acted: true, pick: null } },
    });
    rerender(<ColorDiceIndicator state={multiActiveAfterConfirm} />);
    expect(container.querySelector('#color-dice-indicator')).toBeTruthy();

    const multiOtherPlayer = makeGameState({
      mode: 'MULTI_GUEST',
      myPlayerId: 0,
      activePlayerIdx: 1,
      viewingPlayerIdx: 0,
      phase: 'PHASE_1',
    });
    rerender(<ColorDiceIndicator state={multiOtherPlayer} />);
    expect(container.querySelector('#color-dice-indicator')).toBeNull();

    // Pendant Action 2 : présent pour le joueur actif
    rerender(<ColorDiceIndicator state={makeGameState({ phase: 'PHASE_2' })} />);
    expect(container.querySelector('#color-dice-indicator')).toBeTruthy();
  });

  it('4. réutilise exactement la logique de légalité de getLegalMovesForState sur des états variés', () => {
    const scenarios: Array<{
      name: string;
      rows: { red: number[]; yellow: number[]; green: number[]; blue: number[] };
      lockedRows: { red: boolean; yellow: boolean; green: boolean; blue: boolean };
      dice: DiceValues;
    }> = [
      {
        name: 'feuille vierge',
        rows: { red: [], yellow: [], green: [], blue: [] },
        lockedRows: { red: false, yellow: false, green: false, blue: false },
        dice: { white1: 2, white2: 6, red: 6, yellow: 1, green: 6, blue: 1 },
        // red: 8 (ok) et 12 (idx 10, <5 croix -> illégal) -> legal
        // green: 8 (ok) et 12 (ok) -> legal
        // blue: 3 (ok) et 7 (ok) -> legal
      },
      {
        name: 'clôture rouge 12 refusée (< 5 croix) vs autorisée (>= 5 croix) et jaune clôturée',
        rows: {
          red: [1, 3, 5, 8], // 4 croix, dernier = 10 -> somme 12 (idx 10) illégale car < 5 croix
          yellow: [],
          green: [0, 1, 2, 3, 4], // 5 croix, dernier = 8 -> somme 2 (idx 10) légale car >= 5 croix
          blue: [8], // dernier = 4 (idx 8) -> sommes 5 et 6 (idx 7, 6) illégales
        },
        lockedRows: { red: false, yellow: true, green: false, blue: false },
        dice: { white1: 6, white2: 6, red: 6, yellow: 3, green: 1, blue: 1 },
        // red: 12 (idx 10, seulement 4 croix) -> ILLÉGAL
        // yellow: rangée verrouillée -> ILLÉGAL
        // green: 6+1=7 (idx 5 <= 4 -> illégal)
        // blue: 6+1=7 (idx 5 <= 8 -> illégal)
      },
      {
        name: 'clôture verte 2 autorisée (>= 5 croix) et bleue légale sur un seul des deux blancs',
        rows: {
          red: [9], // dernier = 11 -> sums 7 et 10 illégales
          yellow: [0, 1, 2, 3, 4], // 5 croix, dernier = 6 -> sum 12 (idx 10) légale
          green: [0, 1, 2, 3, 4], // 5 croix, dernier = 8 -> sum 2 (idx 10) légale
          blue: [6], // dernier = 6 -> sum 4 (idx 8) légale, sum 9 (idx 3) illégale
        },
        lockedRows: { red: false, yellow: false, green: false, blue: false },
        dice: { white1: 1, white2: 6, red: 4, yellow: 6, green: 1, blue: 3 },
      },
    ];

    for (const sc of scenarios) {
      const p0 = createPlayerData(0, 'Maman', 0, null);
      p0.rows = {
        red: [...sc.rows.red],
        yellow: [...sc.rows.yellow],
        green: [...sc.rows.green],
        blue: [...sc.rows.blue],
      };
      const state = makeGameState({
        players: [p0, createPlayerData(1, 'Papa', 1, null)],
        lockedRows: { ...sc.lockedRows },
        dice: { ...sc.dice },
        phase: 'PHASE_1',
      });

      const expectedMoves = getLegalMovesForState(buildAiDecisionState(state, p0, 'PHASE_2'));
      const expectedLegalByRow = new Set(expectedMoves.map((m) => m.row));

      const hints = getActivePlayerColorDiceHints(state);
      const { container, unmount } = render(<ColorDiceIndicator state={state} />);

      for (const rowKey of ROW_KEYS) {
        const hint = hints.find((h) => h.row === rowKey)!;
        const expectedHasLegal = expectedLegalByRow.has(rowKey);
        expect(hint.hasLegalMove, `${sc.name} — ${rowKey}`).toBe(expectedHasLegal);

        const pill = container.querySelector<HTMLElement>(`[data-color-hint="${rowKey}"]`)!;
        expect(pill.dataset.legal, `${sc.name} — DOM ${rowKey}`).toBe(
          expectedHasLegal ? 'true' : 'false',
        );
      }

      unmount();
    }
  });
});
