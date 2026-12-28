import {
  evaluateManualPassState,
  formatPlayerDisplayName,
  getPlayerAvatar,
  validateManualDiceInput,
  type GameState,
} from '../sim';

export interface ActionDockProps {
  state: GameState;
  onRoll: () => void;
  onSubmitManualDice: () => void;
  onUndoPick: () => void;
  onConfirmPhase1: () => void;
  onConfirmPhase2: () => void;
  onSkipOfflineP1?: () => void;
  onSkipOfflineTurn?: () => void;
  onBackToMySheet?: () => void;
  onShowVictoryModal: () => void;
}

export function ActionDock({
  state,
  onRoll,
  onSubmitManualDice,
  onUndoPick,
  onConfirmPhase1,
  onConfirmPhase2,
  onSkipOfflineP1,
  onSkipOfflineTurn,
  onBackToMySheet,
  onShowVictoryModal,
}: ActionDockProps) {
  const activePlayer = state.players[state.activePlayerIdx];
  const viewingPlayer = state.players[state.viewingPlayerIdx];
  if (!activePlayer || !viewingPlayer) return null;

  const isMulti = state.mode === 'MULTI_HOST' || state.mode === 'MULTI_GUEST';
  const isMyTurn = !isMulti || activePlayer.id === state.myPlayerId;
  const activeAv = getPlayerAvatar(activePlayer);
  const activeDisp = formatPlayerDisplayName(activePlayer, state.players);
  const viewingDisp = formatPlayerDisplayName(viewingPlayer, state.players);

  let content: React.ReactNode = null;

  if (state.phase === 'MANUAL_INPUT') {
    const draftCheck = validateManualDiceInput(state.manualDiceDraft, state.lockedRows);
    content = (
      <button
        id="dock-btn-submit-manual-dice"
        type="button"
        onClick={onSubmitManualDice}
        className={`btn-3d ${draftCheck.valid ? 'btn-emerald' : 'btn-slate'} w-full py-3.5 sm:py-4 rounded-2xl font-display font-bold text-base sm:text-lg flex items-center justify-center gap-2`}
      >
        <span>✅</span>{' '}
        {draftCheck.valid
          ? `Valider les dés (Blancs = ${draftCheck.whiteSum})`
          : `Valider les dés (${activeDisp})`}
      </button>
    );
  } else if (state.phase === 'ROLL') {
    if (activePlayer.isBot) {
      content = (
        <button
          type="button"
          disabled
          className="btn-3d btn-slate w-full py-3.5 sm:py-4 rounded-2xl font-display font-bold text-base sm:text-lg flex items-center justify-center gap-2"
        >
          <span>🤖</span> {activeAv.emoji} {activeDisp} (IA) prépare son lancer...
        </button>
      );
    } else if (isMyTurn) {
      content = (
        <button
          id="dock-btn-roll"
          type="button"
          onClick={onRoll}
          className="btn-3d btn-gold w-full py-3.5 sm:py-4 rounded-2xl font-display font-bold text-lg sm:text-xl flex items-center justify-center gap-2"
        >
          <span>🎲</span> LANCER LES DÉS{!isMulti ? ` (${activeDisp})` : ' !'}
        </button>
      );
    } else {
      const canSkipOfflineActive =
        state.mode === 'MULTI_HOST' && activePlayer.connected === false && Boolean(onSkipOfflineTurn);
      content = (
        <>
          <button
            type="button"
            disabled
            className="btn-3d btn-slate flex-1 py-3.5 sm:py-4 rounded-2xl font-display font-bold text-base sm:text-lg flex items-center justify-center gap-2"
          >
            <span>⏳</span> Au tour de {activeAv.emoji} {activeDisp} de lancer...
          </button>
          {canSkipOfflineActive && (
            <button
              id="dock-btn-skip-offline-turn"
              type="button"
              onClick={onSkipOfflineTurn}
              className="btn-3d btn-danger px-3.5 py-3.5 sm:py-4 rounded-2xl font-bold text-xs shrink-0"
            >
              ⏭️ Passer absent
            </button>
          )}
        </>
      );
    }
  } else if (state.phase === 'ROLLING') {
    content = (
      <button
        type="button"
        disabled
        className="btn-3d btn-slate w-full py-3.5 sm:py-4 rounded-2xl font-display font-bold text-lg flex items-center justify-center gap-2"
      >
        <span className="animate-spin">🎲</span> Les dés roulent...
      </button>
    );
  } else if (state.phase === 'PHASE_1') {
    if (isMulti) {
      const myRec = state.phase1Done[state.myPlayerId];
      const doneCount = state.players.filter(
        (p) => state.phase1Done[p.id] && state.phase1Done[p.id].acted,
      ).length;
      const totalCount = state.players.length;
      const hasOfflineWaiting =
        state.mode === 'MULTI_HOST' &&
        state.players.some(
          (p) =>
            p.connected === false && !(state.phase1Done[p.id] && state.phase1Done[p.id].acted),
        );

      if (myRec && myRec.acted) {
        content = (
          <>
            <button
              type="button"
              disabled
              className="btn-3d btn-slate flex-1 py-3.5 rounded-2xl font-display font-bold text-sm sm:text-base"
            >
              ✅ Validé ! En attente ({doneCount}/{totalCount})...
            </button>
            {hasOfflineWaiting && onSkipOfflineP1 && (
              <button
                id="dock-btn-skip-offline"
                type="button"
                onClick={onSkipOfflineP1}
                className="btn-3d btn-danger px-3.5 py-3.5 rounded-2xl font-bold text-xs shrink-0"
              >
                ⏭️ Passer absents
              </button>
            )}
          </>
        );
      } else if (state.viewingPlayerIdx !== state.myPlayerId) {
        content = (
          <button
            id="dock-btn-goto-mine"
            type="button"
            onClick={onBackToMySheet}
            className="btn-3d btn-gold w-full py-3.5 rounded-2xl font-display font-bold text-base"
          >
            👈 Revenir à ma fiche pour l&apos;Action 1
          </button>
        );
      } else if (state.localTempPick) {
        content = (
          <>
            <button
              id="dock-btn-undo"
              type="button"
              onClick={onUndoPick}
              className="btn-3d btn-slate px-4 py-3.5 rounded-2xl font-bold text-sm shrink-0"
            >
              ↩️ Annuler
            </button>
            <button
              id="dock-btn-confirm-p1"
              type="button"
              onClick={onConfirmPhase1}
              className="btn-3d btn-emerald flex-1 py-3.5 rounded-2xl font-display font-bold text-base sm:text-lg"
            >
              ✅ Valider ({doneCount}/{totalCount})
            </button>
          </>
        );
      } else {
        content = (
          <button
            id="dock-btn-confirm-p1"
            type="button"
            onClick={onConfirmPhase1}
            className="btn-3d btn-slate w-full py-3.5 rounded-2xl font-display font-bold text-base sm:text-lg"
          >
            ⏭️ Passer les dés blancs ({doneCount}/{totalCount})
          </button>
        );
      }
    } else if (viewingPlayer.isBot) {
      const vpAv = getPlayerAvatar(viewingPlayer);
      content = (
        <button
          type="button"
          disabled
          className="btn-3d btn-slate w-full py-3.5 rounded-2xl font-display font-bold text-base flex items-center justify-center gap-2"
        >
          <span>🤖</span> {vpAv.emoji} {viewingDisp} (IA) évalue les dés blancs...
        </button>
      );
    } else {
      const rec = state.phase1Done[viewingPlayer.id];
      const hasPick = Boolean(rec && rec.pick);
      const remainingCount = state.phase1Order.filter(
        (idx) => !state.phase1Done[state.players[idx].id]?.acted,
      ).length;
      const nextLabel = remainingCount > 1 ? 'Joueur suivant →' : 'Passer à l’Action 2 →';

      if (state.mode === 'MANUAL' && !hasPick) {
        const passState = evaluateManualPassState(state, viewingPlayer);
        content = passState.highlightPass ? (
          <button
            id="dock-btn-confirm-p1"
            type="button"
            onClick={onConfirmPhase1}
            className="btn-3d btn-gold btn-pass-featured w-full py-3 rounded-2xl font-display font-bold flex flex-col items-center justify-center leading-tight"
          >
            <span className="text-base sm:text-lg">
              {passState.label} ({viewingDisp}) • {nextLabel}
            </span>
            <span className="text-[11px] font-semibold opacity-85">{passState.explanation}</span>
          </button>
        ) : (
          <button
            id="dock-btn-confirm-p1"
            type="button"
            onClick={onConfirmPhase1}
            className="btn-3d btn-slate w-full py-3.5 rounded-2xl font-display font-bold text-sm sm:text-base opacity-90"
          >
            ⏭️ Passer ({viewingDisp}) • {nextLabel}
          </button>
        );
      } else if (hasPick) {
        content = (
          <>
            <button
              id="dock-btn-undo"
              type="button"
              onClick={onUndoPick}
              className="btn-3d btn-slate px-4 py-3.5 rounded-2xl font-bold text-sm shrink-0"
            >
              ↩️ Annuler
            </button>
            <button
              id="dock-btn-confirm-p1"
              type="button"
              onClick={onConfirmPhase1}
              className="btn-3d btn-emerald flex-1 py-3.5 rounded-2xl font-display font-bold text-base sm:text-lg"
            >
              ✅ Valider &amp; {nextLabel}
            </button>
          </>
        );
      } else {
        content = (
          <button
            id="dock-btn-confirm-p1"
            type="button"
            onClick={onConfirmPhase1}
            className="btn-3d btn-slate w-full py-3.5 rounded-2xl font-display font-bold text-base sm:text-lg"
          >
            ⏭️ Passer ({viewingDisp}) • {nextLabel}
          </button>
        );
      }
    }
  } else if (state.phase === 'PHASE_2') {
    if (activePlayer.isBot || (isMulti && !isMyTurn)) {
      const canSkipOfflineActive =
        state.mode === 'MULTI_HOST' &&
        !activePlayer.isBot &&
        activePlayer.connected === false &&
        Boolean(onSkipOfflineTurn);
      content = (
        <>
          <button
            type="button"
            disabled
            className="btn-3d btn-slate flex-1 py-3.5 rounded-2xl font-display font-bold text-base"
          >
            {activePlayer.isBot ? '🤖' : '🎨'} {activeAv.emoji} {activeDisp}
            {activePlayer.isBot ? ' (IA)' : ''} joue Blanc + Couleur...
          </button>
          {canSkipOfflineActive && (
            <button
              id="dock-btn-skip-offline-turn"
              type="button"
              onClick={onSkipOfflineTurn}
              className="btn-3d btn-danger px-3.5 py-3.5 rounded-2xl font-bold text-xs shrink-0"
            >
              ⏭️ Passer absent
            </button>
          )}
        </>
      );
    } else if (isMulti && state.viewingPlayerIdx !== state.myPlayerId) {
      content = (
        <button
          id="dock-btn-goto-mine"
          type="button"
          onClick={onBackToMySheet}
          className="btn-3d btn-gold w-full py-3.5 rounded-2xl font-display font-bold text-base"
        >
          👈 Revenir à ma fiche (Action 2)
        </button>
      );
    } else {
      const currentPick = isMulti ? state.localTempPick : state.phase2Pick;
      const hasPick = Boolean(currentPick);
      const willTakePenalty = !hasPick && !state.activeCrossedInPhase1;

      if (state.mode === 'MANUAL' && !hasPick) {
        const passState = evaluateManualPassState(state, activePlayer);
        content = passState.highlightPass ? (
          <button
            id="dock-btn-confirm-p2"
            type="button"
            onClick={onConfirmPhase2}
            className="btn-3d btn-gold btn-pass-featured w-full py-3 rounded-2xl font-display font-bold flex flex-col items-center justify-center leading-tight"
          >
            <span className="text-base sm:text-lg">{passState.label} • Fin du tour →</span>
            <span className="text-[11px] font-semibold opacity-85">{passState.explanation}</span>
          </button>
        ) : willTakePenalty ? (
          <button
            id="dock-btn-confirm-p2"
            type="button"
            onClick={onConfirmPhase2}
            className="btn-3d btn-slate w-full py-3.5 rounded-2xl font-display font-bold text-sm sm:text-base opacity-90"
          >
            ⏭️ Passer (coup manqué -5 pts)
          </button>
        ) : (
          <button
            id="dock-btn-confirm-p2"
            type="button"
            onClick={onConfirmPhase2}
            className="btn-3d btn-slate w-full py-3.5 rounded-2xl font-display font-bold text-sm sm:text-base opacity-90"
          >
            ⏭️ Passer / Terminer le tour →
          </button>
        );
      } else if (hasPick) {
        content = (
          <>
            <button
              id="dock-btn-undo-p2"
              type="button"
              onClick={onUndoPick}
              className="btn-3d btn-slate px-4 py-3.5 rounded-2xl font-bold text-sm shrink-0"
            >
              ↩️ Annuler
            </button>
            <button
              id="dock-btn-confirm-p2"
              type="button"
              onClick={onConfirmPhase2}
              className="btn-3d btn-emerald flex-1 py-3.5 rounded-2xl font-display font-bold text-base sm:text-lg"
            >
              ✅ Valider &amp; Fin du tour →
            </button>
          </>
        );
      } else if (willTakePenalty) {
        content = (
          <button
            id="dock-btn-confirm-p2"
            type="button"
            onClick={onConfirmPhase2}
            className="btn-3d btn-danger w-full py-3.5 rounded-2xl font-display font-bold text-base sm:text-lg"
          >
            😬 Passer = Coup manqué (-5 pts)
          </button>
        );
      } else {
        content = (
          <button
            id="dock-btn-confirm-p2"
            type="button"
            onClick={onConfirmPhase2}
            className="btn-3d btn-emerald w-full py-3.5 rounded-2xl font-display font-bold text-base sm:text-lg"
          >
            Terminer le tour →
          </button>
        );
      }
    }
  } else {
    content = (
      <button
        id="dock-btn-show-podium"
        type="button"
        onClick={onShowVictoryModal}
        className="btn-3d btn-gold w-full py-3.5 rounded-2xl font-display font-bold text-lg"
      >
        🏆 Voir le podium final
      </button>
    );
  }

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 pt-2 safe-bottom-dock bg-gradient-to-t from-slate-950 via-slate-950/95 to-transparent">
      <div id="action-dock" className="max-w-2xl mx-auto flex items-center gap-2">
        {content}
      </div>
    </div>
  );
}
