import {
  formatPenaltyStatus,
  formatPlayerDisplayName,
  getPlayerAvatar,
  getTotalScore,
  ROW_DEFS,
  type CellPick,
  type GamePhase,
  type Phase1Record,
  type PlayerData,
  type RowKey,
} from '../sim';

export interface PlayerStatusStripProps {
  players: ReadonlyArray<PlayerData>;
  activePlayerIdx: number;
  viewingPlayerIdx: number;
  phase: GamePhase;
  phase1Done: Record<number, Phase1Record>;
  currentTempPick: CellPick | null;
  phase2Pick?: CellPick | null;
  isMulti?: boolean;
  myPlayerId?: number;
  onSelectPlayer?: (playerIdx: number) => void;
}

const ROW_DOT_COLOR: Record<RowKey, string> = {
  red: 'bg-red-500',
  yellow: 'bg-yellow-400',
  green: 'bg-green-500',
  blue: 'bg-blue-500',
};

export function PlayerStatusStrip({
  players,
  activePlayerIdx,
  viewingPlayerIdx,
  phase,
  phase1Done,
  currentTempPick,
  phase2Pick = null,
  isMulti = false,
  myPlayerId = 0,
  onSelectPlayer,
}: PlayerStatusStripProps) {
  return (
    <div
      id="players-strip"
      className="flex items-center gap-1.5 px-3 py-1.5 overflow-x-auto no-scrollbar"
    >
      {players.map((p, idx) => {
        const isActive = idx === activePlayerIdx;
        const isViewing = idx === viewingPlayerIdx;
        const isMe = isMulti && p.id === myPlayerId;
        let tempPick: CellPick | null = null;
        if (isViewing) {
          tempPick = currentTempPick;
        } else if (isMulti) {
          if (phase === 'PHASE_1') {
            const rec = phase1Done[p.id];
            if (rec && !rec.acted && rec.pick) tempPick = rec.pick;
          } else if (phase === 'PHASE_2' && isActive && phase2Pick) {
            tempPick = phase2Pick;
          }
        }
        const score = getTotalScore(p, tempPick);
        const av = getPlayerAvatar(p);
        const dispName = formatPlayerDisplayName(p, players);
        const pen = formatPenaltyStatus(p.penalties);
        const lockedDefs = ROW_DEFS.filter((r) => p.locks && p.locks[r.key]);

        let statusDot: React.ReactNode = null;
        if (pen.state === 'eliminated') {
          statusDot = (
            <span className="px-1 py-0.2 rounded text-[8px] font-extrabold uppercase tracking-wide bg-rose-500 text-white shrink-0">
              ÉLIMINÉ
            </span>
          );
        } else if (isMulti && p.connected === false) {
          statusDot = (
            <span className="text-[10px]" title="Déconnecté">
              ⚠️
            </span>
          );
        } else if (phase === 'PHASE_1') {
          const rec = phase1Done[p.id];
          if (rec && rec.acted) statusDot = <span className="text-[10px]">✅</span>;
          else if (isViewing || isMulti)
            statusDot = <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />;
          else statusDot = <span className="text-[10px] opacity-60">⏳</span>;
        } else if (isActive) {
          statusDot = <span className="text-[10px]">🎲</span>;
        }

        const baseSurface = isViewing
          ? pen.state === 'eliminated'
            ? 'bg-rose-950/90 border-rose-400 ring-1 ring-rose-400/50 shadow-lg'
            : pen.state === 'warning'
              ? 'bg-amber-950/70 border-amber-400 shadow-lg shadow-amber-500/20'
              : 'bg-slate-800 border-amber-400 shadow-lg shadow-amber-500/15'
          : pen.pillClass || 'bg-slate-900/80 border-white/10 opacity-85 hover:opacity-100';

        return (
          <button
            key={p.id}
            type="button"
            data-pidx={idx}
            data-player-id={p.id}
            data-penalty-state={pen.state}
            aria-label={`${dispName} — ${score} points, ${pen.ariaLabel}`}
            onClick={() => onSelectPlayer?.(idx)}
            className={`player-pill shrink-0 flex flex-col gap-0.5 px-2 py-1 rounded-xl border transition-all text-left ${baseSurface}`}
          >
            <div className="flex items-center gap-1 min-w-0">
              <span
                className={`w-5 h-5 rounded-md ${av.bg} border text-xs flex items-center justify-center leading-none shrink-0`}
              >
                {av.emoji}
              </span>
              <span
                className={`text-[11px] font-bold ${
                  pen.state === 'eliminated' ? 'text-rose-200 line-through' : 'text-white'
                } max-w-[78px] truncate`}
              >
                {dispName}
                {isMe ? ' (Moi)' : ''}
              </span>
              {p.isBot && (
                <span className="px-1 rounded text-[8px] uppercase bg-violet-400/25 text-violet-200 border border-violet-400/40 shrink-0">
                  IA
                </span>
              )}
              {statusDot}
            </div>
            <div className="flex items-center gap-1 text-[9px] leading-none">
              <span className="font-bold text-amber-300">{score} pts</span>
              <span
                className={`px-1 py-0.5 rounded border font-bold ${pen.penaltyClass}`}
                data-penalty-count={pen.count}
              >
                {pen.state === 'warning' ? '⚠️ ' : ''}
                {pen.text}
              </span>
              {lockedDefs.length > 0 ? (
                <span
                  className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-400/20 border border-amber-400/45 text-[9px] font-bold text-amber-200"
                  title={`${lockedDefs.length} rangée${lockedDefs.length > 1 ? 's' : ''} clôturée${lockedDefs.length > 1 ? 's' : ''}`}
                >
                  🔒
                  {lockedDefs.map((r) => (
                    <span
                      key={r.key}
                      className={`w-1.5 h-1.5 rounded-full ${ROW_DOT_COLOR[r.key] || 'bg-amber-300'} inline-block`}
                    />
                  ))}
                </span>
              ) : (
                <span className="text-[9px] font-semibold text-slate-400" title="Aucune clôture">
                  🔒0
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
