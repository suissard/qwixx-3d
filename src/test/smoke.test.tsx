import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../App';

describe('Application Qwixx 3D — accueil et navigation', () => {
  it('monte l’écran d’accueil avec les 4 onglets complets (Local, Multi Wi-Fi, Hors-Ligne, Saisie)', async () => {
    const user = userEvent.setup();
    render(<App netOptions={{ peerFactory: null }} />);

    expect(screen.getByText('Qwixx')).toBeTruthy();
    expect(screen.getByText('1 Téléphone')).toBeTruthy();
    expect(screen.getByText('Multi Wi-Fi')).toBeTruthy();
    expect(screen.getByText('Hors-Ligne')).toBeTruthy();
    expect(screen.getByText('Saisie')).toBeTruthy();
    expect(screen.getByText("C'EST PARTI !")).toBeTruthy();

    await user.click(screen.getByText('Multi Wi-Fi'));
    expect(screen.getByText(/Créer une salle \(Code & QR\)/i)).toBeTruthy();
    expect(screen.getByPlaceholderText('1234')).toBeTruthy();
    expect(screen.getByText(/Scanner le QR de l'hôte/i)).toBeTruthy();

    await user.click(screen.getByText('Hors-Ligne'));
    expect(screen.getByText(/Créer une partie \(Hôte\)/i)).toBeTruthy();
    expect(screen.getByText(/Scanner l'Offre de l'hôte/i)).toBeTruthy();

    await user.click(screen.getByText('Saisie'));
    expect(screen.getByText('DÉMARRER LA SAISIE !')).toBeTruthy();
  });
});
