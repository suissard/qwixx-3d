import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../App';

describe('Échafaudage React + Vite', () => {
  it('monte le composant racine', () => {
    render(<App />);
    expect(screen.getByText('Qwixx 3D')).toBeTruthy();
  });
});
