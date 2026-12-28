import {
  computeStandings,
  formatHistoryDate,
  formatHistoryMode,
  normalizePlayerName,
  type HistoryStore,
} from '../sim';

export interface PalmaresPageProps {
  history: HistoryStore;
  now?: number;
  onClose: () => void;
}

export function PalmaresPage({ history, now, onClose }: PalmaresPageProps) {
  const standings = computeStandings(history);
  const displayNameByKey = new Map(standings.map((s) => [s.key, s.name]));
  const resolveDisplayName = (rawName: string): string =>
    displayNameByKey.get(normalizePlayerName(rawName)) ?? rawName;
  const games = history.games;
  const topWinner = standings.length > 0 && standings[0].wins > 0 ? standings[0] : null;
  const referenceNow = now ?? Date.now();

  return (
    <main
      id="palmares-page"
      className="viewport-shell h-[100dvh] flex flex-col max-w-2xl mx-auto safe-screen-pad sm:p-6"
    >
      <section
        id="palmares-section"
        aria-label="Palmarès"
        className="flex-1 min-h-0 flex flex-col bg-slate-900/85 backdrop-blur-md border border-white/15 rounded-3xl p-3 sm:p-5 shadow-2xl"
      >
        <header className="shrink-0 flex items-center justify-between gap-2 pb-3 mb-3 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-base sm:text-lg font-display font-bold text-amber-300 truncate">
              🏆 Palmarès
            </h1>
            <span
              id="palmares-games-badge"
              className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-800 text-slate-300 border border-white/10 shrink-0"
            >
              {games.length}
            </span>
          </div>
          <button
            id="btn-close-palmares"
            type="button"
            onClick={onClose}
            className="btn-3d btn-slate px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-bold shrink-0"
          >
            ← Retour
          </button>
        </header>

        <div
          id="palmares-content"
          className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-1 text-xs sm:text-sm text-slate-200"
        >
          {games.length === 0 ? (
            <div
              id="palmares-empty"
              className="flex flex-col items-center justify-center text-center py-12 px-4 rounded-2xl bg-slate-800/50 border border-white/10"
            >
              <div className="text-4xl mb-2">🏆</div>
              <p className="font-display font-bold text-base sm:text-lg text-slate-100">
                Aucune partie enregistrée pour l&apos;instant
              </p>
              <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-xs">
                Terminez une partie pour voir apparaître le classement des joueurs et l&apos;historique des matchs.
              </p>
            </div>
          ) : (
            <>
              {/* Bandeau de synthèse */}
              <div id="palmares-summary" className="grid grid-cols-2 gap-2">
                <div className="rounded-2xl bg-slate-800/75 border border-white/10 p-3">
                  <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Parties jouées
                  </div>
                  <div
                    id="palmares-total-games"
                    className="font-display font-bold text-2xl sm:text-3xl text-white mt-0.5"
                  >
                    {games.length}
                  </div>
                </div>

                <div className="rounded-2xl bg-amber-400/10 border border-amber-400/30 p-3 min-w-0">
                  <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-300/90">
                    Plus victorieux
                  </div>
                  {topWinner ? (
                    <div id="palmares-top-winner" className="mt-0.5 min-w-0">
                      <div className="font-display font-bold text-base sm:text-lg text-amber-200 truncate">
                        {topWinner.emoji} {topWinner.name}
                      </div>
                      <div className="text-[11px] text-amber-300/80 font-semibold">
                        {topWinner.wins} {topWinner.wins > 1 ? 'victoires' : 'victoire'}
                      </div>
                    </div>
                  ) : (
                    <div
                      id="palmares-top-winner"
                      className="font-display font-bold text-sm sm:text-base text-slate-300 mt-1"
                    >
                      Égalité parfaite
                    </div>
                  )}
                </div>
              </div>

              {/* Tableau du classement */}
              <div className="space-y-1.5">
                <h2 className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                  Classement général
                </h2>
                <div className="rounded-2xl bg-slate-800/65 border border-white/10 overflow-x-auto">
                  <table id="palmares-standings" className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-white/10 text-[10px] sm:text-[11px] uppercase tracking-wider text-slate-400">
                        <th scope="col" className="py-2 pl-2.5 pr-1 font-bold">
                          #
                        </th>
                        <th scope="col" className="py-2 px-1.5 font-bold">
                          Joueur
                        </th>
                        <th
                          scope="col"
                          title="Victoires"
                          aria-label="Victoires"
                          className="py-2 px-1.5 text-right font-bold text-amber-300"
                        >
                          Vict.
                        </th>
                        <th
                          scope="col"
                          title="Parties jouées"
                          aria-label="Parties"
                          className="py-2 px-1.5 text-right font-bold"
                        >
                          Part.
                        </th>
                        <th
                          scope="col"
                          title="Points totaux"
                          aria-label="Points totaux"
                          className="py-2 px-1.5 text-right font-bold"
                        >
                          Pts
                        </th>
                        <th
                          scope="col"
                          title="Meilleur score"
                          aria-label="Meilleur score"
                          className="py-2 pl-1.5 pr-2.5 text-right font-bold"
                        >
                          Max
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {standings.map((row, idx) => {
                        const rankLabel =
                          idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
                        return (
                          <tr
                            key={row.key}
                            data-standing-row={row.key}
                            className={idx === 0 && row.wins > 0 ? 'bg-amber-400/5' : ''}
                          >
                            <td className="py-2 pl-2.5 pr-1 font-display font-bold text-slate-200 whitespace-nowrap">
                              {rankLabel}
                            </td>
                            <td className="py-2 px-1.5 font-semibold text-white max-w-[130px] sm:max-w-[200px] truncate">
                              <span className="mr-1">{row.emoji}</span>
                              <span>{row.name}</span>
                            </td>
                            <td className="py-2 px-1.5 text-right font-display font-bold text-amber-300 whitespace-nowrap">
                              {row.wins}
                            </td>
                            <td className="py-2 px-1.5 text-right text-slate-300 whitespace-nowrap">
                              {row.games}
                            </td>
                            <td className="py-2 px-1.5 text-right font-semibold text-slate-100 whitespace-nowrap">
                              {row.totalPoints}
                            </td>
                            <td className="py-2 pl-1.5 pr-2.5 text-right text-emerald-300 font-semibold whitespace-nowrap">
                              {row.bestScore}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Liste des dernières parties */}
              <div className="space-y-2">
                <h2 className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
                  Dernières parties
                </h2>
                <div id="palmares-recent-games" className="space-y-2">
                  {games.map((game) => {
                    const normWinner =
                      game.winnerName !== null ? normalizePlayerName(game.winnerName) : null;
                    const winnerDisplayName =
                      game.winnerName !== null ? resolveDisplayName(game.winnerName) : null;
                    const dateLabel = formatHistoryDate(game.endedAt, referenceNow);
                    const modeLabel = formatHistoryMode(game.mode);

                    return (
                      <article
                        key={game.id}
                        data-game-record={game.id}
                        className="rounded-2xl bg-slate-800/70 border border-white/10 p-2.5 sm:p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
                            <span className="font-semibold text-slate-200 capitalize">
                              {dateLabel}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-md bg-slate-900/80 border border-white/10 text-[10px] font-bold text-slate-300">
                              {modeLabel}
                            </span>
                            {typeof game.rounds === 'number' && game.rounds > 0 && (
                              <span className="text-[10px] text-slate-400">
                                {game.rounds} {game.rounds > 1 ? 'tours' : 'tour'}
                              </span>
                            )}
                          </div>

                          {winnerDisplayName ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-400/15 border border-amber-400/35 text-amber-200">
                              🏆 {winnerDisplayName}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-700/70 border border-white/15 text-slate-300">
                              🤝 Égalité
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {game.players.map((p, idx) => {
                            const isWinner =
                              normWinner !== null &&
                              p.rank === 1 &&
                              normalizePlayerName(p.name) === normWinner;
                            return (
                              <div
                                key={`${game.id}-${idx}`}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] border ${
                                  isWinner
                                    ? 'bg-amber-400/15 border-amber-400/40 text-amber-100 font-bold'
                                    : 'bg-slate-900/65 border-white/10 text-slate-300'
                                }`}
                              >
                                <span>{p.emoji}</span>
                                <span className="max-w-[96px] truncate">
                                  {resolveDisplayName(p.name)}
                                </span>
                                <span
                                  className={
                                    isWinner ? 'text-amber-300 font-display' : 'text-slate-100 font-semibold'
                                  }
                                >
                                  {p.score} pts
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
