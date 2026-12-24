import {
  formatPlayerDisplayName,
  getCurrentTempPick,
  getPlayerAvatar,
  getRightmostCrossIdx,
  getRowLockerName,
  getRowScore,
  getTotalScore,
  ROW_DEFS,
  type GameState,
} from '../sim';

export interface ManualAllSheetsProps {
  state: GameState;
  onSelectPlayer: (playerIdx: number) => void;
}

export function ManualAllSheets({ state, onSelectPlayer }: ManualAllSheetsProps) {
  if (state.mode !== 'MANUAL' || state.players.length === 0) return null;

  const viewingIdx = state.viewingPlayerIdx;
  const activeIdx = state.activePlayerIdx;
  const currentTempPick = getCurrentTempPick(state);

  return (
    <section id="manual-all-sheets" className="px-3 mt-2.5">
      <div className="bg-slate-900/75 backdrop-blur-md border border-white/10 rounded-2xl p-2.5 shadow-lg space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-display font-bold text-slate-200">
            📋 Feuilles de la table (en direct)
          </span>
          <span className="text-[10px] font-semibold text-slate-400">
            {state.players.length} joueurs
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {state.players.map((p, idx) => {
            const isCurrent = idx === viewingIdx;
            const isActive = idx === activeIdx;
            const tempPick = isCurrent ? currentTempPick : null;
            const total = getTotalScore(p, tempPick);
            const av = getPlayerAvatar(p);
            const disp = formatPlayerDisplayName(p, state.players);
            const p1Rec = state.phase === 'PHASE_1' ? state.phase1Done[p.id] : null;
            const badgeText = isCurrent
              ? state.phase === 'MANUAL_INPUT'
                ? 'Saisie'
                : 'À jouer'
              : isActive
                ? 'Actif'
                : p1Rec && p1Rec.acted
                  ? '✅ Fait'
                  : '⏳ Attente';
            const badgeCls = isCurrent
              ? 'bg-amber-400/25 text-amber-200 border-amber-400/50'
              : isActive
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                : 'bg-slate-800 text-slate-300 border-white/10';

            return (
              <div
                key={p.id}
                role={state.phase === 'MANUAL_INPUT' ? 'button' : undefined}
                tabIndex={state.phase === 'MANUAL_INPUT' ? 0 : undefined}
                onClick={() => state.phase === 'MANUAL_INPUT' && onSelectPlayer(idx)}
                onKeyDown={(e) => {
                  if (state.phase === 'MANUAL_INPUT' && (e.key === 'Enter' || e.key === ' ')) {
                    onSelectPlayer(idx);
                  }
                }}
                className={`manual-sheet-card rounded-xl p-2 border transition-all ${
                  state.phase === 'MANUAL_INPUT' ? 'cursor-pointer' : ''
                } ${
                  isCurrent
                    ? 'bg-slate-800/95 border-amber-400 ring-2 ring-amber-400/35 shadow-lg'
                    : 'bg-slate-950/65 border-white/10 opacity-90'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 mb-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-lg ${av.bg} border text-sm flex items-center justify-center shrink-0`}
                    >
                      {av.emoji}
                    </span>
                    <span className="font-display font-bold text-xs text-white truncate">
                      {disp}
                    </span>
                    <span className={`px-1.5 rounded text-[9px] font-bold border ${badgeCls} shrink-0`}>
                      {badgeText}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-bold text-rose-300">❌ {p.penalties}/4</span>
                    <span className="font-display font-bold text-sm text-amber-300">{total} pts</span>
                  </div>
                </div>

                <div className="space-y-1">
                  {ROW_DEFS.map((r) => {
                    const crossedSet = new Set(p.rows[r.key]);
                    const rightmost = getRightmostCrossIdx(p, r.key);
                    const isLockedGlobal = state.lockedRows[r.key];
                    const lockerName = isLockedGlobal ? getRowLockerName(state, r.key) : '';
                    const playerLocked =
                      p.locks[r.key] || Boolean(tempPick && tempPick.row === r.key && tempPick.idx === 10);
                    const rScore = getRowScore(p, r.key, tempPick);

                    return (
                      <div key={r.key} className={`rounded-lg p-1 ${r.rowClass} space-y-0.5`}>
                        <div className="grid grid-cols-12 gap-0.5 items-center">
                          {r.numbers.map((n, cellIdx) => {
                            const isCrossed = crossedSet.has(cellIdx);
                            const isTemp = Boolean(
                              tempPick && tempPick.row === r.key && tempPick.idx === cellIdx,
                            );
                            const isSkipped = !isCrossed && cellIdx < rightmost;
                            const cls = isTemp
                              ? 'bg-amber-300 text-slate-900 font-extrabold ring-1 ring-white'
                              : isCrossed
                                ? 'bg-white text-slate-900 font-extrabold'
                                : isSkipped || isLockedGlobal
                                  ? 'bg-slate-950/45 text-white/30'
                                  : 'bg-white/80 text-slate-900/75';
                            return (
                              <span
                                key={cellIdx}
                                className={`h-5 rounded text-[9px] flex items-center justify-center ${cls}`}
                              >
                                {isCrossed || isTemp ? '✕' : n}
                              </span>
                            );
                          })}
                          <span
                            className={`h-5 rounded text-[9px] font-bold flex items-center justify-center ${
                              playerLocked ? 'bg-amber-300 text-slate-900' : 'bg-black/30 text-white'
                            }`}
                          >
                            {playerLocked || isLockedGlobal ? '🔒' : rScore}
                          </span>
                        </div>
                        {isLockedGlobal && (
                          <div className="text-[9px] font-bold text-white/95 bg-slate-950/65 rounded px-1.5 truncate">
                            🔒 {lockerName}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
