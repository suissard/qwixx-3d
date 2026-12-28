import type {
  AiLevel,
  CellPick,
  DiceFramePose,
  GameStateEvent,
  LockLoserFeedback,
  Phase1Record,
  ProfileUpdateMessage,
  RosterEntry,
  RowKey,
  SerializedGameStatePayload,
} from '../sim';
import { normalizeLockedBy } from '../sim';
import { buildQrMatrix } from './qrSignal';

export type { RosterEntry };

export type RejectCode =
  | 'GAME_ALREADY_STARTED'
  | 'ROOM_FULL'
  | 'ALREADY_CONNECTED'
  | 'INVALID_ROOM';

export interface LobbyPeerPublic {
  id: number;
  name: string;
  emoji: string;
  avatarIdx: number;
  isHost: boolean;
  isBot: boolean;
  botLevel: AiLevel;
  connected: boolean;
  peerId?: string;
  activePeerId?: string;
}

export interface JoinMessage {
  type: 'JOIN';
  code?: string;
  token?: string;
  playerId?: number;
  peerId?: string;
  name: string;
  emoji?: string;
  avatarIdx?: number;
}

export interface RejectMessage {
  type: 'REJECT';
  reason: string;
  code?: RejectCode;
}

export interface LobbyStateMessage {
  type: 'LOBBY_STATE';
  roomCode: string;
  players: LobbyPeerPublic[];
  myPlayerId: number;
  hostEpoch?: number;
  hostPlayerId?: number;
  hostPeerId?: string;
  roster?: RosterEntry[];
}

export interface HostClaimMessage {
  type: 'HOST_CLAIM';
  epoch: number;
  hostPlayerId: number;
  hostPeerId: string;
  roomCode?: string;
}

export interface PingMessage {
  type: 'PING';
  ts: number;
  epoch: number;
  fromPlayerId?: number;
  fromPeerId?: string;
}

export interface PongMessage {
  type: 'PONG';
  ts: number;
  epoch: number;
  playerId?: number;
  peerId?: string;
  hostPlayerId?: number;
  hostPeerId?: string;
}

export interface RequestRollMessage {
  type: 'REQUEST_ROLL';
  token: string;
}

export interface Phase1PickMessage {
  type: 'P1_PICK';
  token: string;
  pick: CellPick | null;
}

export interface Phase1ConfirmMessage {
  type: 'P1_CONFIRM';
  token: string;
  pick: CellPick | null;
}

export interface Phase2PickMessage {
  type: 'P2_PICK';
  token: string;
  pick: CellPick | null;
}

export interface Phase2ConfirmMessage {
  type: 'P2_CONFIRM';
  token: string;
  pick: CellPick | null;
}

export interface LockLoserAltMessage {
  type: 'LOCK_LOSER_ALT';
  token: string;
  row: RowKey;
  idx: number;
}

export interface DiceFrameMessage {
  type: 'DICE_FRAME';
  frames: DiceFramePose[];
}

export interface DiceFinalMessage {
  type: 'DICE_FINAL';
  poses: DiceFramePose[];
}

export type GuestToHostMessage =
  | JoinMessage
  | ProfileUpdateMessage
  | RequestRollMessage
  | Phase1PickMessage
  | Phase1ConfirmMessage
  | Phase2PickMessage
  | Phase2ConfirmMessage
  | LockLoserAltMessage
  | PingMessage
  | PongMessage;

export type HostToGuestMessage =
  | RejectMessage
  | LobbyStateMessage
  | DiceFrameMessage
  | DiceFinalMessage
  | ProfileUpdateMessage
  | SerializedGameStatePayload
  | HostClaimMessage
  | PingMessage
  | PongMessage;

export type NetMessage = GuestToHostMessage | HostToGuestMessage;

export function serializeNetMessage(msg: NetMessage): string {
  return JSON.stringify(msg);
}

export function deserializeNetMessage(raw: string | NetMessage): NetMessage | null {
  try {
    const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object' || !('type' in parsed)) return null;
    const msg = parsed as Record<string, unknown>;
    if (msg.type === 'GAME_STATE') {
      return deserializeGameStatePayload(msg);
    }
    return parsed as NetMessage;
  } catch {
    return null;
  }
}

export function serializeGameStatePayload(payload: SerializedGameStatePayload): string {
  return JSON.stringify(payload);
}

