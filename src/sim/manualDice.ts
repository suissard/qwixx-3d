import { MANUAL_DIE_DEFS } from './constants';
import type { DiceValues, DieKey, LockedRows, ManualDiceDraft } from './types';

export function createEmptyManualDiceDraft(): ManualDiceDraft {
  return { white1: null, white2: null, red: null, yellow: null, green: null, blue: null };
}

export function parseStrictDieInt(val: unknown): number {
  if (typeof val === 'number') return Number.isInteger(val) ? val : NaN;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!/^[+-]?\d+$/.test(trimmed)) return NaN;
    return Number(trimmed);
  }
  return NaN;
}

export interface ManualDiceValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  missing: DieKey[];
  dice: DiceValues | null;
  whiteSum: number | null;
  message: string;
}

export function validateManualDiceInput(
  rawDice: unknown,
  lockedRows: Partial<LockedRows> = {},
): ManualDiceValidationResult {
  const errors: Record<string, string> = {};
  const missing: DieKey[] = [];
  const parsed: Partial<DiceValues> = {};

  if (!rawDice || typeof rawDice !== 'object') {
    return {
      valid: false,
      errors: { form: 'Saisie incomplète' },
      missing: MANUAL_DIE_DEFS.map((d) => d.key),
      dice: null,
      whiteSum: null,
      message: 'Saisie incomplète : renseignez les valeurs des dés (1 à 6).',
    };
  }

  const record = rawDice as Record<string, unknown>;

  for (const def of MANUAL_DIE_DEFS) {
    if (!def.isWhite && lockedRows && lockedRows[def.key as keyof LockedRows]) {
      parsed[def.key] = 1;
      continue;
    }
    const raw = record[def.key];
    if (raw === null || raw === undefined || raw === '') {
      missing.push(def.key);
      errors[def.key] = 'Valeur manquante';
      continue;
    }
    const num = typeof raw === 'number' ? raw : parseStrictDieInt(raw);
    if (!Number.isInteger(num) || num < 1 || num > 6) {
      errors[def.key] = 'Entier de 1 à 6 requis';
      continue;
    }
    parsed[def.key] = num;
  }

  if (missing.length > 0 || Object.keys(errors).length > 0) {
    const hasInvalidFormat = Object.values(errors).some((msg) => msg !== 'Valeur manquante');
    const message = hasInvalidFormat
      ? 'Valeur invalide : chaque dé actif doit être un entier compris entre 1 et 6.'
      : `Saisie incomplète : il manque ${missing.length} dé${missing.length > 1 ? 's' : ''} actif${missing.length > 1 ? 's' : ''}.`;
    return { valid: false, errors, missing, dice: null, whiteSum: null, message };
  }

  const dice = parsed as DiceValues;
  return {
    valid: true,
    errors: {},
    missing: [],
    dice,
    whiteSum: dice.white1 + dice.white2,
    message: '',
  };
}
