import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../App';

describe('Menu d’accueil En ligne, verrouillage du défilement mobile et page Historique', () => {
  it('1. rend les modes dans l’ordre DOM exact : En ligne (pleine largeur) puis LAN, Local, Saisie', () => {
    const { container } = render(<App netOptions={{ peerFactory: null }} />);

    const tabButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('#setup-mode-tabs button[id^="tab-mode-"]'),
    );

    expect(tabButtons.map((b) => b.id)).toEqual([
      'tab-mode-wifi',
      'tab-mode-offline',
      'tab-mode-local',
      'tab-mode-manual',
    ]);

    const labels = tabButtons.map((b) => {
      const spans = b.querySelectorAll('span');
      return (spans[spans.length - 1]?.textContent || '').trim();
    });
    expect(labels).toEqual(['En ligne', 'LAN', 'Local', 'Saisie']);

    // Le bouton « En ligne » occupe toute la largeur, les 3 suivants forment une rangée de 3
    expect(tabButtons[0].className).toContain('w-full');
    const secondaryRow = tabButtons[1].parentElement;
    expect(secondaryRow?.className).toContain('grid-cols-3');
    expect(secondaryRow?.contains(tabButtons[2])).toBe(true);
    expect(secondaryRow?.contains(tabButtons[3])).toBe(true);
  });

  it('2. active le mode « En ligne » par défaut et monte son panneau dès le chargement', async () => {
    const user = userEvent.setup();
    const { container } = render(<App netOptions={{ peerFactory: null }} />);

    const onlineBtn = container.querySelector<HTMLButtonElement>('#tab-mode-wifi')!;
    const localBtn = container.querySelector<HTMLButtonElement>('#tab-mode-local')!;
    expect(onlineBtn.getAttribute('aria-pressed')).toBe('true');
    expect(localBtn.getAttribute('aria-pressed')).toBe('false');

    expect(container.querySelector('#setup-wifi-panel')).toBeTruthy();
    expect(container.querySelector('#setup-local-panel')).toBeNull();
    expect(screen.getByText(/Créer une salle \(Code & QR\)/i)).toBeTruthy();

    // Basculer sur Local met bien à jour aria-pressed de façon cohérente
    await user.click(localBtn);
    expect(onlineBtn.getAttribute('aria-pressed')).toBe('false');
    expect(localBtn.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('#setup-local-panel')).toBeTruthy();
    expect(container.querySelector('#setup-wifi-panel')).toBeNull();
  });

  it('3. n’affiche pas le journal par défaut en jeu, puis le bouton « Historique » l’ouvre et le referme', async () => {
    const user = userEvent.setup();
    const { container } = render(<App netOptions={{ peerFactory: null }} />);

    // Démarre une partie en mode Saisie (pas besoin de WebGL)
    await user.click(container.querySelector<HTMLButtonElement>('#tab-mode-manual')!);
    await user.click(container.querySelector<HTMLButtonElement>('#btn-start-manual')!);

    expect(container.querySelector('#game-screen')).toBeTruthy();
    expect(container.querySelector('#game-journal-page')).toBeNull();
    expect(container.querySelector('#game-journal-section')).toBeNull();
    expect(container.querySelector('#game-journal-list')).toBeNull();

    // Ouvre la page Historique depuis l'en-tête de jeu
    const historyBtn = screen.getByRole('button', { name: /Historique/i });
    await user.click(historyBtn);

    expect(container.querySelector('#game-screen')).toBeNull();
    expect(container.querySelector('#game-journal-page')).toBeTruthy();
    expect(container.querySelector('#game-journal-section')).toBeTruthy();
    expect(container.querySelector('#game-journal-list')).toBeTruthy();
    expect(screen.getByText(/commence la partie !/i)).toBeTruthy();

    // Retour en jeu
    const closeBtn = screen.getByRole('button', { name: /Retour/i });
    await user.click(closeBtn);

    expect(container.querySelector('#game-journal-page')).toBeNull();
    expect(container.querySelector('#game-journal-list')).toBeNull();
    expect(container.querySelector('#game-screen')).toBeTruthy();
  });

  it('4. dote le conteneur du journal de son propre défilement sans overflow-hidden sur ses ancêtres', async () => {
    const user = userEvent.setup();
    const { container } = render(<App netOptions={{ peerFactory: null }} />);

    await user.click(container.querySelector<HTMLButtonElement>('#tab-mode-manual')!);
    await user.click(container.querySelector<HTMLButtonElement>('#btn-start-manual')!);
    await user.click(screen.getByRole('button', { name: /Historique/i }));

    const list = container.querySelector<HTMLElement>('#game-journal-list')!;
    expect(list).toBeTruthy();
    expect(list.className).toMatch(/overflow-y-(auto|scroll)/);
    expect(list.className).toContain('min-h-0');

    // Aucun ancêtre de la page Historique ne doit porter overflow-hidden
    let ancestor: HTMLElement | null = list.parentElement;
    while (ancestor && ancestor !== container) {
      expect(ancestor.className).not.toContain('overflow-hidden');
      ancestor = ancestor.parentElement;
    }
  });

  it('5. borne la hauteur des coquilles racines à 100dvh avec overflow-hidden et zones internes défilables', async () => {
    const user = userEvent.setup();
    const { container } = render(<App netOptions={{ peerFactory: null }} />);

    // Coquille d'accueil
    const setupShell = container.querySelector<HTMLElement>('#setup-screen')!;
    expect(setupShell).toBeTruthy();
    expect(setupShell.className).toContain('h-[100dvh]');
    expect(setupShell.className).toContain('viewport-shell');
    expect(setupShell.className).toContain('overflow-hidden');

    const modePanel = container.querySelector<HTMLElement>('#setup-mode-panel')!;
    expect(modePanel).toBeTruthy();
    expect(modePanel.className).toMatch(/overflow-y-(auto|scroll)/);
    expect(modePanel.className).toContain('min-h-0');

    // Liste de joueurs bornée en mode Local
    await user.click(container.querySelector<HTMLButtonElement>('#tab-mode-local')!);
    const playerList = container.querySelector<HTMLElement>('#player-inputs-list')!;
    expect(playerList).toBeTruthy();
    expect(playerList.className).toMatch(/overflow-y-(auto|scroll)/);

    // Coquille de jeu
    await user.click(container.querySelector<HTMLButtonElement>('#tab-mode-manual')!);
    await user.click(container.querySelector<HTMLButtonElement>('#btn-start-manual')!);

    const gameShell = container.querySelector<HTMLElement>('#game-screen')!;
    expect(gameShell).toBeTruthy();
    expect(gameShell.className).toContain('h-[100dvh]');
    expect(gameShell.className).toContain('viewport-shell');
    expect(gameShell.className).toContain('overflow-hidden');

    const gameBody = container.querySelector<HTMLElement>('#game-screen-body')!;
    expect(gameBody).toBeTruthy();
    expect(gameBody.className).toMatch(/overflow-y-(auto|scroll)/);
    expect(gameBody.className).toContain('min-h-0');
  });
});
