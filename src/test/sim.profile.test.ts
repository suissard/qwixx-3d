import { describe, expect, it } from 'vitest';
import {
  applyProfileUpdateToState,
  AVATAR_PRESETS,
  buildProfileUpdateMessage,
  createInitialGameState,
  createPlayerData,
  DEFAULT_NAMES,
  formatPlayerDisplayName,
  getTotalScore,
  MAX_PLAYER_NAME_LENGTH,
  PROFILE_STORAGE_KEY,
  ProfileStore,
  validateEmojiInput,
  validatePlayerName,
  type StorageLike,
} from '../sim';

describe('Profil joueur — persistance, validation et propagation', () => {
  // Cas legacy #9
  it('Profil : persistance localStorage (écriture, relecture, clé absente, exception)', () => {
    const storeMap = new Map<string, string>();
    const memStorage: StorageLike = {
      getItem: (k) => (storeMap.has(k) ? storeMap.get(k)! : null),
      setItem: (k, v) => {
        storeMap.set(k, String(v));
      },
    };

    const defLoaded = ProfileStore.load(memStorage);
    expect(defLoaded.isDefault).toBe(true);
    expect(defLoaded.name).toBe(DEFAULT_NAMES[0]);
    expect(defLoaded.emoji).toBe(AVATAR_PRESETS[0].emoji);

    const saved = ProfileStore.save({ name: 'Sophie', emoji: '🦉', avatarIdx: 4 }, memStorage);
    expect(saved.saved).toBe(true);
    expect(storeMap.has(PROFILE_STORAGE_KEY)).toBe(true);

    const reloaded = ProfileStore.load(memStorage);
    expect(reloaded.isDefault).toBe(false);
    expect(reloaded.name).toBe('Sophie');
    expect(reloaded.emoji).toBe('🦉');

    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const safeLoad = ProfileStore.load(throwingStorage);
    expect(safeLoad.name).toBe(DEFAULT_NAMES[0]);
    expect(safeLoad.persisted).toBe(false);
    const safeSave = ProfileStore.save({ name: 'Test', emoji: '🚀' }, throwingStorage);
    expect(safeSave.saved).toBe(false);
  });

  // Cas legacy #10
  it('Profil : validation du nom (vide refusé, max 14) et de l’émoji (texte refusé, composé accepté)', () => {
    const emptyName = validatePlayerName('   ', 'Maman');
    expect(emptyName.valid).toBe(false);
    expect(emptyName.value).toBe('Maman');

    const longName = validatePlayerName('  Jean-Christophe  ', 'Maman');
    expect(longName.valid).toBe(true);
    expect(Array.from(longName.value).length).toBe(MAX_PLAYER_NAME_LENGTH);

    expect(validateEmojiInput('abc', '🦊').valid).toBe(false);
    expect(validateEmojiInput('123', '🦊').valid).toBe(false);
    expect(validateEmojiInput('a😀', '🦊').valid).toBe(false);
    expect(validateEmojiInput('   ', '🦊').valid).toBe(false);

    const zwjFamily = validateEmojiInput('👨‍👩‍👧‍👦', '🦊');
    expect(zwjFamily.valid).toBe(true);
    expect(zwjFamily.value).toBe('👨‍👩‍👧‍👦');

    const zwjMage = validateEmojiInput('🧙‍♀️', '🦊');
    expect(zwjMage.valid).toBe(true);
    expect(zwjMage.value).toBe('🧙‍♀️');

    const flag = validateEmojiInput('🏳️‍🌈', '🦊');
    expect(flag.valid).toBe(true);
    expect(flag.value).toBe('🏳️‍🌈');

    const tone = validateEmojiInput('👍🏽', '🦊');
    expect(tone.valid).toBe(true);
    expect(tone.value).toBe('👍🏽');
  });

  // Cas legacy #11
  it('Profil : propagation multi sérialisable, id stable, feuille/score préservés et noms dupliqués lisibles', () => {
    const p0 = createPlayerData(0, 'Alex', 0, 'tok0');
    const p1 = createPlayerData(1, 'Ancien', 2, 'tok1', { emoji: '🦁' });
    p1.rows.red = [0, 1, 2, 3, 4]; // 15 pts
    p1.rows.blue = [0, 2]; // 3 pts
    p1.penalties = 1; // -5 pts => total 13 pts
    const scoreBefore = getTotalScore(p1);
    expect(scoreBefore).toBe(13);

    const baseState = {
      ...createInitialGameState(),
      screen: 'GAME' as const,
      players: [p0, p1],
      journal: [],
    };

    const msg = buildProfileUpdateMessage({
      playerId: p1.id,
      token: p1.token,
      name: 'Alex',
      emoji: '🦉',
      avatarIdx: 4,
    });
    const roundTrip = JSON.parse(JSON.stringify(msg)) as typeof msg;
    expect(roundTrip.type).toBe('PROFILE_UPDATE');
    expect(roundTrip.playerId).toBe(1);
    expect(roundTrip.emoji).toBe('🦉');

    const nextState = applyProfileUpdateToState(baseState, roundTrip, {
      showToastOnChange: false,
    });
    const updatedP0 = nextState.players[0];
    const updatedP1 = nextState.players[1];

    expect(updatedP1.id).toBe(1);
    expect(updatedP1.name).toBe('Alex');
    expect(updatedP1.emoji).toBe('🦉');
    expect(updatedP1.rows.red).toEqual([0, 1, 2, 3, 4]);
    expect(updatedP1.penalties).toBe(1);
    expect(getTotalScore(updatedP1)).toBe(scoreBefore);
    expect(nextState.journal.some((e) => e.kind === 'PROFILE' && e.playerId === 1)).toBe(true);

    expect(formatPlayerDisplayName(updatedP0, nextState.players)).toBe('Alex #1');
    expect(formatPlayerDisplayName(updatedP1, nextState.players)).toBe('Alex #2');
  });
});
