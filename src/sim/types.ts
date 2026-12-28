export type RowKey = 'red' | 'yellow' | 'green' | 'blue';
export type DieKey = 'white1' | 'white2' | RowKey;
export type WhiteDieKey = 'white1' | 'white2';
export type AiLevel = 'easy' | 'medium' | 'hard';
export type AiSpeed = 'normal' | 'fast';

export type SetupTab = 'LOCAL' | 'WIFI' | 'OFFLINE' | 'MANUAL';
export type GameMode = 'LOCAL' | 'MULTI_HOST' | 'MULTI_GUEST' | 'MANUAL';
export type GamePhase =
  | 'ROLL'
  | 'ROLLING'
  | 'MANUAL_INPUT'
  | 'PHASE_1'
  | 'PHASE_2'
  | 'GAME_OVER';

export interface RowDef {
  readonly key: RowKey;
  readonly label: string;
  readonly numbers: readonly number[];
  readonly hex: string;
  readonly textCol: string;
  readonly rowClass: string;
}

export interface AvatarPreset {
  readonly emoji: string;
  readonly bg: string;
}

export interface AiLevelDef {
  readonly key: AiLevel;
  readonly label: string;
}

export interface ManualDieDef {
  readonly key: DieKey;
  readonly label: string;
  readonly isWhite: boolean;
  readonly badgeClass: string;
  readonly activeClass: string;
}

export type DiceValues = Record<DieKey, number>;
export type ManualDiceDraft = Record<DieKey, number | null>;
export type LockedRows = Record<RowKey, boolean>;
export type LockedBy = Record<RowKey, number | null>;
export type PlayerRows = Record<RowKey, number[]>;
export type PlayerLocks = Record<RowKey, boolean>;

export interface CellPick {
  row: RowKey;
  idx: number;
}

export interface PlayerData {
  id: number;
  name: string;
  emoji: string;
  avatarIdx: number;
  isBot: boolean;
  botLevel: AiLevel;
  token: string | null;
  connected: boolean;
  rows: PlayerRows;
  locks: PlayerLocks;
  penalties: number;
}

export interface Phase1Record {
  acted: boolean;
  pick: CellPick | null;
}

export interface LockClaim {
  row: RowKey;
  playerId: number;
  seq?: number;
  idx?: number;
}

export interface LockResolution {
  row: RowKey;
  winnerId: number;
  losers: number[];
}

export interface RemainingMoveInfo {
  row: RowKey;
  idx: number;
  number: number;
  rowLabel: string;
}

export interface LockLoserFeedback {
  row: RowKey;
  rowLabel: string;
  winnerId: number;
  winnerName: string;
  loserId: number;
  remainingMoves: RemainingMoveInfo[];
  hasAlternative: boolean;
  consumed: boolean;
  message: string;
}

export interface LockCelebrationItem {
  row: RowKey;
  label: string;
  winnerId: number;
  winnerName: string;
}

export type JournalEntryKind = 'START' | 'ROLL' | 'CROSS' | 'LOCK' | 'PENALTY' | 'PROFILE' | 'VICTORY' | 'INFO';

export interface JournalEntry {
  id: string;
  kind: JournalEntryKind;
  playerId: number | null;
  text: string;
  oldName?: string;
  oldEmoji?: string;
}

export interface ManualTurnSnapshot {
  players: PlayerData[];
  activePlayerIdx: number;
  lockedRows: LockedRows;
  lockedBy: LockedBy;
  activeCrossedInPhase1: boolean;
  journalLength: number;
  dice: DiceValues;
}

export type PenaltyState = 'neutral' | 'warning' | 'eliminated';

export interface PenaltyStatus {
  count: number;
  state: PenaltyState;
  text: string;
  badgeLabel: string;
  ariaLabel: string;
  pillClass: string;
  penaltyClass: string;
}

export interface DeviceProfile {
  name: string;
  emoji: string;
  avatarIdx: number;
}

