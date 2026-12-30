import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  GameProvider,
  useGame,
  type GameContextValue,
  type NetProviderOptions,
} from '../app/GameContext';
import type { PeerConnectionLike, PeerFactory } from '../net';
import { FakePeerNetwork, FakeTimers, flushMicrotasks } from '../net/fakeTransport';
import {
  buildGameStatePayload,
  HISTORY_STORAGE_KEY,
  loadHistory,
  saveHistory,
  type HistoryStore,
  type StorageLike,
} from '../sim';
import { PalmaresPage } from '../ui/PalmaresPage';

/** Test d'intégration : rendus complets d'App + plusieurs tours joués (≈4 s mesurés à vide). */
const TIMEOUT_INTEGRATION_MS = 20000;

function createMemoryStorage(): StorageLike {
  const dump: Record<string, string> = {};
  return {
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(dump, key) ? dump[key] : null;
    },
    setItem(key: string, value: string) {
      dump[key] = value;
    },
  };
}

function ContextProbe({ onContext }: { onContext: (ctx: GameContextValue) => void }) {
  const ctx = useGame();
  useEffect(() => {
    onContext(ctx);
  });
  return null;
}

function mountContextPeer(
  netOptions: NetProviderOptions,
  historyStorage?: StorageLike | null,
) {
  let latest: GameContextValue | null = null;
  const view = render(
    <GameProvider netOptions={netOptions} historyStorage={historyStorage}>
      <ContextProbe
        onContext={(ctx) => {
          latest = ctx;
        }}
      />
    </GameProvider>,
  );
  if (!latest) throw new Error('GameContext not mounted');
  return {
    getCtx: () => latest!,
    rerender: () =>
      view.rerender(
        <GameProvider netOptions={netOptions} historyStorage={historyStorage}>
          <ContextProbe
            onContext={(ctx) => {
              latest = ctx;
            }}
          />
        </GameProvider>,
      ),
    unmount: () => view.unmount(),
  };
}

