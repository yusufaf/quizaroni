// The named Japanese fonts pick a proper face where the OS default would be a
// Chinese one. Source Sans 3 has no Japanese.
const JAPANESE = "'Hiragino Sans', 'Yu Gothic UI', 'Noto Sans JP'";

export const BODY_FONT = `'Source Sans 3', 'Source Sans 3 Fallback', 'Segoe UI', ${JAPANESE}, sans-serif`;

/**
 * For the wordmark and headlines we write ourselves. It has one weight (use
 * 400) and only Latin letters, so titles people write use BODY_FONT.
 */
export const DISPLAY_FONT = `'Bagel Fat One', 'Bagel Fat One Fallback', ${JAPANESE}, sans-serif`;
