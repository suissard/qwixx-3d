import { describe, expect, it } from 'vitest';
import {
  canCrossCell,
  createPlayerData,
  getRowScore,
  getTotalScore,
  type LockedRows,
} from '../sim';

describe('Moteur Qwixx — Règles de base et score', () => {
  // Cas legacy #1
  it('Règle : une ligne fermée n’accepte plus de croix', () => {
    const lockedRows: LockedRows = { red: true, yellow: false, green: false, blue: false };
    const p = createPlayerData(0, 'Test', 0);
    p.rows.red = [0, 1, 2, 3, 4];

    expect(canCrossCell(p, 'red', 5, lockedRows)).toBe(false);
    expect(canCrossCell(p, 'red', 10, lockedRows)).toBe(false);
    expect(canCrossCell(p, 'yellow', 5, lockedRows)).toBe(true);
  });

  // Cas legacy #2
  it('Règle : ordre strict gauche -> droite et minimum 5 croix pour clôturer', () => {
    const lockedRows: LockedRows = { red: false, yellow: false, green: false, blue: false };
    const p = createPlayerData(0, 'Test', 0);
    p.rows.red = [1, 4];

    expect(canCrossCell(p, 'red', 4, lockedRows)).toBe(false);
    expect(canCrossCell(p, 'red', 2, lockedRows)).toBe(false);
    expect(canCrossCell(p, 'red', 10, lockedRows)).toBe(false);

    p.rows.red = [0, 1, 2, 3, 4];
    expect(canCrossCell(p, 'red', 10, lockedRows)).toBe(true);
  });

  // Cas legacy #3
  it('Score : calcul exact d’une feuille connue et bornes [0..78]', () => {
    const p = createPlayerData(0, 'Score', 0);
    p.rows.red = [0, 1, 2, 3, 4]; // 5 croix -> 15
    p.rows.yellow = [1, 3, 5]; // 3 croix -> 6
    p.rows.green = [0, 1, 2, 3, 4, 10]; // 6 chiffres + cadenas = 7 croix -> 28
    p.locks.green = true;
    p.rows.blue = []; // 0 croix -> 0
    p.penalties = 2; // -10

    expect(getRowScore(p, 'red')).toBe(15);
    expect(getRowScore(p, 'yellow')).toBe(6);
    expect(getRowScore(p, 'green')).toBe(28);
    expect(getRowScore(p, 'blue')).toBe(0);
    expect(getTotalScore(p)).toBe(39);

    const pMax = createPlayerData(1, 'Max', 0);
    pMax.rows.red = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    pMax.locks.red = true;
    expect(getRowScore(pMax, 'red')).toBe(78);

    pMax.rows.red.push(99);
    expect(getRowScore(pMax, 'red')).toBe(78);
  });
});
