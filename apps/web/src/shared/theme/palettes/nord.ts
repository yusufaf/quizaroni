// Source: https://github.com/nordtheme/nord/blob/005e87ea78245c9a2e48066d3c81f1d49919e2ac/src/nord.css
// License: MIT, © 2016-present Sven Greb
// Hex copied verbatim; fix contrast in the mapping below, never here.
import type { ThemeDefinition } from '../tokens';
import { accentsFrom, communityTokens } from './define';

export const NORD_PALETTE = {
    nord0: '#2e3440',
    nord1: '#3b4252',
    nord2: '#434c5e',
    nord3: '#4c566a',
    nord4: '#d8dee9',
    nord5: '#e5e9f0',
    nord6: '#eceff4',
    nord7: '#8fbcbb',
    nord8: '#88c0d0',
    nord9: '#81a1c1',
    nord10: '#5e81ac',
    nord11: '#bf616a',
    nord12: '#d08770',
    nord13: '#ebcb8b',
    nord14: '#a3be8c',
    nord15: '#b48ead',
} as const;

const p = NORD_PALETTE;

export const NORD: ThemeDefinition = {
    id: 'nord',
    name: 'Nord',
    family: 'nord',
    tokens: communityTokens({
        mode: 'dark',
        bg: p.nord0,
        paper: p.nord1,
        surface: p.nord2,
        border: p.nord3,
        outline: p.nord3,
        text: p.nord6,
        subtext: p.nord4,
        secondary: p.nord4,
        status: {
            error: p.nord11,
            warning: p.nord13,
            success: p.nord14,
            info: p.nord9,
        },
    }),
    // nord10 and nord11 are below 3:1 on nord1.
    accents: accentsFrom(
        p,
        ['nord7', 'nord8', 'nord9', 'nord12', 'nord13', 'nord14', 'nord15'],
        (id) => id.replace('nord', 'Nord ')
    ),
    defaultAccent: 'nord8',
};
