import {
  AI_BOT_NAMES,
  AI_LEVELS,
  DEFAULT_NAMES,
  getPlayerAvatar,
  type AiLevel,
  type AiSpeed,
  type SetupState,
  type SetupTab,
} from '../sim';

export interface SetupScreenProps {
  setup: SetupState;
  onSelectTab: (tab: SetupTab) => void;
  onSelectCount: (count: number) => void;
  onCycleAvatar: (playerIdx: number) => void;
  onChangePlayerName: (playerIdx: number, name: string) => void;
  onCommitPlayerName: (playerIdx: number, name: string) => void;
  onToggleBot: (playerIdx: number) => void;
  onSetBotLevel: (playerIdx: number, level: AiLevel) => void;
  onSetAiSpeed: (speed: AiSpeed) => void;
  onStartLocal: () => void;
  onStartManual: () => void;
  onOpenProfile: () => void;
  onOpenRules: () => void;
}

const TABS: ReadonlyArray<{
  id: string;
  key: SetupTab;
  icon: string;
  label: string;
  activeClass: string;
}> = [
  { id: 'tab-mode-local', key: 'LOCAL', icon: '📱', label: '1 Téléphone', activeClass: 'btn-gold' },
  { id: 'tab-mode-wifi', key: 'WIFI', icon: '🌐', label: 'Multi Wi-Fi', activeClass: 'btn-sky' },
  { id: 'tab-mode-offline', key: 'OFFLINE', icon: '✈️', label: 'Hors-Ligne', activeClass: 'btn-violet' },
  { id: 'tab-mode-manual', key: 'MANUAL', icon: '📝', label: 'Saisie', activeClass: 'btn-emerald' },
];

