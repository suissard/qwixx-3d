import {
  canInteractWithViewedSheet,
  formatPlayerDisplayName,
  getPlayerAvatar,
  getRowLockerName,
  MANUAL_DIE_DEFS,
  ROW_DEFS,
  type DieKey,
  type GameState,
  type RowKey,
  type WhiteDieKey,
} from '../sim';

export interface ManualDiceSectionProps {
  state: GameState;
  onSetDie: (dieKey: DieKey, value: number) => void;
  onUndoDie: () => void;
  onClearDice: () => void;
  onCorrectDice: () => void;
  onToggleWhiteDie: (dieKey: WhiteDieKey) => void;
}

export function ManualDiceSection({
  state,
  onSetDie,
  onUndoDie,
  onClearDice,
  onCorrectDice,
  onToggleWhiteDie,
}: ManualDiceSectionProps) {
  const activeP = state.players[state.activePlayerIdx];
  if (!activeP) return null;

  const activeAv = getPlayerAvatar(activeP);
  const activeDisp = formatPlayerDisplayName(activeP, state.players);
  const canCorrectTurn = state.phase === 'PHASE_1' || state.phase === 'PHASE_2';

  let pillText = 'Partie terminée';
  if (state.phase === 'MANUAL_INPUT') pillText = `Saisie des dés • ${activeDisp}`;
  else if (state.phase === 'PHASE_1') pillText = "Action 1 • Dés blancs (Dans l'ordre du tour)";
  else if (state.phase === 'PHASE_2') pillText = `Action 2 • ${activeDisp} (Blanc + Couleur)`;

  const w1Draft = state.manualDiceDraft.white1;
  const w2Draft = state.manualDiceDraft.white2;
  const hasBothWhites = Number.isInteger(w1Draft) && Number.isInteger(w2Draft);
  const wSumText = hasBothWhites
    ? `${w1Draft} + ${w2Draft} = ${(w1Draft ?? 0) + (w2Draft ?? 0)}`
    : `${w1Draft ?? '?'} + ${w2Draft ?? '?'} = —`;

  const w1 = state.dice.white1;
  const w2 = state.dice.white2;
  const wSum = w1 + w2;
  const isP1 = state.phase === 'PHASE_1';
  const isP2 = state.phase === 'PHASE_2';
  const canFilterP2 = isP2 && canInteractWithViewedSheet(state);
  const selW = state.selectedWhiteDieForP2;

  return (
    <section id="manual-dice-section" className="px-3 mt-1">
      <div className="rounded-2xl p-3 bg-slate-900/90 backdrop-blur-md border border-emerald-400/30 shadow-2xl space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            id="manual-phase-pill"
            className="px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-bold bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 flex items-center gap-1.5"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span id="manual-phase-pill-text">{pillText}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-950/70 border border-white/10 text-slate-300">
              🎲 Vrais dés sur la table
            </span>
            {canCorrectTurn && (
              <button
                id="btn-manual-correct-top"
                type="button"
                onClick={onCorrectDice}
                className="btn-3d btn-slate px-2.5 py-1 rounded-xl text-[11px] font-bold"
              >
                ✏️ Corriger les dés
              </button>
            )}
          </div>
        </div>

        {state.phase === 'MANUAL_INPUT' ? (
          <div id="manual-dice-input-card" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-slate-950/75 border border-white/10">
              <div className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
                <span>{activeAv.emoji}</span>
                <span>{activeDisp} saisit les dés de la table</span>
              </div>
              <div className="px-2.5 py-1 rounded-lg bg-amber-400/20 border border-amber-400/50 text-amber-300 font-display font-bold text-xs sm:text-sm">
                Blancs : {wSumText}
              </div>
            </div>

            <div className="space-y-1.5">
              {MANUAL_DIE_DEFS.map((def) => {
                const isLockedColor = !def.isWhite && state.lockedRows[def.key as RowKey];
                const curVal = state.manualDiceDraft[def.key];
                if (isLockedColor) {
                  const lockerName = getRowLockerName(state, def.key as RowKey);
                  return (
                    <div
                      key={def.key}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-950/55 border border-white/10 opacity-75"
                    >
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${def.badgeClass}`}
                      >
                        {def.label}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-300">
                        🔒 Clôturée par {lockerName} — dé retiré
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={def.key}
                    className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-slate-950/65 border ${
                      curVal ? 'border-emerald-400/40' : 'border-white/10'
                    }`}
                  >
                    <span
                      className={`w-20 shrink-0 px-2 py-1 rounded-lg text-[11px] font-bold text-center ${def.badgeClass}`}
                    >
                      {def.label}
                    </span>
                    <div className="grid grid-cols-6 gap-1 flex-1">
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <button
                          key={n}
                          type="button"
                          aria-pressed={curVal === n}
                          onClick={() => onSetDie(def.key, n)}
                          className={`manual-die-pick-btn btn-3d h-9 rounded-lg font-display font-bold text-sm border transition-all ${
                            curVal === n
                              ? def.activeClass
                              : 'bg-slate-800/90 text-slate-200 border-white/15 hover:border-white/35'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {state.manualDiceError && (
              <div
                id="manual-dice-error"
                className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/50 text-rose-200 text-xs font-bold"
              >
                ⚠️ {state.manualDiceError}
              </div>
            )}

            <div className="flex items-center gap-2 pt-0.5">
              <button
                id="btn-manual-undo-die"
                type="button"
                disabled={state.manualEditHistory.length === 0}
                onClick={onUndoDie}
                className="btn-3d btn-slate px-3 py-2 rounded-xl text-xs font-bold"
              >
                ↩️ Corriger
              </button>
              <button
                id="btn-manual-clear-dice"
                type="button"
                onClick={onClearDice}
                className="btn-3d btn-slate px-3 py-2 rounded-xl text-xs font-bold"
              >
                🗑️ Effacer
              </button>
              <span className="flex-1 text-right text-[11px] text-slate-400">
                Entiers 1–6 requis
              </span>
            </div>
          </div>
        ) : (
          <div
            id="manual-dice-summary-card"
            className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-slate-950/75 border border-white/10"
          >
            <div className="flex items-center gap-1.5">
              {isP1 ? (
                <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-400/20 border border-amber-400/60 shadow">
                  <span className="w-6 h-6 rounded-md bg-white text-slate-900 font-display font-bold text-sm flex items-center justify-center shadow">
                    {w1}
                  </span>
                  <span className="text-slate-300 font-bold text-xs">+</span>
                  <span className="w-6 h-6 rounded-md bg-white text-slate-900 font-display font-bold text-sm flex items-center justify-center shadow">
                    {w2}
                  </span>
                  <span className="text-amber-300 font-display font-bold text-sm ml-1">
                    = {wSum}
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1 px-1.5 py-1 rounded-lg bg-slate-800/90 border border-white/10">
                  <button
                    type="button"
                    disabled={!canFilterP2}
                    onClick={() => canFilterP2 && onToggleWhiteDie('white1')}
                    className={`manual-white-die-btn w-6 h-6 rounded-md bg-white text-slate-900 font-display font-bold text-sm flex items-center justify-center shadow transition-transform ${
                      selW === 'white1'
                        ? 'ring-2 ring-amber-400 scale-110'
                        : selW === 'white2'
                          ? 'opacity-45'
                          : ''
                    }`}
                  >
                    {w1}
                  </button>
                  <span className="text-slate-400 font-bold text-xs">/</span>
                  <button
                    type="button"
                    disabled={!canFilterP2}
                    onClick={() => canFilterP2 && onToggleWhiteDie('white2')}
                    className={`manual-white-die-btn w-6 h-6 rounded-md bg-white text-slate-900 font-display font-bold text-sm flex items-center justify-center shadow transition-transform ${
                      selW === 'white2'
                        ? 'ring-2 ring-amber-400 scale-110'
                        : selW === 'white1'
                          ? 'opacity-45'
                          : ''
                    }`}
                  >
                    {w2}
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {ROW_DEFS.map((r) => {
                if (state.lockedRows[r.key]) {
                  return (
                    <span
                      key={r.key}
                      className="w-6 h-6 rounded-md bg-slate-800/80 border border-white/10 text-slate-400 text-[11px] flex items-center justify-center"
                      title={`Clôturée par ${getRowLockerName(state, r.key)}`}
                    >
                      🔒
                    </span>
                  );
                }
                const styleBg =
                  r.key === 'red'
                    ? 'bg-red-500 text-white'
                    : r.key === 'yellow'
                      ? 'bg-yellow-400 text-slate-900'
                      : r.key === 'green'
                        ? 'bg-green-500 text-white'
                        : 'bg-blue-500 text-white';
                return (
                  <span
                    key={r.key}
                    className={`w-6 h-6 rounded-md ${styleBg} font-display font-bold text-sm flex items-center justify-center shadow ${
                      isP2 ? 'ring-2 ring-white/80 scale-105' : 'opacity-65'
                    }`}
                  >
                    {state.dice[r.key]}
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