export interface LoadedDeviceProfile extends DeviceProfile {
  isDefault: boolean;
  persisted: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ProfileUpdateMessage {
  type: 'PROFILE_UPDATE';
  playerId: number;
  token: string | null;
  name: string;
  emoji: string;
  avatarIdx: number;
}

export interface SetupPlayerConfig {
  name: string;
  emoji: string;
  avatarIdx: number;
  isBot: boolean;
  botLevel: AiLevel;
}

export interface SetupState {
  tab: SetupTab;
  count: number;
  aiSpeed: AiSpeed;
  players: SetupPlayerConfig[];
  wifiProfile: DeviceProfile;
  offlineProfile: DeviceProfile;
}

export interface AiDecisionPlayerView {
  rows: PlayerRows;
  locks: PlayerLocks;
  penalties: number;
}

export interface AiDecisionState {
  phase: GamePhase;
  player: AiDecisionPlayerView;
  dice: DiceValues;
  lockedRows: LockedRows;
  isActive: boolean;
  activeCrossedInPhase1: boolean;
  lockedCount?: number;
}

export interface ManualRulesStateView {
  players: PlayerData[];
  activePlayerIdx: number;
  phase: GamePhase;
  dice: DiceValues;
  lockedRows: LockedRows;
  lockedBy?: Partial<LockedBy> | null;
  activeCrossedInPhase1?: boolean;
}

export type GameEffect =
  | { type: 'TOAST'; message: string; duration?: number }
  | { type: 'SOUND'; name: 'roll' | 'settled' | 'cross' | 'undo' | 'lock' | 'penalty' | 'next' | 'victory'; combo?: number }
  | { type: 'VIBRATE'; pattern: number | number[] }
  | { type: 'LOCK_CELEBRATION'; items: LockCelebrationItem[] }
  | { type: 'PENALTY_SHAKE' }
  | { type: 'VICTORY_FX' };

export type GameStateEvent =
  | { kind: 'GAME_START'; firstName: string }
  | { kind: 'ROLL_START' }
  | { kind: 'PHASE_1_START' }
  | { kind: 'LOCK'; lockedNames?: string[]; lockInfos?: LockCelebrationItem[] }
  | { kind: 'PHASE_2_START' }
  | { kind: 'PENALTY'; actorName: string }
  | { kind: 'NEXT_TURN' }
  | { kind: 'VICTORY' };

export interface DiceFramePose {
  id: DieKey;
  v: number;
  p: [number, number, number];
  q: [number, number, number, number];
}

export interface NetOutboxEntry {
  seq: number;
  event: GameStateEvent | null;
}

export interface LobbyPlayerSpec {
  id: number;
  token: string;
  name: string;
  emoji: string;
  avatarIdx: number;
  isHost: boolean;
  isBot?: boolean;
  botLevel?: AiLevel;
  connected: boolean;
}

export interface GameState {
  gameId: string;
  rounds: number;
  screen: 'SETUP' | 'GAME';
  mode: GameMode;
  myPlayerId: number;
  players: PlayerData[];
  activePlayerIdx: number;
  viewingPlayerIdx: number;
  phase: GamePhase;
  dice: DiceValues;
  lockedRows: LockedRows;
  lockedBy: LockedBy;

  phase1Order: number[];
  phase1Done: Record<number, Phase1Record>;
  phase1PendingLocks: LockClaim[];
  phase1ClaimSeq: number;
  lockArbitrationNotices: Record<number, LockLoserFeedback>;

  activeCrossedInPhase1: boolean;
  phase2Pick: CellPick | null;
  localTempPick: CellPick | null;
  selectedWhiteDieForP2: WhiteDieKey | null;
  manualDiceDraft: ManualDiceDraft;
  manualDiceError: string;
  manualEditHistory: DieKey[];
  manualTurnSnapshot: ManualTurnSnapshot | null;
  manualRefusalMessage: string;
  victoryReason: string;
  victoryModalOpen: boolean;
  lastAnimatedKey: string | null;
  journal: JournalEntry[];
  journalExpanded: boolean;
  journalSeq: number;
  /** Seeded PRNG state for AI decisions (updated deterministically). */
  aiSeed: number;
  /** Pending one-shot UI/audio/FX effects produced by the last reducer transition. */
  lastEffects: GameEffect[];
  /** Pending network events produced by the last authoritative host transition. */
  lastNetEvents: Array<GameStateEvent | null>;
  /** Monotonic sequence counter for authoritative host broadcasts (prevents drops under batching). */
  netSeq: number;
  /** Bounded ring buffer of sequenced host broadcast events drained by GameContext. */
  netOutbox: NetOutboxEntry[];
}

export interface RosterEntry {
  playerId: number;
  name: string;
  emoji: string;
  seat: number;
  peerId: string;
  isBot: boolean;
  connected: boolean;
  /** Empreinte SHA-256 du token secret (jamais le token en clair). */
  tokenHash?: string;
  /** Présent uniquement sur l'entrée du destinataire ; jamais transmis pour les autres joueurs. */
  token?: string;
}

export interface SerializedGameStatePayload {
  type: 'GAME_STATE';
  transport: string;
  roomCode: string;
  myPlayerId: number;
  players: Array<{
    id: number;
    name: string;
    emoji: string;
    avatarIdx: number;
    isBot: boolean;
    botLevel: AiLevel;
    rows: PlayerRows;
    locks: PlayerLocks;
    penalties: number;
    connected: boolean;
  }>;
  activePlayerIdx: number;
  phase: GamePhase;
  dice: DiceValues;
  lockedRows: LockedRows;
  lockedBy: LockedBy;
  lockArbitrationNotices: Record<number, LockLoserFeedback>;
  phase1Done: Record<number, Phase1Record>;
  activeCrossedInPhase1: boolean;
  phase2Pick: CellPick | null;
  victoryReason: string;
  journal: JournalEntry[];
  event: GameStateEvent | null;
  hostEpoch?: number;
  hostPlayerId?: number;
  hostPeerId?: string;
  roster?: RosterEntry[];
}
