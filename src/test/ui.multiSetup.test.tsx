import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../App';
import { FakePeerNetwork, FakeTimers, flushMicrotasks } from '../net/fakeTransport';

describe('Composant Multi Wi-Fi — écrans hébergement, connexion et états réseau', () => {
  it('affiche l’écran d’hébergement avec le code à 4 chiffres, le QR code et l’état en attente', async () => {
    const user = userEvent.setup();
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();

    const { unmount } = render(
      <App
        netOptions={{
          peerFactory: network.createPeerFactory(),
          timers,
          codeGenerator: () => '4829',
          token: 'tok_ui_host',
        }}
      />,
    );

    await user.click(screen.getByText('Multi Wi-Fi'));
    expect(screen.getByText(/Créer une salle \(Code & QR\)/i)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Créer une salle/i }));
    await act(async () => {
      await flushMicrotasks();
    });

    expect(screen.getByText('4829')).toBeTruthy();
    expect(screen.getByRole('img', { name: /QR code de la salle 4829/i })).toBeTruthy();
    expect(screen.getByText(/Copier le lien \/ code/i)).toBeTruthy();
    expect(screen.getByText(/En attente de joueurs/i)).toBeTruthy();
    expect(screen.getByText('1 / 5')).toBeTruthy();

    const startBtn = screen.getByRole('button', { name: /En attente \(min\. 2\)/i });
    expect((startBtn as HTMLButtonElement).disabled).toBe(true);

    // Démontage -> dispose() libère le pair
    unmount();
    expect(network.activePeers).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('affiche l’écran de connexion invité avec champ code à 4 chiffres et gère l’état erreur puis retour', async () => {
    const user = userEvent.setup();
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();

    const { unmount } = render(
      <App
        netOptions={{
          peerFactory: network.createPeerFactory(),
          timers,
          token: 'tok_ui_guest',
        }}
      />,
    );

    await user.click(screen.getByText('Multi Wi-Fi'));
    const codeInput = screen.getByPlaceholderText('1234') as HTMLInputElement;
    expect(codeInput).toBeTruthy();
    expect(screen.getByRole('button', { name: /Rejoindre/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Scanner le QR de l'hôte/i })).toBeTruthy();

    // Code inexistant -> salle introuvable -> état erreur lisible avec bouton Réessayer
    await user.type(codeInput, '9876');
    await user.click(screen.getByRole('button', { name: /Rejoindre/i }));
    await act(async () => {
      await flushMicrotasks();
    });

    expect(screen.getByText('Connexion impossible')).toBeTruthy();
    expect(screen.getByText(/Salle 9876 introuvable ou expirée/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Réessayer/i })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /← Retour/i }));
    expect(screen.getByPlaceholderText('1234')).toBeTruthy();

    unmount();
    expect(network.activePeers).toBe(0);
    expect(timers.activeCount).toBe(0);
  });

  it('affiche le message exact lorsque PeerJS est indisponible', async () => {
    const user = userEvent.setup();
    render(<App netOptions={{ peerFactory: null }} />);

    await user.click(screen.getByText('Multi Wi-Fi'));
    await user.click(screen.getByRole('button', { name: /Créer une salle/i }));

    expect(
      screen.getByText("PeerJS indisponible sans Internet. Passez sur l'onglet ✈️ Hors-Ligne !"),
    ).toBeTruthy();
  });

  it('synchronise deux instances React (Hôte + Invité) via FakePeerNetwork du salon jusqu’à la partie', async () => {
    const user = userEvent.setup();
    const network = new FakePeerNetwork();
    const timers = new FakeTimers();

    const hostContainer = document.createElement('div');
    document.body.appendChild(hostContainer);
    const hostView = render(
      <App
        netOptions={{
          peerFactory: network.createPeerFactory(),
          timers,
          codeGenerator: () => '5150',
          token: 'tok_react_host',
          connectTransitionDelayMs: 10,
        }}
      />,
      { container: hostContainer },
    );

    const hostScope = within(hostContainer);
    await user.click(hostScope.getByText('Multi Wi-Fi'));
    await user.click(hostScope.getByRole('button', { name: /Créer une salle/i }));
    await act(async () => {
      await flushMicrotasks();
    });
    expect(hostScope.getByText('5150')).toBeTruthy();

    // Monte une seconde instance React indépendante pour l'invité
    const guestContainer = document.createElement('div');
    document.body.appendChild(guestContainer);
    const guestView = render(
      <App
        netOptions={{
          peerFactory: network.createPeerFactory(),
          timers,
          token: 'tok_react_guest',
          connectTransitionDelayMs: 10,
        }}
      />,
      { container: guestContainer },
    );

    const guestScope = within(guestContainer);
    await user.click(guestScope.getByText('Multi Wi-Fi'));
    const guestCodeInput = guestScope.getByPlaceholderText('1234');
    await user.type(guestCodeInput, '5150');
    await user.click(guestScope.getByRole('button', { name: /Rejoindre/i }));
    await act(async () => {
      await flushMicrotasks();
      timers.advanceBy(20);
    });

    // Les deux côtés affichent l'état connecté
    expect(hostScope.getByText(/Joueur connecté :/i)).toBeTruthy();
    expect(hostScope.getByText('2 / 5')).toBeTruthy();
    expect(guestScope.getByText(/Connecté à la salle/i)).toBeTruthy();
    expect(guestScope.getByText('5150')).toBeTruthy();

    // L'hôte lance la partie -> les deux basculent en écran de jeu avec le badge 🌐 5150 et le bandeau des pénalités
    const startBtn = hostScope.getByRole('button', { name: /LANCER \(2 joueurs\)/i });
    expect((startBtn as HTMLButtonElement).disabled).toBe(false);
    await user.click(startBtn);
    await act(async () => {
      await flushMicrotasks();
    });

    expect(hostScope.getByText('🌐 5150')).toBeTruthy();
    expect(guestScope.getByText('🌐 5150')).toBeTruthy();
    // Le bandeau des joueurs affiche bien les 2 joueurs distants avec ❌ 0/4
    expect(guestContainer.querySelectorAll('#players-strip .player-pill').length).toBe(2);

    // Nettoyage complet
    hostView.unmount();
    guestView.unmount();
    hostContainer.remove();
    guestContainer.remove();
    expect(network.activePeers).toBe(0);
    expect(network.activeConnections).toBe(0);
    expect(timers.activeCount).toBe(0);
  });
});
