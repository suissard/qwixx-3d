import { useState } from 'react';
import { PAIRING_STATES, type NetSessionSnapshot } from '../net';
import { getPlayerAvatar, type AiLevel, type DeviceProfile } from '../sim';
import { LobbyPeerList } from './LobbyPeerList';
import { QrCodeSvg } from './QrCodeSvg';

export interface WifiSetupPanelProps {
  profile: DeviceProfile;
  net: NetSessionSnapshot;
  shareUrl: string;
  isWebUrl: boolean;
  codeInput: string;
  onChangeCodeInput: (value: string) => void;
  onCycleProfileAvatar: () => void;
  onChangeProfileName: (name: string) => void;
  onCommitProfileName: (name: string) => void;
  onCreateHost: () => void;
  onJoinRoom: (code: string) => void;
  onResumeSavedGame?: () => void;
  onAbandonSavedGame?: () => void;
  onStartQrScan: () => void;
  onCancelPairing: () => void;
  onRetryPairing: () => void;
  onCopyShare: () => void;
  onAddBot: (level: AiLevel) => void;
  onRemoveBot: (botId: number) => void;
  onStartMultiHost: () => void;
  onDisconnect: () => void;
}

const PAIRING_STEPS = [
  { key: 'scan', label: '1. Scan' },
  { key: 'decodage', label: '2. QR lu' },
  { key: 'negociation', label: '3. WebRTC' },
  { key: 'connecte', label: '4. Prêt' },
] as const;

