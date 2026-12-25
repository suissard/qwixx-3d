import { useState } from 'react';
import type { NetSessionSnapshot } from '../net';
import { getPlayerAvatar, type AiLevel, type DeviceProfile } from '../sim';
import { LobbyPeerList } from './LobbyPeerList';
import { QrCodeSvg } from './QrCodeSvg';

export interface OfflineSetupPanelProps {
  profile: DeviceProfile;
  net: NetSessionSnapshot;
  onCycleProfileAvatar: () => void;
  onChangeProfileName: (name: string) => void;
  onCommitProfileName: (name: string) => void;
  onInitHost: () => void;
  onCreateOffer: () => void;
  onCancelPair: () => void;
  onCopyOffer: () => void;
  onScanAnswer: () => void;
  onPasteAnswer: () => void;
  onScanOfferAsGuest: () => void;
  onCopyAnswer: () => void;
  onAddBot: (level: AiLevel) => void;
  onRemoveBot: (botId: number) => void;
  onStartMultiHost: () => void;
  onDisconnect: () => void;
}

export function OfflineSetupPanel({
  profile,
  net,
  onCycleProfileAvatar,
  onChangeProfileName,
  onCommitProfileName,
  onInitHost,
  onCreateOffer,
  onCancelPair,
  onCopyOffer,
  onScanAnswer,
  onPasteAnswer,
  onScanOfferAsGuest,
  onCopyAnswer,
  onAddBot,
  onRemoveBot,
  onStartMultiHost,
  onDisconnect,
}: OfflineSetupPanelProps) {
  const [botLevel, setBotLevel] = useState<AiLevel>('medium');
  const av = getPlayerAvatar(profile);
  const ready = net.lobbyPeers.length >= 2;
  const full = net.lobbyPeers.length >= 5;

  const alertClasses = net.offlineAlert
    ? net.offlineAlert.tone === 'error'
      ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
      : net.offlineAlert.tone === 'success'
        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
        : 'bg-sky-500/20 border-sky-400/40 text-sky-200'
    : '';

  return (
    <div id="setup-offline-panel">
      {net.offlineAlert && (
        <div
          id="offline-alert"
          role="alert"
          className={`mb-3 px-3 py-2 rounded-xl text-xs font-semibold border ${alertClasses}`}
        >
          {net.offlineAlert.message}
        </div>
      )}

      {/* Sous-vue 1 : Choix Hôte ou Invité Hors-Ligne */}
      {net.offlineSubView === 'CHOICE' && (
        <div id="offline-choice-view" className="space-y-2.5 sm:space-y-3.5">
          <div className="px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-violet-500/15 border border-violet-400/30 text-[10px] sm:text-[11px] text-violet-200 leading-snug">
            ✈️ <strong>100 % Sans Internet :</strong> échange direct entre téléphones sur le même
            Wi-Fi / partage de connexion par Double QR Code (compressé LZString).
          </div>

          <div>
            <label className="block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1 sm:mb-1.5">
              Votre profil (touchez l&apos;avatar)
            </label>
            <div className="flex items-center gap-2 bg-slate-800/80 border border-white/10 rounded-2xl p-1.5 sm:p-2">
              <button
                id="offline-avatar-btn"
                type="button"
                onClick={onCycleProfileAvatar}
                className={`btn-3d w-9 h-9 sm:w-11 sm:h-11 rounded-xl ${av.bg} border text-xl sm:text-2xl flex items-center justify-center shrink-0`}
              >
                {av.emoji}
              </button>
              <input
                id="offline-name-input"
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
            id="btn-offline-be-host"
            type="button"
            onClick={onInitHost}
            className="btn-3d btn-violet w-full py-2.5 sm:py-3.5 rounded-2xl font-display font-bold text-base sm:text-lg flex items-center justify-center gap-2"
          >
            <span>👑</span> Créer une partie (Hôte)
          </button>

          <button
            id="btn-offline-be-guest"
            type="button"
            onClick={onScanOfferAsGuest}
            className="btn-3d btn-emerald w-full py-2.5 sm:py-3.5 rounded-2xl font-display font-bold text-base sm:text-lg flex items-center justify-center gap-2"
          >
            <span>📷</span> Scanner l&apos;Offre de l&apos;hôte (Invité)
          </button>
        </div>
      )}

      {/* Sous-vue 2 : Salon Hôte Hors-Ligne + Assistant Double QR */}
      {net.offlineSubView === 'HOST_VIEW' && (
        <div id="offline-host-view" className="space-y-3.5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Salon Hors-Ligne P2P
              </span>
              <span id="offline-host-count" className="text-xs font-bold text-emerald-400">
                {net.lobbyPeers.length} / 5
              </span>
            </div>
            <LobbyPeerList
              id="offline-host-players"
              peers={net.lobbyPeers}
              isHost
              onRemoveBot={onRemoveBot}
            />
          </div>

          {net.offlinePairingOpen && (
            <div
              id="offline-pairing-box"
              className="bg-slate-950/85 border border-violet-400/40 rounded-2xl p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-display font-bold text-violet-300">
                  Étape 1/2 : Montrez cette Offre à l&apos;invité
                </span>
                <button
                  id="btn-offline-cancel-pair"
                  type="button"
                  onClick={onCancelPair}
                  className="text-xs text-slate-400 hover:text-white px-2 py-0.5 rounded bg-slate-800"
                >
                  ✕
                </button>
              </div>
              <div className="flex flex-col items-center">
                <QrCodeSvg
                  id="offline-offer-qr"
                  payload={net.currentOfferStr}
                  label="QR code Offre WebRTC"
                  className="w-60 h-60 sm:w-64 sm:h-64 bg-white p-2.5 rounded-xl shadow-xl flex items-center justify-center"
                />
                <p className="text-[11px] text-slate-300 text-center mt-2">
                  L&apos;invité scanne ce QR code, puis vous montre son QR Réponse.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  id="btn-offline-copy-offer"
                  type="button"
                  onClick={onCopyOffer}
                  className="btn-3d btn-slate py-2.5 px-2 rounded-xl text-xs font-bold"
                >
                  📋 Copier l&apos;Offre
                </button>
                <button
                  id="btn-offline-scan-answer"
                  type="button"
                  onClick={onScanAnswer}
                  className="btn-3d btn-emerald py-2.5 px-2 rounded-xl text-xs font-bold"
                >
                  📷 Scanner Réponse
                </button>
              </div>
              <button
                id="btn-offline-paste-answer"
                type="button"
                onClick={onPasteAnswer}
                className="w-full py-1.5 text-[11px] text-slate-400 underline hover:text-slate-200"
              >
                Ou coller manuellement le code Réponse
              </button>
            </div>
          )}

          <button
            id="btn-offline-add-guest"
            type="button"
            disabled={full}
            onClick={onCreateOffer}
            className="btn-3d btn-violet w-full py-3 rounded-2xl font-display font-bold text-base flex items-center justify-center gap-2"
          >
            <span>➕</span> Connecter un invité
          </button>

          <div className="flex items-center gap-2 bg-slate-950/65 border border-violet-400/25 rounded-2xl p-2">
            <select
              id="offline-bot-level"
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
              id="btn-offline-add-bot"
              type="button"
              disabled={full}
              onClick={() => onAddBot(botLevel)}
              className="btn-3d btn-slate flex-1 py-2 px-3 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5"
            >
              <span>🤖</span> Ajouter une IA
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              id="btn-offline-host-back"
              type="button"
              onClick={onDisconnect}
              className="btn-3d btn-slate px-4 py-3 rounded-2xl font-bold text-sm"
            >
              ← Retour
            </button>
            <button
              id="btn-offline-host-start"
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

      {/* Sous-vue 3 : Invité Hors-Ligne (QR Réponse affiché à l'hôte) */}
      {net.offlineSubView === 'GUEST_ANSWER' && (
        <div id="offline-guest-answer-view" className="space-y-3.5">
          <div className="bg-slate-950/85 border border-emerald-400/40 rounded-2xl p-3.5 text-center space-y-2.5">
            <div className="text-xs font-display font-bold text-emerald-300">
              Étape 2/2 : Montrez ce QR Réponse à l&apos;hôte !
            </div>
            <QrCodeSvg
              id="offline-answer-qr"
              payload={net.currentAnswerStr}
              label="QR code Réponse WebRTC"
              className="w-60 h-60 sm:w-64 sm:h-64 mx-auto bg-white p-2.5 rounded-xl shadow-xl flex items-center justify-center"
            />
            <p className="text-[11px] text-slate-300 leading-snug">
              Dès que l&apos;hôte scanne ce QR code, vous basculez automatiquement dans la partie !
            </p>
            <button
              id="btn-offline-copy-answer"
              type="button"
              onClick={onCopyAnswer}
              className="btn-3d btn-slate px-3.5 py-2 rounded-xl text-xs font-bold"
            >
              📋 Copier ma Réponse (secours)
            </button>
          </div>
          <button
            id="btn-offline-guest-cancel"
            type="button"
            onClick={onDisconnect}
            className="btn-3d btn-slate w-full py-3 rounded-2xl font-bold text-sm"
          >
            ← Annuler
          </button>
        </div>
      )}

      {/* Sous-vue 4 : Salon Invité Hors-Ligne Connecté */}
      {net.offlineSubView === 'GUEST_LOBBY' && (
        <div id="offline-guest-lobby" className="space-y-3.5">
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-center">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
              ✈️ Connecté en P2P direct !
            </div>
            <div className="text-xs text-slate-300 mt-1 flex items-center justify-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              En attente que l&apos;hôte lance la partie...
            </div>
          </div>

          <LobbyPeerList id="offline-guest-players" peers={net.lobbyPeers} isHost={false} />

          <button
            id="btn-offline-guest-leave"
            type="button"
            onClick={onDisconnect}
            className="btn-3d btn-slate w-full py-3 rounded-2xl font-bold text-sm"
          >
            ← Quitter
          </button>
        </div>
      )}

      <div className="h-1" />
    </div>
  );
}
