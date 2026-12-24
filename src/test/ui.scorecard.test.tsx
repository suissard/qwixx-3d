import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createInitialGameState, createPlayerData, type GameState } from '../sim';
import { Scorecard } from '../ui/Scorecard';

function makePhase1State(overrides: Partial<GameState> = {}): GameState {
  const p0 = createPlayerData(0, 'Maman', 0);
  const p1 = createPlayerData(1, 'Papa', 1);
  p0.rows.red = [1, 4]; // Rouge 3 et 6 cochés -> rightmost = 4 (chiffre 6)
  p0.rows.yellow = [0, 1, 2, 3, 4]; // 5 croix -> 15 pts, peut clôturer 12 (idx 10)
  p0.penalties = 1; // -5 pts

  return {
    ...createInitialGameState(),
    screen: 'GAME',
    mode: 'LOCAL',
    players: [p0, p1],
    activePlayerIdx: 0,
    viewingPlayerIdx: 0,
    phase: 'PHASE_1',
    dice: { white1: 3, white2: 4, red: 2, yellow: 5, green: 1, blue: 6 }, // blancs = 7
    lockedRows: { red: false, yellow: false, green: true, blue: false },
    lockedBy: { red: null, yellow: null, green: 1, blue: null },
    phase1Order: [0, 1],
    phase1Done: { 0: { acted: false, pick: null }, 1: { acted: false, pick: null } },
    ...overrides,
  };
}

describe('Composant Scorecard (feuille de score et désactivation des cases illégales)', () => {
  it('affiche les scores par rangée, le total exact et désactive toutes les cases illégales', async () => {
    const user = userEvent.setup();
    const onTapCell = vi.fn();
    const state = makePhase1State();

    const { container } = render(
      <Scorecard
        state={state}
        onTapCell={onTapCell}
        onTapManualLockedCell={vi.fn()}
        onApplyLockLoserAlt={vi.fn()}
        onDismissManualRefusal={vi.fn()}
        onDismissLockLoser={vi.fn()}
      />,
    );

    // Score : rouge 2 croix (3) + jaune 5 croix (15) - 1 pénalité (-5) = 13
    expect(container.querySelector('#sheet-total-score')?.textContent).toBe('13');
    expect(container.querySelector('[data-row-score="red"]')?.textContent).toContain('3');
    expect(container.querySelector('[data-row-score="yellow"]')?.textContent).toContain('15');
    expect(screen.getByText(/Verrouillée par Papa/)).toBeTruthy();

    // Blancs = 7 -> idx 5 en rouge (droite de 4 -> légal), idx 5 en jaune (droite de 4 -> légal),
    // idx 5 en vert (rangée fermée -> illégal !), idx 5 en bleu (légal)
    const red7 = container.querySelector<HTMLButtonElement>('[data-cell="red:5"]')!;
    const red4 = container.querySelector<HTMLButtonElement>('[data-cell="red:2"]')!;
    const red12 = container.querySelector<HTMLButtonElement>('[data-cell="red:10"]')!;
    const green7 = container.querySelector<HTMLButtonElement>('[data-cell="green:5"]')!;
    const yellow7 = container.querySelector<HTMLButtonElement>('[data-cell="yellow:5"]')!;
    const blue7 = container.querySelector<HTMLButtonElement>('[data-cell="blue:5"]')!;

    expect(red7.disabled).toBe(false);
    expect(yellow7.disabled).toBe(false);
    expect(blue7.disabled).toBe(false);
    expect(red4.disabled).toBe(true); // À gauche du rightmost
    expect(red12.disabled).toBe(true); // Somme ≠ 12 et < 5 croix
    expect(green7.disabled).toBe(true); // Rangée verte clôturée

    await user.click(red4);
    await user.click(green7);
    expect(onTapCell).not.toHaveBeenCalled();

    await user.click(red7);
    expect(onTapCell).toHaveBeenCalledTimes(1);
    expect(onTapCell.mock.calls[0][0]).toBe('red');
    expect(onTapCell.mock.calls[0][1]).toBe(5);
  });

  it('refuse la dernière case (idx 10) avec < 5 croix même si la somme des blancs = 12', () => {
    const state = makePhase1State({
      dice: { white1: 6, white2: 6, red: 2, yellow: 3, green: 4, blue: 5 },
    });

    const { container } = render(
      <Scorecard
        state={state}
        onTapCell={vi.fn()}
        onTapManualLockedCell={vi.fn()}
        onApplyLockLoserAlt={vi.fn()}
        onDismissManualRefusal={vi.fn()}
        onDismissLockLoser={vi.fn()}
      />,
    );

    // Rouge n'a que 2 croix -> 12 (idx 10) doit être désactivé
    expect(container.querySelector<HTMLButtonElement>('[data-cell="red:10"]')!.disabled).toBe(true);
    // Jaune a 5 croix -> 12 (idx 10) doit être activé
    expect(container.querySelector<HTMLButtonElement>('[data-cell="yellow:10"]')!.disabled).toBe(
      false,
    );
  });
});
