import {
  AVATAR_PRESETS,
  DEFAULT_NAMES,
  MAX_PLAYER_NAME_LENGTH,
  PROFILE_STORAGE_KEY,
} from './constants';
import type {
  AvatarPreset,
  DeviceProfile,
  LoadedDeviceProfile,
  ProfileUpdateMessage,
  StorageLike,
} from './types';

const EMOJI_CLUSTER_RE =
  /^(?:[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|[\u{E0020}-\u{E007F}]+)?(?:\u200D(?:\p{Extended_Pictographic}|[\u2640\u2642\u2695\u2696\u2708\u2764])(?:\uFE0F|\p{Emoji_Modifier})?)*)$/u;

export function splitGraphemes(str: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const seg = new Intl.Segmenter('fr', { granularity: 'grapheme' });
    return Array.from(seg.segment(str), (g) => g.segment);
  }
  return Array.from(str);
}

export interface ValidationResult {
  valid: boolean;
  value: string;
  reason: string;
}

export function validatePlayerName(
  rawName: unknown,
  fallbackName: string = DEFAULT_NAMES[0],
): ValidationResult {
  const safeFallback =
    String(fallbackName || DEFAULT_NAMES[0])
      .trim()
      .slice(0, MAX_PLAYER_NAME_LENGTH) || DEFAULT_NAMES[0];
  const trimmed = String(rawName == null ? '' : rawName).trim();
  if (!trimmed) {
    return { valid: false, value: safeFallback, reason: 'Le nom ne peut pas être vide.' };
  }
  const bounded = Array.from(trimmed).slice(0, MAX_PLAYER_NAME_LENGTH).join('').trim();
  if (!bounded) {
    return { valid: false, value: safeFallback, reason: 'Le nom ne peut pas être vide.' };
  }
  return { valid: true, value: bounded, reason: '' };
}

export function validateEmojiInput(
  rawEmoji: unknown,
  fallbackEmoji: string = AVATAR_PRESETS[0].emoji,
): ValidationResult {
  const trimmed = String(rawEmoji == null ? '' : rawEmoji).trim();
  if (!trimmed || trimmed.length > 32) {
    return {
      valid: false,
      value: fallbackEmoji,
      reason: 'Choisissez un émoji ou une courte séquence d’émojis (pas de texte).',
    };
  }
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const clusters = splitGraphemes(trimmed);
    if (clusters.length === 0 || clusters.length > 3 || !clusters.every((c) => EMOJI_CLUSTER_RE.test(c))) {
      return {
        valid: false,
        value: fallbackEmoji,
        reason: 'Seuls les émojis sont acceptés (pas de texte ni de chiffres).',
      };
    }
    return { valid: true, value: trimmed, reason: '' };
  }
  const fallbackMultiRe =
    /^(?:[\u{1F1E6}-\u{1F1FF}]{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|[\u{E0020}-\u{E007F}]+)?(?:\u200D(?:\p{Extended_Pictographic}|[\u2640\u2642\u2695\u2696\u2708\u2764])(?:\uFE0F|\p{Emoji_Modifier})?)*){1,3}$/u;
  if (!fallbackMultiRe.test(trimmed)) {
    return {
      valid: false,
      value: fallbackEmoji,
      reason: 'Seuls les émojis sont acceptés (pas de texte ni de chiffres).',
    };
  }
  return { valid: true, value: trimmed, reason: '' };
}

export function getAvatarPreset(avatarIdx: unknown): AvatarPreset {
  return AVATAR_PRESETS[Math.abs(Number(avatarIdx) || 0) % AVATAR_PRESETS.length];
}

export function getPlayerAvatar(
  playerOrProfile?: { avatarIdx?: number; emoji?: string } | null,
): AvatarPreset {
  const preset = getAvatarPreset(playerOrProfile && playerOrProfile.avatarIdx);
  const customEmoji =
    playerOrProfile && typeof playerOrProfile.emoji === 'string' && playerOrProfile.emoji.trim()
      ? playerOrProfile.emoji.trim()
      : '';
  return {
    emoji: customEmoji || preset.emoji,
    bg: preset.bg,
  };
}

