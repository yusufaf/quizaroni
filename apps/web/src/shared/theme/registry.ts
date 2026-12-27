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
import { PASTA_GOLD, PASTA_INK, PASTA_SHADE } from './pasta';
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
        bg: '#f3f4f6',
        paper: '#ffffff',
        surface: '#eceef1',
        text: PASTA_INK,
        subtext: '#585b66',
        disabled: '#8b8f9b',
        icon: '#3b3d46',
        border: '#d5d8de',
        outline: '#8b8f9b',
        cardBorder: '#dfe2e7',
        secondary: QUIZARONI_SECONDARY,
        // MUI's default warning and info, which the factory darkens to 4.5:1.
        status: { warning: '#ed6c02', info: '#0288d1' },
    },
    accents: [
        {
            id: 'gold',
            labelKey: 'themes.accents.gold',
            main: PASTA_GOLD,
            light: '#ffd777',
            dark: PASTA_SHADE,
            hover: '#f2aa0c',
            ink: PASTA_INK,
            // Gold is about 1.6:1 on white, so it is only ever a fill here.
            text: PASTA_INK,
        },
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
    defaultAccent: 'gold',
};

export const QUIZARONI_DARK: ThemeDefinition = {
    id: 'quizaroni-dark',
    name: 'Quizaroni Dark',
    family: 'quizaroni',
    tokens: {
        mode: 'dark',
        bg: '#1b1c21',
        paper: '#25262d',
        surface: '#2f313a',
        text: '#f2f2ef',
        subtext: '#b4b7c1',
        disabled: '#7d818e',
        icon: '#d5d7de',
        border: '#3d404b',
        outline: '#7d818e',
        cardBorder: '#363944',
        // blueGrey[700], the light secondary, is below 3:1 on dark paper.
        secondary: { main: blueGrey[300] },
    },
    accents: [
        {
            id: 'gold',
            labelKey: 'themes.accents.gold',
            main: PASTA_GOLD,
            light: '#ffd777',
            dark: PASTA_SHADE,
            hover: '#ffcb58',
            ink: PASTA_INK,
            text: PASTA_GOLD,
        },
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
    defaultAccent: 'gold',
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
        paper: '#0d0e11',
        surface: '#17181d',
    },
    accents: [
        {
            id: 'gold',
            labelKey: 'themes.accents.gold',
            main: PASTA_GOLD,
            light: '#ffd777',
            dark: PASTA_SHADE,
            hover: '#ffcb58',
            ink: PASTA_INK,
            text: PASTA_GOLD,
        },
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
    defaultAccent: 'gold',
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
