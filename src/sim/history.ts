import { ROW_KEYS } from './constants';
import { getPlayerAvatar } from './profile';
import { getTotalScore } from './rules';
import type { GameState, PlayerData, StorageLike } from './types';

export const HISTORY_STORAGE_KEY = 'qwixx.history.v1';
export const MAX_HISTORY_GAMES = 100;

export type HistoryGameMode = 'LOCAL' | 'WIFI' | 'OFFLINE' | 'MANUAL';

const VALID_HISTORY_MODES: ReadonlySet<string> = new Set<HistoryGameMode>([
  'LOCAL',
  'WIFI',
  'OFFLINE',
  'MANUAL',
]);

export interface GameRecordPlayer {
  name: string;
  emoji: string;
  score: number;
  rank: number;
}

export interface GameRecord {
  id: string; // horodatage + aléa, unique
  endedAt: number; // ms epoch
  mode: HistoryGameMode;
  players: GameRecordPlayer[];
  winnerName: string | null; // null si égalité parfaite en tête
  rounds?: number; // si l'info est disponible
}

export interface HistoryStore {
  version: 1;
  games: GameRecord[];
}

export interface PlayerStanding {
  key: string;
  name: string;
  emoji: string;
  games: number;
  wins: number;
  totalPoints: number;
  bestScore: number;
  lastPlayedAt: number;
}

/**
 * Normalise un nom de joueur pour l'agrégation du palmarès :
 * trim + fusion des espaces multiples + minuscules.
 *
 * Limite assumée : il ne s'agit pas d'un système de comptes.
 * Deux personnes distinctes utilisant le même prénom (ex. « Maman »)
 * sont fusionnées sur une même ligne, et un joueur qui change de prénom
 * obtient une nouvelle ligne dans le classement.
 */
export function normalizePlayerName(name: string): string {
  return String(name ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function createEmptyHistoryStore(): HistoryStore {
  return { version: 1, games: [] };
}

export function generateGameRecordId(
  now: number = Date.now(),
  random: () => number = Math.random,
): string {
  const safeNow = Number.isFinite(now) ? Math.floor(now) : 0;
  const randPart = Math.floor(Math.abs(random()) * 1e9)
    .toString(36)
    .padStart(6, '0');
  return `${safeNow}-${randPart}`;
}

function sanitizePlayerEntry(raw: unknown): GameRecordPlayer | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.name !== 'string') return null;
  const name = rec.name.trim().replace(/\s+/g, ' ');
  if (!name) return null;

  if (typeof rec.score !== 'number' || !Number.isFinite(rec.score)) return null;
  const score = rec.score;

  const emoji =
    typeof rec.emoji === 'string' && rec.emoji.trim().length > 0
      ? rec.emoji.trim()
      : '🎲';

  const rank =
    typeof rec.rank === 'number' && Number.isFinite(rec.rank) && rec.rank >= 1
      ? Math.floor(rec.rank)
      : 0;

  return { name, emoji, score, rank };
}

function assignRanks(players: GameRecordPlayer[]): GameRecordPlayer[] {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  let currentRank = 1;
  return sorted.map((p, idx) => {
    if (idx > 0 && p.score < sorted[idx - 1].score) {
      currentRank = idx + 1;
    }
    return {
      ...p,
      rank: p.rank >= 1 ? p.rank : currentRank,
    };
  });
}

function deriveWinnerName(players: ReadonlyArray<GameRecordPlayer>): string | null {
  if (players.length === 0) return null;
  const topScore = Math.max(...players.map((p) => p.score));
  const leaders = players.filter((p) => p.score === topScore);
  if (leaders.length !== 1) return null;
  return leaders[0].name;
}

function sanitizeGameRecord(raw: unknown): GameRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;

  if (typeof rec.id !== 'string') return null;
  const id = rec.id.trim();
  if (!id) return null;

  if (typeof rec.endedAt !== 'number' || !Number.isFinite(rec.endedAt) || rec.endedAt < 0) {
    return null;
  }
  const endedAt = rec.endedAt;

  if (typeof rec.mode !== 'string' || !VALID_HISTORY_MODES.has(rec.mode)) {
    return null;
  }
  const mode = rec.mode as HistoryGameMode;

  if (!Array.isArray(rec.players) || rec.players.length === 0) {
    return null;
  }

  const parsedPlayers: GameRecordPlayer[] = [];
  for (const item of rec.players) {
    const cleanPlayer = sanitizePlayerEntry(item);
    if (!cleanPlayer) return null;
    parsedPlayers.push(cleanPlayer);
  }

  const players = assignRanks(parsedPlayers);

  let winnerName: string | null;
  if (rec.winnerName === null) {
    winnerName = null;
  } else if (typeof rec.winnerName === 'string' && rec.winnerName.trim().length > 0) {
    winnerName = rec.winnerName.trim().replace(/\s+/g, ' ');
  } else {
    winnerName = deriveWinnerName(players);
  }

  const out: GameRecord = {
    id,
    endedAt,
    mode,
    players,
    winnerName,
  };

  if (typeof rec.rounds === 'number' && Number.isFinite(rec.rounds) && rec.rounds >= 0) {
    out.rounds = Math.floor(rec.rounds);
  }

  return out;
}

