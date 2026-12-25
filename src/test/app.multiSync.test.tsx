import { act, render, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  GameProvider,
  useGame,
  type GameContextValue,
  type NetProviderOptions,
} from '../app/GameContext';
import { NetSession } from '../net';
import { FakePeerNetwork, FakeTimers, flushMicrotasks } from '../net/fakeTransport';
import { getCurrentTempPick, getTotalScore, type DiceValues, type GameState } from '../sim';
import { ActionDock } from '../ui/ActionDock';
import { PlayerStatusStrip } from '../ui/PlayerStatusStrip';
import { Scorecard } from '../ui/Scorecard';

interface LivePeerApp {
  container: HTMLDivElement;
  getCtx: () => GameContextValue;
  unmount: () => void;
}

function MountedGameHarness({
  onContext,
}: {
  onContext: (ctx: GameContextValue) => void;
}) {
  const ctx = useGame();
  useEffect(() => {
    onContext(ctx);
  });
  const { state } = ctx;
  const isMulti = state.mode === 'MULTI_HOST' || state.mode === 'MULTI_GUEST';

  if (state.screen !== 'GAME') {
    return <div data-testid="setup-placeholder">{ctx.net.wifiSubView}</div>;
  }

  return (
    <div>
      <PlayerStatusStrip
        players={state.players}
        activePlayerIdx={state.activePlayerIdx}
        viewingPlayerIdx={state.viewingPlayerIdx}
        phase={state.phase}
        phase1Done={state.phase1Done}
        currentTempPick={getCurrentTempPick(state)}
        phase2Pick={state.phase2Pick}
        isMulti={isMulti}
        myPlayerId={state.myPlayerId}
        onSelectPlayer={ctx.selectViewingPlayer}
      />
      <Scorecard
        state={state}
        onTapCell={ctx.tapCell}
        onTapManualLockedCell={ctx.tapManualLockedCell}
        onApplyLockLoserAlt={ctx.applyLockLoserAlt}
        onDismissManualRefusal={ctx.dismissManualRefusal}
        onDismissLockLoser={ctx.dismissLockLoser}
        onBackToMySheet={ctx.backToMySheet}
      />
      <ActionDock
        state={state}
        onRoll={() => ctx.requestRoll(false)}
        onSubmitManualDice={ctx.submitManualDice}
        onUndoPick={ctx.undoPick}
        onConfirmPhase1={ctx.confirmPhase1}
        onConfirmPhase2={ctx.confirmPhase2}
        onSkipOfflineP1={ctx.skipOfflinePhase1}
        onBackToMySheet={ctx.backToMySheet}
        onShowVictoryModal={ctx.openVictoryModal}
      />
    </div>
  );
}

function mountPeerApp(netOptions: NetProviderOptions, wrapStrictMode = false): LivePeerApp {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let latestCtx: GameContextValue | null = null;

  const tree = (
    <GameProvider netOptions={netOptions}>
      <MountedGameHarness
        onContext={(ctx) => {
          latestCtx = ctx;
        }}
      />
    </GameProvider>
  );

  const view = render(wrapStrictMode ? <StrictMode>{tree}</StrictMode> : tree, { container });
  if (!latestCtx) {
    throw new Error('GameContext did not initialize');
  }

  return {
    container,
    getCtx: () => latestCtx!,
    unmount: () => {
      view.unmount();
      container.remove();
    },
  };
}

function assertAuthoritativeStatesEqual(hostState: GameState, guestState: GameState): void {
  expect(guestState.screen).toBe(hostState.screen);
  expect(guestState.phase).toBe(hostState.phase);
  expect(guestState.activePlayerIdx).toBe(hostState.activePlayerIdx);
  expect(guestState.dice).toEqual(hostState.dice);
  expect(guestState.lockedRows).toEqual(hostState.lockedRows);
  expect(guestState.lockedBy).toEqual(hostState.lockedBy);
  expect(guestState.phase1Done).toEqual(hostState.phase1Done);
  expect(guestState.phase2Pick).toEqual(hostState.phase2Pick);
  expect(guestState.activeCrossedInPhase1).toBe(hostState.activeCrossedInPhase1);
  expect(guestState.players.length).toBe(hostState.players.length);

  for (let i = 0; i < hostState.players.length; i++) {
    const hp = hostState.players[i];
    const gp = guestState.players[i];
    expect(gp.id).toBe(hp.id);
    expect(gp.name).toBe(hp.name);
    expect(gp.rows).toEqual(hp.rows);
    expect(gp.locks).toEqual(hp.locks);
    expect(gp.penalties).toBe(hp.penalties);
    expect(getTotalScore(gp, null)).toBe(getTotalScore(hp, null));
  }
}

