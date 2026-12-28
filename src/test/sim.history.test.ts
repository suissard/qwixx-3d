import { describe, expect, it } from 'vitest';
import {
  buildGameRecord,
  canRecordFinalGameState,
  computeStandings,
  createEmptyHistoryStore,
  createInitialGameState,
  createPlayerData,
  formatHistoryDate,
  HISTORY_STORAGE_KEY,
  loadHistory,
  MAX_HISTORY_GAMES,
  recordGame,
  sanitizeHistory,
  saveHistory,
  type GameRecord,
  type HistoryStore,
  type StorageLike,
} from '../sim';

function makeGame(overrides: Partial<GameRecord> & { id: string; endedAt: number }): GameRecord {
  return {
    mode: 'LOCAL',
    players: [
      { name: 'Maman', emoji: '🦊', score: 62, rank: 1 },
      { name: 'Papa', emoji: '🐼', score: 48, rank: 2 },
    ],
    winnerName: 'Maman',
    ...overrides,
  };
}

function createMemoryStorage(): StorageLike & { dump: Record<string, string> } {
  const dump: Record<string, string> = {};
  return {
    dump,
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(dump, key) ? dump[key] : null;
    },
    setItem(key: string, value: string) {
      dump[key] = value;
    },
  };
}

describe('Module pur history.ts — stockage, assainissement et palmarès', () => {
  it('1. sanitizeHistory rejette les entrées corrompues et tronque à 100 parties sans jamais lever', () => {
    expect(sanitizeHistory(null)).toEqual({ version: 1, games: [] });
    expect(sanitizeHistory(undefined)).toEqual({ version: 1, games: [] });
    expect(sanitizeHistory({})).toEqual({ version: 1, games: [] });
    expect(sanitizeHistory('corrupted')).toEqual({ version: 1, games: [] });
    expect(sanitizeHistory({ version: 2, games: [makeGame({ id: 'g1', endedAt: 1000 })] })).toEqual({
      version: 1,
      games: [],
    });

    const dirty = {
      version: 1,
      games: [
        null,
        {},
        // entrée sans joueurs
        { id: 'no-players', endedAt: 1000, mode: 'LOCAL', players: [], winnerName: null },
        // score non numérique
        {
          id: 'bad-score-str',
          endedAt: 2000,
          mode: 'LOCAL',
          players: [{ name: 'Maman', emoji: '🦊', score: '50', rank: 1 }],
          winnerName: 'Maman',
        },
        // score NaN
        {
          id: 'bad-score-nan',
          endedAt: 3000,
          mode: 'WIFI',
          players: [{ name: 'Papa', emoji: '🐼', score: Number.NaN, rank: 1 }],
          winnerName: 'Papa',
        },
        // mode inconnu
        {
          id: 'bad-mode',
          endedAt: 4000,
          mode: 'UNKNOWN',
          players: [{ name: 'Léo', emoji: '🦁', score: 40, rank: 1 }],
          winnerName: 'Léo',
        },
        // entrée valide
        makeGame({ id: 'ok-1', endedAt: 5000 }),
      ],
    };

    const cleaned = sanitizeHistory(dirty);
    expect(cleaned.version).toBe(1);
    expect(cleaned.games).toHaveLength(1);
    expect(cleaned.games[0].id).toBe('ok-1');

    // Tableau de 500 parties -> tronqué aux 100 plus récentes
    const manyGames = Array.from({ length: 500 }, (_, i) =>
      makeGame({ id: `game-${i}`, endedAt: 1000 + i * 1000 }),
    );
    const truncated = sanitizeHistory({ version: 1, games: manyGames });
    expect(truncated.version).toBe(1);
    expect(truncated.games).toHaveLength(MAX_HISTORY_GAMES);
    expect(truncated.games[0].id).toBe('game-499');
    expect(truncated.games[99].id).toBe('game-400');
  });

  it('2. recordGame ajoute, trie par date décroissante, déduplique par id et tronque à 100', () => {
    let store = createEmptyHistoryStore();
    store = recordGame(store, makeGame({ id: 'g-old', endedAt: 1000 }));
    store = recordGame(store, makeGame({ id: 'g-new', endedAt: 3000 }));
    store = recordGame(store, makeGame({ id: 'g-mid', endedAt: 2000 }));

    expect(store.games.map((g) => g.id)).toEqual(['g-new', 'g-mid', 'g-old']);

    // Même id -> ne duplique pas
    const beforeLen = store.games.length;
    store = recordGame(store, makeGame({ id: 'g-mid', endedAt: 9999 }));
    expect(store.games).toHaveLength(beforeLen);
    expect(store.games.filter((g) => g.id === 'g-mid')).toHaveLength(1);

    // Troncature à 100
    for (let i = 0; i < 120; i += 1) {
      store = recordGame(store, makeGame({ id: `batch-${i}`, endedAt: 10_000 + i }));
    }
    expect(store.games).toHaveLength(MAX_HISTORY_GAMES);
    expect(store.games[0].id).toBe('batch-119');
  });

  it('3. computeStandings agrège victoires, égalités sans victoire, noms normalisés et tri victoires puis points', () => {
    const store: HistoryStore = {
      version: 1,
      games: [
        // Partie 1 : Maman gagne (60 > 50)
        {
          id: 'p1',
          endedAt: 1000,
          mode: 'LOCAL',
          players: [
            { name: 'Maman', emoji: '🦊', score: 60, rank: 1 },
            { name: 'Papa', emoji: '🐼', score: 50, rank: 2 },
          ],
          winnerName: 'Maman',
        },
        // Partie 2 : «  maman  » (espaces + casse) gagne aussi -> fusionné avec Maman
        {
          id: 'p2',
          endedAt: 2000,
          mode: 'WIFI',
          players: [
            { name: '  maman  ', emoji: '👑', score: 45, rank: 1 },
            { name: 'Léo', emoji: '🦁', score: 40, rank: 2 },
          ],
          winnerName: '  maman  ',
        },
        // Partie 3 : égalité parfaite en tête (55 == 55) -> winnerName null -> aucune victoire
        {
          id: 'p3',
          endedAt: 3000,
          mode: 'MANUAL',
          players: [
            { name: 'Papa', emoji: '🐼', score: 55, rank: 1 },
            { name: 'Léo', emoji: '🦁', score: 55, rank: 1 },
          ],
          winnerName: null,
        },
        // Partie 4 : Léo gagne avec 80 pts (1 victoire, 175 pts) vs Papa qui gagne partie 5 (1 victoire, 180 pts)
        {
          id: 'p4',
          endedAt: 4000,
          mode: 'LOCAL',
          players: [
            { name: 'Léo', emoji: '🦁', score: 80, rank: 1 },
            { name: 'Emma', emoji: '🦄', score: 30, rank: 2 },
          ],
          winnerName: 'Léo',
        },
        {
          id: 'p5',
          endedAt: 5000,
          mode: 'OFFLINE',
          players: [
            { name: 'Papa', emoji: '🐼', score: 75, rank: 1 },
            { name: 'Emma', emoji: '🦄', score: 20, rank: 2 },
          ],
          winnerName: 'Papa',
        },
      ],
    };

    const standings = computeStandings(store);
    expect(standings.map((s) => s.key)).toEqual(['maman', 'papa', 'léo', 'emma']);

    // Maman : 2 parties, 2 victoires, 105 pts, meilleur 60, emoji le plus récent 👑
    expect(standings[0]).toMatchObject({
      key: 'maman',
      emoji: '👑',
      games: 2,
      wins: 2,
      totalPoints: 105,
      bestScore: 60,
      lastPlayedAt: 2000,
    });

    // Papa : 3 parties (dont 1 égalité non comptée en victoire), 1 victoire, 180 pts -> devant Léo (1 victoire, 175 pts)
    expect(standings[1]).toMatchObject({
      key: 'papa',
      games: 3,
      wins: 1,
      totalPoints: 180,
      bestScore: 75,
    });
    expect(standings[2]).toMatchObject({
      key: 'léo',
      games: 3,
      wins: 1,
      totalPoints: 175,
      bestScore: 80,
    });
    expect(standings[3]).toMatchObject({
      key: 'emma',
      games: 2,
      wins: 0,
      totalPoints: 50,
      bestScore: 30,
    });
  });

  it('4. persistance saveHistory/loadHistory et repli silencieux si le stockage lève', () => {
    const storage = createMemoryStorage();
    const store = recordGame(createEmptyHistoryStore(), makeGame({ id: 'persist-1', endedAt: 42_000 }));

    expect(saveHistory(store, storage)).toBe(true);
    expect(storage.dump[HISTORY_STORAGE_KEY]).toBeTruthy();

    const loaded = loadHistory(storage);
    expect(loaded).toEqual(store);

    // Stockage qui lève (navigation privée / quota dépassé)
    const brokenStorage: StorageLike = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };

    expect(saveHistory(store, brokenStorage)).toBe(false);
    expect(loadHistory(brokenStorage)).toEqual({ version: 1, games: [] });
    expect(loadHistory(null)).toEqual({ version: 1, games: [] });
  });

  it('5. buildGameRecord gère le vainqueur unique et l’égalité parfaite, et formatHistoryDate formate sans ISO brut', () => {
    const p1 = createPlayerData(0, 'Maman', 0, null);
    p1.rows.red = [0, 1, 2]; // 6 pts
    const p2 = createPlayerData(1, 'Papa', 1, null);
    p2.rows.red = [0, 1, 2]; // 6 pts

    const tieRecord = buildGameRecord({
      id: 'tie-1',
      endedAt: 1000,
      mode: 'LOCAL',
      players: [p1, p2],
      rounds: 9,
    });
    expect(tieRecord.winnerName).toBeNull();
    expect(tieRecord.rounds).toBe(9);
    expect(tieRecord.players.every((p) => p.rank === 1)).toBe(true);

    const now = new Date(2026, 11, 28, 18, 0, 0).getTime();
    const sameDay = new Date(2026, 11, 28, 10, 15, 0).getTime();
    const yesterday = new Date(2026, 11, 27, 21, 0, 0).getTime();
    const earlier = new Date(2026, 11, 23, 14, 0, 0).getTime();

    expect(formatHistoryDate(sameDay, now)).toBe("aujourd'hui");
    expect(formatHistoryDate(yesterday, now)).toBe('hier');
    expect(formatHistoryDate(earlier, now)).toBe('23/12');
  });

  it('6. canRecordFinalGameState accepte un état final complet (local ou MULTI_GUEST) et rejette les états vides ou partiels', () => {
    const p0 = createPlayerData(0, 'Maman', 0, null);
    p0.rows.red = [0, 1, 2];
    const p1 = createPlayerData(1, 'Papa', 1, null);
    p1.penalties = 4;

    const validGuest = {
      ...createInitialGameState(),
      screen: 'GAME' as const,
      phase: 'GAME_OVER' as const,
      mode: 'MULTI_GUEST' as const,
      myPlayerId: 1,
      gameId: 'guest-game-1',
      players: [p0, p1],
    };
    expect(canRecordFinalGameState(validGuest)).toBe(true);

    // État vide (aucun joueur)
    expect(canRecordFinalGameState({ ...validGuest, players: [] })).toBe(false);

    // État partiel côté invité (le joueur local myPlayerId est absent)
    expect(canRecordFinalGameState({ ...validGuest, myPlayerId: 99 })).toBe(false);

    // Hors GAME_OVER ou sans gameId
    expect(canRecordFinalGameState({ ...validGuest, phase: 'PHASE_2' })).toBe(false);
    expect(canRecordFinalGameState({ ...validGuest, gameId: '' })).toBe(false);

    // Pénalités invalides (NaN)
    const brokenPlayer = { ...p1, penalties: Number.NaN };
    expect(canRecordFinalGameState({ ...validGuest, players: [p0, brokenPlayer] })).toBe(false);
  });
});
