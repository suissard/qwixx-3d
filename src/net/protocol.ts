import type {
  AiLevel,
  CellPick,
  DiceFramePose,
  GameStateEvent,
  LockLoserFeedback,
  Phase1Record,
  ProfileUpdateMessage,
  RowKey,
  SerializedGameStatePayload,
} from '../sim';
import { normalizeLockedBy } from '../sim';
import { buildQrMatrix } from './qrSignal';

export interface LobbyPeerPublic {
  id: number;
  name: string;
  emoji: string;
  avatarIdx: number;
  isHost: boolean;
  isBot: boolean;
  botLevel: AiLevel;
  connected: boolean;
}

export interface JoinMessage {
  type: 'JOIN';
  token: string;
  name: string;
  emoji?: string;
  avatarIdx?: number;
}

export interface RejectMessage {
  type: 'REJECT';
  reason: string;
}

export interface LobbyStateMessage {
  type: 'LOBBY_STATE';
  roomCode: string;
  players: LobbyPeerPublic[];
  myPlayerId: number;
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
  | LockLoserAltMessage;

export type HostToGuestMessage =
  | RejectMessage
  | LobbyStateMessage
  | DiceFrameMessage
  | DiceFinalMessage
  | ProfileUpdateMessage
  | SerializedGameStatePayload;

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

  return {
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
