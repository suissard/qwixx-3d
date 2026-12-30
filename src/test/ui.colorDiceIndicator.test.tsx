import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  buildAiDecisionState,
  createInitialGameState,
  createPlayerData,
  getActivePlayerColorDiceHints,
  getLegalMovesForState,
  ROW_KEYS,
  shouldShowColorDiceIndicator,
  type DiceValues,
  type GameState,
} from '../sim';
import { ColorDiceIndicator } from '../ui/ColorDiceIndicator';
import { Scorecard } from '../ui/Scorecard';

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

function renderScorecard(state: GameState, onTapCell = vi.fn()) {
  return {
    onTapCell,
    ...render(
      <Scorecard
        state={state}
        onTapCell={onTapCell}
        onTapManualLockedCell={vi.fn()}
        onApplyLockLoserAlt={vi.fn()}
        onDismissManualRefusal={vi.fn()}
        onDismissLockLoser={vi.fn()}
      />,
    ),
  };
}

function getMarkedColorHintKeys(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>('[data-color-hint-cell="true"]'),
  )
    .map((el) => el.dataset.cell || '')
    .sort();
}

describe('Repères couleur sur la feuille (Scorecard) et règles LOCAL / MULTI', () => {
  it('1. en mode LOCAL avec joueur actif ≠ joueur consulté, l’indicateur et les repères sont calculés pour le joueur actif', () => {
    const p0 = createPlayerData(0, 'Maman', 0, null);
    const p1 = createPlayerData(1, 'Papa', 1, null);
    // Maman a déjà dépassé toutes les petites valeurs rouges et jaunes
    p0.rows.red = [8]; // 10
    p0.rows.yellow = [8]; // 10
    // Papa (joueur actif) a une feuille presque vierge mais bleu déjà avancé
    p1.rows.red = [];
    p1.rows.yellow = [];
    p1.rows.blue = [8]; // 4 -> sommes 7 et 9 (idx 5, 3) illégales pour Papa

    const stateViewingOther = makeGameState({
      mode: 'LOCAL',
      myPlayerId: 0,
      players: [p0, p1],
      activePlayerIdx: 1, // Papa est actif
      viewingPlayerIdx: 0, // On consulte la fiche de Maman
      phase: 'PHASE_1',
      dice: { white1: 2, white2: 4, red: 3, yellow: 5, green: 2, blue: 5 },
      // Pour Papa : red -> 5,7 (légaux) ; yellow -> 7,9 (légaux) ; green -> 4,6 (légaux) ; blue -> 7,9 (illégaux car idx <= 8)
      // Pour Maman : red -> 5,7 (illégaux car idx <= 8) ; blue -> 7,9 (légaux)
    });

    expect(shouldShowColorDiceIndicator(stateViewingOther)).toBe(true);

    const expectedActiveMoves = getLegalMovesForState(
      buildAiDecisionState(stateViewingOther, p1, 'PHASE_2'),
    );
    const expectedActiveKeys = expectedActiveMoves.map((m) => `${m.row}:${m.idx}`).sort();
    const hints = getActivePlayerColorDiceHints(stateViewingOther);
    const hintKeys = hints.flatMap((h) => h.legalIdxs.map((idx) => `${h.row}:${idx}`)).sort();
    expect(hintKeys).toEqual(expectedActiveKeys);

    // L'indicateur du haut reste affiché pour le joueur actif (Papa) même si on consulte Maman
    const { container: indContainer } = render(<ColorDiceIndicator state={stateViewingOther} />);
    expect(indContainer.querySelector('#color-dice-indicator')).toBeTruthy();
    expect(indContainer.querySelector<HTMLElement>('[data-color-hint="red"]')?.dataset.legal).toBe(
      'true',
    );
    expect(indContainer.querySelector<HTMLElement>('[data-color-hint="blue"]')?.dataset.legal).toBe(
      'false',
    );

    // La fiche consultée (Maman, non active) ne reçoit pas les repères Action 2 de Papa
    const { container: otherSheet } = renderScorecard(stateViewingOther);
    expect(getMarkedColorHintKeys(otherSheet)).toEqual([]);

    // Sur la fiche du joueur actif (Papa, player 1 ≠ myPlayerId 0), les repères correspondent exactement à Papa
    const stateViewingActive = { ...stateViewingOther, viewingPlayerIdx: 1 };
    const { container: activeSheet } = renderScorecard(stateViewingActive);
    expect(getMarkedColorHintKeys(activeSheet)).toEqual(expectedActiveKeys);
  });

  it('2. en mode LOCAL lorsque c’est au bot de jouer, ni indicateur ni repères ne s’affichent', () => {
    const p0 = createPlayerData(0, 'Maman', 0, null);
    const bot = createPlayerData(1, 'Nova', 1, null, { isBot: true, botLevel: 'medium' });

    const stateBotActive = makeGameState({
      mode: 'LOCAL',
      players: [p0, bot],
      activePlayerIdx: 1,
      viewingPlayerIdx: 1,
      phase: 'PHASE_1',
    });

    expect(shouldShowColorDiceIndicator(stateBotActive)).toBe(false);

    const { container: indContainer } = render(<ColorDiceIndicator state={stateBotActive} />);
    expect(indContainer.querySelector('#color-dice-indicator')).toBeNull();

    const { container: sheetContainer } = renderScorecard(stateBotActive);
    expect(getMarkedColorHintKeys(sheetContainer)).toEqual([]);
    expect(sheetContainer.querySelectorAll('[data-color-hint-frame]').length).toBe(0);
  });

  it('3. en mode MULTI_GUEST avec joueur actif ≠ moi, rien ne s’affiche (ni indicateur ni repères)', () => {
    const p0 = createPlayerData(0, 'Hôte', 0, 'tok-0');
    const p1 = createPlayerData(1, 'Invité', 1, 'tok-1');

    const guestStateOwnSheet = makeGameState({
      mode: 'MULTI_GUEST',
      myPlayerId: 1,
      players: [p0, p1],
      activePlayerIdx: 0, // L'hôte est actif, pas moi (id 1)
      viewingPlayerIdx: 1,
      phase: 'PHASE_1',
    });

    expect(shouldShowColorDiceIndicator(guestStateOwnSheet)).toBe(false);

    const { container: indContainer } = render(<ColorDiceIndicator state={guestStateOwnSheet} />);
    expect(indContainer.querySelector('#color-dice-indicator')).toBeNull();

    const { container: ownSheet } = renderScorecard(guestStateOwnSheet);
    expect(getMarkedColorHintKeys(ownSheet)).toEqual([]);

    // Même en consultant la fiche de l'adversaire actif (peek), aucun indice n'apparaît
    const guestPeekingActive = { ...guestStateOwnSheet, viewingPlayerIdx: 0 };
    const { container: peekSheet } = renderScorecard(guestPeekingActive);
    expect(getMarkedColorHintKeys(peekSheet)).toEqual([]);
    expect(peekSheet.querySelectorAll('[data-color-hint-frame]').length).toBe(0);
  });

  it('4. les cases marquées sur la feuille sont exactement celles de getLegalMovesForState(..., PHASE_2) et restent inertes', async () => {
    const user = userEvent.setup();
    const p0 = createPlayerData(0, 'Maman', 0, null);
    p0.rows.red = [0, 2]; // 2 et 4 cochés -> rightmost = 2
    p0.rows.yellow = [0, 1, 2, 3, 4]; // 5 croix -> 12 (idx 10) autorisé !
    p0.rows.green = [0, 1, 2, 3]; // 4 croix seulement -> 2 (idx 10) interdit !
    p0.rows.blue = [7]; // 5 coché -> rightmost = 7

    const state = makeGameState({
      mode: 'LOCAL',
      players: [p0, createPlayerData(1, 'Papa', 1, null)],
      activePlayerIdx: 0,
      viewingPlayerIdx: 0,
      phase: 'PHASE_1',
      dice: { white1: 1, white2: 6, red: 2, yellow: 6, green: 1, blue: 2 },
      // whiteSum = 7
      // red: 3 (idx 1 <= 2 illégal), 8 (idx 6 légal)
      // yellow: 7 (idx 5 légal, aussi whiteSum), 12 (idx 10 légal car 5 croix)
      // green: 2 (idx 10 < 5 croix illégal), 7 (idx 5 légal)
      // blue: 3 (idx 9 légal), 8 (idx 4 <= 7 illégal)
    });

    const expectedKeys = getLegalMovesForState(buildAiDecisionState(state, p0, 'PHASE_2'))
      .map((m) => `${m.row}:${m.idx}`)
      .sort();
    expect(expectedKeys.length).toBeGreaterThan(0);

    const { container, onTapCell } = renderScorecard(state);
    expect(getMarkedColorHintKeys(container)).toEqual(expectedKeys);

    // Une case uniquement repérée en Action 2 (red:6 = Rouge 8, ≠ whiteSum 7) reste disabled et non cliquable
    const red8 = container.querySelector<HTMLButtonElement>('[data-cell="red:6"]')!;
    expect(red8.dataset.colorHintCell).toBe('true');
    expect(red8.disabled).toBe(true);
    const frame = red8.querySelector<HTMLElement>('[data-color-hint-frame="red"]');
    expect(frame).toBeTruthy();
    expect(frame?.className).toContain('border-dashed');
    expect(frame?.className).toContain('bg-transparent');
    expect(frame?.className).toContain('border-red-600/50');

    await user.click(red8);
    expect(onTapCell).not.toHaveBeenCalled();

    // Cas sans aucune case atteignable : 0 repère, aucune erreur
    const emptyP0 = createPlayerData(0, 'Maman', 0, null);
    emptyP0.rows = { red: [9], yellow: [9], green: [9], blue: [9] };
    const noHintState = makeGameState({
      players: [emptyP0, createPlayerData(1, 'Papa', 1, null)],
      dice: { white1: 2, white2: 3, red: 3, yellow: 3, green: 3, blue: 3 },
    });
    const { container: noHintContainer } = renderScorecard(noHintState);
    expect(getMarkedColorHintKeys(noHintContainer)).toEqual([]);
  });

  it('5. une case déjà cochée et une rangée clôturée ne reçoivent aucun repère', () => {
    const p0 = createPlayerData(0, 'Maman', 0, null);
    p0.rows.red = [5]; // Rouge 7 déjà coché
    p0.rows.yellow = [];
    p0.rows.green = [];
    p0.rows.blue = [];

    const state = makeGameState({
      players: [p0, createPlayerData(1, 'Papa', 1, null)],
      activePlayerIdx: 0,
      viewingPlayerIdx: 0,
      phase: 'PHASE_1',
      dice: { white1: 3, white2: 5, red: 4, yellow: 2, green: 3, blue: 1 },
      // red: 3+4=7 (idx 5 DÉJÀ COCHÉ -> interdit), 5+4=9 (idx 7 légal)
      // green: rangée clôturée -> aucun repère malgré 6 et 8
      lockedRows: { red: false, yellow: false, green: true, blue: false },
      lockedBy: { red: null, yellow: null, green: 1, blue: null },
    });

    const { container } = renderScorecard(state);

    // Case déjà cochée (red:5) : aucun repère
    const crossedRed7 = container.querySelector<HTMLElement>('[data-cell="red:5"]')!;
    expect(crossedRed7.dataset.colorHintCell).toBeUndefined();
    expect(crossedRed7.querySelector('[data-color-hint-frame]')).toBeNull();

    // Case légale plus à droite sur rouge (red:7 = 9) : repère présent
    expect(container.querySelector<HTMLElement>('[data-cell="red:7"]')?.dataset.colorHintCell).toBe(
      'true',
    );

    // Rangée verte clôturée : aucun repère sur aucune case de la rangée
    const greenRow = container.querySelector<HTMLElement>('[data-row="green"]')!;
    expect(greenRow.querySelectorAll('[data-color-hint-cell="true"]').length).toBe(0);
    expect(greenRow.querySelectorAll('[data-color-hint-frame]').length).toBe(0);
  });

  it('6. le repère disparaît en Action 2 et hors lancer (ROLL, ROLLING, MANUAL_INPUT, GAME_OVER)', () => {
    const base = makeGameState({ phase: 'PHASE_1' });
    const { container, rerender } = renderScorecard(base);

    expect(getMarkedColorHintKeys(container).length).toBeGreaterThan(0);

    const nonHintPhases: Array<Partial<GameState>> = [
      { phase: 'PHASE_2' },
      { phase: 'ROLL' },
      { phase: 'ROLLING' },
      { mode: 'MANUAL', phase: 'MANUAL_INPUT' },
      { phase: 'GAME_OVER' },
    ];

    for (const patch of nonHintPhases) {
      rerender(
        <Scorecard
          state={{ ...base, ...patch }}
          onTapCell={vi.fn()}
          onTapManualLockedCell={vi.fn()}
          onApplyLockLoserAlt={vi.fn()}
          onDismissManualRefusal={vi.fn()}
          onDismissLockLoser={vi.fn()}
        />,
      );
      expect(getMarkedColorHintKeys(container), `phase ${patch.phase}`).toEqual([]);
      expect(
        container.querySelectorAll('[data-color-hint-frame]').length,
        `frames phase ${patch.phase}`,
      ).toBe(0);
    }
  });
});
