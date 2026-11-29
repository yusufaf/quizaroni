// Source: https://github.com/dracula/spec/blob/ccf5974d14ec06933332673d34f55aebce28b7d4/dracula-spec.md
// License: MIT, © 2020 Dracula Theme
// Hex copied verbatim; fix contrast in the mapping below, never here.
import { alpha } from '@mui/material/styles';
import type { ThemeDefinition } from '../tokens';
import { accentsFrom, communityTokens } from './define';

export const DRACULA_PALETTE = {
    background: '#282A36',
    foreground: '#F8F8F2',
    selection: '#44475A',
    comment: '#6272A4',
    red: '#FF5555',
    orange: '#FFB86C',
    yellow: '#F1FA8C',
    green: '#50FA7B',
    purple: '#BD93F9',
    cyan: '#8BE9FD',
    pink: '#FF79C6',
    ansiBlack: '#21222C',
} as const;

const p = DRACULA_PALETTE;

export const DRACULA: ThemeDefinition = {
    id: 'dracula',
    name: 'Dracula',
    family: 'dracula',
    tokens: communityTokens({
        mode: 'dark',
        bg: p.ansiBlack,
        paper: p.background,
        surface: p.selection,
        border: p.selection,
        outline: p.comment,
        text: p.foreground,
        subtext: alpha(p.foreground, 0.7),
        secondary: p.comment,
        status: {
            error: p.red,
            warning: p.orange,
            success: p.green,
            info: p.cyan,
        },
    }),
    accents: accentsFrom(p, [
        'purple',
        'pink',
        'cyan',
        'green',
        'orange',
        'yellow',
        'red',
    ]),
    defaultAccent: 'purple',
};