/**
 * Valide et nettoie une donnée brute d'historique.
 * Ignore silencieusement les entrées malformées, trie par date décroissante,
 * déduplique par identifiant et borne à MAX_HISTORY_GAMES (100) parties.
 * Ne lève jamais d'exception.
 */
export function sanitizeHistory(raw: unknown): HistoryStore {
  try {
    if (!raw || typeof raw !== 'object') {
      return createEmptyHistoryStore();
    }
    const rec = raw as Record<string, unknown>;
    if (rec.version !== 1 || !Array.isArray(rec.games)) {
      return createEmptyHistoryStore();
    }

    const validGames: GameRecord[] = [];
    for (const item of rec.games) {
      const clean = sanitizeGameRecord(item);
      if (clean) {
        validGames.push(clean);
      }
    }

    validGames.sort((a, b) => b.endedAt - a.endedAt);

    const seenIds = new Set<string>();
    const deduped: GameRecord[] = [];
    for (const game of validGames) {
      if (seenIds.has(game.id)) continue;
      seenIds.add(game.id);
      deduped.push(game);
      if (deduped.length >= MAX_HISTORY_GAMES) break;
    }

    return {
      version: 1,
      games: deduped,
    };
  } catch {
    return createEmptyHistoryStore();
  }
}

export function loadHistory(storage?: StorageLike | null): HistoryStore {
  if (!storage || typeof storage.getItem !== 'function') {
    return createEmptyHistoryStore();
  }
  try {
    const rawText = storage.getItem(HISTORY_STORAGE_KEY);
    if (!rawText) return createEmptyHistoryStore();
    const parsed: unknown = JSON.parse(rawText);
    return sanitizeHistory(parsed);
  } catch {
    return createEmptyHistoryStore();
  }
}

