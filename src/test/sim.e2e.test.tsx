import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../App';
import {
  createInitialGameState,
  createInitialSetupState,
  createSeededRng,
  gameReducer,
  getRowScore,
  getTotalScore,
  rollAllDiceWithRng,
} from '../sim';

describe('Non-régression E2E — partie scriptée de bout en bout', () => {
  it('état initial seedé -> 3 tours -> clôture arbitrée -> scores exacts et fin de partie', () => {
    const setup = createInitialSetupState();
    const rng = createSeededRng(4242);

    // Démarre une partie locale à 2 joueurs (Maman = 0, Papa = 1), Maman commence
    let state = gameReducer(createInitialGameState(), {
      type: 'START_GAME',
      mode: 'LOCAL',
      setupPlayers: setup.players,
      count: 2,
      firstPlayerIdx: 0,
      aiSeed: 4242,
    });

    expect(state.screen).toBe('GAME');
    expect(state.phase).toBe('ROLL');
    expect(state.activePlayerIdx).toBe(0);

    // --- TOUR 1 (actif = Maman) : blancs 2+2=4 (idx 2 en rouge/jaune), rouge=1 (2+1=3), jaune=3 (2+3=5 -> idx 3) ---
    state = gameReducer(state, { type: 'START_ROLL' });
    state = gameReducer(state, {
      type: 'FINISH_ROLL',
      dice: { white1: 2, white2: 2, red: 1, yellow: 3, green: 5, blue: 6 },
    });
    expect(state.phase).toBe('PHASE_1');
    // Maman coche Rouge 4 (idx 2)
    state = gameReducer(state, { type: 'TAP_CELL', row: 'red', idx: 2 });
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' });
    // Papa coche Jaune 4 (idx 2)
    state = gameReducer(state, { type: 'TAP_CELL', row: 'yellow', idx: 2 });
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' });
    expect(state.phase).toBe('PHASE_2');
    // Maman coche Jaune 5 (idx 3 = white1(2) + yellow(3))
    state = gameReducer(state, { type: 'TAP_CELL', row: 'yellow', idx: 3 });
    state = gameReducer(state, { type: 'CONFIRM_PHASE_2' });
    expect(state.activePlayerIdx).toBe(1);
    expect(state.phase).toBe('ROLL');

    // --- TOUR 2 (actif = Papa) : Papa ne coche rien -> prend une pénalité (-5 pts) ---
    const turn2Dice = rollAllDiceWithRng(rng);
    state = gameReducer(state, { type: 'START_ROLL' });
    state = gameReducer(state, { type: 'FINISH_ROLL', dice: turn2Dice });
    // Papa passe Action 1
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' });
    // Maman passe Action 1
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' });
    expect(state.phase).toBe('PHASE_2');
    // Papa passe Action 2 -> coup manqué (-5 pts)
    state = gameReducer(state, { type: 'CONFIRM_PHASE_2' });
    expect(state.players[1].penalties).toBe(1);
    expect(state.activePlayerIdx).toBe(0);

    // --- TOUR 3 (actif = Maman) : Maman et Papa ont tous deux 5 croix en Rouge et visent Rouge 12 (clôture simultanée) ---
    state = {
      ...state,
      players: state.players.map((p) => ({
        ...p,
        rows: { ...p.rows, red: [0, 1, 2, 3, 4] },
      })),
    };
    state = gameReducer(state, { type: 'START_ROLL' });
    state = gameReducer(state, {
      type: 'FINISH_ROLL',
      dice: { white1: 6, white2: 6, red: 2, yellow: 4, green: 1, blue: 1 },
    });
    // Maman (active) coche Rouge 12 (idx 10)
    state = gameReducer(state, { type: 'TAP_CELL', row: 'red', idx: 10 });
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' });
    // Papa coche aussi Rouge 12 (idx 10) -> arbitrage : Maman (lanceur) gagne la clôture
    state = gameReducer(state, { type: 'TAP_CELL', row: 'red', idx: 10 });
    state = gameReducer(state, { type: 'CONFIRM_PHASE_1' });

    expect(state.lockedRows.red).toBe(true);
    expect(state.lockedBy.red).toBe(0);
    expect(state.players[0].locks.red).toBe(true);
    expect(state.players[1].locks.red).toBe(false);
    expect(state.players[1].rows.red).toContain(10); // Papa garde sa croix du 10

    // Vérification exacte des scores après le 3e tour + clôture
    // Maman : Rouge = 6 chiffres + cadenas = 7 croix -> 28 pts ; Jaune = 1 croix (idx 3) -> 1 pt ; 0 pénalité => 29 pts
    expect(getRowScore(state.players[0], 'red')).toBe(28);
    expect(getRowScore(state.players[0], 'yellow')).toBe(1);
    expect(getTotalScore(state.players[0])).toBe(29);

    // Papa : Rouge = 6 chiffres sans cadenas = 6 croix -> 21 pts ; Jaune = 1 croix (idx 2) -> 1 pt ; 1 pénalité (-5) => 17 pts
    expect(getRowScore(state.players[1], 'red')).toBe(21);
    expect(getRowScore(state.players[1], 'yellow')).toBe(1);
    expect(getTotalScore(state.players[1])).toBe(17);

    // Maman termine la partie en clôturant Bleu 2 (idx 10) en Phase 2 -> 2 rangées clôturées !
    state = {
      ...state,
      players: state.players.map((p, i) =>
        i === 0 ? { ...p, rows: { ...p.rows, blue: [0, 1, 2, 3, 4] } } : p,
      ),
      dice: { ...state.dice, white1: 1, white2: 6, blue: 1 }, // 1+1 = 2 (idx 10 en bleu)
    };
    state = gameReducer(state, { type: 'TAP_CELL', row: 'blue', idx: 10 });
    state = gameReducer(state, { type: 'CONFIRM_PHASE_2' });

    expect(state.phase).toBe('GAME_OVER');
    expect(state.victoryReason).toBe('2 rangées clôturées !');
    expect(state.victoryModalOpen).toBe(true);
    // Maman : Rouge 28 + Jaune 1 + Bleu 28 = 57 pts
    expect(getTotalScore(state.players[0])).toBe(57);
  });

  it('flux UI interactif complet en mode Saisie : saisie dés -> coche -> score mis à jour', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);

    await user.click(screen.getByText('Saisie'));
    await user.click(screen.getByText('DÉMARRER LA SAISIE !'));

    // Saisit 3, 4 pour les blancs (somme = 7) et 2, 5, 1, 6 pour les couleurs
    const pickButtons = container.querySelectorAll<HTMLButtonElement>('.manual-die-pick-btn');
    // 6 dés x 6 boutons = 36 boutons : [w1: 0..5, w2: 6..11, red: 12..17, yellow: 18..23, green: 24..29, blue: 30..35]
    await user.click(pickButtons[2]); // white1 = 3
    await user.click(pickButtons[9]); // white2 = 4
    await user.click(pickButtons[13]); // red = 2
    await user.click(pickButtons[22]); // yellow = 5
    await user.click(pickButtons[24]); // green = 1
    await user.click(pickButtons[35]); // blue = 6

    await user.click(container.querySelector<HTMLButtonElement>('#dock-btn-submit-manual-dice')!);

    // En Action 1, la case Rouge 7 (idx 5) est jouable
    const red7 = container.querySelector<HTMLButtonElement>('[data-cell="red:5"]')!;
    expect(red7.disabled).toBe(false);
    await user.click(red7);

    // Score provisoire = 1 pt
    expect(container.querySelector('#sheet-total-score')?.textContent).toBe('1');
    await user.click(container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);

    // Le 2e joueur voit 0 pt et peut passer -> passage en Action 2
    await user.click(container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);
    expect(container.querySelector('#manual-phase-pill-text')?.textContent).toContain('Action 2');
  });
});
