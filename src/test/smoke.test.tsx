import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../App';

describe('Application Qwixx 3D — accueil et navigation', () => {
  it('monte l’écran d’accueil avec les 4 onglets complets (En ligne, LAN, Local, Saisie)', async () => {
    const user = userEvent.setup();
    render(<App netOptions={{ peerFactory: null }} />);

    expect(screen.getByText('Qwixx')).toBeTruthy();
    expect(screen.getByText('En ligne')).toBeTruthy();
    expect(screen.getByText('LAN')).toBeTruthy();
    expect(screen.getByText('Local')).toBeTruthy();
    expect(screen.getByText('Saisie')).toBeTruthy();
    expect(screen.getByText(/Créer une salle \(Code & QR\)/i)).toBeTruthy();
    expect(screen.getByPlaceholderText('1234')).toBeTruthy();
    expect(screen.getByText(/Scanner le QR de l'hôte/i)).toBeTruthy();

    await user.click(screen.getByText('LAN'));
    expect(screen.getByText(/Créer une partie \(Hôte\)/i)).toBeTruthy();
    expect(screen.getByText(/Scanner l'Offre de l'hôte/i)).toBeTruthy();

    await user.click(screen.getByText('Local'));
    expect(screen.getByText("C'EST PARTI !")).toBeTruthy();

    await user.click(screen.getByText('Saisie'));
    expect(screen.getByText('DÉMARRER LA SAISIE !')).toBeTruthy();
  });
});
