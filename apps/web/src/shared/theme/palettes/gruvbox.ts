// Source: https://github.com/morhetz/gruvbox/blob/040138616bec342d5ea94d4db296f8ddca17007a/colors/gruvbox.vim
// License: MIT/X11 (per README), morhetz
// Hex copied verbatim; fix contrast in the mapping below, never here.
import type { AccentOption, ThemeDefinition } from '../tokens';
import { communityTokens, titleCase } from './define';

export const GRUVBOX_PALETTE = {
    dark0_hard: '#1d2021',
    dark0: '#282828',
    dark0_soft: '#32302f',
    dark1: '#3c3836',
    dark2: '#504945',
    dark3: '#665c54',
    dark4: '#7c6f64',
    light0_hard: '#f9f5d7',
    light0: '#fbf1c7',
    light0_soft: '#f2e5bc',
    light1: '#ebdbb2',
    light2: '#d5c4a1',
    light3: '#bdae93',
    light4: '#a89984',
    bright_red: '#fb4934',
    bright_green: '#b8bb26',
    bright_yellow: '#fabd2f',
    bright_blue: '#83a598',
    bright_purple: '#d3869b',
    bright_aqua: '#8ec07c',
    bright_orange: '#fe8019',
    neutral_red: '#cc241d',
    neutral_green: '#98971a',
    neutral_yellow: '#d79921',
    neutral_blue: '#458588',
    neutral_purple: '#b16286',
    neutral_aqua: '#689d6a',
    neutral_orange: '#d65d0e',
    faded_red: '#9d0006',
    faded_green: '#79740e',
    faded_yellow: '#b57614',
    faded_blue: '#076678',
    faded_purple: '#8f3f71',
    faded_aqua: '#427b58',
    faded_orange: '#af3a03',
} as const;

const p = GRUVBOX_PALETTE;

const ACCENT_IDS = [
    'orange',
    'yellow',
    'red',
    'green',
    'aqua',
    'blue',
    'purple',
] as const;

// Dark mode uses the bright_* accents, light mode the faded_* ones (gruvbox.vim).
const accents = (tone: 'bright' | 'faded'): AccentOption[] =>
    ACCENT_IDS.map((id) => ({
        id,
        label: titleCase(id),
        main: p[`${tone}_${id}`],
    }));

export const GRUVBOX_DARK: ThemeDefinition = {
    id: 'gruvbox-dark',
    name: 'Gruvbox Dark',
    family: 'gruvbox',
    tokens: communityTokens({
        mode: 'dark',
        bg: p.dark0_hard,
        paper: p.dark0,
        surface: p.dark1,
        border: p.dark2,
        outline: p.dark4,
        text: p.light1,
        subtext: p.light3,
        secondary: p.light3,
        status: {
            error: p.bright_red,
            warning: p.bright_yellow,
            success: p.bright_green,
            info: p.bright_blue,
        },
    }),
    accents: accents('bright'),
    defaultAccent: 'orange',
};

export const GRUVBOX_LIGHT: ThemeDefinition = {
    id: 'gruvbox-light',
    name: 'Gruvbox Light',
    family: 'gruvbox',
    tokens: communityTokens({
        mode: 'light',
        bg: p.light0,
        paper: p.light0_hard,
        surface: p.light1,
        border: p.light2,
        outline: p.light4,
        text: p.dark1,
        subtext: p.dark3,
        secondary: p.dark3,
        status: {
            error: p.faded_red,
            warning: p.faded_yellow,
            success: p.faded_green,
            info: p.faded_blue,
        },
    }),
    accents: accents('faded'),
    defaultAccent: 'orange',
};
