import type { MouseEvent } from 'react';
import {
  AI_LEVELS,
  canInteractWithViewedSheet,
  formatPlayerDisplayName,
  getActivePlayerColorDiceHints,
  getCurrentTempPick,
  getManualLockPriorityList,
  getPlayerAvatar,
  getRightmostCrossIdx,
  getRowLockerName,
  getRowScore,
  getTotalScore,
  getValidCellsForCurrentPhase,
  ROW_DEFS,
  shouldShowColorDiceIndicator,
  type GameState,
  type RemainingMoveInfo,
  type RowKey,
} from '../sim';

export interface ScorecardProps {
  state: GameState;
  sheetEnterKey?: string | number;
  shakeKey?: number;
  onTapCell: (row: RowKey, idx: number, el: HTMLButtonElement) => void;
  onTapManualLockedCell: (row: RowKey, idx: number) => void;
  onApplyLockLoserAlt: (loserId: number, row: RowKey, idx: number) => void;
  onDismissManualRefusal: () => void;
  onDismissLockLoser: () => void;
  onBackToMySheet?: () => void;
}

const SCORE_LEGEND = [
  ['1x', '1'],
  ['2x', '3'],
  ['3x', '6'],
  ['4x', '10'],
  ['5x', '15'],
  ['6x', '21'],
  ['7x', '28'],
  ['8x', '36'],
  ['9x', '45'],
  ['10x', '55'],
  ['11x', '66'],
  ['12x', '78'],
] as const;

const COLOR_HINT_BORDER_CLASSES: Record<RowKey, string> = {
  red: 'border-red-600/50',
  yellow: 'border-yellow-600/50',
  green: 'border-green-600/50',
  blue: 'border-blue-600/50',
};

