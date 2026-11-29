// Order is the picker order. Never delete an id; accounts store them.
export const LIGHT_THEME_IDS = [
    'quizaroni-light',
    'catppuccin-latte',
    'gruvbox-light',
    'rose-pine-dawn',
    'solarized-light',
    'high-contrast-light',
] as const;
export const DARK_THEME_IDS = [
    'quizaroni-dark',
    'oled-black',
    'catppuccin-frappe',
    'catppuccin-macchiato',
    'catppuccin-mocha',
    'nord',
    'dracula',
    'gruvbox-dark',
    'tokyo-night',
    'rose-pine',
    'solarized-dark',
    'high-contrast-dark',
] as const;

export type LightThemeId = (typeof LIGHT_THEME_IDS)[number];
export type DarkThemeId = (typeof DARK_THEME_IDS)[number];
export type ThemeId = LightThemeId | DarkThemeId;

export const THEME_MODE_PREFS = ['system', 'light', 'dark'] as const;
export type ThemeModePref = (typeof THEME_MODE_PREFS)[number];

export const isThemeId = (value: unknown): value is ThemeId =>
    (LIGHT_THEME_IDS as readonly unknown[]).includes(value) ||
    (DARK_THEME_IDS as readonly unknown[]).includes(value);
