import { useEffect, useState } from 'react';
import {
  getAvatarPreset,
  MAX_PLAYER_NAME_LENGTH,
  ProfileStore,
  QUICK_EMOJI_CHOICES,
  validateEmojiInput,
  validatePlayerName,
  type DeviceProfile,
} from '../sim';

export interface ProfileModalProps {
  open: boolean;
  initialProfile: DeviceProfile;
  storageAvailable: boolean;
  onSave: (profile: DeviceProfile) => void;
  onClose: () => void;
}

export function ProfileModal({
  open,
  initialProfile,
  storageAvailable,
  onSave,
  onClose,
}: ProfileModalProps) {
  const [nameInput, setNameInput] = useState(initialProfile.name);
  const [emojiInput, setEmojiInput] = useState(initialProfile.emoji);
  const [draftEmoji, setDraftEmoji] = useState(initialProfile.emoji);
  const [draftAvatarIdx, setDraftAvatarIdx] = useState(initialProfile.avatarIdx);
  const [nameError, setNameError] = useState('');
  const [emojiError, setEmojiError] = useState('');

  useEffect(() => {
    if (open) {
      setNameInput(initialProfile.name);
      setEmojiInput(initialProfile.emoji);
      setDraftEmoji(initialProfile.emoji);
      setDraftAvatarIdx(initialProfile.avatarIdx);
      setNameError('');
      setEmojiError('');
    }
  }, [open, initialProfile]);

  if (!open) return null;

  const av = getAvatarPreset(draftAvatarIdx);
  const nameCount = Array.from(nameInput).length;

  const handleSave = () => {
    const nameRes = validatePlayerName(nameInput, initialProfile.name);
    if (!nameRes.valid) {
      setNameInput(nameRes.value);
      setNameError('Nom vide refusé : votre nom actuel est conservé.');
      return;
    }
    setNameError('');

    const emRes = validateEmojiInput(emojiInput, draftEmoji);
    if (!emRes.valid) {
      setEmojiError(emRes.reason);
      return;
    }
    setEmojiError('');

    const nextAvatarIdx = ProfileStore.resolveAvatarIdxForEmoji(emRes.value, draftAvatarIdx);
    onSave({ name: nameRes.value, emoji: emRes.value, avatarIdx: nextAvatarIdx });
  };

  return (
    <div
      id="profile-modal"
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md"
    >
      <div className="w-full max-w-sm bg-slate-900 border border-white/20 rounded-3xl p-5 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display font-bold text-xl text-white">👤 Mon profil</h3>
            <p id="profile-modal-subtitle" className="text-[11px] text-slate-400">
              {storageAvailable
                ? 'Enregistré sur cet appareil'
                : 'Stockage local indisponible (session active)'}
            </p>
          </div>
          <button
            id="btn-close-profile"
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 font-bold flex items-center justify-center"
          >
            ✕
          </button>
        </div>

        {/* Aperçu en direct */}
        <div className="flex items-center gap-3 p-3 rounded-2xl bg-slate-950/75 border border-white/10">
          <div
            id="profile-preview-avatar"
            className={`w-12 h-12 rounded-2xl ${av.bg} border text-3xl flex items-center justify-center shrink-0`}
          >
            {draftEmoji}
          </div>
          <div className="min-w-0">
            <div
              id="profile-preview-name"
              className="font-display font-bold text-lg text-white truncate"
            >
              {nameInput.trim() || initialProfile.name}
            </div>
            <div className="text-[11px] text-slate-400">Aperçu en partie</div>
          </div>
        </div>

        {/* Nom */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label
              htmlFor="profile-name-input"
              className="text-[11px] font-bold uppercase tracking-wider text-slate-400"
            >
              Nom (max 14 car.)
            </label>
            <span id="profile-name-counter" className="text-[10px] font-semibold text-slate-500">
              {nameCount}/{MAX_PLAYER_NAME_LENGTH}
            </span>
          </div>
          <input
            id="profile-name-input"
            type="text"
            maxLength={MAX_PLAYER_NAME_LENGTH}
            placeholder="Votre prénom"
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value);
              setNameError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave();
            }}
            className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2.5 text-sm font-semibold text-white focus:outline-none focus:border-amber-400"
          />
          {nameError && (
            <p id="profile-name-error" className="text-[11px] text-rose-300 mt-1 font-medium">
              {nameError}
            </p>
          )}
        </div>

        {/* Émoji : grille rapide + saisie libre */}
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
            Choisir un émoji
          </label>
          <div id="profile-emoji-grid" className="grid grid-cols-8 gap-1.5 mb-2.5">
            {QUICK_EMOJI_CHOICES.map((em) => {
              const active = em === draftEmoji;
              return (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    setDraftEmoji(em);
                    setEmojiInput(em);
                    setDraftAvatarIdx(ProfileStore.resolveAvatarIdxForEmoji(em, draftAvatarIdx));
                    setEmojiError('');
                  }}
                  className={`profile-emoji-btn h-9 rounded-xl text-xl flex items-center justify-center border transition-all ${
                    active
                      ? 'bg-sky-500/30 border-sky-300 scale-105 shadow'
                      : 'bg-slate-950/75 border-white/10 hover:border-white/30'
                  }`}
                >
                  {em}
                </button>
              );
            })}
          </div>
          <label
            htmlFor="profile-emoji-input"
            className="block text-[11px] font-semibold text-slate-400 mb-1"
          >
            Ou saisir n&apos;importe quel émoji (y compris composés)
          </label>
          <input
            id="profile-emoji-input"
            type="text"
            maxLength={32}
            placeholder="Ex : 🦉, 👨‍👩‍👧‍👦, 🧙‍♀️, 🏳️‍🌈"
            value={emojiInput}
            onChange={(e) => {
              const val = e.target.value;
              setEmojiInput(val);
              const trimmed = val.trim();
              if (!trimmed) {
                setEmojiError('');
                return;
              }
              const res = validateEmojiInput(trimmed, draftEmoji);
              if (res.valid) {
                setEmojiError('');
                setDraftEmoji(res.value);
                setDraftAvatarIdx(
                  ProfileStore.resolveAvatarIdxForEmoji(res.value, draftAvatarIdx),
                );
              } else {
                setEmojiError(res.reason);
              }
            }}
            className="w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-base text-white focus:outline-none focus:border-sky-400"
          />
          {emojiError && (
            <p id="profile-emoji-error" className="text-[11px] text-rose-300 mt-1 font-medium">
              {emojiError}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            id="btn-cancel-profile"
            type="button"
            onClick={onClose}
            className="btn-3d btn-slate py-2.5 rounded-xl font-bold text-sm"
          >
            Annuler
          </button>
          <button
            id="btn-save-profile"
            type="button"
            onClick={handleSave}
            className="btn-3d btn-emerald py-2.5 rounded-xl font-display font-bold text-sm"
          >
            ✅ Enregistrer
          </button>
        </div>
      </div>
    </div>
  );
}