export function formatPlayerDisplayName(
  player: { id?: number; name?: string } | null | undefined,
  players: ReadonlyArray<{ id?: number; name?: string } | null | undefined> = [],
): string {
  if (!player) return '';
  const base = String(player.name || '').trim() || `Joueur ${(player.id || 0) + 1}`;
  const norm = base.toLowerCase();
  const dupCount = (players || []).filter(
    (p) => p && String(p.name || '').trim().toLowerCase() === norm,
  ).length;
  if (dupCount > 1 && typeof player.id === 'number') {
    return `${base} #${player.id + 1}`;
  }
  return base;
}

export const ProfileStore = {
  getDefault(): DeviceProfile {
    return {
      name: DEFAULT_NAMES[0],
      emoji: AVATAR_PRESETS[0].emoji,
      avatarIdx: 0,
    };
  },

  resolveAvatarIdxForEmoji(emoji: string, fallbackIdx: unknown = 0): number {
    const idx = AVATAR_PRESETS.findIndex((a) => a.emoji === emoji);
    return idx !== -1 ? idx : Math.abs(Number(fallbackIdx) || 0) % AVATAR_PRESETS.length;
  },

  load(customStorage?: StorageLike | null): LoadedDeviceProfile {
    const def = this.getDefault();
    const storage = customStorage ?? null;
    if (!storage || typeof storage.getItem !== 'function') {
      return { ...def, isDefault: true, persisted: false };
    }
    try {
      const raw = storage.getItem(PROFILE_STORAGE_KEY);
      if (!raw) return { ...def, isDefault: true, persisted: true };
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') {
        return { ...def, isDefault: true, persisted: true };
      }
      const rec = parsed as Record<string, unknown>;
      const nameRes = validatePlayerName(rec.name, def.name);
      const emojiRes = validateEmojiInput(rec.emoji, def.emoji);
      const avatarIdx = this.resolveAvatarIdxForEmoji(emojiRes.value, rec.avatarIdx);
      return {
        name: nameRes.value,
        emoji: emojiRes.value,
        avatarIdx,
        isDefault: false,
        persisted: true,
      };
    } catch {
      return { ...def, isDefault: true, persisted: false };
    }
  },

  save(
    profileInput: Partial<DeviceProfile> | null | undefined,
    customStorage?: StorageLike | null,
  ): { saved: boolean; profile: DeviceProfile } {
    const def = this.getDefault();
    const nameRes = validatePlayerName(profileInput && profileInput.name, def.name);
    const emojiRes = validateEmojiInput(profileInput && profileInput.emoji, def.emoji);
    const avatarIdx = this.resolveAvatarIdxForEmoji(
      emojiRes.value,
      profileInput && profileInput.avatarIdx,
    );
    const cleanProfile = {
      v: 1,
      name: nameRes.value,
      emoji: emojiRes.value,
      avatarIdx,
    };
    const storage = customStorage ?? null;
    let saved = false;
    if (storage && typeof storage.setItem === 'function') {
      try {
        storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(cleanProfile));
        saved = true;
      } catch {
        saved = false;
      }
    }
    return {
      saved,
      profile: {
        name: cleanProfile.name,
        emoji: cleanProfile.emoji,
        avatarIdx: cleanProfile.avatarIdx,
      },
    };
  },
};

export function buildProfileUpdateMessage(input: {
  playerId: number;
  token?: string | null;
  name: string;
  emoji: string;
  avatarIdx?: number;
}): ProfileUpdateMessage {
  return {
    type: 'PROFILE_UPDATE',
    playerId: Number(input.playerId),
    token: input.token || null,
    name: String(input.name || ''),
    emoji: String(input.emoji || ''),
    avatarIdx: Number(input.avatarIdx) || 0,
  };
}
