import { getManualPhase1Order, type StorageLike } from '../sim';
import type { HostClaimMessage, RosterEntry } from './protocol';

export const ROOM_SESSION_STORAGE_KEY = 'qwixx3d.roomSession.v1';

export interface SessionStorageLike extends StorageLike {
  removeItem?: (key: string) => void;
}

export interface SavedRoomSession {
  v: 1;
  code: string;
  token: string;
  playerId: number;
  hostPeerId?: string;
  rosterPeerIds?: string[];
  epoch?: number;
  inGame?: boolean;
}

export interface RosterSourcePeer {
  id: number;
  name: string;
  emoji: string;
  peerId?: string;
  isBot?: boolean;
  connected: boolean;
  token?: string;
  tokenHash?: string;
}

export interface HostAuthorityState {
  epoch: number;
  hostPlayerId: number;
  hostPeerId: string;
}

export type HostClaimDecision = 'ACCEPT_AND_YIELD' | 'IGNORE';

/* ------------------------------------------------------------
   1. Hachage SHA-256 pur synchrone (aucune dépendance externe)
   Permet à un hôte promu de vérifier le token d'un joueur qui
   revient sans que le token en clair ait jamais été diffusé.
   ------------------------------------------------------------ */

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function encodeUtf8(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input);
  }
  const out: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let code = input.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else {
      if ((code & 0xfc00) === 0xd800 && i + 1 < input.length) {
        const next = input.charCodeAt(++i);
        code = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
        out.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      } else {
        out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
  }
  return new Uint8Array(out);
}

