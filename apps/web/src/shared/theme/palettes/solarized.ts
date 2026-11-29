// Source: https://github.com/altercation/solarized/blob/4f90b03c8d9fcda7a40b0a28d67cf48051c26a95/README.md
// License: MIT, © 2011 Ethan Schoonover
// Hex copied verbatim; fix contrast in the mapping below, never here.
import { darken } from '@mui/material/styles';
import type { ThemeDefinition } from '../tokens';
import { accentsFrom, communityTokens } from './define';

export const SOLARIZED_PALETTE = {
    base03: '#002b36',
    base02: '#073642',
    base01: '#586e75',
    base00: '#657b83',
    base0: '#839496',
    base1: '#93a1a1',
    base2: '#eee8d5',
    base3: '#fdf6e3',
    yellow: '#b58900',
    orange: '#cb4b16',
    red: '#dc322f',
    magenta: '#d33682',
    violet: '#6c71c4',
    blue: '#268bd2',
    cyan: '#2aa198',
    green: '#859900',
} as const;

const p = SOLARIZED_PALETTE;

const status = {
    error: p.red,
    warning: p.yellow,
    success: p.green,
    info: p.cyan,
};

// Solarized has one background tone per mode, so bg is derived to set paper apart.
export const SOLARIZED_DARK: ThemeDefinition = {
    id: 'solarized-dark',
    name: 'Solarized Dark',
    family: 'solarized',
    tokens: communityTokens({
        mode: 'dark',
        bg: darken(p.base03, 0.3),
        paper: p.base03,
        surface: p.base02,
        border: p.base02,
        outline: p.base01,
        text: p.base1,
        subtext: p.base0,
        secondary: p.base0,
        status,
    }),
    accents: accentsFrom(p, [
        'blue',
        'violet',
        'magenta',
        'red',
        'orange',
        'yellow',
        'cyan',
        'green',
    ]),
    defaultAccent: 'blue',
};

export const SOLARIZED_LIGHT: ThemeDefinition = {
    id: 'solarized-light',
    name: 'Solarized Light',
    family: 'solarized',
    tokens: communityTokens({
        mode: 'light',
        bg: darken(p.base3, 0.04),
        paper: p.base3,
        surface: p.base2,
        border: p.base1,
        outline: p.base1,
        text: p.base02,
        subtext: p.base01,
        secondary: p.base01,
        status,
    }),
    // yellow, cyan and green are below 3:1 on base3.
    accents: accentsFrom(p, ['blue', 'violet', 'magenta', 'red', 'orange']),
    defaultAccent: 'blue',
};
