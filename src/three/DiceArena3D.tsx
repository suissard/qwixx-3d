import { useEffect, useRef } from 'react';
import {
  ROW_DEFS,
  type DiceFramePose,
  type DiceValues,
  type GamePhase,
  type LockedRows,
  type WhiteDieKey,
} from '../sim';
import { DiceArenaController } from './diceArenaController';

export interface DiceRemoteBridge {
  startRemoteRoll: () => void;
  applyRemoteFrames: (frames: ReadonlyArray<DiceFramePose>) => void;
  finishRemoteRoll: (poses: ReadonlyArray<DiceFramePose>) => void;
}

export interface DiceArena3DProps {
  phase: GamePhase;
  lockedRows: LockedRows;
  dice: DiceValues;
  activePlayerName: string;
  canRollByTap: boolean;
  isMulti?: boolean;
  rollRequestId: number;
  selectedWhiteDieForP2: WhiteDieKey | null;
  canFilterP2: boolean;
  onRequestRoll: () => void;
  onRollSettled: (results: Partial<DiceValues>) => void;
  onToggleWhiteDie: (dieKey: WhiteDieKey) => void;
  onEmitDiceFrame?: (frames: DiceFramePose[]) => void;
  onEmitDiceFinal?: (poses: DiceFramePose[]) => void;
  onRegisterRemoteBridge?: (bridge: DiceRemoteBridge | null) => void;
}

