import type { AiLevelDef, AvatarPreset, ManualDieDef, RowDef, RowKey } from './types';

export const ROW_KEYS: readonly RowKey[] = ['red', 'yellow', 'green', 'blue'] as const;

export const ROW_DEFS: readonly RowDef[] = [
  { key: 'red',    label: 'Rouge', numbers: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], hex: '#ef4444', textCol: '#991b1b', rowClass: 'row-red' },
  { key: 'yellow', label: 'Jaune', numbers: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], hex: '#facc15', textCol: '#854d0e', rowClass: 'row-yellow' },
  { key: 'green',  label: 'Vert',  numbers: [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2], hex: '#22c55e', textCol: '#166534', rowClass: 'row-green' },
  { key: 'blue',   label: 'Bleu',  numbers: [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2], hex: '#3b82f6', textCol: '#1e40af', rowClass: 'row-blue' },
] as const;

export const SCORE_TABLE: readonly number[] = [0, 1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66, 78] as const;

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  { emoji: '🦊', bg: 'bg-orange-500/30 border-orange-400/50' },
  { emoji: '🐼', bg: 'bg-emerald-500/30 border-emerald-400/50' },
  { emoji: '🦁', bg: 'bg-amber-500/30 border-amber-400/50' },
  { emoji: '🦄', bg: 'bg-pink-500/30 border-pink-400/50' },
  { emoji: '🐙', bg: 'bg-violet-500/30 border-violet-400/50' },
  { emoji: '🐸', bg: 'bg-lime-500/30 border-lime-400/50' },
  { emoji: '🐯', bg: 'bg-red-500/30 border-red-400/50' },
  { emoji: '🚀', bg: 'bg-sky-500/30 border-sky-400/50' },
] as const;

export const DEFAULT_NAMES: readonly string[] = ['Maman', 'Papa', 'Léo', 'Emma', 'Chloé'] as const;
export const AI_BOT_NAMES: readonly string[] = ['Nova', 'Atlas', 'Echo', 'Pixel', 'Orion'] as const;

export const AI_LEVELS: readonly AiLevelDef[] = [
  { key: 'easy', label: 'Débutant' },
  { key: 'medium', label: 'Confirmé' },
  { key: 'hard', label: 'Expert' },
] as const;

export const DICE_SUM_WAYS: Readonly<Record<number, number>> = {
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: 5,
  7: 6,
  8: 5,
  9: 4,
  10: 3,
  11: 2,
  12: 1,
};

export const PROFILE_STORAGE_KEY = 'qwixx3d.profile.v1';
export const MAX_PLAYER_NAME_LENGTH = 14;

export const QUICK_EMOJI_CHOICES: readonly string[] = [
  '🦊', '🐼', '🦁', '🦄', '🐙', '🐸', '🐯', '🚀',
  '🦉', '🐝', '🦋', '🐉', '👑', '🎯', '🎲', '🌟',
] as const;

export const MANUAL_DIE_DEFS: readonly ManualDieDef[] = [
  { key: 'white1', label: 'Blanc 1', isWhite: true,  badgeClass: 'bg-white text-slate-900',        activeClass: 'bg-white text-slate-900 border-amber-400 ring-2 ring-amber-400 shadow' },
  { key: 'white2', label: 'Blanc 2', isWhite: true,  badgeClass: 'bg-white text-slate-900',        activeClass: 'bg-white text-slate-900 border-amber-400 ring-2 ring-amber-400 shadow' },
  { key: 'red',    label: 'Rouge',   isWhite: false, badgeClass: 'bg-red-500 text-white',          activeClass: 'bg-red-500 text-white border-white ring-2 ring-white shadow' },
  { key: 'yellow', label: 'Jaune',   isWhite: false, badgeClass: 'bg-yellow-400 text-slate-900',   activeClass: 'bg-yellow-400 text-slate-900 border-white ring-2 ring-white shadow' },
  { key: 'green',  label: 'Vert',    isWhite: false, badgeClass: 'bg-green-500 text-white',        activeClass: 'bg-green-500 text-white border-white ring-2 ring-white shadow' },
  { key: 'blue',   label: 'Bleu',    isWhite: false, badgeClass: 'bg-blue-500 text-white',         activeClass: 'bg-blue-500 text-white border-white ring-2 ring-white shadow' },
] as const;