export function saveHistory(
  store: HistoryStore,
  storage?: StorageLike | null,
): boolean {
  if (!storage || typeof storage.setItem !== 'function') {
    return false;
  }
  try {
    const clean = sanitizeHistory(store);
    storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

/**
 * Enregistre une partie dans le store : ajoute, trie par date décroissante,
 * et tronque à 100 parties. Ne duplique pas une partie portant le même `id`.
 */
export function recordGame(store: HistoryStore, game: GameRecord): HistoryStore {
  const cleanStore = sanitizeHistory(store);
  const cleanGame = sanitizeGameRecord(game);
  if (!cleanGame) return cleanStore;

  if (cleanStore.games.some((existing) => existing.id === cleanGame.id)) {
    return cleanStore;
  }

  const merged = [...cleanStore.games, cleanGame].sort((a, b) => b.endedAt - a.endedAt);
  return {
    version: 1,
    games: merged.slice(0, MAX_HISTORY_GAMES),
  };
}

/**
 * Vérifie qu'un état final de partie est complet et exploitable pour
 * l'enregistrement dans l'historique local de l'appareil.
 * Refuse les états hors GAME_OVER, sans identifiant de partie, sans joueurs,
 * avec des scores incomplets/invalides, ou (en MULTI_GUEST) sans le joueur local.
 */
export function canRecordFinalGameState(
  state:
    | Pick<GameState, 'screen' | 'phase' | 'gameId' | 'mode' | 'myPlayerId' | 'players'>
    | null
    | undefined,
): boolean {
  if (!state || state.screen !== 'GAME' || state.phase !== 'GAME_OVER') return false;
  if (typeof state.gameId !== 'string' || state.gameId.trim().length === 0) return false;
  if (!Array.isArray(state.players) || state.players.length === 0) return false;

  for (const p of state.players) {
    if (!p || typeof p !== 'object') return false;
    if (typeof p.id !== 'number' || !Number.isFinite(p.id)) return false;
    if (typeof p.name !== 'string' || p.name.trim().length === 0) return false;
    if (!p.rows || typeof p.rows !== 'object') return false;
    if (!p.locks || typeof p.locks !== 'object') return false;
    for (const rowKey of ROW_KEYS) {
      const cells = p.rows[rowKey];
      if (!Array.isArray(cells)) return false;
      if (!cells.every((c) => typeof c === 'number' && Number.isFinite(c))) return false;
      if (typeof p.locks[rowKey] !== 'boolean') return false;
    }
    if (typeof p.penalties !== 'number' || !Number.isFinite(p.penalties) || p.penalties < 0) {
      return false;
    }
    if (!Number.isFinite(getTotalScore(p))) return false;
  }

  if (state.mode === 'MULTI_GUEST') {
    const hasMyPlayer = state.players.some((p) => p.id === state.myPlayerId);
    if (!hasMyPlayer) return false;
  }

  return true;
}

/**
 * Construit un GameRecord à partir de l'état final d'une partie Qwixx.
 * Si plusieurs joueurs partagent le meilleur score, `winnerName` vaut `null`.
 */
export function buildGameRecord(input: {
  id?: string;
  endedAt?: number;
  mode: HistoryGameMode;
  players: ReadonlyArray<PlayerData>;
  rounds?: number;
}): GameRecord {
  const endedAt =
    typeof input.endedAt === 'number' && Number.isFinite(input.endedAt)
      ? input.endedAt
      : Date.now();
  const id = input.id && input.id.trim() ? input.id.trim() : generateGameRecordId(endedAt);

  const scored = input.players.map((p) => ({
    name: String(p.name || `Joueur ${p.id + 1}`).trim().replace(/\s+/g, ' '),
    emoji: getPlayerAvatar(p).emoji,
    score: getTotalScore(p),
    rank: 0,
  }));

  const ranked = assignRanks(scored);
  const winnerName = deriveWinnerName(ranked);

  const record: GameRecord = {
    id,
    endedAt,
    mode: input.mode,
    players: ranked,
    winnerName,
  };

  if (typeof input.rounds === 'number' && Number.isFinite(input.rounds) && input.rounds > 0) {
    record.rounds = Math.floor(input.rounds);
  }

  return record;
}

/**
 * Agrège le palmarès par joueur (identifié par nom normalisé).
 * Trié par victoires décroissantes, puis points totaux décroissants,
 * puis meilleur score décroissant, puis nom alphabétique.
 *
 * En cas d'égalité parfaite en tête (`winnerName === null`), la partie
 * compte dans `games` mais n'attribue aucune victoire.
 */
export function computeStandings(store: HistoryStore): PlayerStanding[] {
  const clean = sanitizeHistory(store);
  const map = new Map<string, PlayerStanding>();

  for (const game of clean.games) {
    const normalizedWinner =
      game.winnerName !== null ? normalizePlayerName(game.winnerName) : null;

    // Vérifie aussi l'absence d'égalité parfaite sur les scores
    const topScore = Math.max(...game.players.map((p) => p.score));
    const leadersCount = game.players.filter((p) => p.score === topScore).length;
    const hasUniqueWinner = normalizedWinner !== null && leadersCount === 1;
    let winAwardedForGame = false;

    for (const p of game.players) {
      const key = normalizePlayerName(p.name);
      if (!key) continue;

      const isWinner =
        hasUniqueWinner && !winAwardedForGame && key === normalizedWinner && p.score === topScore;
      if (isWinner) {
        winAwardedForGame = true;
      }

      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          name: p.name,
          emoji: p.emoji,
          games: 1,
          wins: isWinner ? 1 : 0,
          totalPoints: p.score,
          bestScore: p.score,
          lastPlayedAt: game.endedAt,
        });
      } else {
        existing.games += 1;
        if (isWinner) existing.wins += 1;
        existing.totalPoints += p.score;
        if (p.score > existing.bestScore) existing.bestScore = p.score;
        if (game.endedAt >= existing.lastPlayedAt) {
          existing.lastPlayedAt = game.endedAt;
          existing.name = p.name;
          existing.emoji = p.emoji;
        }
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
    return a.name.localeCompare(b.name, 'fr');
  });
}

/**
 * Formate une date d'historique de façon lisible en français :
 * « aujourd'hui », « hier », ou date courte « JJ/MM » (ou « JJ/MM/AAAA » si autre année).
 */
export function formatHistoryDate(endedAt: number, now: number = Date.now()): string {
  const date = new Date(endedAt);
  const ref = new Date(now);
  if (Number.isNaN(date.getTime())) return '';

  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDay(ref) - startOfDay(date)) / 86_400_000);

  if (diffDays === 0) return "aujourd'hui";
  if (diffDays === 1) return 'hier';

  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  if (date.getFullYear() === ref.getFullYear()) {
    return `${dd}/${mm}`;
  }
  return `${dd}/${mm}/${date.getFullYear()}`;
}

export function formatHistoryMode(mode: HistoryGameMode): string {
  switch (mode) {
    case 'WIFI':
      return 'En ligne';
    case 'OFFLINE':
      return 'LAN';
    case 'LOCAL':
      return 'Local';
    case 'MANUAL':
      return 'Saisie';
  }
}