export function deserializeGameStatePayload(
  raw: string | Record<string, unknown>,
): SerializedGameStatePayload {
  const obj: Record<string, unknown> =
    typeof raw === 'string' ? (JSON.parse(raw) as Record<string, unknown>) : raw;

  const rawPhase1Done =
    obj.phase1Done && typeof obj.phase1Done === 'object'
      ? (obj.phase1Done as Record<string, Phase1Record>)
      : {};
  const phase1Done: Record<number, Phase1Record> = {};
  for (const [k, v] of Object.entries(rawPhase1Done)) {
    if (!v || typeof v !== 'object') continue;
    phase1Done[Number(k)] = {
      acted: Boolean(v.acted),
      pick: v.pick ? { row: v.pick.row, idx: v.pick.idx } : null,
    };
  }

  const rawNotices =
    obj.lockArbitrationNotices && typeof obj.lockArbitrationNotices === 'object'
      ? (obj.lockArbitrationNotices as Record<string, LockLoserFeedback>)
      : {};
  const lockArbitrationNotices: Record<number, LockLoserFeedback> = {};
  for (const [k, v] of Object.entries(rawNotices)) {
    if (!v || typeof v !== 'object') continue;
    lockArbitrationNotices[Number(k)] = {
      ...v,
      remainingMoves: Array.isArray(v.remainingMoves)
        ? v.remainingMoves.map((m) => ({ ...m }))
        : [],
    };
  }

  const rawPlayers = Array.isArray(obj.players) ? obj.players : [];
  const players = rawPlayers.map((entry) => {
    const p = entry as SerializedGameStatePayload['players'][number];
    return {
      id: p.id,
      name: p.name,
      emoji: p.emoji,
      avatarIdx: p.avatarIdx,
      isBot: Boolean(p.isBot),
      botLevel: p.botLevel || 'medium',
      rows: {
        red: [...(p.rows?.red || [])],
        yellow: [...(p.rows?.yellow || [])],
        green: [...(p.rows?.green || [])],
        blue: [...(p.rows?.blue || [])],
      },
      locks: {
        red: Boolean(p.locks?.red),
        yellow: Boolean(p.locks?.yellow),
        green: Boolean(p.locks?.green),
        blue: Boolean(p.locks?.blue),
      },
      penalties: Number(p.penalties) || 0,
      connected: p.connected !== false,
    };
  });

  const diceObj = obj.dice as SerializedGameStatePayload['dice'];
  const lockedObj = obj.lockedRows as SerializedGameStatePayload['lockedRows'];

  const result: SerializedGameStatePayload = {
    type: 'GAME_STATE',
    transport: typeof obj.transport === 'string' ? obj.transport : 'NONE',
    roomCode: typeof obj.roomCode === 'string' ? obj.roomCode : '',
    myPlayerId: typeof obj.myPlayerId === 'number' ? obj.myPlayerId : 0,
    players,
    activePlayerIdx: typeof obj.activePlayerIdx === 'number' ? obj.activePlayerIdx : 0,
    phase: obj.phase as SerializedGameStatePayload['phase'],
    dice: {
      white1: diceObj.white1,
      white2: diceObj.white2,
      red: diceObj.red,
      yellow: diceObj.yellow,
      green: diceObj.green,
      blue: diceObj.blue,
    },
    lockedRows: {
      red: Boolean(lockedObj?.red),
      yellow: Boolean(lockedObj?.yellow),
      green: Boolean(lockedObj?.green),
      blue: Boolean(lockedObj?.blue),
    },
    lockedBy: normalizeLockedBy(obj.lockedBy),
    lockArbitrationNotices,
    phase1Done,
    activeCrossedInPhase1: Boolean(obj.activeCrossedInPhase1),
    phase2Pick: obj.phase2Pick
      ? {
          row: (obj.phase2Pick as CellPick).row,
          idx: (obj.phase2Pick as CellPick).idx,
        }
      : null,
    victoryReason: typeof obj.victoryReason === 'string' ? obj.victoryReason : '',
    journal: Array.isArray(obj.journal)
      ? (obj.journal as SerializedGameStatePayload['journal']).map((e) => ({ ...e }))
      : [],
    event: (obj.event as GameStateEvent | null) ?? null,
  };

  if (typeof obj.hostEpoch === 'number' && Number.isFinite(obj.hostEpoch)) {
    result.hostEpoch = obj.hostEpoch;
  }
  if (typeof obj.hostPlayerId === 'number' && Number.isFinite(obj.hostPlayerId)) {
    result.hostPlayerId = obj.hostPlayerId;
  }
  if (typeof obj.hostPeerId === 'string') {
    result.hostPeerId = obj.hostPeerId;
  }
  if (Array.isArray(obj.roster)) {
    result.roster = obj.roster
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .map((r) => {
        const entry: RosterEntry = {
          playerId: Number(r.playerId) || 0,
          name: typeof r.name === 'string' ? r.name : '',
          emoji: typeof r.emoji === 'string' ? r.emoji : '',
          seat: Number(r.seat) || 0,
          peerId: typeof r.peerId === 'string' ? r.peerId : '',
          isBot: Boolean(r.isBot),
          connected: r.connected !== false,
        };
        if (typeof r.tokenHash === 'string' && r.tokenHash) {
          entry.tokenHash = r.tokenHash;
        }
        if (typeof r.token === 'string' && r.token) {
          entry.token = r.token;
        }
        return entry;
      });
  }

  return result;
}

/**
 * Generates a scalable SVG QR code string using the v23-safe `buildQrMatrix` from `qrSignal.ts`,
 * preserving the mandatory 4-module quiet zone.
 */
export function buildQrSvgString(payload: string): string {
  const qr = buildQrMatrix(payload);
  const count = qr.getModuleCount();
  const quiet = 4;
  const total = count + quiet * 2;
  const parts: string[] = [];
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        parts.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${parts.join('')}" fill="#000000"/></svg>`;
}
