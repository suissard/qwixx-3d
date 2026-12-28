import {
  getActivePlayerColorDiceHints,
  shouldShowColorDiceIndicator,
  type GameState,
  type RowKey,
} from '../sim';

export interface ColorDiceIndicatorProps {
  state: GameState;
}

const COLOR_PILL_STYLES: Record<
  RowKey,
  { die: string; legal: string; muted: string }
> = {
  red: {
    die: 'bg-red-500 text-white',
    legal: 'bg-red-500/20 border-red-400/80 text-white shadow-sm shadow-red-500/20',
    muted: 'bg-slate-900/60 border-white/10 text-slate-400 opacity-40',
  },
  yellow: {
    die: 'bg-yellow-400 text-slate-900',
    legal: 'bg-yellow-400/20 border-yellow-300/80 text-yellow-50 shadow-sm shadow-yellow-400/20',
    muted: 'bg-slate-900/60 border-white/10 text-slate-400 opacity-40',
  },
  green: {
    die: 'bg-green-500 text-white',
    legal: 'bg-green-500/20 border-green-400/80 text-white shadow-sm shadow-green-500/20',
    muted: 'bg-slate-900/60 border-white/10 text-slate-400 opacity-40',
  },
  blue: {
    die: 'bg-blue-500 text-white',
    legal: 'bg-blue-500/20 border-blue-400/80 text-white shadow-sm shadow-blue-500/20',
    muted: 'bg-slate-900/60 border-white/10 text-slate-400 opacity-40',
  },
};

export function ColorDiceIndicator({ state }: ColorDiceIndicatorProps) {
  if (!shouldShowColorDiceIndicator(state)) return null;

  const hints = getActivePlayerColorDiceHints(state);
  if (hints.length === 0) return null;

  return (
    <div
      id="color-dice-indicator"
      role="region"
      aria-label="Couleurs jouables en Action 2"
      className="px-3 mb-1"
    >
      <div className="grid grid-cols-4 gap-1.5 h-[30px]">
        {hints.map((hint) => {
          const style = COLOR_PILL_STYLES[hint.row];
          const label = hint.locked
            ? `${hint.label} : rangée clôturée`
            : `${hint.label} : dé ${hint.dieValue}, somme ${hint.sums.join(' ou ')} (${
                hint.hasLegalMove ? 'case jouable' : 'aucune case jouable'
              })`;

          return (
            <div
              key={hint.row}
              data-color-hint={hint.row}
              data-legal={hint.hasLegalMove ? 'true' : 'false'}
              data-locked={hint.locked ? 'true' : 'false'}
              data-die-value={hint.dieValue}
              data-sums={hint.sums.join(',')}
              title={label}
              aria-label={label}
              className={`h-full rounded-full border px-1.5 flex items-center justify-center gap-1 text-[11px] leading-none transition-opacity select-none ${
                hint.hasLegalMove ? style.legal : style.muted
              }`}
            >
              <span
                data-color-die={hint.row}
                className={`w-[18px] h-[18px] rounded-[5px] ${style.die} font-display font-bold text-[10px] flex items-center justify-center shrink-0 shadow-sm`}
              >
                {hint.locked ? '🔒' : hint.dieValue}
              </span>
              {!hint.locked && (
                <span
                  data-color-sums={hint.row}
                  className="font-display font-bold tracking-tight whitespace-nowrap"
                >
                  {hint.sums.map((sum, idx) => {
                    const isSumLegal = hint.legalSums.includes(sum);
                    return (
                      <span key={`${hint.row}-${idx}`}>
                        {idx > 0 && (
                          <span className="text-slate-400 font-normal mx-[1px]">/</span>
                        )}
                        <span
                          className={
                            hint.hasLegalMove
                              ? isSumLegal
                                ? 'text-white font-extrabold'
                                : 'text-slate-400/80 font-semibold'
                              : ''
                          }
                        >
                          {sum}
                        </span>
                      </span>
                    );
                  })}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
