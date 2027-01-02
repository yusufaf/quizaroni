// The preset profile pictures. The web app draws them to pick from; the server
// draws the chosen one for a public profile, so both must build the same seed.
export const AVATAR_STYLES = [
    'adventurer',
    'avataaars',
    'bottts',
    'lorelei',
    'thumbs',
] as const;

export type AvatarStyle = (typeof AVATAR_STYLES)[number];

export const AVATARS_PER_STYLE = 8;
export const AVATAR_SIZE = 512;

/** Like `lorelei-3`. */
export type AvatarPresetId = `${AvatarStyle}-${number}`;

export const AVATAR_PRESET_IDS: readonly AvatarPresetId[] = AVATAR_STYLES.flatMap((style) =>
    Array.from({ length: AVATARS_PER_STYLE }, (_, i): AvatarPresetId => `${style}-${i}`)
);

export const isAvatarPresetId = (value: unknown): value is AvatarPresetId =>
    (AVATAR_PRESET_IDS as readonly unknown[]).includes(value);

export const avatarStyleOf = (preset: AvatarPresetId): AvatarStyle =>
    preset.slice(0, preset.lastIndexOf('-')) as AvatarStyle;

export const avatarSeed = (userUUID: string, preset: AvatarPresetId): string => `${userUUID}-${preset}`;
