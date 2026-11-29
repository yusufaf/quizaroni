// Source: https://github.com/rose-pine/palette/blob/c55118581ca949363e962264f7c051ec9a28a2dd/source/index.ts
// License: MIT, © mvllow
// Hex copied verbatim; fix contrast in the mapping below, never here.
import { alpha } from '@mui/material/styles';
import type { ThemeDefinition } from '../tokens';
import { accentsFrom, communityTokens } from './define';

export const ROSE_PINE_PALETTE = {
    main: {
        base: '#191724',
        surface: '#1f1d2e',
        overlay: '#26233a',
        muted: '#6e6a86',
        subtle: '#908caa',
        text: '#e0def4',
        love: '#eb6f92',
        gold: '#f6c177',
        rose: '#ebbcba',
        pine: '#31748f',
        foam: '#9ccfd8',
        iris: '#c4a7e7',
        highlightLow: '#21202e',
        highlightMed: '#403d52',
        highlightHigh: '#524f67',
    },
    dawn: {
        base: '#faf4ed',
        surface: '#fffaf3',
        overlay: '#f2e9e1',
        muted: '#9893a5',
        subtle: '#797593',
        text: '#575279',
        love: '#b4637a',
        gold: '#ea9d34',
        rose: '#d7827e',
        pine: '#286983',
        foam: '#56949f',
        iris: '#907aa9',
        highlightLow: '#f4ede8',
        highlightMed: '#dfdad9',
        highlightHigh: '#cecacd',
    },
} as const;

const main = ROSE_PINE_PALETTE.main;
const dawn = ROSE_PINE_PALETTE.dawn;

export const ROSE_PINE: ThemeDefinition = {
    id: 'rose-pine',
    name: 'Rosé Pine',
    family: 'rose-pine',
    tokens: communityTokens({
        mode: 'dark',
        bg: main.base,
        paper: main.surface,
        surface: main.overlay,
        border: main.highlightMed,
        outline: main.muted,
        text: main.text,
        subtext: main.subtle,
        secondary: main.subtle,
        status: {
            error: main.love,
            warning: main.gold,
            success: main.pine,
            info: main.foam,
        },
    }),
    accents: accentsFrom(main, [
        'rose',
        'love',
        'gold',
        'pine',
        'foam',
        'iris',
    ]),
    defaultAccent: 'rose',
};

export const ROSE_PINE_DAWN: ThemeDefinition = {
    id: 'rose-pine-dawn',
    name: 'Rosé Pine Dawn',
    family: 'rose-pine',
    tokens: communityTokens({
        mode: 'light',
        bg: dawn.base,
        paper: dawn.surface,
        surface: dawn.overlay,
        border: dawn.highlightMed,
        outline: dawn.muted,
        text: dawn.text,
        // subtle is below 4.5:1 on base, so subtext is a softened text.
        subtext: alpha(dawn.text, 0.9),
        secondary: dawn.subtle,
        status: {
            error: dawn.love,
            warning: dawn.gold,
            success: dawn.pine,
            info: dawn.foam,
        },
    }),
    // rose and gold are below 3:1 on surface.
    accents: accentsFrom(dawn, ['pine', 'iris', 'love', 'foam']),
    defaultAccent: 'pine',
};
