import {
  formatPlayerDisplayName,
  getPlayerAvatar,
  getRowScore,
  getTotalScore,
  type PlayerData,
} from '../sim';

export interface VictoryModalProps {
  open: boolean;
  reasonText: string;
  players: ReadonlyArray<PlayerData>;
  isMultiGuest?: boolean;
  onReplaySame: () => void;
  onReturnSetup: () => void;
}

export function VictoryModal({
  open,
  reasonText,
  players,
  isMultiGuest = false,
  onReplaySame,
  onReturnSetup,
}: VictoryModalProps) {
  if (!open || players.length === 0) return null;

  const ranked = [...players]
    .map((p) => ({
      player: p,
      total: getTotalScore(p),
      red: getRowScore(p, 'red'),
      yellow: getRowScore(p, 'yellow'),
      green: getRowScore(p, 'green'),
      blue: getRowScore(p, 'blue'),
      pen: p.penalties * 5,
    }))
    .sort((a, b) => b.total - a.total);

  const topScore = ranked[0].total;
  const winners = ranked.filter((r) => r.total === topScore);
  const winnerBannerText =
    winners.length > 1
      ? `Égalité ! ${winners
          .map((w) => `${getPlayerAvatar(w.player).emoji} ${formatPlayerDisplayName(w.player, players)}`)
          .join(' & ')} (${topScore} pts)`
      : `🎉 ${getPlayerAvatar(winners[0].player).emoji} ${formatPlayerDisplayName(winners[0].player, players)} gagne avec ${topScore} pts !`;

  return (
    <div
      id="victory-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md"
    >
      <div className="w-full max-w-md bg-slate-900 border border-amber-400/40 rounded-3xl p-5 sm:p-6 shadow-2xl max-h-[90dvh] overflow-y-auto">
        <div className="text-center mb-4">
          <div className="text-5xl mb-1 animate-bounce">🏆</div>
          <h2 className="font-display font-bold text-3xl bg-gradient-to-r from-amber-200 via-yellow-400 to-amber-200 bg-clip-text text-transparent">
            Fin de la partie !
          </h2>
          <p id="victory-reason" className="text-xs text-slate-300 mt-1">
            {reasonText}
          </p>
          <div
            id="winner-banner"
            className="mt-3 py-2.5 px-4 rounded-2xl bg-amber-400/15 border border-amber-400/40 font-display font-bold text-xl text-amber-300"
          >
            {winnerBannerText}
          </div>
        </div>

        <div id="final-scoreboard" className="space-y-2 mb-5">
          {ranked.map((r, idx) => {
            const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
            const av = getPlayerAvatar(r.player);
            return (
              <div
                key={r.player.id}
                className={`p-3 rounded-2xl ${
                  idx === 0
                    ? 'bg-amber-400/15 border border-amber-400/40'
                    : 'bg-slate-800/80 border border-white/10'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-2 font-display font-bold text-base text-white">
                    <span>{medal}</span>
                    <span>{av.emoji}</span>
                    <span>{formatPlayerDisplayName(r.player, players)}</span>
                    {r.player.isBot && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] uppercase bg-violet-400/20 text-violet-300 border border-violet-400/35">
                        IA
                      </span>
                    )}
                  </div>
                  <div
                    className={`font-display font-bold text-xl ${
                      idx === 0 ? 'text-amber-300' : 'text-white'
                    }`}
                  >
                    {r.total} pts
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-1 text-center text-[11px] font-bold">
                  <div className="rounded-lg py-0.5 bg-red-500/25 text-red-200">🔴 {r.red}</div>
                  <div className="rounded-lg py-0.5 bg-yellow-400/25 text-yellow-200">
                    🟡 {r.yellow}
                  </div>
                  <div className="rounded-lg py-0.5 bg-green-500/25 text-green-200">
                    🟢 {r.green}
                  </div>
                  <div className="rounded-lg py-0.5 bg-blue-500/25 text-blue-200">🔵 {r.blue}</div>
                  <div className="rounded-lg py-0.5 bg-rose-500/25 text-rose-200">❌ -{r.pen}</div>
                </div>
              </div>
            );
          })}
        </div>

        <div id="victory-actions" className="grid grid-cols-2 gap-2.5">
          {isMultiGuest ? (
            <>
              <div className="col-span-2 text-center text-xs text-slate-300 py-2 bg-slate-800/70 rounded-xl border border-white/10">
                ⏳ En attente que l&apos;hôte relance une partie...
              </div>
              <button
                id="btn-play-again-setup"
                type="button"
                onClick={onReturnSetup}
                className="col-span-2 btn-3d btn-slate py-3 rounded-2xl font-display font-bold text-base"
              >
                🚪 Quitter la partie
              </button>
            </>
          ) : (
            <>
              <button
                id="btn-play-again-same"
                type="button"
                onClick={onReplaySame}
                className="btn-3d btn-gold py-3.5 rounded-2xl font-display font-bold text-base"
              >
                🎲 Rejouer
              </button>
              <button
                id="btn-play-again-setup"
                type="button"
                onClick={onReturnSetup}
                className="btn-3d btn-slate py-3.5 rounded-2xl font-display font-bold text-base"
              >
                👥 Accueil
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
