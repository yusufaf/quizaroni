import type { Theme } from '@mui/material/styles';

// The set page lays itself out by the width of its content column, which the
// notes and AI panels narrow without changing the viewport (#650).
export const SET_PAGE_CONTAINER = {
    containerName: 'set-page',
    containerType: 'inline-size',
} as const;

// A container's rem follows the browser's font size but not the app's own
// font size setting, so that is added here.
export const fontScale = (theme: Theme) =>
    Number(theme.typography.fontSize) / 15;

const atLeast = (rem: number) => (theme: Theme) =>
    `@container set-page (min-width: ${+(rem * fontScale(theme)).toFixed(3)}rem)`;

/** Room for the study panel's top part in one row. */
export const wide = atLeast(57);

/** Room for two study modes side by side. */
export const modePairs = atLeast(19.5);
