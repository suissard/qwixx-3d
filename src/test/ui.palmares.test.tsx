import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import {
  HISTORY_STORAGE_KEY,
  loadHistory,
  saveHistory,
  type HistoryStore,
} from '../sim';
import { PalmaresPage } from '../ui/PalmaresPage';

async function playManualTurnPassAll(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement,
) {
  const picks = container.querySelectorAll<HTMLButtonElement>('.manual-die-pick-btn');
  expect(picks.length).toBeGreaterThanOrEqual(36);
  await user.click(picks[2]); // white1 = 3
  await user.click(picks[9]); // white2 = 4
  await user.click(picks[13]); // red = 2
  await user.click(picks[22]); // yellow = 5
  await user.click(picks[24]); // green = 1
  await user.click(picks[35]); // blue = 6

  await user.click(container.querySelector<HTMLButtonElement>('#dock-btn-submit-manual-dice')!);
  // 2 joueurs : P1 joueur 1 -> passe, P1 joueur 2 -> passe, P2 actif -> passe (pénalité)
  await user.click(container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);
  await user.click(container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);
  await user.click(container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p2')!);
}

describe('Palmarès — enregistrement unique en fin de partie et interface UI', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('1. enregistre une partie terminée une seule fois même après re-rendus successifs, crée une nouvelle ligne au rejeu et ignore un abandon', async () => {
    const user = userEvent.setup();
    const { container, rerender } = render(<App netOptions={{ peerFactory: null }} />);

    // Démarre une partie Saisie (2 joueurs), puis abandonne en cours -> rien enregistré
    await user.click(container.querySelector<HTMLButtonElement>('#tab-mode-manual')!);
    await user.click(container.querySelector<HTMLButtonElement>('#btn-start-manual')!);
    await playManualTurnPassAll(user, container);

    // Quitter la partie en cours (abandon)
    await user.click(container.querySelector<HTMLButtonElement>('#btn-restart-game')!);
    await user.click(container.querySelector<HTMLButtonElement>('#btn-confirm-quit')!);
    expect(loadHistory(window.localStorage).games).toHaveLength(0);

    // Nouvelle partie Saisie jusqu'à la fin (7 tours -> 4 pénalités sur le premier joueur)
    await user.click(container.querySelector<HTMLButtonElement>('#tab-mode-manual')!);
    await user.click(container.querySelector<HTMLButtonElement>('#btn-start-manual')!);

    for (let t = 0; t < 8; t += 1) {
      if (container.querySelector('#victory-modal')) break;
      await playManualTurnPassAll(user, container);
    }

    expect(container.querySelector('#victory-modal')).toBeTruthy();

    // Deux re-rendus successifs de l'écran de fin ne doivent pas dupliquer la ligne
    rerender(<App netOptions={{ peerFactory: null }} />);
    rerender(<App netOptions={{ peerFactory: null }} />);

    const afterFirstGame = loadHistory(window.localStorage);
    expect(afterFirstGame.games).toHaveLength(1);
    const firstId = afterFirstGame.games[0].id;
    expect(afterFirstGame.games[0].mode).toBe('MANUAL');

    // Rejouer avec les mêmes joueurs et terminer une 2e partie -> nouvelle ligne (nouvel id)
    await user.click(container.querySelector<HTMLButtonElement>('#btn-play-again-same')!);
    for (let t = 0; t < 8; t += 1) {
      if (container.querySelector('#victory-modal')) break;
      await playManualTurnPassAll(user, container);
    }
    expect(container.querySelector('#victory-modal')).toBeTruthy();

    const afterSecondGame = loadHistory(window.localStorage);
    expect(afterSecondGame.games).toHaveLength(2);
    expect(afterSecondGame.games[0].id).not.toBe(firstId);
  });

  it('2. affiche l’état vide explicite puis s’ouvre depuis l’accueil et depuis l’Historique de partie', async () => {
    const user = userEvent.setup();
    const { container } = render(<App netOptions={{ peerFactory: null }} />);

    // Accès depuis l'accueil
    const openFromSetup = container.querySelector<HTMLButtonElement>('#btn-open-palmares-setup')!;
    expect(openFromSetup).toBeTruthy();
    await user.click(openFromSetup);

    expect(container.querySelector('#palmares-page')).toBeTruthy();
    expect(screen.getByText(/Aucune partie enregistrée pour l'instant/i)).toBeTruthy();

    // Conteneur défilant propre sans ancêtre overflow-hidden
    const content = container.querySelector<HTMLElement>('#palmares-content')!;
    expect(content).toBeTruthy();
    expect(content.className).toMatch(/overflow-y-(auto|scroll)/);
    expect(content.className).toContain('min-h-0');
    let ancestor: HTMLElement | null = content.parentElement;
    while (ancestor && ancestor !== container) {
      expect(ancestor.className).not.toContain('overflow-hidden');
      ancestor = ancestor.parentElement;
    }

    // Retour à l'accueil
    await user.click(container.querySelector<HTMLButtonElement>('#btn-close-palmares')!);
    expect(container.querySelector('#setup-screen')).toBeTruthy();

    // Accès depuis la page Historique de partie
    await user.click(container.querySelector<HTMLButtonElement>('#tab-mode-manual')!);
    await user.click(container.querySelector<HTMLButtonElement>('#btn-start-manual')!);
    await user.click(screen.getByRole('button', { name: /Historique/i }));
    expect(container.querySelector('#game-journal-page')).toBeTruthy();

    const openFromJournal = container.querySelector<HTMLButtonElement>('#btn-open-palmares-journal')!;
    expect(openFromJournal).toBeTruthy();
    await user.click(openFromJournal);
    expect(container.querySelector('#palmares-page')).toBeTruthy();

    // Retour vers l'Historique de partie
    await user.click(container.querySelector<HTMLButtonElement>('#btn-close-palmares')!);
    expect(container.querySelector('#game-journal-page')).toBeTruthy();
  });

  it('3. rend le classement trié, la synthèse et des dates lisibles sans ISO brut', () => {
    const now = new Date(2026, 11, 28, 19, 0, 0).getTime();
    const store: HistoryStore = {
      version: 1,
      games: [
        {
          id: 'g-today',
          endedAt: new Date(2026, 11, 28, 15, 30, 0).getTime(),
          mode: 'WIFI',
          players: [
            { name: 'Maman', emoji: '🦊', score: 72, rank: 1 },
            { name: 'Papa', emoji: '🐼', score: 54, rank: 2 },
          ],
          winnerName: 'Maman',
          rounds: 12,
        },
        {
          id: 'g-yesterday',
          endedAt: new Date(2026, 11, 27, 20, 0, 0).getTime(),
          mode: 'LOCAL',
          players: [
            { name: 'maman', emoji: '🦊', score: 65, rank: 1 },
            { name: 'Léo', emoji: '🦁', score: 61, rank: 2 },
          ],
          winnerName: 'maman',
          rounds: 11,
        },
        {
          id: 'g-older',
          endedAt: new Date(2026, 11, 23, 18, 0, 0).getTime(),
          mode: 'MANUAL',
          players: [
            { name: 'Papa', emoji: '🐼', score: 68, rank: 1 },
            { name: 'Léo', emoji: '🦁', score: 68, rank: 1 },
          ],
          winnerName: null,
        },
      ],
    };

    saveHistory(store, window.localStorage);
    expect(window.localStorage.getItem(HISTORY_STORAGE_KEY)).toBeTruthy();

    const { container } = render(
      <PalmaresPage history={store} now={now} onClose={() => {}} />,
    );

    // Synthèse
    expect(container.querySelector('#palmares-total-games')?.textContent?.trim()).toBe('3');
    expect(container.querySelector('#palmares-top-winner')?.textContent).toContain('Maman');
    expect(container.querySelector('#palmares-top-winner')?.textContent).toContain('2 victoires');

    // Ordre du tableau : Maman (2 victoires), puis Léo (0 victoire, 129 pts), puis Papa (0 victoire, 122 pts)
    const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('#palmares-standings tbody tr'));
    expect(rows.map((r) => r.dataset.standingRow)).toEqual(['maman', 'léo', 'papa']);

    // Dates lisibles, aucune date ISO (YYYY-MM-DD)
    const recentText = container.querySelector('#palmares-recent-games')?.textContent || '';
    expect(recentText).toMatch(/aujourd'hui/i);
    expect(recentText).toMatch(/hier/i);
    expect(recentText).toContain('23/12');
    expect(recentText).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(recentText).toContain('Égalité');
  });
});
