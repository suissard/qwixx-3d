import { useEffect, useRef } from 'react';
import {
  formatPlayerDisplayName,
  getPlayerAvatar,
  type JournalEntry,
  type PlayerData,
} from '../sim';

export interface GameJournalProps {
  entries: ReadonlyArray<JournalEntry>;
  players: ReadonlyArray<PlayerData>;
  onOpenPalmares?: () => void;
  onClose: () => void;
}

export function GameJournal({
  entries,
  players,
  onOpenPalmares,
  onClose,
}: GameJournalProps) {
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [entries.length]);

  return (
    <main
      id="game-journal-page"
      className="viewport-shell h-[100dvh] flex flex-col max-w-2xl mx-auto safe-screen-pad sm:p-6"
    >
      <section
        id="game-journal-section"
        aria-label="Historique de la partie"
        className="flex-1 min-h-0 flex flex-col bg-slate-900/85 backdrop-blur-md border border-white/15 rounded-3xl p-3 sm:p-5 shadow-2xl"
      >
        <header className="shrink-0 flex items-center justify-between gap-2 pb-3 mb-3 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-base sm:text-lg font-display font-bold text-slate-100 truncate">
              📜 Historique de la partie
            </h1>
            <span
              id="game-journal-count"
              className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-800 text-slate-300 border border-white/10 shrink-0"
            >
              {entries.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenPalmares && (
              <button
                id="btn-open-palmares-journal"
                type="button"
                onClick={onOpenPalmares}
                className="btn-3d btn-slate px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-bold shrink-0"
              >
                🏆 Palmarès
              </button>
            )}
            <button
              id="btn-close-journal"
              type="button"
              onClick={onClose}
              className="btn-3d btn-slate px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-bold shrink-0"
            >
              ← Retour
            </button>
          </div>
        </header>

        <div
          id="game-journal-list"
          ref={listRef}
          className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1 text-xs sm:text-sm text-slate-300"
        >
          {entries.length === 0 ? (
            <div className="text-slate-500 italic py-4 text-center">
              Aucun événement pour le moment.
            </div>
          ) : (
            entries.map((entry) => {
              if (entry.kind === 'LOCK') {
                return (
                  <div
                    key={entry.id}
                    className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25 text-amber-300 font-semibold leading-snug"
                  >
                    {entry.text}
                  </div>
                );
              }
              if (typeof entry.playerId === 'number') {
                const p = players.find((pl) => pl.id === entry.playerId);
                if (p) {
                  const av = getPlayerAvatar(p);
                  const disp = formatPlayerDisplayName(p, players);
                  const cls =
                    entry.kind === 'PROFILE'
                      ? 'bg-sky-500/10 border-sky-400/20 text-sky-300'
                      : entry.kind === 'PENALTY'
                        ? 'bg-rose-500/10 border-rose-400/25 text-rose-300'
                        : 'bg-slate-800/70 border-white/10 text-slate-300';
                  return (
                    <div key={entry.id} className={`px-3 py-2 rounded-xl border ${cls} leading-snug`}>
                      <span className="font-bold text-white">
                        {av.emoji} {disp}
                      </span>{' '}
                      {entry.text}
                    </div>
                  );
                }
              }
              return (
                <div
                  key={entry.id}
                  className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/25 text-amber-300 font-semibold leading-snug"
                >
                  🏁 {entry.text}
                </div>
              );
            })
          )}
        </div>
      </section>
    </main>
  );
}
