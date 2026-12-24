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
  expanded: boolean;
  onToggleExpand: () => void;
}

export function GameJournal({
  entries,
  players,
  expanded,
  onToggleExpand,
}: GameJournalProps) {
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [entries.length, expanded]);

  const visible = expanded ? entries : entries.slice(-4);

  return (
    <section id="game-journal-section" className="px-3 mt-2.5">
      <div className="bg-slate-900/75 backdrop-blur-md border border-white/10 rounded-2xl p-2.5 shadow-lg">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-display font-bold text-slate-200">
              📜 Journal de la partie
            </span>
            <span
              id="game-journal-count"
              className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400 border border-white/10"
            >
              {entries.length}
            </span>
          </div>
          <button
            id="btn-toggle-journal"
            type="button"
            onClick={onToggleExpand}
            className="text-[11px] font-semibold text-sky-300 hover:text-sky-200 px-2 py-0.5 rounded-lg bg-slate-800/80 border border-white/10"
          >
            {expanded ? 'Réduire' : 'Tout voir'}
          </button>
        </div>

        <div
          id="game-journal-list"
          ref={listRef}
          className={`space-y-1 text-[11px] text-slate-300 overflow-y-auto pr-1 ${
            expanded ? 'max-h-56' : 'max-h-24'
          }`}
        >
          {visible.length === 0 ? (
            <div className="text-slate-500 italic">Aucun événement pour le moment.</div>
          ) : (
            visible.map((entry) => {
              if (entry.kind === 'LOCK') {
                return (
                  <div key={entry.id} className="text-amber-300 font-semibold leading-snug">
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
                      ? 'text-sky-300'
                      : entry.kind === 'PENALTY'
                        ? 'text-rose-300'
                        : 'text-slate-300';
                  return (
                    <div key={entry.id} className={`${cls} leading-snug`}>
                      <span className="font-bold text-white">
                        {av.emoji} {disp}
                      </span>{' '}
                      {entry.text}
                    </div>
                  );
                }
              }
              return (
                <div key={entry.id} className="text-amber-300 font-semibold leading-snug">
                  🏁 {entry.text}
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
