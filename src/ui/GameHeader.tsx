import type { NetTransport } from '../net';
import type { AiSpeed } from '../sim';

export interface GameHeaderProps {
  lockedCount: number;
  profileEmoji: string;
  hasBot: boolean;
  aiSpeed: AiSpeed;
  soundEnabled: boolean;
  isMulti?: boolean;
  isMultiGuest?: boolean;
  netTransport?: NetTransport;
  roomCode?: string;
  onToggleAiSpeed: () => void;
  onOpenProfile: () => void;
  onToggleSound: () => void;
  onOpenRules: () => void;
  onRequestRestart: () => void;
}

export function GameHeader({
  lockedCount,
  profileEmoji,
  hasBot,
  aiSpeed,
  soundEnabled,
  isMulti = false,
  isMultiGuest = false,
  netTransport = 'NONE',
  roomCode = '',
  onToggleAiSpeed,
  onOpenProfile,
  onToggleSound,
  onOpenRules,
  onRequestRestart,
}: GameHeaderProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-1.5 safe-header-pad pb-1">
      <div className="flex items-center gap-1.5 sm:gap-2">
        <span className="font-display font-bold text-xl bg-gradient-to-r from-red-400 via-amber-300 to-blue-400 bg-clip-text text-transparent">
          Qwixx
        </span>
        <span
          id="locks-counter-badge"
          className={
            lockedCount > 0
              ? 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-400/20 border border-amber-400/50 text-amber-300 flex items-center gap-1'
              : 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-800 border border-white/15 text-slate-300 flex items-center gap-1'
          }
        >
          {lockedCount > 0 ? '🔒' : '🔓'} {lockedCount}/2 clôture{lockedCount > 1 ? 's' : ''}
        </span>
        {isMulti && (
          <span
            id="net-mode-badge"
            className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center gap-1"
          >
            {netTransport === 'OFFLINE' ? '✈️ P2P Hors-Ligne' : `🌐 ${roomCode}`}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        {hasBot && !isMultiGuest && (
          <button
            id="btn-toggle-ai-speed"
            type="button"
            title="Vitesse IA"
            onClick={onToggleAiSpeed}
            className="btn-3d px-2.5 h-9 rounded-xl bg-violet-500/20 border border-violet-400/40 text-violet-200 flex items-center justify-center text-xs font-bold gap-1"
          >
            {aiSpeed === 'fast' ? '⚡ 2.5x' : '🤖 1x'}
          </button>
        )}
        <button
          id="btn-open-profile-game"
          type="button"
          title="Mon profil"
          onClick={onOpenProfile}
          className="btn-3d px-2 h-9 rounded-xl bg-slate-800/90 border border-white/15 flex items-center justify-center text-base gap-1"
        >
          <span id="header-profile-emoji">{profileEmoji}</span>
        </button>
        <button
          id="btn-toggle-sound"
          type="button"
          title="Son"
          onClick={onToggleSound}
          className="btn-3d w-9 h-9 rounded-xl bg-slate-800/90 border border-white/15 flex items-center justify-center text-base"
        >
          {soundEnabled ? '🔊' : '🔇'}
        </button>
        <button
          id="btn-open-rules-game"
          type="button"
          title="Règles"
          onClick={onOpenRules}
          className="btn-3d w-9 h-9 rounded-xl bg-slate-800/90 border border-white/15 flex items-center justify-center text-base"
        >
          📖
        </button>
        <button
          id="btn-request-restart"
          type="button"
          title="Quitter"
          onClick={onRequestRestart}
          className="btn-3d w-9 h-9 rounded-xl bg-slate-800/90 border border-white/15 flex items-center justify-center text-base"
        >
          🔄
        </button>
      </div>
    </header>
  );
}