export function hashToken(token: string): string {
  const bytes = encodeUtf8(`qwixx3d:token:v1:${token}`);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

/* ------------------------------------------------------------
   2. Construction du roster sans fuite de token
   ------------------------------------------------------------ */

/**
 * Construit la liste publique des participants destinée à `recipientPlayerId`.
 * Seul le destinataire reçoit son propre `token` ; les autres entrées ne
 * contiennent jamais le token en clair (uniquement `tokenHash` pour permettre
 * la vérification après une future reprise d'hébergement).
 */
export function buildRosterForRecipient(
  peers: ReadonlyArray<RosterSourcePeer>,
  recipientPlayerId: number,
): RosterEntry[] {
  return peers.map((p, seat) => {
    const hash = p.tokenHash || (p.token && !p.isBot ? hashToken(p.token) : '');
    const entry: RosterEntry = {
      playerId: p.id,
      name: p.name,
      emoji: p.emoji,
      seat,
      peerId: p.peerId || '',
      isBot: Boolean(p.isBot),
      connected: p.connected !== false,
    };
    if (hash) {
      entry.tokenHash = hash;
    }
    if (p.id === recipientPlayerId && p.token && !p.isBot) {
      entry.token = p.token;
    }
    return entry;
  });
}

/* ------------------------------------------------------------
   3. Élection déterministe du nouvel hôte & arbitrage d'epoch
   Réutilise directement `getManualPhase1Order` (ordre de tour).
   ------------------------------------------------------------ */

function normalizeRosterBySeat(roster: ReadonlyArray<RosterEntry>): RosterEntry[] {
  return [...roster].sort((a, b) => a.seat - b.seat || a.playerId - b.playerId);
}

/**
 * Retourne la liste ordonnée des candidats humains éligibles à la reprise,
 * dans l'ordre de tour à partir du siège de l'hôte perdu (réutilise
 * `getManualPhase1Order` de `src/sim/rules.ts`).
 */
export function getFailoverCandidateOrder(
  roster: ReadonlyArray<RosterEntry>,
  lostHostSeat: number,
  alivePlayerIds?: ReadonlySet<number>,
): RosterEntry[] {
  const sorted = normalizeRosterBySeat(roster);
  if (sorted.length === 0) return [];
  const startIdx = sorted.findIndex((entry) => entry.seat === lostHostSeat);
  const safeStart = startIdx >= 0 ? startIdx : Math.max(0, Math.min(lostHostSeat, sorted.length - 1));

  // Réutilisation directe de la logique d'ordre de tour du moteur sim
  const turnOrder = getManualPhase1Order(sorted, safeStart);
  const candidates: RosterEntry[] = [];

  for (let i = 1; i < turnOrder.length; i++) {
    const entry = sorted[turnOrder[i]];
    if (!entry) continue;
    if (entry.isBot) continue;
    if (!entry.peerId) continue;
    if (alivePlayerIds) {
      if (!alivePlayerIds.has(entry.playerId)) continue;
    } else if (!entry.connected) {
      continue;
    }
    candidates.push(entry);
  }
  return candidates;
}

/**
 * Élit de façon déterministe le prochain hôte à partir du roster, du siège de
 * l'hôte perdu et de l'ensemble optionnel des joueurs encore joignables.
 */
export function electNextHost(
  roster: ReadonlyArray<RosterEntry>,
  lostHostSeat: number,
  alivePlayerIds?: ReadonlySet<number>,
): RosterEntry | null {
  const ordered = getFailoverCandidateOrder(roster, lostHostSeat, alivePlayerIds);
  return ordered.length > 0 ? ordered[0] : null;
}

/**
 * Arbitre un `HOST_CLAIM` entrant par rapport à l'autorité courante.
 * - Tout claim sans epoch entier strictement positif est ignoré.
 * - Un epoch strictement supérieur l'emporte toujours (le client cède).
 * - Un epoch strictement inférieur est ignoré.
 * - À epoch égal entre deux prétendants distincts, l'ordre de tour déterministe
 *   (`getManualPhase1Order`) à partir de `lostHostSeat` départage de manière
 *   identique sur tous les clients.
 */
export function resolveHostClaim(
  current: HostAuthorityState,
  incoming: Pick<HostClaimMessage, 'epoch' | 'hostPlayerId' | 'hostPeerId'>,
  roster: ReadonlyArray<RosterEntry>,
  lostHostSeat: number,
): HostClaimDecision {
  if (
    typeof incoming.epoch !== 'number' ||
    !Number.isInteger(incoming.epoch) ||
    incoming.epoch <= 0
  ) {
    return 'IGNORE';
  }
  if (typeof incoming.hostPlayerId !== 'number' || !incoming.hostPeerId) {
    return 'IGNORE';
  }

  if (incoming.epoch > current.epoch) {
    return 'ACCEPT_AND_YIELD';
  }
  if (incoming.epoch < current.epoch) {
    return 'IGNORE';
  }

  // Epoch égal
  if (
    incoming.hostPlayerId === current.hostPlayerId &&
    incoming.hostPeerId === current.hostPeerId
  ) {
    return 'IGNORE';
  }

  const sorted = normalizeRosterBySeat(roster);
  if (sorted.length > 0) {
    const startIdx = sorted.findIndex((e) => e.seat === lostHostSeat);
    const safeStart = startIdx >= 0 ? startIdx : 0;
    const turnOrder = getManualPhase1Order(sorted, safeStart);
    const rankById = new Map<number, number>();
    turnOrder.forEach((idx, rank) => {
      const entry = sorted[idx];
      if (entry) rankById.set(entry.playerId, rank);
    });
    const inRank = rankById.get(incoming.hostPlayerId) ?? Number.MAX_SAFE_INTEGER;
    const curRank = rankById.get(current.hostPlayerId) ?? Number.MAX_SAFE_INTEGER;
    if (inRank !== curRank) {
      return inRank < curRank ? 'ACCEPT_AND_YIELD' : 'IGNORE';
    }
  }

  return incoming.hostPlayerId < current.hostPlayerId ? 'ACCEPT_AND_YIELD' : 'IGNORE';
}

/* ------------------------------------------------------------
   4. Persistance de session dans sessionStorage (clé versionnée)
   ------------------------------------------------------------ */

export function getBrowserSessionStorage(): SessionStorageLike | null {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function saveRoomSession(
  data: Omit<SavedRoomSession, 'v'>,
  storage: SessionStorageLike | null = getBrowserSessionStorage(),
): boolean {
  if (!storage) return false;
  if (!data.code || !data.token || typeof data.playerId !== 'number') return false;
  const payload: SavedRoomSession = {
    v: 1,
    code: String(data.code),
    token: String(data.token),
    playerId: Math.trunc(data.playerId),
    ...(data.hostPeerId ? { hostPeerId: String(data.hostPeerId) } : {}),
    ...(Array.isArray(data.rosterPeerIds)
      ? { rosterPeerIds: data.rosterPeerIds.filter((id) => typeof id === 'string' && id.length > 0) }
      : {}),
    ...(typeof data.epoch === 'number' && Number.isFinite(data.epoch) ? { epoch: data.epoch } : {}),
    ...(typeof data.inGame === 'boolean' ? { inGame: data.inGame } : {}),
  };
  try {
    storage.setItem(ROOM_SESSION_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadRoomSession(
  storage: SessionStorageLike | null = getBrowserSessionStorage(),
): SavedRoomSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ROOM_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedRoomSession> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.v !== 1 ||
      typeof parsed.code !== 'string' ||
      parsed.code.length === 0 ||
      typeof parsed.token !== 'string' ||
      parsed.token.length === 0 ||
      typeof parsed.playerId !== 'number' ||
      !Number.isFinite(parsed.playerId)
    ) {
      return null;
    }
    return {
      v: 1,
      code: parsed.code,
      token: parsed.token,
      playerId: Math.trunc(parsed.playerId),
      hostPeerId: typeof parsed.hostPeerId === 'string' ? parsed.hostPeerId : undefined,
      rosterPeerIds: Array.isArray(parsed.rosterPeerIds)
        ? parsed.rosterPeerIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : undefined,
      epoch: typeof parsed.epoch === 'number' && Number.isFinite(parsed.epoch) ? parsed.epoch : 0,
      inGame: typeof parsed.inGame === 'boolean' ? parsed.inGame : true,
    };
  } catch {
    return null;
  }
}

export function clearRoomSession(
  storage: SessionStorageLike | null = getBrowserSessionStorage(),
): boolean {
  if (!storage) return false;
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(ROOM_SESSION_STORAGE_KEY);
    } else {
      storage.setItem(ROOM_SESSION_STORAGE_KEY, '');
    }
    return true;
  } catch {
    return false;
  }
}