function playManualTurnPassAll(container: HTMLElement) {
  const picks = container.querySelectorAll<HTMLButtonElement>('.manual-die-pick-btn');
  expect(picks.length).toBeGreaterThanOrEqual(36);
  fireEvent.click(picks[2]); // white1 = 3
  fireEvent.click(picks[9]); // white2 = 4
  fireEvent.click(picks[13]); // red = 2
  fireEvent.click(picks[22]); // yellow = 5
  fireEvent.click(picks[24]); // green = 1
  fireEvent.click(picks[35]); // blue = 6

  fireEvent.click(container.querySelector<HTMLButtonElement>('#dock-btn-submit-manual-dice')!);
  // 2 joueurs : P1 joueur 1 -> passe, P1 joueur 2 -> passe, P2 actif -> passe (pénalité)
  fireEvent.click(container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);
  fireEvent.click(container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);
  fireEvent.click(container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p2')!);
}

describe('Palmarès — enregistrement unique en fin de partie et interface UI', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('1. enregistre une partie terminée une seule fois même après re-rendus successifs, crée une nouvelle ligne au rejeu et ignore un abandon', () => {
    const { container, rerender } = render(<App netOptions={{ peerFactory: null }} />);

    // Démarre une partie Saisie (2 joueurs), puis abandonne en cours -> rien enregistré
    fireEvent.click(container.querySelector<HTMLButtonElement>('#tab-mode-manual')!);
    fireEvent.click(container.querySelector<HTMLButtonElement>('#btn-start-manual')!);
    playManualTurnPassAll(container);

    // Quitter la partie en cours (abandon)
    fireEvent.click(container.querySelector<HTMLButtonElement>('#btn-request-restart')!);
    fireEvent.click(container.querySelector<HTMLButtonElement>('#btn-confirm-yes')!);
    expect(container.querySelector('#setup-screen')).toBeTruthy();
    expect(loadHistory(window.localStorage).games).toHaveLength(0);

    // Nouvelle partie Saisie jusqu'à la fin (7 tours -> 4 pénalités sur le premier joueur)
    fireEvent.click(container.querySelector<HTMLButtonElement>('#tab-mode-manual')!);
    fireEvent.click(container.querySelector<HTMLButtonElement>('#btn-start-manual')!);

    for (let t = 0; t < 8; t += 1) {
      if (container.querySelector('#victory-modal')) break;
      playManualTurnPassAll(container);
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
    fireEvent.click(container.querySelector<HTMLButtonElement>('#btn-play-again-same')!);
    for (let t = 0; t < 8; t += 1) {
      if (container.querySelector('#victory-modal')) break;
      playManualTurnPassAll(container);
    }
    expect(container.querySelector('#victory-modal')).toBeTruthy();

    const afterSecondGame = loadHistory(window.localStorage);
    expect(afterSecondGame.games).toHaveLength(2);
    expect(afterSecondGame.games[0].id).not.toBe(firstId);
  }, TIMEOUT_INTEGRATION_MS);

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

    // Alignement cosmétique : la partie saisie avec « maman » s'affiche « 🏆 Maman » comme dans le classement
    const yesterdayCard = container.querySelector<HTMLElement>('[data-game-record="g-yesterday"]')!;
    expect(yesterdayCard).toBeTruthy();
    expect(yesterdayCard.textContent).toContain('🏆 Maman');
    expect(yesterdayCard.textContent).not.toContain('maman');
  });

  it('4. enregistre aussi la partie côté invité (MULTI_GUEST) dans son localStorage avec les scores de tous les joueurs et sans doublon sur deux GAME_OVER', async () => {
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();
    const hostStorage = createMemoryStorage();
    const hostConnections: PeerConnectionLike[] = [];
    const baseFactory = network.createPeerFactory();
    const hostPeerFactory: PeerFactory = (id, opts) => {
      const peer = baseFactory(id, opts);
      peer.on('connection', (conn) => hostConnections.push(conn));
      return peer;
    };

    // Hôte utilise son stockage dédié, l'invité écrit directement dans window.localStorage
    const host = mountContextPeer(
      {
        peerFactory: hostPeerFactory,
        timers,
        codeGenerator: () => '4821',
        token: 'tok_hist_host',
        connectTransitionDelayMs: 10,
      },
      hostStorage,
    );
    const guest = mountContextPeer({
      peerFactory: baseFactory,
      timers,
      token: 'tok_hist_guest',
      connectTransitionDelayMs: 10,
    });

    await act(async () => {
      host.getCtx().changeNetworkProfileName('Alice');
      guest.getCtx().changeNetworkProfileName('Bob');
    });

    await act(async () => {
      host.getCtx().createWifiHost();
      await flushMicrotasks();
    });

    await act(async () => {
      guest.getCtx().joinWifiRoom('4821');
      await flushMicrotasks();
      timers.advanceBy(20);
      await flushMicrotasks();
    });

    const randSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      await act(async () => {
        host.getCtx().startMultiHostGame();
        await flushMicrotasks();
      });
    } finally {
      randSpy.mockRestore();
    }

    expect(guest.getCtx().state.mode).toBe('MULTI_GUEST');
    const guestGameId = guest.getCtx().state.gameId;
    expect(guestGameId).toBeTruthy();

    // Tour 1 : Bob coche une case en P1 (red:6 -> 1 pt), Alice ne coche rien -> 1re pénalité d'Alice
    // Puis on enchaîne les tours où chacun passe jusqu'à la 4e pénalité d'Alice -> GAME_OVER
    for (let turn = 0; turn < 7; turn += 1) {
      if (host.getCtx().state.phase === 'GAME_OVER') break;
      const roller =
        host.getCtx().state.activePlayerIdx === 0 ? host.getCtx() : guest.getCtx();
      await act(async () => {
        roller.requestRoll(false);
        await flushMicrotasks();
      });
      await act(async () => {
        host
          .getCtx()
          .finishRoll({ white1: 3, white2: 5, red: 2, yellow: 4, green: 1, blue: 6 });
        await flushMicrotasks();
      });
      if (turn === 0) {
        await act(async () => {
          guest.getCtx().tapCell('red', 6);
          await flushMicrotasks();
        });
      }
      await act(async () => {
        host.getCtx().confirmPhase1();
        guest.getCtx().confirmPhase1();
        await flushMicrotasks();
      });
      if (host.getCtx().state.phase === 'PHASE_2') {
        const activeCtx =
          host.getCtx().state.activePlayerIdx === 0 ? host.getCtx() : guest.getCtx();
        await act(async () => {
          activeCtx.confirmPhase2();
          await flushMicrotasks();
        });
      }
    }

    expect(host.getCtx().state.phase).toBe('GAME_OVER');
    expect(guest.getCtx().state.phase).toBe('GAME_OVER');
    expect(guest.getCtx().state.gameId).toBe(guestGameId);

    // L'invité a bien UNE ligne dans son localStorage avec les scores de tous les joueurs
    const guestHistory = loadHistory(window.localStorage);
    expect(guestHistory.games).toHaveLength(1);
    expect(guestHistory.games[0].mode).toBe('WIFI');
    expect(guestHistory.games[0].players).toHaveLength(2);
    expect(guestHistory.games[0].players.map((p) => p.name).sort()).toEqual(['Alice', 'Bob']);
    const bobEntry = guestHistory.games[0].players.find((p) => p.name === 'Bob')!;
    const aliceEntry = guestHistory.games[0].players.find((p) => p.name === 'Alice')!;
    expect(bobEntry.score).toBe(1 - 15); // 1 croix rouge (1 pt) + 3 pénalités (-15) = -14
    expect(aliceEntry.score).toBe(-20); // 4 pénalités = -20
    expect(guestHistory.games[0].winnerName).toBe('Bob');

    // L'hôte a aussi sa propre ligne indépendante dans son stockage
    const hostHistory = loadHistory(hostStorage);
    expect(hostHistory.games).toHaveLength(1);
    expect(hostHistory.games[0].players).toHaveLength(2);

    // Deuxième passage en GAME_OVER pour le même gameId (rediffusion réseau + re-rendus) -> toujours 1 ligne
    expect(hostConnections.length).toBeGreaterThan(0);
    await act(async () => {
      const dupPayload = buildGameStatePayload(
        host.getCtx().state,
        1,
        { kind: 'VICTORY' },
        'WIFI',
        '4821',
      );
      for (const conn of hostConnections) {
        conn.send(dupPayload);
      }
      await flushMicrotasks();
    });
    guest.rerender();

    expect(guest.getCtx().state.gameId).toBe(guestGameId);
    expect(loadHistory(window.localStorage).games).toHaveLength(1);

    host.unmount();
    guest.unmount();
  });

  it('5. conserve le comportement inchangé en partie locale (une ligne en fin de partie) et ignore un état final vide côté invité', async () => {
    // 5a. Partie locale (LOCAL) jusqu'à 4 pénalités -> exactement 1 ligne
    const localPeer = mountContextPeer({ peerFactory: null });
    const randSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      await act(async () => {
        localPeer.getCtx().startGame('LOCAL');
      });
    } finally {
      randSpy.mockRestore();
    }

    for (let turn = 0; turn < 8; turn += 1) {
      if (localPeer.getCtx().state.phase === 'GAME_OVER') break;
      await act(async () => {
        localPeer.getCtx().requestRoll(false);
      });
      await act(async () => {
        localPeer
          .getCtx()
          .finishRoll({ white1: 2, white2: 3, red: 1, yellow: 2, green: 3, blue: 4 });
      });
      await act(async () => {
        localPeer.getCtx().confirmPhase1();
      });
      await act(async () => {
        localPeer.getCtx().confirmPhase1();
      });
      await act(async () => {
        localPeer.getCtx().confirmPhase2();
      });
    }

    expect(localPeer.getCtx().state.phase).toBe('GAME_OVER');
    const afterLocal = loadHistory(window.localStorage);
    expect(afterLocal.games).toHaveLength(1);
    expect(afterLocal.games[0].mode).toBe('LOCAL');
    expect(afterLocal.games[0].players).toHaveLength(2);
    localPeer.unmount();

    // 5b. Un invité qui reçoit un état final vide (players: []) n'enregistre aucune ligne
    window.localStorage.clear();
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();
    const hostStorage = createMemoryStorage();
    const hostConnections: PeerConnectionLike[] = [];
    const baseFactory = network.createPeerFactory();
    const hostPeerFactory: PeerFactory = (id, opts) => {
      const peer = baseFactory(id, opts);
      peer.on('connection', (conn) => hostConnections.push(conn));
      return peer;
    };

    const host = mountContextPeer(
      {
        peerFactory: hostPeerFactory,
        timers,
        codeGenerator: () => '5519',
        token: 'tok_empty_host',
        connectTransitionDelayMs: 10,
      },
      hostStorage,
    );
    const guest = mountContextPeer({
      peerFactory: baseFactory,
      timers,
      token: 'tok_empty_guest',
      connectTransitionDelayMs: 10,
    });

    await act(async () => {
      host.getCtx().createWifiHost();
      await flushMicrotasks();
    });
    await act(async () => {
      guest.getCtx().joinWifiRoom('5519');
      await flushMicrotasks();
      timers.advanceBy(20);
      await flushMicrotasks();
    });

    // Injection directe d'un GAME_STATE GAME_OVER vide (sans joueurs / sans scores) vers l'invité
    expect(hostConnections.length).toBeGreaterThan(0);
    await act(async () => {
      const emptyFinalPayload = {
        type: 'GAME_STATE',
        transport: 'WIFI',
        roomCode: '5519',
        myPlayerId: 1,
        players: [],
        activePlayerIdx: 0,
        phase: 'GAME_OVER',
        dice: { white1: 1, white2: 1, red: 1, yellow: 1, green: 1, blue: 1 },
        lockedRows: { red: false, yellow: false, green: false, blue: false },
        lockedBy: { red: null, yellow: null, green: null, blue: null },
        lockArbitrationNotices: {},
        phase1Done: {},
        activeCrossedInPhase1: false,
        phase2Pick: null,
        victoryReason: 'Partie interrompue',
        journal: [],
        event: { kind: 'VICTORY' },
      };
      for (const conn of hostConnections) {
        conn.send(emptyFinalPayload);
      }
      await flushMicrotasks();
    });

    expect(guest.getCtx().state.phase).toBe('GAME_OVER');
    expect(guest.getCtx().state.players).toHaveLength(0);
    expect(loadHistory(window.localStorage).games).toHaveLength(0);

    host.unmount();
    guest.unmount();
  });
});