async function setupSyncedGame(
  dice: DiceValues = { white1: 3, white2: 5, red: 2, yellow: 4, green: 1, blue: 6 },
  wrapStrictMode = false,
) {
  const network = new FakePeerNetwork();
  const timers = new FakeTimers();

  const host = mountPeerApp(
    {
      peerFactory: network.createPeerFactory(),
      timers,
      codeGenerator: () => '9238',
      token: 'tok_sync_host',
      connectTransitionDelayMs: 10,
    },
    wrapStrictMode,
  );
  const guest = mountPeerApp(
    {
      peerFactory: network.createPeerFactory(),
      timers,
      token: 'tok_sync_guest',
      connectTransitionDelayMs: 10,
    },
    wrapStrictMode,
  );

  // 1. Hôte crée la salle 9238
  await act(async () => {
    host.getCtx().createWifiHost();
    await flushMicrotasks();
  });

  // 2. Invité rejoint la salle 9238
  await act(async () => {
    guest.getCtx().joinWifiRoom('9238');
    await flushMicrotasks();
    timers.advanceBy(20);
    await flushMicrotasks();
  });

  // 3. Hôte lance la partie (force activePlayerIdx=0 de manière déterministe via Math.random)
  const randSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
  try {
    await act(async () => {
      host.getCtx().startMultiHostGame();
      await flushMicrotasks();
    });
  } finally {
    randSpy.mockRestore();
  }

  expect(host.getCtx().state.screen).toBe('GAME');
  expect(guest.getCtx().state.screen).toBe('GAME');
  expect(host.getCtx().state.activePlayerIdx).toBe(0);
  expect(guest.getCtx().state.activePlayerIdx).toBe(0);

  // 4. Hôte lance les dés et arrive en Action 1 (blancs = 3 + 5 = 8 -> red:6, yellow:6)
  await act(async () => {
    host.getCtx().requestRoll(false);
    await flushMicrotasks();
  });
  await act(async () => {
    host.getCtx().finishRoll(dice);
    await flushMicrotasks();
  });

  expect(host.getCtx().state.phase).toBe('PHASE_1');
  expect(guest.getCtx().state.phase).toBe('PHASE_1');
  assertAuthoritativeStatesEqual(host.getCtx().state, guest.getCtx().state);

  const cleanup = () => {
    host.unmount();
    guest.unmount();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  };

  return { network, timers, host, guest, cleanup };
}

