// Source: https://mui.com/material-ui/customization/color/
// License: MIT, © Material-UI SAS (already a dependency); neutrals are Quizaroni literals
// Hex copied verbatim; fix contrast in the mapping below, never here.
import {
    amber,
    blue,
    cyan,
    green,
    lightBlue,
    lightGreen,
    orange,
    pink,
    purple,
    red,
} from '@mui/material/colors';
import type { ThemeDefinition } from '../tokens';
import { communityTokens } from './define';

export const HIGH_CONTRAST_PALETTE = {
    dark: {
        bg: '#000000',
        surface: '#1a1a1a',
        border: '#a6a6a6',
        text: '#ffffff',
        subtext: '#e6e6e6',
        error: red[300],
        warning: orange[300],
        success: green[300],
        info: lightBlue[200],
        amber: amber[300],
        cyan: cyan[200],
        pink: pink[200],
        lightGreen: lightGreen[300],
    },
    light: {
        bg: '#ffffff',
        surface: '#f0f0f0',
        border: '#595959',
        text: '#000000',
        subtext: '#262626',
        error: red[900],
        warning: orange[900],
        success: green[900],
        info: lightBlue[900],
        amber: '#7a4100',
        blue: blue[900],
        purple: purple[900],
        green: green[900],
    },
} as const;

const d = HIGH_CONTRAST_PALETTE.dark;
const l = HIGH_CONTRAST_PALETTE.light;

export const HIGH_CONTRAST_DARK: ThemeDefinition = {
    id: 'high-contrast-dark',
    nameKey: 'themes.highContrastDark',
    family: 'accessibility',
    highContrast: true,
    tokens: communityTokens({
        mode: 'dark',
        bg: d.bg,
        paper: d.bg,
        surface: d.surface,
        border: d.border,
        outline: d.border,
        text: d.text,
        subtext: d.subtext,
        secondary: d.subtext,
        status: {
            error: d.error,
            warning: d.warning,
            success: d.success,
            info: d.info,
        },
    }),
    accents: [
        { id: 'amber', labelKey: 'themes.accents.amber', main: d.amber },
        { id: 'cyan', labelKey: 'themes.accents.cyan', main: d.cyan },
        { id: 'pink', labelKey: 'themes.accents.pink', main: d.pink },
        {
            id: 'lightGreen',
            labelKey: 'themes.accents.lightGreen',
            main: d.lightGreen,
        },
    ],
    defaultAccent: 'amber',
};

export const HIGH_CONTRAST_LIGHT: ThemeDefinition = {
    id: 'high-contrast-light',
    nameKey: 'themes.highContrastLight',
    family: 'accessibility',
    highContrast: true,
    tokens: communityTokens({
        mode: 'light',
        bg: l.bg,
        paper: l.bg,
        surface: l.surface,
        border: l.border,
        outline: l.border,
        text: l.text,
        subtext: l.subtext,
        secondary: l.subtext,
        status: {
            error: l.error,
            warning: l.warning,
            success: l.success,
            info: l.info,
        },
    }),
    accents: [
        { id: 'amber', labelKey: 'themes.accents.amber', main: l.amber },
        { id: 'blue', labelKey: 'themes.accents.blue', main: l.blue },
        { id: 'purple', labelKey: 'themes.accents.purple', main: l.purple },
        { id: 'green', labelKey: 'themes.accents.green', main: l.green },
    ],
    defaultAccent: 'amber',
};