export function Scorecard({
  state,
  sheetEnterKey,
  shakeKey = 0,
  onTapCell,
  onTapManualLockedCell,
  onApplyLockLoserAlt,
  onDismissManualRefusal,
  onDismissLockLoser,
  onBackToMySheet,
}: ScorecardProps) {
  const player = state.players[state.viewingPlayerIdx];
  const activePlayer = state.players[state.activePlayerIdx];
  if (!player || !activePlayer) return null;

  const isMulti = state.mode === 'MULTI_HOST' || state.mode === 'MULTI_GUEST';
  const isViewingActive = player.id === activePlayer.id;
  const isPeekingOther = isMulti && player.id !== state.myPlayerId;
  const tempPick = getCurrentTempPick(state);
  const validMap = getValidCellsForCurrentPhase(state, player);
  const av = getPlayerAvatar(player);
  const playerDisp = formatPlayerDisplayName(player, state.players);
  const activeDisp = formatPlayerDisplayName(activePlayer, state.players);
  const canInteract = canInteractWithViewedSheet(state);

  // Aperçu Action 2 (dés colorés) sur la feuille du joueur actif pendant Action 1
  const colorHintCellSet = new Set<string>();
  if (state.phase === 'PHASE_1' && shouldShowColorDiceIndicator(state) && isViewingActive) {
    for (const hint of getActivePlayerColorDiceHints(state)) {
      if (hint.locked) continue;
      for (const idx of hint.legalIdxs) {
        colorHintCellSet.add(`${hint.row}:${idx}`);
      }
    }
  }

  const notices = state.lockArbitrationNotices || {};
  let activeNotice = notices[player.id] || null;
  if (!activeNotice && !isMulti) {
    const anyKey = Object.keys(notices).find((k) => {
      const n = notices[Number(k)];
      return n && !n.consumed;
    });
    if (anyKey !== undefined) activeNotice = notices[Number(anyKey)];
  }

  const loserAltMap = new Map<string, RemainingMoveInfo>();
  if (activeNotice && !activeNotice.consumed && activeNotice.loserId === player.id) {
    activeNotice.remainingMoves.forEach((m) => {
      loserAltMap.set(`${m.row}:${m.idx}`, m);
    });
  }

  let roleBadgeText = isMulti ? 'Adversaire' : 'Action 1';
  let roleBadgeClass =
    'px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide bg-sky-400/20 text-sky-300 border border-sky-400/35';
  if (player.isBot) {
    const lvlLabel = (AI_LEVELS.find((l) => l.key === player.botLevel) || AI_LEVELS[1]).label;
    roleBadgeText = `IA • ${lvlLabel}`;
    roleBadgeClass =
      'px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide bg-violet-400/20 text-violet-300 border border-violet-400/35';
  } else if (isViewingActive) {
    roleBadgeText = 'Joueur actif';
    roleBadgeClass =
      'px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide bg-amber-400/20 text-amber-300 border border-amber-400/35';
  } else if (isMulti && player.id === state.myPlayerId) {
    roleBadgeText = 'Ma fiche';
    roleBadgeClass =
      'px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide bg-emerald-400/20 text-emerald-300 border border-emerald-400/35';
  }

  let instructionText = 'Partie terminée !';
  if (isPeekingOther) {
    instructionText = `Score actuel : ${getTotalScore(player, tempPick)} pts (consultation)`;
  } else if (state.phase === 'MANUAL_INPUT') {
    instructionText = isViewingActive
      ? 'Saisissez les valeurs des vrais dés ci-dessus.'
      : `En attente de la saisie de ${activeDisp}...`;
  } else if (state.phase === 'ROLL') {
    instructionText = isViewingActive
      ? 'Touchez « Lancer les dés » pour jouer !'
      : `En attente du lancer de ${activeDisp}...`;
  } else if (state.phase === 'ROLLING') {
    instructionText = 'Croisez les doigts !';
  } else if (state.phase === 'PHASE_1') {
    const rec = state.phase1Done[player.id];
    const wSum = state.dice.white1 + state.dice.white2;
    if (isMulti && rec && rec.acted) {
      instructionText = 'Choix validé ! En attente des autres joueurs...';
    } else if (tempPick) {
      instructionText = `Super ! Validez ou touchez une autre case ${wSum}.`;
    } else if (validMap.size > 0) {
      let priorityHint = '';
      if (state.mode === 'MANUAL') {
        const multiLockRow = ROW_DEFS.find(
          (r) =>
            getManualLockPriorityList(
              state.players,
              state.activePlayerIdx,
              r.key,
              wSum,
              state.lockedRows,
            ).length >= 2,
        );
        if (multiLockRow) {
          const list = getManualLockPriorityList(
            state.players,
            state.activePlayerIdx,
            multiLockRow.key,
            wSum,
            state.lockedRows,
          );
          priorityHint = ` • Priorité clôture ${multiLockRow.label} : ${list.map((c) => c.name).join(' → ')}`;
        }
      }
      instructionText = `Cochez un ${wSum} lumineux (facultatif) ou passez.${priorityHint}`;
    } else {
      instructionText =
        state.mode === 'MANUAL'
          ? `Aucun coup possible pour ${wSum} — tu passes.`
          : `Aucun ${wSum} cochable — touchez Passer.`;
    }
  } else if (state.phase === 'PHASE_2') {
    if (!isViewingActive) {
      instructionText = `${activeDisp} joue l'Action 2 (Blanc + Couleur)...`;
    } else if (tempPick) {
      instructionText = 'Choix prêt ! Validez pour terminer votre tour.';
    } else if (validMap.size > 0) {
      instructionText = `Blanc + Couleur : cochez une case lumineuse${!state.activeCrossedInPhase1 ? ' (sinon -5 pts !)' : ' ou terminez.'}`;
    } else {
      instructionText = !state.activeCrossedInPhase1
        ? 'Aucune combinaison possible : coup manqué (-5 pts) 😬'
        : 'Aucune combinaison couleur possible — terminez le tour.';
    }
  }

  const noticePlayer =
    activeNotice && state.players.find((p) => p.id === activeNotice.loserId);
  const noticePrefix =
    noticePlayer && noticePlayer.id !== player.id
      ? `${formatPlayerDisplayName(noticePlayer, state.players)} : `
      : '';

  return (
    <section id="scorecard-wrapper" className="px-3 mt-2.5 flex-1">
      <div
        id="scorecard-card"
        key={`${sheetEnterKey ?? 'sheet'}-${shakeKey}`}
        className={`bg-slate-900/85 backdrop-blur-md border border-white/15 rounded-2xl p-2.5 sm:p-3.5 shadow-2xl ${
          shakeKey > 0 ? 'animate-shake' : sheetEnterKey ? 'sheet-enter' : ''
        }`}
      >
        {/* Bannière consultation fiche adverse en multijoueur */}
        {isPeekingOther && (
          <div
            id="peek-banner"
            className="mb-2 px-2.5 py-1.5 rounded-xl bg-sky-500/20 border border-sky-400/40 flex items-center justify-between gap-2 text-xs"
          >
            <span className="text-sky-200 font-semibold truncate">
              👁️ Aperçu de la fiche d&apos;un autre joueur
            </span>
            <button
              id="btn-back-my-sheet"
              type="button"
              onClick={onBackToMySheet}
              className="btn-3d px-2.5 py-1 rounded-lg bg-sky-500 text-white font-bold text-[11px] shrink-0"
            >
              Ma fiche
            </button>
          </div>
        )}

        {/* Bannière refus explicite verrouillage (Mode Saisie) */}
        {state.mode === 'MANUAL' && Boolean(state.manualRefusalMessage) && (
          <div
            id="manual-refusal-banner"
            className="mb-2 px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/50 text-rose-200 text-xs font-bold flex items-center justify-between gap-2"
          >
            <span id="manual-refusal-text">⚠️ {state.manualRefusalMessage}</span>
            <button
              id="btn-dismiss-manual-refusal"
              type="button"
              onClick={onDismissManualRefusal}
              className="px-2 py-0.5 rounded-lg bg-rose-950/60 text-rose-200 text-[11px] font-bold shrink-0"
            >
              ✕
            </button>
          </div>
        )}

        {/* Bannière arbitrage clôture simultanée (perdant) */}
        {activeNotice && !activeNotice.consumed && (
          <div
            id="lock-loser-banner"
            className="mb-2 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/50 text-amber-100 text-xs space-y-1.5"
          >
            <div className="flex items-start justify-between gap-2">
              <span id="lock-loser-text" className="font-semibold leading-snug">
                {noticePrefix}
                {activeNotice.message}
              </span>
              <button
                id="btn-dismiss-lock-loser"
                type="button"
                onClick={onDismissLockLoser}
                className="px-2 py-0.5 rounded-lg bg-amber-950/60 text-amber-200 text-[11px] font-bold shrink-0"
              >
                ✕
              </button>
            </div>
            {activeNotice.hasAlternative && activeNotice.remainingMoves.length > 0 && (
              <div id="lock-loser-actions" className="flex flex-wrap items-center gap-1.5">
                {activeNotice.remainingMoves.map((m) => (
                  <button
                    key={`${m.row}:${m.idx}`}
                    type="button"
                    onClick={() => onApplyLockLoserAlt(activeNotice.loserId, m.row, m.idx)}
                    className="lock-loser-alt-btn btn-3d px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold text-[11px]"
                  >
                    ✓ Jouer {m.rowLabel} {m.number}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* En-tête fiche */}
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <span
              id="sheet-avatar"
              className={`w-9 h-9 rounded-xl ${av.bg} border flex items-center justify-center text-xl leading-none shrink-0`}
            >
              {av.emoji}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2
                  id="sheet-player-name"
                  className="font-display font-bold text-base sm:text-lg text-white truncate"
                >
                  {playerDisp}
                </h2>
                <span id="sheet-role-badge" className={roleBadgeClass}>
                  {roleBadgeText}
                </span>
              </div>
              <p
                id="sheet-instruction"
                className="text-[11px] sm:text-xs text-slate-300 leading-tight truncate"
              >
                {instructionText}
              </p>
            </div>
          </div>

          <div className="text-right shrink-0 bg-slate-950/70 px-2.5 py-1 rounded-xl border border-white/10">
            <div className="text-[9px] uppercase tracking-wider font-bold text-slate-400">Score</div>
            <div
              id="sheet-total-score"
              className="font-display font-bold text-lg sm:text-xl text-amber-300 leading-none"
            >
              {getTotalScore(player, tempPick)}
            </div>
          </div>
        </div>

        {/* Les 4 rangées de couleurs Qwixx */}
        <div id="scorecard-rows" className="space-y-1.5 sm:space-y-2">
          {ROW_DEFS.map((r) => {
            const isLockedGlobal = state.lockedRows[r.key];
            const crossedSet = new Set(player.rows[r.key]);
            const rightmost = getRightmostCrossIdx(player, r.key);
            const rowScore = getRowScore(player, r.key, tempPick);
            const isTempRowLock = Boolean(tempPick && tempPick.row === r.key && tempPick.idx === 10);
            const playerLockedThisRow = player.locks[r.key] || isTempRowLock;
            const hasOwner =
              state.lockedBy && state.lockedBy[r.key] !== null && state.lockedBy[r.key] !== undefined;
            const lockLabel = hasOwner
              ? `🔒 Verrouillée par ${getRowLockerName(state, r.key)}`
              : '🔒 Clôturée';

            return (
              <div
                key={r.key}
                data-row={r.key}
                className={`relative rounded-xl p-1 sm:p-1.5 ${r.rowClass} shadow-inner`}
              >
                <div className="grid grid-cols-12 gap-0.5 sm:gap-1 items-center">
                  {r.numbers.map((num, idx) => {
                    const isCrossedPermanent = crossedSet.has(idx);
                    const isTempSelected = Boolean(
                      tempPick && tempPick.row === r.key && tempPick.idx === idx,
                    );
                    const isSkipped = !isCrossedPermanent && idx < rightmost;
                    const isValid = validMap.has(`${r.key}:${idx}`);
                    const isLoserAlt = !isValid && loserAltMap.has(`${r.key}:${idx}`);
                    const isColorHint =
                      !isCrossedPermanent &&
                      !isLockedGlobal &&
                      colorHintCellSet.has(`${r.key}:${idx}`);
                    const isLastNeedsFive =
                      idx === 10 && !isCrossedPermanent && player.rows[r.key].length < 5;
                    const animKey = `${player.id}:${r.key}:${idx}`;
                    const shouldAnimateDraw = state.lastAnimatedKey === animKey && isTempSelected;

                    const isManualLockedCandidate =
                      state.mode === 'MANUAL' &&
                      isLockedGlobal &&
                      (!state.lockedBy || state.lockedBy[r.key] !== player.id) &&
                      canInteract &&
                      !isCrossedPermanent &&
                      idx > rightmost &&
                      ((state.phase === 'PHASE_1' &&
                        num === state.dice.white1 + state.dice.white2) ||
                        (state.phase === 'PHASE_2' &&
                          player.id === activePlayer.id &&
                          (num === state.dice.white1 + state.dice[r.key] ||
                            num === state.dice.white2 + state.dice[r.key])));

                    let cellClasses =
                      'relative h-9 sm:h-11 rounded-md sm:rounded-lg font-display font-bold text-xs sm:text-base flex items-center justify-center transition-all ';
                    if (isTempSelected) {
                      cellClasses +=
                        'bg-white text-slate-900 cell-selected-temp animate-pop cursor-pointer ';
                    } else if (isCrossedPermanent) {
                      cellClasses += 'bg-white/95 text-slate-900/40 ';
                    } else if (isValid || isLoserAlt) {
                      cellClasses += 'bg-white text-slate-900 cell-valid ';
                    } else if (isManualLockedCandidate) {
                      cellClasses +=
                        'bg-slate-950/45 text-white/45 cursor-pointer hover:bg-rose-950/50 ';
                    } else if (isSkipped || isLockedGlobal) {
                      cellClasses += 'bg-slate-950/35 text-white/30 ';
                    } else {
                      cellClasses += 'bg-white/85 ';
                    }

                    const applyTextColor =
                      !isCrossedPermanent &&
                      !isSkipped &&
                      !isLockedGlobal &&
                      !isValid &&
                      !isLoserAlt &&
                      !isTempSelected;

                    const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
                      if (isValid) onTapCell(r.key, idx, e.currentTarget);
                      else if (isLoserAlt) onApplyLockLoserAlt(player.id, r.key, idx);
                      else if (isManualLockedCandidate) onTapManualLockedCell(r.key, idx);
                    };

                    return (
                      <button
                        key={idx}
                        type="button"
                        data-cell={`${r.key}:${idx}`}
                        data-color-hint-cell={isColorHint ? 'true' : undefined}
                        aria-label={`${r.label} ${num}`}
                        disabled={!isValid && !isLoserAlt && !isManualLockedCandidate}
                        style={applyTextColor ? { color: r.textCol } : undefined}
                        className={cellClasses}
                        onClick={handleClick}
                      >
                        <span className={isLastNeedsFive && !isLockedGlobal ? 'opacity-65' : ''}>
                          {num}
                        </span>
                        {isColorHint && !isTempSelected && (
                          <span
                            aria-hidden="true"
                            data-color-hint-frame={r.key}
                            className={`pointer-events-none absolute inset-[1px] rounded-[5px] sm:rounded-md border-2 border-dashed bg-transparent ${COLOR_HINT_BORDER_CLASSES[r.key]}`}
                          />
                        )}
                        {(isCrossedPermanent || isTempSelected) && (
                          <svg
                            viewBox="0 0 36 36"
                            className={`absolute inset-0 w-full h-full p-1 pointer-events-none ${
                              shouldAnimateDraw ? 'animate-draw' : ''
                            }`}
                          >
                            <line
                              x1="6"
                              y1="6"
                              x2="30"
                              y2="30"
                              stroke={isTempSelected ? '#0f172a' : '#1e293b'}
                              strokeWidth="4.5"
                              strokeLinecap="round"
                              className="x-stroke-1"
                            />
                            <line
                              x1="30"
                              y1="6"
                              x2="6"
                              y2="30"
                              stroke={isTempSelected ? '#0f172a' : '#1e293b'}
                              strokeWidth="4.5"
                              strokeLinecap="round"
                              className="x-stroke-2"
                            />
                          </svg>
                        )}
                        {!isCrossedPermanent && !isTempSelected && isSkipped && (
                          <span className="absolute inset-x-1.5 h-[1.5px] bg-white/20 -rotate-12 pointer-events-none" />
                        )}
                      </button>
                    );
                  })}

                  <div
                    data-row-score={r.key}
                    className={`relative h-9 sm:h-11 rounded-md sm:rounded-lg flex flex-col items-center justify-center border ${
                      playerLockedThisRow
                        ? 'bg-amber-300 border-white text-slate-900 shadow-lg animate-pop'
                        : isLockedGlobal
                          ? 'bg-slate-950/50 border-white/10 text-white/40'
                          : 'bg-black/20 border-white/25 text-white'
                    }`}
                  >
                    <span className="text-xs sm:text-sm leading-none">
                      {playerLockedThisRow || isLockedGlobal ? '🔒' : '🔓'}
                    </span>
                    <span
                      className={`text-[8px] sm:text-[9px] font-extrabold leading-none mt-0.5 ${
                        playerLockedThisRow ? 'text-slate-900' : 'text-white/90'
                      }`}
                    >
                      {rowScore}
                    </span>
                  </div>
                </div>

                {isLockedGlobal && (
                  <div className="row-locked-overlay absolute inset-0 rounded-xl pointer-events-none flex items-center justify-center">
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-950/85 border border-white/20 text-[10px] font-display font-bold text-white tracking-wide shadow">
                      {lockLabel}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Barème des points + Coups manqués (-5) */}
        <div className="mt-3 pt-2.5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex-1 overflow-x-auto no-scrollbar">
            <div className="grid grid-cols-12 gap-0.5 text-center bg-slate-950/60 p-1 rounded-lg border border-white/5 min-w-[260px]">
              {SCORE_LEGEND.map(([cnt, pts]) => (
                <div key={cnt} className="text-[8px] sm:text-[9px] text-slate-400 font-bold">
                  {cnt}
                  <div
                    className={`text-[10px] ${cnt === '12x' ? 'text-amber-300' : 'text-white'}`}
                  >
                    {pts}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 bg-slate-950/60 px-2.5 py-1.5 rounded-xl border border-white/10">
            <div className="text-[10px] font-bold text-rose-300 leading-tight">
              Coups manqués
              <br />
              <span className="text-rose-400/80 font-normal">-5 pts chacun</span>
            </div>
            <div id="penalty-boxes" className="flex items-center gap-1.5">
              {[0, 1, 2, 3].map((i) => {
                const crossed = i < player.penalties;
                return (
                  <div
                    key={i}
                    className={`w-7 h-7 sm:w-8 sm:h-8 rounded-lg border-2 flex items-center justify-center font-display font-bold text-sm transition-all ${
                      crossed
                        ? 'bg-rose-500 border-rose-300 text-white shadow-md shadow-rose-500/40 animate-pop'
                        : 'bg-slate-900 border-slate-600 text-slate-600'
                    }`}
                  >
                    {crossed ? '✕' : ''}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
