import type { AiLevel, DiceValues } from './types';

export type RngFn = () => number;

/**
 * Exact mulberry32 seeded PRNG ported 1:1 from legacy `createSeededRng`.
 */
export function createSeededRng(seed = 1): RngFn {
  let s = (Number(seed) >>> 0) || 1;
  return function rng(): number {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeDifficulty(difficulty: unknown): AiLevel {
  if (difficulty === 'easy' || difficulty === 'Débutant' || difficulty === 'debutant') return 'easy';
  if (difficulty === 'hard' || difficulty === 'Expert' || difficulty === 'expert') return 'hard';
  return 'medium';
}

export function rollDieWithRng(rng: RngFn): number {
  return 1 + Math.floor(rng() * 6);
}

export function rollAllDiceWithRng(rng: RngFn): DiceValues {
  return {
    white1: rollDieWithRng(rng),
    white2: rollDieWithRng(rng),
    red: rollDieWithRng(rng),
    yellow: rollDieWithRng(rng),
    green: rollDieWithRng(rng),
    blue: rollDieWithRng(rng),
  };
}