export function SetupScreen({
  setup,
  onSelectTab,
  onSelectCount,
  onCycleAvatar,
  onChangePlayerName,
  onCommitPlayerName,
  onToggleBot,
  onSetBotLevel,
  onSetAiSpeed,
  onStartLocal,
  onStartManual,
  onOpenProfile,
  onOpenRules,
}: SetupScreenProps) {
  const myProfAv = getPlayerAvatar(setup.wifiProfile);
  const countActiveClass = setup.tab === 'MANUAL' ? 'btn-emerald' : 'btn-gold';

  const hasAnyBot =
    setup.tab === 'LOCAL' &&
    setup.players.slice(1, setup.count).some((p) => p.isBot);

  const renderPlayerList = (allowBots: boolean) => (
    <div id={allowBots ? 'player-inputs-list' : 'manual-player-inputs-list'} className="space-y-2">
      {Array.from({ length: setup.count }, (_, i) => {
        const p = setup.players[i];
        const av = getPlayerAvatar(p);
        const dispName =
          !allowBots && p.isBot && AI_BOT_NAMES.includes(String(p.name || '').trim())
            ? DEFAULT_NAMES[i] || `Joueur ${i + 1}`
            : p.name;

        return (
          <div
            key={i}
            className="flex flex-col gap-1.5 bg-slate-800/80 border border-white/10 rounded-2xl p-2"
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onCycleAvatar(i)}
                className={`avatar-cycle-btn btn-3d w-11 h-11 rounded-xl ${av.bg} border text-2xl flex items-center justify-center shrink-0`}
              >
                {av.emoji}
              </button>
              <input
                type="text"
                maxLength={14}
                value={dispName}
                placeholder={`Joueur ${i + 1}`}
                onChange={(e) => onChangePlayerName(i, e.target.value)}
                onBlur={(e) => onCommitPlayerName(i, e.target.value)}
                className="player-name-input flex-1 min-w-0 bg-transparent text-white font-semibold text-base px-2 py-1.5 rounded-lg focus:outline-none focus:bg-slate-900/70"
              />
              {allowBots && i > 0 ? (
                <button
                  type="button"
                  onClick={() => onToggleBot(i)}
                  className={`bot-toggle-btn btn-3d px-2.5 py-1.5 rounded-xl text-xs font-bold shrink-0 border ${
                    p.isBot
                      ? 'bg-violet-500/25 border-violet-400/50 text-violet-200'
                      : 'bg-slate-900/80 border-white/15 text-slate-300'
                  }`}
                >
                  {p.isBot ? '🤖 IA' : '👤 Humain'}
                </button>
              ) : i === 0 ? (
                <span className="px-2 py-1 rounded-lg text-[10px] font-bold uppercase bg-amber-400/15 text-amber-300 border border-amber-400/30 shrink-0">
                  Vous
                </span>
              ) : (
                <span className="px-2 py-1 rounded-lg text-[10px] font-bold uppercase bg-emerald-400/15 text-emerald-300 border border-emerald-400/30 shrink-0">
                  👤 Humain
                </span>
              )}
            </div>

            {allowBots && i > 0 && p.isBot && (
              <div className="flex items-center justify-between gap-1.5 pl-13 pt-0.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-violet-300/80">
                  Niveau IA
                </span>
                <div className="grid grid-cols-3 gap-1 flex-1 max-w-[230px]">
                  {AI_LEVELS.map((lvl) => (
                    <button
                      key={lvl.key}
                      type="button"
                      onClick={() => onSetBotLevel(i, lvl.key)}
                      className={`bot-level-btn py-1 px-1.5 rounded-lg text-[11px] font-bold border transition-all ${
                        p.botLevel === lvl.key
                          ? 'bg-violet-500 text-white border-violet-300 shadow'
                          : 'bg-slate-900/70 text-slate-300 border-white/10'
                      }`}
                    >
                      {lvl.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <section
      id="setup-screen"
      className="min-h-[100dvh] flex flex-col items-center justify-center safe-screen-pad sm:p-6"
    >
      <div className="w-full max-w-md bg-slate-900/85 backdrop-blur-xl border border-white/15 rounded-3xl p-4 sm:p-6 shadow-2xl">
        {/* En-tête Logo */}
        <div className="text-center mb-4">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-300 text-[11px] font-bold tracking-wide uppercase mb-1.5">
            <span>🎲</span> Édition 3D Familiale
          </div>
          <h1 className="font-display text-5xl sm:text-6xl font-bold tracking-tight bg-gradient-to-r from-red-400 via-amber-300 via-emerald-400 to-blue-400 bg-clip-text text-transparent drop-shadow">
            Qwixx
          </h1>
          <p className="text-slate-300 text-xs sm:text-sm mt-0.5">
            Génialement simple — simplement génial !
          </p>
        </div>

        {/* Sélecteur des 4 Modes de Jeu */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-2xl bg-slate-950/75 border border-white/10 mb-4">
          {TABS.map((t) => {
            const active = setup.tab === t.key;
            return (
              <button
                key={t.key}
                id={t.id}
                type="button"
                onClick={() => onSelectTab(t.key)}
                className={
                  active
                    ? `btn-3d ${t.activeClass} py-2 px-1.5 rounded-xl font-display font-bold text-xs sm:text-sm flex flex-col items-center justify-center gap-0.5 leading-tight`
                    : 'btn-3d py-2 px-1.5 rounded-xl font-display font-bold text-xs sm:text-sm text-slate-300 bg-transparent flex flex-col items-center justify-center gap-0.5 leading-tight'
                }
              >
                <span className="text-base">{t.icon}</span>
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* MODE 1 : 1 TÉLÉPHONE */}
        {setup.tab === 'LOCAL' && (
          <div id="setup-local-panel">
            <div className="mb-4">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2 text-center">
                Nombre de joueurs (2 à 5)
              </label>
              <div className="grid grid-cols-4 gap-2">
                {[2, 3, 4, 5].map((c) => (
                  <button
                    key={c}
                    type="button"
                    data-count={c}
                    onClick={() => onSelectCount(c)}
                    className={
                      c === setup.count
                        ? `count-btn btn-3d ${countActiveClass} py-2 rounded-xl font-display font-bold text-lg`
                        : 'count-btn btn-3d py-2 rounded-xl font-display font-bold text-lg bg-slate-800 border border-white/10 text-slate-300'
                    }
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Joueurs (touchez l&apos;avatar ou basculez Humain / IA)
                </span>
              </div>
              {renderPlayerList(true)}
            </div>

            {hasAnyBot && (
              <div
                id="local-ai-speed-bar"
                className="mb-4 flex items-center justify-between px-3 py-2 rounded-xl bg-violet-500/10 border border-violet-400/30"
              >
                <span className="text-xs font-semibold text-violet-200">⚡ Rythme des coups IA</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onSetAiSpeed('normal')}
                    className={`ai-speed-setup-btn px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      setup.aiSpeed === 'normal'
                        ? 'bg-violet-500 text-white border-violet-300'
                        : 'bg-slate-900 text-slate-300 border-white/10'
                    }`}
                  >
                    Normal (~0.7s)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetAiSpeed('fast')}
                    className={`ai-speed-setup-btn px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      setup.aiSpeed === 'fast'
                        ? 'bg-violet-500 text-white border-violet-300'
                        : 'bg-slate-900 text-slate-300 border-white/10'
                    }`}
                  >
                    Rapide (~0.3s)
                  </button>
                </div>
              </div>
            )}

            <button
              id="btn-start-local"
              type="button"
              onClick={onStartLocal}
              className="btn-3d btn-gold w-full py-3.5 rounded-2xl font-display font-bold text-xl tracking-wide flex items-center justify-center gap-2 mb-3"
            >
              <span>🎲</span> C&apos;EST PARTI !
            </button>
          </div>
        )}

        {/* MODE 2 : MULTI WI-FI (Phase C) */}
        {setup.tab === 'WIFI' && (
          <div id="setup-wifi-panel" className="space-y-3.5 mb-3">
            <div className="px-4 py-4 rounded-2xl bg-sky-500/15 border border-sky-400/35 text-center space-y-2">
              <div className="text-3xl">🌐</div>
              <div className="font-display font-bold text-base text-sky-200">
                Multi Wi-Fi — Multijoueur en cours de portage
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Le mode multijoueur PeerJS (code à 4 chiffres et QR Wi-Fi) sera porté dans la phase
                suivante. En attendant, jouez en local sur <strong>1 Téléphone</strong> (avec ou
                sans IA) ou en mode <strong>Saisie</strong>.
              </p>
              <button
                type="button"
                onClick={() => onSelectTab('LOCAL')}
                className="btn-3d btn-gold mt-1 px-4 py-2 rounded-xl font-display font-bold text-sm"
              >
                📱 Jouer en mode 1 Téléphone
              </button>
            </div>
          </div>
        )}

        {/* MODE 3 : HORS-LIGNE (Phase C) */}
        {setup.tab === 'OFFLINE' && (
          <div id="setup-offline-panel" className="space-y-3.5 mb-3">
            <div className="px-4 py-4 rounded-2xl bg-violet-500/15 border border-violet-400/35 text-center space-y-2">
              <div className="text-3xl">✈️</div>
              <div className="font-display font-bold text-base text-violet-200">
                Hors-Ligne (Double QR) — Multijoueur en cours de portage
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Le mode pair-à-pair hors-ligne par Double QR Code sera porté dans la phase suivante.
                La couche de signalisation SDP/QR est déjà vérifiée par les tests unitaires.
              </p>
              <button
                type="button"
                onClick={() => onSelectTab('LOCAL')}
                className="btn-3d btn-gold mt-1 px-4 py-2 rounded-xl font-display font-bold text-sm"
              >
                📱 Jouer en mode 1 Téléphone
              </button>
            </div>
          </div>
        )}

        {/* MODE 4 : SAISIE DE SCORES */}
        {setup.tab === 'MANUAL' && (
          <div id="setup-manual-panel">
            <div className="mb-3 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-[11px] sm:text-xs text-emerald-200 leading-snug">
              🎲 Jouez avec de <strong>vrais dés autour de la table</strong> : saisissez les
              valeurs, l&apos;application gère les feuilles, les scores, l&apos;ordre des tours et
              les clôtures.
            </div>

            <div className="mb-4">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2 text-center">
                Nombre de joueurs humains (2 à 5)
              </label>
              <div className="grid grid-cols-4 gap-2">
                {[2, 3, 4, 5].map((c) => (
                  <button
                    key={c}
                    type="button"
                    data-count={c}
                    onClick={() => onSelectCount(c)}
                    className={
                      c === setup.count
                        ? `count-btn btn-3d ${countActiveClass} py-2 rounded-xl font-display font-bold text-lg`
                        : 'count-btn btn-3d py-2 rounded-xl font-display font-bold text-lg bg-slate-800 border border-white/10 text-slate-300'
                    }
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Joueurs autour de la table (touchez l&apos;avatar)
                </span>
              </div>
              {renderPlayerList(false)}
            </div>

            <button
              id="btn-start-manual"
              type="button"
              onClick={onStartManual}
              className="btn-3d btn-emerald w-full py-3.5 rounded-2xl font-display font-bold text-lg sm:text-xl tracking-wide flex items-center justify-center gap-2 mb-3"
            >
              <span>📝</span> DÉMARRER LA SAISIE !
            </button>
          </div>
        )}

        {/* Boutons Profil & Règles communs */}
        <div className="grid grid-cols-2 gap-2">
          <button
            id="btn-open-profile-setup"
            type="button"
            onClick={onOpenProfile}
            className="btn-3d btn-slate py-2.5 px-3 rounded-2xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 truncate"
          >
            <span id="setup-profile-emoji">{myProfAv.emoji}</span>
            <span id="setup-profile-label" className="truncate">
              {setup.wifiProfile.name ? `Profil (${setup.wifiProfile.name})` : 'Mon profil'}
            </span>
          </button>
          <button
            id="btn-open-rules-setup"
            type="button"
            onClick={onOpenRules}
            className="btn-3d btn-slate py-2.5 px-3 rounded-2xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5"
          >
            <span>📖</span> Règles (30s)
          </button>
        </div>
      </div>
    </section>
  );
}
