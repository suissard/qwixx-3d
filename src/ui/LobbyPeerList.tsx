import type { LobbyPeerPublic } from '../net';
import { AI_LEVELS, formatPlayerDisplayName, getPlayerAvatar } from '../sim';

export interface LobbyPeerListProps {
  id: string;
  peers: ReadonlyArray<LobbyPeerPublic>;
  isHost: boolean;
  onRemoveBot?: (botId: number) => void;
}

export function LobbyPeerList({ id, peers, isHost, onRemoveBot }: LobbyPeerListProps) {
  const levelLabel = (lvl: string) =>
    (AI_LEVELS.find((l) => l.key === lvl) || AI_LEVELS[1]).label;

  return (
    <div id={id} className="space-y-1.5">
      {peers.map((p) => {
        const av = getPlayerAvatar(p);
        const displayName = formatPlayerDisplayName(p, peers);
        return (
          <div
            key={p.id}
            className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-800/85 border border-white/10"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-8 h-8 rounded-lg ${av.bg} border text-lg flex items-center justify-center leading-none shrink-0`}
              >
                {av.emoji}
              </span>
              <div className="font-bold text-sm text-white flex items-center gap-1.5 truncate">
                <span className="truncate">{displayName}</span>
                {p.isHost && (
                  <span className="px-1.5 py-0.5 rounded text-[9px] uppercase bg-amber-400/20 text-amber-300 border border-amber-400/30">
                    Hôte
                  </span>
                )}
                {p.isBot && (
                  <span className="px-1.5 py-0.5 rounded text-[9px] uppercase bg-violet-400/20 text-violet-300 border border-violet-400/35">
                    IA • {levelLabel(p.botLevel)}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-xs font-bold ${
                  p.connected ? 'text-emerald-400' : 'text-slate-500'
                }`}
              >
                {p.isBot
                  ? '🤖 Prête'
                  : p.connected
                    ? p.isHost
                      ? '● Prêt'
                      : '● Joueur connecté'
                    : '○ Hors ligne'}
              </span>
              {isHost && p.isBot && onRemoveBot && (
                <button
                  type="button"
                  onClick={() => onRemoveBot(p.id)}
                  className="btn-remove-bot w-6 h-6 rounded-lg bg-slate-700/80 hover:bg-rose-500/30 text-slate-300 hover:text-rose-200 text-xs font-bold flex items-center justify-center"
                  title="Retirer cette IA"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
