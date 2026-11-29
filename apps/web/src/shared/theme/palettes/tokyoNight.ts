// Source: https://github.com/enkia/tokyo-night-vscode-theme/blob/bfd38902204bf345b2bcd58f19ea5bb30bb28783/README.md
// Source: https://github.com/enkia/tokyo-night-vscode-theme/blob/da5546bc4163a02a30d6f3ced90d4ef7dfcb8460/themes/tokyo-night-color-theme.json
// License: MIT, © 2018-present Enkia
// Hex copied verbatim; fix contrast in the mapping below, never here.
// bgDark is the theme json's sideBar/activityBar/panel background; the rest is the README's Color Palette table.
import type { ThemeDefinition } from '../tokens';
import { accentsFrom, communityTokens } from './define';

export const TOKYO_NIGHT_PALETTE = {
    red: '#f7768e',
    orange: '#ff9e64',
    yellow: '#e0af68',
    parameter: '#cfc9c2',
    green: '#9ece6a',
    teal: '#73daca',
    regexString: '#b4f9f8',
    supportFunction: '#2ac3de',
    cyan: '#7dcfff',
    blue: '#7aa2f7',
    purple: '#bb9af7',
    fg: '#c0caf5',
    editorFg: '#a9b1d6',
    markdownText: '#9aa5ce',
    comment: '#565f89',
    terminalBlack: '#414868',
    stormBg: '#24283b',
    bg: '#1a1b26',
    bgDark: '#16161e',
} as const;

const p = TOKYO_NIGHT_PALETTE;

export const TOKYO_NIGHT: ThemeDefinition = {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    family: 'tokyo-night',
    tokens: communityTokens({
        mode: 'dark',
        bg: p.bgDark,
        paper: p.bg,
        surface: p.stormBg,
        border: p.terminalBlack,
        outline: p.comment,
        text: p.fg,
        subtext: p.editorFg,
        secondary: p.editorFg,
        status: {
            error: p.red,
            warning: p.yellow,
            success: p.green,
            info: p.cyan,
        },
    }),
    accents: accentsFrom(p, [
        'blue',
        'purple',
        'cyan',
        'teal',
        'green',
        'orange',
        'yellow',
        'red',
    ]),
    defaultAccent: 'blue',
};
