import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../App';

describe('Application Qwixx 3D — accueil et navigation', () => {
  it('monte l’écran d’accueil avec les 4 onglets et les messages multijoueur phase C', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByText('Qwixx')).toBeTruthy();
    expect(screen.getByText('1 Téléphone')).toBeTruthy();
    expect(screen.getByText('Multi Wi-Fi')).toBeTruthy();
    expect(screen.getByText('Hors-Ligne')).toBeTruthy();
    expect(screen.getByText('Saisie')).toBeTruthy();
    expect(screen.getByText("C'EST PARTI !")).toBeTruthy();

    await user.click(screen.getByText('Multi Wi-Fi'));
    expect(screen.getByText(/Multijoueur en cours de portage/i)).toBeTruthy();

    await user.click(screen.getByText('Hors-Ligne'));
    expect(screen.getByText(/Multijoueur en cours de portage/i)).toBeTruthy();

    await user.click(screen.getByText('Saisie'));
    expect(screen.getByText('DÉMARRER LA SAISIE !')).toBeTruthy();
  });
});