export function WifiSetupPanel({
  profile,
  net,
  shareUrl,
  isWebUrl,
  codeInput,
  onChangeCodeInput,
  onCycleProfileAvatar,
  onChangeProfileName,
  onCommitProfileName,
  onCreateHost,
  onJoinRoom,
  onResumeSavedGame,
  onAbandonSavedGame,
  onStartQrScan,
  onCancelPairing,
  onRetryPairing,
  onCopyShare,
  onAddBot,
  onRemoveBot,
  onStartMultiHost,
  onDisconnect,
}: WifiSetupPanelProps) {
  const [botLevel, setBotLevel] = useState<AiLevel>('medium');
  const av = getPlayerAvatar(profile);

  const alertClasses = net.wifiAlert
    ? net.wifiAlert.tone === 'error'
      ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
      : net.wifiAlert.tone === 'success'
        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
        : 'bg-sky-500/20 border-sky-400/40 text-sky-200'
    : '';

  const snap = net.pairing;
  const isError = snap.state === PAIRING_STATES.ERROR;
  const isConnected = snap.state === PAIRING_STATES.CONNECTED;
  const stepNums: Record<string, string> = {
    scan: 'Étape 1/4',
    decodage: 'Étape 2/4',
    negociation: 'Étape 3/4',
  };
  const stepOrder = ['scan', 'decodage', 'negociation', 'connecte'];
  const curStepIdx = stepOrder.indexOf(snap.state);

  const ready = net.lobbyPeers.length >= 2;
  const full = net.lobbyPeers.length >= 5;

  const hostStatusStyles: Record<typeof net.hostConnectionStatus.tone, string> = {
    waiting:
      'mb-2 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-950/75 border border-white/10 text-slate-300 flex items-center gap-2',
    connecting:
      'mb-2 px-3 py-1.5 rounded-xl text-xs font-semibold bg-sky-500/15 border border-sky-400/35 text-sky-200 flex items-center gap-2',
    connected:
      'mb-2 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 flex items-center gap-2',
    warning:
      'mb-2 px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/15 border border-amber-400/35 text-amber-200 flex items-center gap-2',
  };

  return (
    <div id="setup-wifi-panel">
      {net.wifiAlert && (
        <div
          id="wifi-alert"
          role="alert"
          className={`mb-3 px-3 py-2 rounded-xl text-xs font-semibold border ${alertClasses}`}
        >
          {net.wifiAlert.message}
        </div>
      )}

      {/* Vue Choix Wi-Fi */}
      {net.wifiSubView === 'CHOICE' && (
        <div id="wifi-choice-view" className="space-y-2 sm:space-y-3.5">
          {net.savedSession && net.savedSession.inGame !== false && onResumeSavedGame && (
            <div
              id="wifi-resume-card"
              className="bg-emerald-500/15 border border-emerald-400/45 rounded-2xl p-2.5 sm:p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-display font-bold text-emerald-200 leading-tight">
                    Reprendre la partie en cours
                  </div>
                  <div className="text-[11px] text-slate-300 leading-tight mt-0.5">
                    Salle <span className="font-bold text-amber-300">{net.savedSession.code}</span>{' '}
                    • Siège #{net.savedSession.playerId + 1}
                  </div>
                </div>
                {onAbandonSavedGame && (
                  <button
                    id="btn-wifi-abandon-saved"
                    type="button"
                    onClick={onAbandonSavedGame}
                    className="btn-3d btn-slate px-2 py-1 rounded-xl text-[11px] font-bold shrink-0"
                  >
                    ✕ Abandonner
                  </button>
                )}
              </div>
              <button
                id="btn-wifi-resume"
                type="button"
                onClick={onResumeSavedGame}
                className="btn-3d btn-emerald w-full py-2 sm:py-2.5 rounded-xl font-display font-bold text-sm sm:text-base flex items-center justify-center gap-1.5"
              >
                <span>🔄</span> Reprendre la partie
              </button>
            </div>
          )}

          <div>
            <label className="block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1 sm:mb-1.5">
              Votre profil (touchez l&apos;avatar)
            </label>
            <div className="flex items-center gap-2 bg-slate-800/80 border border-white/10 rounded-2xl p-1.5 sm:p-2">
              <button
                id="wifi-avatar-btn"
                type="button"
                onClick={onCycleProfileAvatar}
                className={`btn-3d w-9 h-9 sm:w-11 sm:h-11 rounded-xl ${av.bg} border text-xl sm:text-2xl flex items-center justify-center shrink-0`}
              >
                {av.emoji}
              </button>
              <input
                id="wifi-name-input"
                type="text"
                maxLength={14}
                value={profile.name}
                placeholder="Votre prénom"
                onChange={(e) => onChangeProfileName(e.target.value)}
                onBlur={(e) => onCommitProfileName(e.target.value)}
                className="flex-1 min-w-0 bg-transparent text-white font-semibold text-sm sm:text-base px-2 py-1 sm:py-1.5 rounded-lg focus:outline-none focus:bg-slate-900/70"
              />
            </div>
          </div>

          <button
            id="btn-wifi-host"
            type="button"
            onClick={onCreateHost}
            className="btn-3d btn-gold w-full py-2.5 sm:py-3.5 rounded-2xl font-display font-bold text-base sm:text-lg flex items-center justify-center gap-2"
          >
            <span>👑</span> Créer une salle (Code &amp; QR)
          </button>

          <div className="flex items-center gap-2.5 text-slate-400 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider">
            <div className="h-px flex-1 bg-white/10" />
            <span>ou rejoindre</span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <div className="flex items-center gap-2">
            <input
              id="wifi-code-input"
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={codeInput}
              placeholder="1234"
              aria-label="Code de salle à 4 chiffres"
              onChange={(e) => onChangeCodeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onJoinRoom(codeInput);
              }}
              className="w-24 sm:w-28 text-center tracking-[0.25em] font-display font-bold text-xl sm:text-2xl bg-slate-950/80 border border-white/20 rounded-2xl py-2 sm:py-3 px-2 text-amber-300 placeholder:text-slate-600 focus:outline-none focus:border-amber-400"
            />
            <button
              id="btn-wifi-join"
              type="button"
              onClick={() => onJoinRoom(codeInput)}
              className="btn-3d btn-emerald flex-1 py-2.5 sm:py-3.5 rounded-2xl font-display font-bold text-base sm:text-lg flex items-center justify-center gap-1.5"
            >
              <span>🔗</span> Rejoindre
            </button>
          </div>

          <button
            id="btn-wifi-scan-qr"
            type="button"
            onClick={onStartQrScan}
            className="btn-3d btn-sky w-full py-2.5 sm:py-3 rounded-2xl font-display font-bold text-sm sm:text-base flex items-center justify-center gap-2"
          >
            <span>📷</span> Scanner le QR de l&apos;hôte
          </button>

          <p className="text-[10px] sm:text-[11px] text-slate-400 text-center leading-tight sm:leading-snug pb-0.5">
            Utilise PeerJS pour se trouver en 1 seconde puis synchronise les dés 3D en WebRTC
            direct.
          </p>
        </div>
      )}

      {/* Vue Appairage Wi-Fi (Machine à états & progression) */}
      {net.wifiSubView === 'PAIRING' && (
        <div id="wifi-pairing-view" className="space-y-3.5">
          <div
            id="wifi-pairing-card"
            className={`bg-slate-950/85 rounded-2xl p-4 space-y-3 border ${
              isError
                ? 'border-rose-400/45'
                : isConnected
                  ? 'border-emerald-400/45'
                  : 'border-sky-400/35'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                id="wifi-pairing-step-badge"
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                  isError
                    ? 'bg-rose-500/20 text-rose-300 border-rose-400/35'
                    : isConnected
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
                      : 'bg-sky-500/20 text-sky-300 border-sky-400/30'
                }`}
              >
                {isError ? 'Erreur' : isConnected ? 'Étape 4/4' : stepNums[snap.state] || 'Appairage'}
              </span>
              {snap.roomCode && (
                <span
                  id="wifi-pairing-room-badge"
                  className="px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-widest bg-amber-400/15 text-amber-300 border border-amber-400/30"
                >
                  Salle {snap.roomCode}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div
                id="wifi-pairing-icon"
                className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
                  isError
                    ? 'bg-rose-500/15 border-rose-400/40 text-2xl'
                    : isConnected
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-2xl'
                      : 'bg-sky-500/15 border-sky-400/30'
                }`}
              >
                {isError ? (
                  '⚠️'
                ) : isConnected ? (
                  '✅'
                ) : (
                  <svg className="w-6 h-6 text-sky-300 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="3"
                    />
                    <path
                      className="opacity-90"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
                    />
                  </svg>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div
                  id="wifi-pairing-title"
                  className="font-display font-bold text-base sm:text-lg text-white leading-tight"
                >
                  {snap.stepLabel}
                </div>
                <p id="wifi-pairing-detail" className="text-xs text-slate-300 mt-0.5 leading-snug">
                  {snap.stepDetail}
                </p>
              </div>
            </div>

            {/* Barre de progression */}
            <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden border border-white/10">
              <div
                id="wifi-pairing-progress-bar"
                className={`h-full rounded-full transition-all duration-300 ${
                  isError
                    ? 'bg-rose-500'
                    : isConnected
                      ? 'bg-emerald-400'
                      : 'bg-gradient-to-r from-sky-400 to-emerald-400'
                }`}
                style={{ width: `${snap.progress}%` }}
              />
            </div>

            {/* Jalons visuels */}
            <div
              id="wifi-pairing-steps"
              className="grid grid-cols-4 gap-1 text-center text-[10px] font-bold"
            >
              {PAIRING_STEPS.map((st, idx) => {
                const cls = isError
                  ? 'py-1 rounded-lg bg-slate-900/70 text-slate-500 border border-white/5'
                  : idx < curStepIdx
                    ? 'py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                    : idx === curStepIdx
                      ? 'py-1 rounded-lg bg-sky-500/25 text-sky-200 border border-sky-400/50'
                      : 'py-1 rounded-lg bg-slate-900 text-slate-400 border border-white/5';
                return (
                  <div key={st.key} data-step={st.key} className={cls}>
                    {st.label}
                  </div>
                );
              })}
            </div>
          </div>

          {!isError && !isConnected && (
            <div id="wifi-pairing-actions-active">
              <button
                id="btn-wifi-pairing-cancel"
                type="button"
                onClick={onCancelPairing}
                className="btn-3d btn-slate w-full py-3 rounded-2xl font-bold text-sm"
              >
                ✕ Annuler la connexion
              </button>
            </div>
          )}

          {isError && (
            <div id="wifi-pairing-actions-error" className="grid grid-cols-2 gap-2">
              <button
                id="btn-wifi-pairing-back"
                type="button"
                onClick={onCancelPairing}
                className="btn-3d btn-slate py-3 rounded-2xl font-bold text-sm"
              >
                ← Retour
              </button>
              <button
                id="btn-wifi-pairing-retry"
                type="button"
                onClick={onRetryPairing}
                className="btn-3d btn-emerald py-3 rounded-2xl font-display font-bold text-base flex items-center justify-center gap-1.5"
              >
                <span>🔄</span> Réessayer
              </button>
            </div>
          )}
        </div>
      )}

      {/* Salon Hôte Wi-Fi */}
      {net.wifiSubView === 'HOST_LOBBY' && (
        <div id="wifi-host-lobby" className="space-y-3.5">
          <div className="bg-slate-950/80 border border-amber-400/35 rounded-2xl p-3 flex flex-col sm:flex-row items-center gap-3">
            <QrCodeSvg
              id="wifi-host-qr"
              payload={shareUrl}
              label={`QR code de la salle ${net.roomCode}`}
              className="w-32 h-32 bg-white p-2 rounded-2xl shadow-lg shrink-0 flex items-center justify-center"
            />
            <div className="flex-1 text-center sm:text-left min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Code de la salle
              </div>
              <div
                id="wifi-host-code"
                className="font-display font-bold text-4xl tracking-[0.18em] text-amber-300 leading-tight my-0.5"
              >
                {net.roomCode || '----'}
              </div>
              <p id="wifi-host-hint" className="text-[11px] text-slate-300 leading-snug mb-2">
                {isWebUrl
                  ? 'Scannez le QR code ou entrez ce code à 4 chiffres.'
                  : 'Saisissez ce code à 4 chiffres sur les autres téléphones.'}
              </p>
              <button
                id="btn-wifi-copy"
                type="button"
                onClick={onCopyShare}
                className="btn-3d btn-slate px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
              >
                <span>📋</span> Copier le lien / code
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Joueurs connectés
              </span>
              <span id="wifi-host-count" className="text-xs font-bold text-emerald-400">
                {net.lobbyPeers.length} / 5
              </span>
            </div>

            <div
              id="wifi-host-connection-status"
              className={hostStatusStyles[net.hostConnectionStatus.tone]}
            >
              {net.hostConnectionStatus.tone === 'connected' ? (
                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
              ) : net.hostConnectionStatus.tone === 'connecting' ? (
                <span className="w-2 h-2 rounded-full bg-sky-400 animate-ping shrink-0" />
              ) : net.hostConnectionStatus.tone === 'warning' ? (
                <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
              ) : (
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
              )}
              <span className="truncate">{net.hostConnectionStatus.message}</span>
            </div>

            <LobbyPeerList
              id="wifi-host-players"
              peers={net.lobbyPeers}
              isHost
              onRemoveBot={onRemoveBot}
            />
          </div>

          <div className="flex items-center gap-2 bg-slate-950/65 border border-violet-400/25 rounded-2xl p-2">
            <select
              id="wifi-bot-level"
              aria-label="Niveau de l'IA"
              value={botLevel}
              onChange={(e) => setBotLevel(e.target.value as AiLevel)}
              className="bg-slate-800 border border-white/15 rounded-xl px-2.5 py-2 text-xs font-bold text-violet-200 focus:outline-none"
            >
              <option value="easy">IA Débutant</option>
              <option value="medium">IA Confirmé</option>
              <option value="hard">IA Expert</option>
            </select>
            <button
              id="btn-wifi-add-bot"
              type="button"
              disabled={full}
              onClick={() => onAddBot(botLevel)}
              className="btn-3d btn-violet flex-1 py-2 px-3 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5"
            >
              <span>🤖</span> Ajouter une IA
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              id="btn-wifi-host-cancel"
              type="button"
              onClick={onDisconnect}
              className="btn-3d btn-slate px-4 py-3 rounded-2xl font-bold text-sm"
            >
              ← Retour
            </button>
            <button
              id="btn-wifi-host-start"
              type="button"
              disabled={!ready}
              onClick={onStartMultiHost}
              className="btn-3d btn-gold flex-1 py-3 rounded-2xl font-display font-bold text-base sm:text-lg"
            >
              {ready
                ? `🎲 LANCER (${net.lobbyPeers.length} joueurs) !`
                : '🎲 En attente (min. 2)'}
            </button>
          </div>
        </div>
      )}

      {/* Salon Invité Wi-Fi */}
      {net.wifiSubView === 'GUEST_LOBBY' && (
        <div id="wifi-guest-lobby" className="space-y-3.5">
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-center">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              Connecté à la salle
            </div>
            <div
              id="wifi-guest-code"
              className="font-display font-bold text-3xl tracking-[0.2em] text-white mt-0.5"
            >
              {net.roomCode || '----'}
            </div>
            <div className="text-xs text-slate-300 mt-1 flex items-center justify-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              En attente du lancement par l&apos;hôte...
            </div>
          </div>

          <LobbyPeerList id="wifi-guest-players" peers={net.lobbyPeers} isHost={false} />

          <button
            id="btn-wifi-guest-leave"
            type="button"
            onClick={onDisconnect}
            className="btn-3d btn-slate w-full py-3 rounded-2xl font-bold text-sm"
          >
            ← Quitter la salle
          </button>
        </div>
      )}

      <div className="h-1" />
    </div>
  );
}
