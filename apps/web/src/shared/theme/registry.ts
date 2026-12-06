import { blue, blueGrey, green, pink, purple } from '@mui/material/colors';
import {
    CATPPUCCIN_FRAPPE,
    CATPPUCCIN_LATTE,
    CATPPUCCIN_MACCHIATO,
    CATPPUCCIN_MOCHA,
} from './palettes/catppuccin';
import { DRACULA } from './palettes/dracula';
import { GRUVBOX_DARK, GRUVBOX_LIGHT } from './palettes/gruvbox';
import {
    HIGH_CONTRAST_DARK,
    HIGH_CONTRAST_LIGHT,
} from './palettes/highContrast';
import { NORD } from './palettes/nord';
import { ROSE_PINE, ROSE_PINE_DAWN } from './palettes/rosePine';
import { SOLARIZED_DARK, SOLARIZED_LIGHT } from './palettes/solarized';
import { TOKYO_NIGHT } from './palettes/tokyoNight';
import type { ParseKeys } from 'i18next';
import { isThemeId, type ThemeId } from './themeIds';
import type { ThemeDefinition } from './tokens';

// Order is the family heading order in the picker.
export const THEME_FAMILIES = [
    'quizaroni',
    'catppuccin',
    'nord',
    'dracula',
    'gruvbox',
    'tokyo-night',
    'rose-pine',
    'solarized',
    'accessibility',
] as const;
export type ThemeFamily = (typeof THEME_FAMILIES)[number];

export interface FamilyLabel {
    name?: string;
    nameKey?: ParseKeys<'common'>;
}

// Proper names stay data; only the generic family name is translated.
export const THEME_FAMILY_LABELS: Readonly<Record<ThemeFamily, FamilyLabel>> = {
    quizaroni: { name: 'Quizaroni' },
    catppuccin: { name: 'Catppuccin' },
    nord: { name: 'Nord' },
    dracula: { name: 'Dracula' },
    gruvbox: { name: 'Gruvbox' },
    'tokyo-night': { name: 'Tokyo Night' },
    'rose-pine': { name: 'Rosé Pine' },
    solarized: { name: 'Solarized' },
    accessibility: { nameKey: 'themes.familyAccessibility' },
};

const QUIZARONI_SECONDARY = {
    main: '#455a64',
    light: '#718792',
    dark: '#1c313a',
};

export const QUIZARONI_LIGHT: ThemeDefinition = {
    id: 'quizaroni-light',
    name: 'Quizaroni Light',
    family: 'quizaroni',
    tokens: {
        mode: 'light',
        bg: '#f5f5f7',
        paper: '#ffffff',
        surface: '#f5f5f5',
        text: 'rgba(0, 0, 0, 0.87)',
        subtext: 'rgba(0, 0, 0, 0.6)',
        disabled: 'rgba(0, 0, 0, 0.38)',
        icon: 'rgba(0, 0, 0, 0.7)',
        border: 'rgba(0, 0, 0, 0.12)',
        outline: 'rgba(0, 0, 0, 0.23)',
        cardBorder: 'rgba(0, 0, 0, 0.06)',
        secondary: QUIZARONI_SECONDARY,
        // MUI's default warning and info, which the factory darkens to 4.5:1.
        status: { warning: '#ed6c02', info: '#0288d1' },
        gradientEnd: '#f5f5f5',
        codeBg: '#f5f5f5',
        codeFg: '#1e1e1e',
    },
    accents: [
        {
            id: 'orange',
            labelKey: 'themes.accents.orange',
            main: '#ffa000',
            light: '#ffd149',
            dark: '#c67100',
            hover: '#ff8f00',
            ink: '#000000',
            // #ffa000 is about 2:1 on white, so text, links and outlines use
            // a darker shade; #ffa000 stays for fills.
            text: '#9a5500',
        },
    ],
    defaultAccent: 'orange',
};

export const QUIZARONI_DARK: ThemeDefinition = {
    id: 'quizaroni-dark',
    name: 'Quizaroni Dark',
    family: 'quizaroni',
    tokens: {
        mode: 'dark',
        bg: '#121212',
        paper: '#1e1e1e',
        surface: '#262626',
        text: 'rgba(255, 255, 255, 0.87)',
        subtext: 'rgba(255, 255, 255, 0.6)',
        disabled: 'rgba(255, 255, 255, 0.5)',
        icon: 'rgba(255, 255, 255, 0.7)',
        border: 'rgba(255, 255, 255, 0.12)',
        outline: 'rgba(255, 255, 255, 0.23)',
        cardBorder: 'rgba(255, 255, 255, 0.08)',
        // blueGrey[700], the light secondary, is below 3:1 on dark paper.
        secondary: { main: blueGrey[300] },
        gradientEnd: '#1a1a1a',
        codeBg: '#1e1e1e',
        codeFg: '#d4d4d4',
    },
    accents: [
        {
            id: 'orange',
            labelKey: 'themes.accents.orange',
            main: '#ffa000',
            light: '#ffd149',
            dark: '#c67100',
            hover: '#ff8f00',
            ink: '#000000',
            text: '#ffa000',
        },
    ],
    defaultAccent: 'orange',
};

// Quizaroni Dark on true black. It lives here, not in palettes/, because it
// reuses QUIZARONI_DARK and a palette file importing the registry would cycle.
export const OLED_BLACK: ThemeDefinition = {
    id: 'oled-black',
    nameKey: 'themes.oledBlack',
    family: 'quizaroni',
    tokens: {
        ...QUIZARONI_DARK.tokens,
        bg: '#000000',
        paper: '#0a0a0a',
        surface: '#141414',
        gradientEnd: '#0a0a0a',
        codeBg: '#141414',
    },
    accents: [
        {
            id: 'orange',
            labelKey: 'themes.accents.orange',
            main: '#ffa000',
            light: '#ffd149',
            dark: '#c67100',
            hover: '#ff8f00',
        },
        ...(
            [
                ['blue', blue[300]],
                ['green', green[300]],
                ['purple', purple[300]],
                ['pink', pink[300]],
            ] as const
        ).map(([id, main]) => ({
            id,
            labelKey: `themes.accents.${id}` as const,
            main,
        })),
    ],
    defaultAccent: 'orange',
};

// A Record keyed by ThemeId makes tsc fail if an id has no definition.
export const THEMES: Readonly<Record<ThemeId, ThemeDefinition>> = {
    'quizaroni-light': QUIZARONI_LIGHT,
    'catppuccin-latte': CATPPUCCIN_LATTE,
    'gruvbox-light': GRUVBOX_LIGHT,
    'rose-pine-dawn': ROSE_PINE_DAWN,
    'solarized-light': SOLARIZED_LIGHT,
    'high-contrast-light': HIGH_CONTRAST_LIGHT,
    'quizaroni-dark': QUIZARONI_DARK,
    'oled-black': OLED_BLACK,
    'catppuccin-frappe': CATPPUCCIN_FRAPPE,
    'catppuccin-macchiato': CATPPUCCIN_MACCHIATO,
    'catppuccin-mocha': CATPPUCCIN_MOCHA,
    nord: NORD,
    dracula: DRACULA,
    'gruvbox-dark': GRUVBOX_DARK,
    'tokyo-night': TOKYO_NIGHT,
    'rose-pine': ROSE_PINE,
    'solarized-dark': SOLARIZED_DARK,
    'high-contrast-dark': HIGH_CONTRAST_DARK,
};

export const getThemeDefinition = (id: string): ThemeDefinition =>
    isThemeId(id) ? THEMES[id] : QUIZARONI_LIGHT;