export function DiceArena3D({
  phase,
  lockedRows,
  dice,
  activePlayerName,
  canRollByTap,
  isMulti = false,
  rollRequestId,
  selectedWhiteDieForP2,
  canFilterP2,
  onRequestRoll,
  onRollSettled,
  onToggleWhiteDie,
  onEmitDiceFrame,
  onEmitDiceFinal,
  onRegisterRemoteBridge,
}: DiceArena3DProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<DiceArenaController | null>(null);
  const settledCallbackRef = useRef(onRollSettled);
  settledCallbackRef.current = onRollSettled;
  const emitFrameRef = useRef(onEmitDiceFrame);
  emitFrameRef.current = onEmitDiceFrame;
  const emitFinalRef = useRef(onEmitDiceFinal);
  emitFinalRef.current = onEmitDiceFinal;
  const registerBridgeRef = useRef(onRegisterRemoteBridge);
  registerBridgeRef.current = onRegisterRemoteBridge;
  const lastRollIdRef = useRef(rollRequestId);

  // Mount Three.js + Cannon-es scene once
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    if (!canvas || !wrapper) return;

    const ctrl = new DiceArenaController();
    controllerRef.current = ctrl;
    ctrl.mount(canvas, wrapper);

    registerBridgeRef.current?.({
      startRemoteRoll: () => ctrl.startRemoteRoll(),
      applyRemoteFrames: (frames) => ctrl.applyRemoteFrames(frames),
      finishRemoteRoll: (poses) => ctrl.finishRemoteRoll(poses),
    });

    return () => {
      registerBridgeRef.current?.(null);
      ctrl.dispose();
      controllerRef.current = null;
    };
  }, []);

  // Sync locked dice visibility from props
  useEffect(() => {
    controllerRef.current?.setLockedColors(lockedRows);
  }, [lockedRows]);

  // Sync phase ring highlights from props
  useEffect(() => {
    controllerRef.current?.highlightDice(phase);
  }, [phase]);

  // Trigger 3D physics roll whenever rollRequestId increments
  useEffect(() => {
    if (rollRequestId > 0 && rollRequestId !== lastRollIdRef.current) {
      lastRollIdRef.current = rollRequestId;
      controllerRef.current?.roll(
        (results) => {
          settledCallbackRef.current(results);
        },
        {
          onFrame: (frames) => emitFrameRef.current?.(frames),
          onFinal: (poses) => emitFinalRef.current?.(poses),
        },
      );
    }
  }, [rollRequestId]);

  let phasePillText = 'Partie terminée';
  if (phase === 'ROLL') phasePillText = `Tour de ${activePlayerName} • À lancer`;
  else if (phase === 'ROLLING') phasePillText = 'Les dés roulent...';
  else if (phase === 'PHASE_1') {
    phasePillText = isMulti
      ? 'Action 1 • Dés blancs (Simultané)'
      : 'Action 1 • Dés blancs (Tous)';
  } else if (phase === 'PHASE_2') {
    phasePillText = `Action 2 • ${activePlayerName} (Blanc + Couleur)`;
  }

  const isRollOrRolling = phase === 'ROLL' || phase === 'ROLLING';
  const isP1 = phase === 'PHASE_1';
  const isP2 = phase === 'PHASE_2';
  const wSum = dice.white1 + dice.white2;

  return (
    <section id="dice-3d-section" className="px-3 mt-1">
      <div className="relative rounded-2xl p-1 bg-gradient-to-b from-amber-700/50 via-amber-900/40 to-slate-900 border border-amber-500/25 shadow-2xl">
        <div
          id="dice-canvas-wrapper"
          ref={wrapperRef}
          className="h-44 sm:h-56 md:h-64 rounded-xl overflow-hidden bg-slate-950"
        >
          <canvas id="dice-canvas" ref={canvasRef} />

          <div className="absolute top-2 left-2 pointer-events-none z-10">
            <div
              id="phase-pill"
              className="px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-bold backdrop-blur-md bg-slate-950/75 border border-white/20 text-white shadow-lg flex items-center gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              <span id="phase-pill-text">{phasePillText}</span>
            </div>
          </div>

          <div className="absolute top-2 right-2 pointer-events-none z-10">
            <div className="px-2 py-0.5 rounded-full text-[10px] font-medium backdrop-blur-md bg-slate-950/55 border border-white/10 text-slate-300">
              3D • Glisser pour pivoter
            </div>
          </div>

          {phase === 'ROLL' && canRollByTap && (
            <div
              id="roll-tap-overlay"
              role="button"
              tabIndex={0}
              onClick={onRequestRoll}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onRequestRoll();
              }}
              className="absolute inset-0 flex items-center justify-center bg-slate-950/20 cursor-pointer z-10"
            >
              <div className="px-4 py-2 rounded-2xl bg-slate-900/85 border border-amber-400/50 backdrop-blur-sm shadow-xl animate-bounce">
                <span className="font-display font-bold text-amber-300 text-sm sm:text-base">
                  👆 Touchez pour lancer les dés !
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Résumé 2D interactif des dés */}
        <div
          id="dice-summary-bar"
          className="mt-1.5 px-2 py-1.5 rounded-xl bg-slate-900/90 border border-white/10 flex flex-wrap items-center justify-between gap-2 min-h-[44px]"
        >
          <div id="white-dice-summary" className="flex items-center gap-1.5">
            {isRollOrRolling ? (
              <span className="text-xs text-slate-400 font-medium">
                {phase === 'ROLLING'
                  ? '🎲 Tirage physique 3D en cours...'
                  : '🎲 Prêt à lancer les dés actifs'}
              </span>
            ) : isP1 ? (
              <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-400/20 border border-amber-400/60 shadow">
                <span className="w-6 h-6 rounded-md bg-white text-slate-900 font-display font-bold text-sm flex items-center justify-center shadow">
                  {dice.white1}
                </span>
                <span className="text-slate-300 font-bold text-xs">+</span>
                <span className="w-6 h-6 rounded-md bg-white text-slate-900 font-display font-bold text-sm flex items-center justify-center shadow">
                  {dice.white2}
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
                  className={`white-die-btn w-6 h-6 rounded-md bg-white text-slate-900 font-display font-bold text-sm flex items-center justify-center shadow transition-transform ${
                    selectedWhiteDieForP2 === 'white1'
                      ? 'ring-2 ring-amber-400 scale-110'
                      : selectedWhiteDieForP2 === 'white2'
                        ? 'opacity-45'
                        : ''
                  }`}
                >
                  {dice.white1}
                </button>
                <span className="text-slate-400 font-bold text-xs">/</span>
                <button
                  type="button"
                  disabled={!canFilterP2}
                  onClick={() => canFilterP2 && onToggleWhiteDie('white2')}
                  className={`white-die-btn w-6 h-6 rounded-md bg-white text-slate-900 font-display font-bold text-sm flex items-center justify-center shadow transition-transform ${
                    selectedWhiteDieForP2 === 'white2'
                      ? 'ring-2 ring-amber-400 scale-110'
                      : selectedWhiteDieForP2 === 'white1'
                        ? 'opacity-45'
                        : ''
                  }`}
                >
                  {dice.white2}
                </button>
              </div>
            )}
          </div>

          {!isRollOrRolling && (
            <div id="color-dice-summary" className="flex items-center gap-1.5">
              {ROW_DEFS.map((r) => {
                if (lockedRows[r.key]) {
                  return (
                    <span
                      key={r.key}
                      className="w-6 h-6 rounded-md bg-slate-800/80 border border-white/10 text-slate-500 text-[11px] flex items-center justify-center"
                      title="Rangée clôturée"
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
                    {dice[r.key]}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
