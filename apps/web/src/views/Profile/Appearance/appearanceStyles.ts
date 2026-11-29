import type { CSSObject, Theme } from '@mui/material/styles';

// The radio inside a card or swatch is invisible, so the label draws the
// focus ring. Browsers without :has() fall back to :focus-within, which also
// shows the ring after a click.
export const focusRing = (theme: Theme): CSSObject => {
    const ring = {
        outline: `2px solid ${theme.palette.primary.main}`,
        outlineOffset: 2,
    };
    return {
        '&:has(input:focus-visible)': ring,
        '@supports not selector(:has(*))': { '&:focus-within': ring },
    };
};

// Visually hidden but still focusable and announced; never display: none.
export const hiddenInput: CSSObject = {
    position: 'absolute',
    opacity: 0,
    width: 1,
    height: 1,
    margin: 0,
};

// Drops the fieldset's default border and min-width: min-content, which
// would stop the card grid from shrinking.
export const resetFieldset: CSSObject = {
    border: 0,
    padding: 0,
    margin: 0,
    minWidth: 0,
};
