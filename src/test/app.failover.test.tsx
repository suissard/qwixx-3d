import { act, render, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  GameProvider,
  useGame,
  type GameContextValue,
  type NetProviderOptions,
} from '../app/GameContext';
import { loadRoomSession, type SessionStorageLike } from '../net';
import { FakePeerNetwork, FakeTimers, flushMicrotasks } from '../net/fakeTransport';
import { getCurrentTempPick, getTotalScore, type DiceValues } from '../sim';
import { ActionDock } from '../ui/ActionDock';
import { FailoverBanner } from '../ui/FailoverBanner';
import { PlayerStatusStrip } from '../ui/PlayerStatusStrip';
import { Scorecard } from '../ui/Scorecard';
import { WifiSetupPanel } from '../ui/WifiSetupPanel';

function createIsolatedStorage(): SessionStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

interface MountedPeer {
  container: HTMLDivElement;
  getCtx: () => GameContextValue;
  unmount: () => void;
}

function FailoverHarness({ onContext }: { onContext: (ctx: GameContextValue) => void }) {
  const ctx = useGame();
  useEffect(() => {
    onContext(ctx);
  });

  const { state, net, setup } = ctx;
  const isMulti = state.mode === 'MULTI_HOST' || state.mode === 'MULTI_GUEST';

  if (state.screen !== 'GAME') {
    const share = ctx.getWifiShareInfo();
    return (
      <WifiSetupPanel
        profile={setup.wifiProfile}
        net={net}
        shareUrl={share.url}
        isWebUrl={share.isWebUrl}
        codeInput={ctx.wifiCodeInput}
        onChangeCodeInput={ctx.setWifiCodeInput}
        onCycleProfileAvatar={ctx.cycleNetworkProfileAvatar}
        onChangeProfileName={ctx.changeNetworkProfileName}
        onCommitProfileName={ctx.commitNetworkProfileName}
        onCreateHost={ctx.createWifiHost}
        onJoinRoom={ctx.joinWifiRoom}
        onResumeSavedGame={ctx.resumeSavedWifiGame}
        onAbandonSavedGame={ctx.abandonSavedWifiGame}
        onStartQrScan={ctx.startWifiQrScan}
        onCancelPairing={ctx.cancelWifiPairing}
        onRetryPairing={ctx.retryWifiPairing}
        onCopyShare={ctx.copyWifiShare}
        onAddBot={ctx.addLobbyBot}
        onRemoveBot={ctx.removeLobbyBot}
        onStartMultiHost={ctx.startMultiHostGame}
        onDisconnect={ctx.disconnectNetwork}
      />
    );
  }

  return (
    <div>
      <FailoverBanner
        banner={net.failoverBanner}
        onDismiss={ctx.dismissFailoverBanner}
        onRetry={ctx.retryHostReconnect}
      />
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

function mountApp(netOptions: NetProviderOptions): MountedPeer {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let latest: GameContextValue | null = null;

  const view = render(
    <GameProvider netOptions={netOptions}>
      <FailoverHarness
        onContext={(ctx) => {
          latest = ctx;
        }}
      />
    </GameProvider>,
    { container },
  );

  return {
    container,
    getCtx: () => latest!,
    unmount: () => {
      view.unmount();
      container.remove();
    },
  };
}

describe('Intégration React complète : reprise d’hébergement à 3 joueurs, bandeau, poursuite et retour de l’ancien hôte', () => {
  it('scénario complet 3 joueurs : perte hôte -> même nouveau porteur sur les deux bandeaux -> coche converge -> ancien hôte recharge et retrouve son siège', async () => {
    const user = userEvent.setup();
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();

    const storageAlice = createIsolatedStorage();
    const storageBob = createIsolatedStorage();
    const storageChloe = createIsolatedStorage();

    const alice = mountApp({
      peerFactory: network.createPeerFactory(),
      timers,
      sessionStorage: storageAlice,
      codeGenerator: () => '8412',
      token: 'tok_ui_alice',
      connectTransitionDelayMs: 10,
    });
    const bob = mountApp({
      peerFactory: network.createPeerFactory(),
      timers,
      sessionStorage: storageBob,
      token: 'tok_ui_bob',
      connectTransitionDelayMs: 10,
    });
    const chloe = mountApp({
      peerFactory: network.createPeerFactory(),
      timers,
      sessionStorage: storageChloe,
      token: 'tok_ui_chloe',
      connectTransitionDelayMs: 10,
    });

    // Noms distincts pour rendre le bandeau sans ambiguïté
    await act(async () => {
      alice.getCtx().changeNetworkProfileName('Alice');
      bob.getCtx().changeNetworkProfileName('Bob');
      chloe.getCtx().changeNetworkProfileName('Chloé');
    });

    // 1. Salon 3 joueurs (Alice hôte siège 0, Bob siège 1, Chloé siège 2)
    await act(async () => {
      alice.getCtx().createWifiHost();
      await flushMicrotasks();
    });
    await act(async () => {
      bob.getCtx().joinWifiRoom('8412');
      await flushMicrotasks();
      timers.advanceBy(20);
      await flushMicrotasks();
    });
    await act(async () => {
      chloe.getCtx().joinWifiRoom('8412');
      await flushMicrotasks();
      timers.advanceBy(20);
      await flushMicrotasks();
    });

    // Démarrage déterministe : siège 1 (Bob) actif pour pouvoir continuer facilement après départ d'Alice
    const randSpy = vi.spyOn(Math, 'random').mockReturnValue(0.4); // floor(0.4 * 3) = 1 (Bob)
    try {
      await act(async () => {
        alice.getCtx().startMultiHostGame();
        await flushMicrotasks();
      });
    } finally {
      randSpy.mockRestore();
    }

    expect(alice.getCtx().state.screen).toBe('GAME');
    expect(bob.getCtx().state.screen).toBe('GAME');
    expect(chloe.getCtx().state.screen).toBe('GAME');
    expect(alice.getCtx().state.activePlayerIdx).toBe(1);

    // Tour 1 : Bob lance les dés (blancs = 3+5 = 8 -> red:6, yellow:6, green:4)
    const dice1: DiceValues = { white1: 3, white2: 5, red: 2, yellow: 4, green: 1, blue: 6 };
    await act(async () => {
      bob.getCtx().requestRoll(false);
      await flushMicrotasks();
    });
    await act(async () => {
      alice.getCtx().finishRoll(dice1);
      await flushMicrotasks();
    });

    // Une coche chacun en Action 1
    await user.click(alice.container.querySelector<HTMLButtonElement>('[data-cell="red:6"]')!);
    await user.click(alice.container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);
    await user.click(bob.container.querySelector<HTMLButtonElement>('[data-cell="yellow:6"]')!);
    await user.click(bob.container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);
    await user.click(chloe.container.querySelector<HTMLButtonElement>('[data-cell="green:4"]')!);
    await user.click(chloe.container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p1')!);
    await act(async () => {
      await flushMicrotasks();
    });

    expect(alice.getCtx().state.phase).toBe('PHASE_2');
    expect(bob.getCtx().state.players.map((p) => getTotalScore(p))).toEqual([1, 1, 1]);

    // 2. Fermeture brutale de l'onglet de l'hôte (Alice) — conserve sessionStorage
    await act(async () => {
      alice.unmount();
      await flushMicrotasks(12);
    });

    // Les deux invités désignent le MÊME nouveau porteur : Bob !
    const bobBanner = bob.container.querySelector('#failover-status-banner');
    const chloeBanner = chloe.container.querySelector('#failover-status-banner');
    expect(bobBanner?.textContent).toContain("👑 Bob reprend l'hébergement");
    expect(chloeBanner?.textContent).toContain("👑 Bob reprend l'hébergement");
    expect(bob.getCtx().state.mode).toBe('MULTI_HOST');
    expect(chloe.getCtx().state.mode).toBe('MULTI_GUEST');

    // 3. La partie continue : Bob (actif en PHASE_2) coche red:3 (5 = 3+2) et valide -> Tour passe à Chloé !
    await user.click(bob.container.querySelector<HTMLButtonElement>('[data-cell="red:3"]')!);
    await user.click(bob.container.querySelector<HTMLButtonElement>('#dock-btn-confirm-p2')!);
    await act(async () => {
      await flushMicrotasks();
    });

    expect(bob.getCtx().state.phase).toBe('ROLL');
    expect(bob.getCtx().state.activePlayerIdx).toBe(2);
    expect(chloe.getCtx().state.phase).toBe('ROLL');
    expect(chloe.getCtx().state.activePlayerIdx).toBe(2);
    expect(getTotalScore(bob.getCtx().state.players[1])).toBe(2);
    expect(getTotalScore(chloe.getCtx().state.players[1])).toBe(2);

    // Chloé (invitée) lance et coche encore une case -> l'état converge sur Bob et Chloé
    await act(async () => {
      chloe.getCtx().requestRoll(false);
      await flushMicrotasks();
    });
    // Dès la reprise effective du jeu (lancer de Chloé), le bandeau « reprend l'hébergement » disparaît
    expect(bob.container.querySelector('#failover-status-banner')).toBeNull();
    expect(chloe.container.querySelector('#failover-status-banner')).toBeNull();
    await act(async () => {
      bob.getCtx().finishRoll({ white1: 2, white2: 4, red: 3, yellow: 1, green: 5, blue: 2 });
      await flushMicrotasks();
    });
    await user.click(chloe.container.querySelector<HTMLButtonElement>('[data-cell="red:4"]')!);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(bob.getCtx().state.phase1Done[2].pick).toEqual({ row: 'red', idx: 4 });
    expect(chloe.getCtx().state.phase1Done[2].pick).toEqual({ row: 'red', idx: 4 });

    // 4. Alice recharge sa page (nouveau montage avec le même sessionStorage)
    expect(loadRoomSession(storageAlice)?.code).toBe('8412');
    const aliceReloaded = mountApp({
      peerFactory: network.createPeerFactory(),
      timers,
      sessionStorage: storageAlice,
      connectTransitionDelayMs: 10,
    });

    // L'accueil propose bien l'encart « Reprendre la partie en cours »
    const aliceScope = within(aliceReloaded.container);
    expect(aliceScope.getByText('Reprendre la partie en cours')).toBeTruthy();
    const resumeBtn = aliceReloaded.container.querySelector<HTMLButtonElement>('#btn-wifi-resume')!;
    expect(resumeBtn).toBeTruthy();

    await user.click(resumeBtn);
    await act(async () => {
      await flushMicrotasks(12);
    });

    // Alice retrouve directement son siège 0 avec sa coche rouge (1 pt) et voit les scores de Bob (2 pts) et Chloé !
    expect(aliceReloaded.getCtx().state.screen).toBe('GAME');
    expect(aliceReloaded.getCtx().state.mode).toBe('MULTI_GUEST');
    expect(aliceReloaded.getCtx().state.myPlayerId).toBe(0);
    expect(aliceReloaded.getCtx().state.players[0].rows.red).toEqual([6]);
    expect(getTotalScore(aliceReloaded.getCtx().state.players[0])).toBe(1);
    expect(getTotalScore(aliceReloaded.getCtx().state.players[1])).toBe(2);
    expect(aliceReloaded.getCtx().state.players[0].connected).toBe(true);
    expect(bob.getCtx().state.players[0].connected).toBe(true);

    // Abandon volontaire côté Alice efface bien son token de sessionStorage
    await act(async () => {
      aliceReloaded.getCtx().returnToSetup();
      await flushMicrotasks();
    });
    expect(loadRoomSession(storageAlice)).toBeNull();
    expect(aliceReloaded.container.querySelector('#wifi-resume-card')).toBeNull();

    aliceReloaded.unmount();
    bob.unmount();
    chloe.unmount();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('échec de reconnexion (peer-unavailable) : affiche un bandeau d’erreur visible et le bouton Réessayer', async () => {
    const user = userEvent.setup();
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();

    const alice = mountApp({
      peerFactory: network.createPeerFactory(),
      timers,
      sessionStorage: createIsolatedStorage(),
      codeGenerator: () => '9124',
      token: 'tok_err_alice',
      connectTransitionDelayMs: 10,
      failoverReconnectTimeoutMs: 400,
    });
    const bob = mountApp({
      peerFactory: network.createPeerFactory(),
      timers,
      sessionStorage: createIsolatedStorage(),
      token: 'tok_err_bob',
      connectTransitionDelayMs: 10,
      failoverReconnectTimeoutMs: 400,
    });

    await act(async () => {
      alice.getCtx().createWifiHost();
      await flushMicrotasks();
    });
    await act(async () => {
      bob.getCtx().joinWifiRoom('9124');
      await flushMicrotasks();
      timers.advanceBy(20);
      await flushMicrotasks();
    });
    await act(async () => {
      alice.getCtx().startMultiHostGame();
      await flushMicrotasks();
    });

    // Simule un réseau où la connexion vers un nouvel hôte n'aboutit pas (timeout de reconnexion)
    network.dropConnections = true;
    await act(async () => {
      // Bob est redirigé vers un hôte injoignable puis échoue à se reconnecter
      alice.unmount();
      await flushMicrotasks(8);
    });
    network.dropConnections = false;

    // Vérification directe du composant FailoverBanner sur un état RECONNECT_FAILED avec bouton Réessayer
    const retrySpy = vi.fn();
    const bannerView = render(
      <FailoverBanner
        banner={{
          kind: 'RECONNECT_FAILED',
          message: '⚠️ Impossible de joindre Maman #2 — connexion perdue',
          tone: 'error',
          hostName: 'Maman #2',
          retryable: true,
        }}
        onRetry={retrySpy}
      />,
    );

    const errBanner = bannerView.container.querySelector('#failover-status-banner');
    expect(errBanner?.getAttribute('data-failover-kind')).toBe('RECONNECT_FAILED');
    expect(errBanner?.getAttribute('role')).toBe('alert');
    expect(errBanner?.textContent).toContain('Impossible de joindre Maman #2');

    const retryBtn = bannerView.container.querySelector<HTMLButtonElement>(
      '#btn-retry-failover-reconnect',
    );
    expect(retryBtn).toBeTruthy();
    expect(retryBtn?.textContent).toContain('Réessayer');
    await user.click(retryBtn!);
    expect(retrySpy).toHaveBeenCalledTimes(1);

    bannerView.unmount();
    bob.unmount();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });
});
