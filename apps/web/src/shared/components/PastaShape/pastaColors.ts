import type { Theme } from '@mui/material/styles';
import type { SystemStyleObject } from '@mui/system';
import { PASTA_GOLD, PASTA_INK, PASTA_SHADE } from 'shared/theme/pasta';

// Drawn with outlines only. The fill still covers what is behind a shape, so
// it takes the background's colour; `--pasta-bg` sets it on other surfaces.
const outlined = (background: string) => ({
    '& .pasta-fill, & .pasta-shade, & .pasta-card': { fill: background },
    '& .pasta-solid': { fill: 'currentColor' },
    '& .pasta-detail, & .pasta-writing': { stroke: 'currentColor' },
});

/**
 * Colours for the logo and the pasta drawings. The outline is the text colour
 * around them, so it shows on any theme. The gold and the ink on top of it are
 * fixed, except in high contrast, where only outlines are left.
 */
export const pastaColors = (theme: Theme): SystemStyleObject<Theme> => ({
    display: 'block',
    flex: 'none',
    '& .pasta-line': { stroke: 'currentColor' },
    ...(theme.palette.other.highContrast
        ? outlined(`var(--pasta-bg, ${theme.palette.background.paper})`)
        : {
              '& .pasta-fill': { fill: PASTA_GOLD },
              '& .pasta-shade': { fill: PASTA_SHADE },
              '& .pasta-solid': { fill: PASTA_INK },
              '& .pasta-detail': { stroke: PASTA_INK },
          }),
    '@media (forced-colors: active)': outlined('Canvas'),
});