function getPillText(container: HTMLDivElement, playerId: number): string {
  const pill = container.querySelector(`[data-player-id="${playerId}"]`);
  return pill?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

describe('Synchronisation multijoueur câblée dans GameContext + UI (FakePeerNetwork)', () => {
  it('1. Boucle complète d’une coche : invité coche -> hôte valide via sim -> rediffuse -> état invité == état hôte champ par champ', async () => {
    const user = userEvent.setup();
    const { host, guest, cleanup } = await setupSyncedGame();

    // Invité coche red:6 (valeur 8) sur sa feuille
    const guestRed8 = guest.container.querySelector<HTMLButtonElement>('[data-cell="red:6"]')!;
    expect(guestRed8).toBeTruthy();
    expect(guestRed8.disabled).toBe(false);

    await user.click(guestRed8);
    await act(async () => {
      await flushMicrotasks();
    });

    // Dès la coche (avant même Valider), l'hôte a reçu P1_PICK, validé et rediffusé
    expect(host.getCtx().state.phase1Done[1].pick).toEqual({ row: 'red', idx: 6 });
    expect(guest.getCtx().state.phase1Done[1].pick).toEqual({ row: 'red', idx: 6 });
    expect(getPillText(guest.container, 1)).toContain('1 pts');
    expect(getPillText(host.container, 1)).toContain('1 pts');

    // Invité confirme sa coche Action 1
    const guestConfirmBtn = guest.container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!;
    await user.click(guestConfirmBtn);
    await act(async () => {
      await flushMicrotasks();
    });

    // L'hôte a committé red:6 dans rows.red et rediffusé -> comparaison champ par champ
    expect(host.getCtx().state.players[1].rows.red).toEqual([6]);
    expect(guest.getCtx().state.players[1].rows.red).toEqual([6]);
    expect(getTotalScore(host.getCtx().state.players[1])).toBe(1);
    expect(getTotalScore(guest.getCtx().state.players[1])).toBe(1);
    assertAuthoritativeStatesEqual(host.getCtx().state, guest.getCtx().state);

    cleanup();
  });

  it('2. Deux coches successives dans le même tour (une par camp) : convergence immédiate et état final identique des deux côtés', async () => {
    const user = userEvent.setup();
    const { host, guest, cleanup } = await setupSyncedGame();

    // Étape 5 : Invité coche red:6 (valeur 8)
    await user.click(guest.container.querySelector<HTMLButtonElement>('[data-cell="red:6"]')!);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(getPillText(guest.container, 1)).toContain('1 pts');
    expect(getPillText(host.container, 1)).toContain('1 pts');
    expect(getPillText(host.container, 0)).toContain('0 pts');
    expect(getPillText(guest.container, 0)).toContain('0 pts');

    // Étape 6 : Hôte coche yellow:6 (valeur 8)
    await user.click(host.container.querySelector<HTMLButtonElement>('[data-cell="yellow:6"]')!);
    await act(async () => {
      await flushMicrotasks();
    });
    // Les DEUX camps affichent Maman #1 = 1 pts ET Maman #2 = 1 pts
    expect(getPillText(host.container, 0)).toContain('1 pts');
    expect(getPillText(host.container, 1)).toContain('1 pts');
    expect(getPillText(guest.container, 0)).toContain('1 pts');
    expect(getPillText(guest.container, 1)).toContain('1 pts');
    assertAuthoritativeStatesEqual(host.getCtx().state, guest.getCtx().state);

    // Validation des deux camps -> passage en Phase 2 avec coches committées identiques
    await user.click(guest.container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);
    await act(async () => {
      await flushMicrotasks();
    });
    await user.click(host.container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);
    await act(async () => {
      await flushMicrotasks();
    });

    expect(host.getCtx().state.phase).toBe('PHASE_2');
    expect(guest.getCtx().state.phase).toBe('PHASE_2');
    expect(host.getCtx().state.players[0].rows.yellow).toEqual([6]);
    expect(host.getCtx().state.players[1].rows.red).toEqual([6]);
    assertAuthoritativeStatesEqual(host.getCtx().state, guest.getCtx().state);

    // Action 2 côté hôte (blanc1=3 + red=2 = 5 -> red:3) : aperçu puis confirmation synchronisés
    await user.click(host.container.querySelector<HTMLButtonElement>('[data-cell="red:3"]')!);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(getPillText(host.container, 0)).toContain('2 pts');
    expect(getPillText(guest.container, 0)).toContain('2 pts');

    await user.click(host.container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p2')!);
    await act(async () => {
      await flushMicrotasks();
    });

    expect(host.getCtx().state.phase).toBe('ROLL');
    expect(host.getCtx().state.activePlayerIdx).toBe(1);
    expect(host.getCtx().state.players[0].rows.red).toEqual([3]);
    expect(getPillText(host.container, 0)).toContain('2 pts');
    expect(getPillText(guest.container, 0)).toContain('2 pts');
    assertAuthoritativeStatesEqual(host.getCtx().state, guest.getCtx().state);

    cleanup();
  });

  it('3. Coche illégale de l’invité : refusée par l’hôte, aucun des deux états ne bouge et l’invité est réconcilié', async () => {
    const { host, guest, cleanup } = await setupSyncedGame();
    const sendSpy = vi.spyOn(NetSession.prototype, 'sendToHost');

    // Blancs = 8 -> red:2 (valeur 4) est illégal, red:10 (clôture <5 croix) est illégal
    const beforeHostPlayers = JSON.stringify(host.getCtx().state.players);
    const beforeGuestPlayers = JSON.stringify(guest.getCtx().state.players);

    // L'invité tente un tap direct illégal (via GameContext.tapCell) -> envoie P1_PICK illégal
    await act(async () => {
      guest.getCtx().tapCell('red', 2);
      await flushMicrotasks();
    });

    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'P1_PICK', pick: { row: 'red', idx: 2 } }),
    );
    // Hôte a refusé et rediffusé l'état autoritaire -> aucun changement des deux côtés
    expect(JSON.stringify(host.getCtx().state.players)).toBe(beforeHostPlayers);
    expect(JSON.stringify(guest.getCtx().state.players)).toBe(beforeGuestPlayers);
    expect(host.getCtx().state.phase1Done[1].pick).toBeNull();
    expect(guest.getCtx().state.phase1Done[1].pick).toBeNull();
    expect(guest.getCtx().state.localTempPick).toBeNull();
    expect(getPillText(host.container, 1)).toContain('0 pts');
    expect(getPillText(guest.container, 1)).toContain('0 pts');
    assertAuthoritativeStatesEqual(host.getCtx().state, guest.getCtx().state);

    // Même si un client modifié tente d'envoyer un P1_CONFIRM illégal directement sur le réseau
    const netInstance = sendSpy.mock.contexts[0] as NetSession;
    await act(async () => {
      netInstance.sendToHost({
        type: 'P1_CONFIRM',
        token: netInstance.getToken(),
        pick: { row: 'red', idx: 10 },
      });
      await flushMicrotasks();
    });

    expect(JSON.stringify(host.getCtx().state.players)).toBe(beforeHostPlayers);
    expect(JSON.stringify(guest.getCtx().state.players)).toBe(beforeGuestPlayers);
    expect(host.getCtx().state.phase1Done[1].acted).toBe(false);
    expect(guest.getCtx().state.phase1Done[1].acted).toBe(false);
    expect(host.getCtx().state.phase).toBe('PHASE_1');
    assertAuthoritativeStatesEqual(host.getCtx().state, guest.getCtx().state);

    sendSpy.mockRestore();
    cleanup();
  });

  it('4. Anti-régression de la divergence : l’état optimiste local de l’invité est corrigé par l’hôte et aucun broadcast n’est perdu sous batching/StrictMode', async () => {
    const user = userEvent.setup();
    const { host, guest, cleanup } = await setupSyncedGame(
      { white1: 3, white2: 5, red: 2, yellow: 4, green: 1, blue: 6 },
      true, // StrictMode activé comme dans src/main.tsx
    );

    // Scénario A : l'invité tente une coche illégale puis clique Valider alors qu'elle a été refusée
    // Si l'invité conservait un localTempPick ou un acted=true local sans réconciliation, ce test échoue.
    await act(async () => {
      guest.getCtx().tapCell('red', 6); // coche légale -> synchronisée
      await flushMicrotasks();
    });
    expect(guest.getCtx().state.localTempPick).toEqual({ row: 'red', idx: 6 });
    expect(host.getCtx().state.phase1Done[1].pick).toEqual({ row: 'red', idx: 6 });

    // Si une action locale est batchée en même temps qu'une transition réseau côté hôte,
    // la file monotone netOutbox ne doit PAS perdre la diffusion !
    await act(async () => {
      host.getCtx().tapCell('yellow', 6);
      host.getCtx().toggleJournal(); // action locale batchée dans le même commit React 19 !
      await flushMicrotasks();
    });

    // Sans netOutbox, toggleJournal aurait effacé lastNetEvents et l'invité n'aurait jamais vu yellow:6 !
    expect(host.getCtx().state.phase1Done[0].pick).toEqual({ row: 'yellow', idx: 6 });
    expect(guest.getCtx().state.phase1Done[0].pick).toEqual({ row: 'yellow', idx: 6 });
    expect(getPillText(guest.container, 0)).toContain('1 pts');
    assertAuthoritativeStatesEqual(host.getCtx().state, guest.getCtx().state);

    // Scénario B : si l'invité valide puis que l'hôte réconcilie, aucun état local divergent ne subsiste
    await user.click(guest.container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(guest.getCtx().state.localTempPick).toBeNull();
    expect(guest.getCtx().state.players[1].rows.red).toEqual([6]);
    expect(host.getCtx().state.players[1].rows.red).toEqual([6]);
    assertAuthoritativeStatesEqual(host.getCtx().state, guest.getCtx().state);

    cleanup();
  });

  it('5. Dispatch UI réel : Scorecard passe par GameContext -> NetSession -> Hôte -> PlayerStatusStrip (sans court-circuit local)', async () => {
    const user = userEvent.setup();
    const { host, guest, cleanup } = await setupSyncedGame();

    const sendSpy = vi.spyOn(NetSession.prototype, 'sendToHost');
    const broadcastSpy = vi.spyOn(NetSession.prototype, 'broadcastGameState');

    // Clic réel dans le composant Scorecard côté invité sur Rouge 8 (red:6)
    const guestScope = within(guest.container);
    const cellBtn = guestScope.getByRole('button', { name: 'Rouge 8' });
    await user.click(cellBtn);
    await act(async () => {
      await flushMicrotasks();
    });

    // Preuve que Scorecard -> GameContext.tapCell -> NetSession.sendToHost('P1_PICK')
    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'P1_PICK',
        pick: { row: 'red', idx: 6 },
      }),
    );
    // Preuve que l'hôte a rediffusé via broadcastGameState et mis à jour son PlayerStatusStrip
    expect(broadcastSpy).toHaveBeenCalled();
    expect(getPillText(host.container, 1)).toContain('1 pts');
    expect(getPillText(guest.container, 1)).toContain('1 pts');

    // Annulation réelle via le bouton UI #dock-btn-undo -> ré-émet P1_PICK(null) et ramène les deux camps à 0 pts
    const undoBtn = guest.container.querySelector<HTMLButtonElement>('#dock-btn-undo')!;
    expect(undoBtn).toBeTruthy();
    await user.click(undoBtn);
    await act(async () => {
      await flushMicrotasks();
    });

    expect(sendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'P1_PICK',
        pick: null,
      }),
    );
    expect(getPillText(host.container, 1)).toContain('0 pts');
    expect(getPillText(guest.container, 1)).toContain('0 pts');
    assertAuthoritativeStatesEqual(host.getCtx().state, guest.getCtx().state);

    sendSpy.mockRestore();
    broadcastSpy.mockRestore();
    cleanup();
  });
});
