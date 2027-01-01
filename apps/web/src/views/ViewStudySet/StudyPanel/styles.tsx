import { Button, ButtonBase, Paper, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import { fontScale, modePairs, wide } from '../layout';

export const Panel = styled(Paper)(({ theme }) => ({
    '--pasta-bg': theme.palette.background.paper,
    border: `1px solid ${theme.palette.divider}`,
    overflow: 'hidden',
})) as typeof Paper;

export const PanelTop = styled('div')(({ theme }) => ({
    position: 'relative',
    overflow: 'hidden',
    [wide(theme)]: {
        display: 'flex',
        alignItems: 'center',
        gap: '1.75rem',
        minHeight: '6.5rem',
        paddingRight: '1.75rem',
    },
}));

/** The drawing, cut off by the panel's edges unless it's `whole`. */
export const PanelShape = styled('div', {
    shouldForwardProp: (prop) => prop !== 'whole',
})<{ whole: boolean }>(({ theme, whole }) => ({
    // With very large text, the status needs the width.
    display: 'none',
    [modePairs(theme)]: { display: 'block' },
    position: 'absolute',
    top: whole ? '0.875rem' : '-1.125rem',
    right: whole ? '0.875rem' : '-1.125rem',
    '& > svg': {
        width: whole ? '4rem' : '7rem',
        height: whole ? '4rem' : '7rem',
    },
    [wide(theme)]: {
        position: 'relative',
        top: 'auto',
        right: 'auto',
        alignSelf: 'stretch',
        flex: 'none',
        width: '8.25rem',
        '& > svg': {
            position: 'absolute',
            top: '50%',
            left: whole ? '1.75rem' : '-0.875rem',
            width: whole ? '5rem' : '10.5rem',
            height: whole ? '5rem' : '10.5rem',
            transform: 'translateY(-50%)',
        },
    },
}));

/**
 * One cell holding the status and hidden copies of other ones, so the panel is
 * always as high as the highest of them.
 */
export const StatusCell = styled('div')(({ theme }) => ({
    display: 'grid',
    position: 'relative',
    padding: '0.875rem 1rem 1rem',
    '& > *': { gridArea: '1 / 1' },
    [wide(theme)]: {
        flex: '1 1 28rem',
        minWidth: 0,
        padding: '0.5rem 0',
    },
}));

export const StatusLayout = styled('div', {
    shouldForwardProp: (prop) => prop !== 'hasAction',
})<{ hasAction: boolean }>(({ theme, hasAction }) => ({
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
    minWidth: 0,
    [wide(theme)]: hasAction
        ? { flexDirection: 'row', alignItems: 'center', gap: '1.75rem' }
        : {
              justifyContent: 'center',
              gap: '0.125rem',
              '& > div': { flexGrow: 0 },
          },
}));

export const StatusText = styled('div')(({ theme }) => ({
    minHeight: '5.125rem',
    // Clear of the drawing.
    [modePairs(theme)]: { paddingRight: '5.5rem' },
    [wide(theme)]: {
        flexGrow: 1,
        minHeight: 0,
        paddingRight: 0,
    },
}));

/** Review, or Add Cards. */
export const ActionButton = styled(Button)(({ theme }) => ({
    flex: 'none',
    minWidth: 'min(11.875rem, 100%)',
    minHeight: '3.25rem',
    marginTop: 'auto',
    fontSize: theme.typography.pxToRem(17),
    fontWeight: 700,
    lineHeight: 1.2,
    [wide(theme)]: { marginTop: 0 },
}));

/** In the button's place when there is none: a plain box, or wide, a line. */
export const Hint = styled('p')(({ theme }) => ({
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    minHeight: '3.25rem',
    margin: 'auto 0 0',
    padding: '0.375rem 1rem',
    borderRadius: '0.625rem',
    backgroundColor: theme.palette.other.surface,
    color: theme.palette.text.primary,
    fontSize: theme.typography.body1.fontSize,
    fontWeight: 600,
    lineHeight: 1.25,
    [wide(theme)]: {
        minHeight: 0,
        margin: 0,
        padding: 0,
        backgroundColor: 'transparent',
        '& > svg': { display: 'none' },
    },
}));

export const MasteryCell = styled('div')(({ theme }) => ({
    padding: '0.625rem 1rem 0.75rem',
    borderTop: `1px solid ${theme.palette.divider}`,
    '&:empty': { display: 'none' },
    [wide(theme)]: {
        // Gives way before the status does.
        flex: '0 3 20.625rem',
        minWidth: '15rem',
        boxSizing: 'content-box',
        padding: '0.625rem 0 0.625rem 1.75rem',
        borderTop: 0,
        borderLeft: `1px solid ${theme.palette.divider}`,
    },
}));

export const ModeStrip = styled('div')(({ theme }) => ({
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gridAutoRows: '1fr',
    // Every mode draws its top and left lines; the panel clips the outer left.
    marginLeft: '-1px',
    [modePairs(theme)]: {
        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    },
    [wide(theme)]: {
        gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    },
}));

export const Mode = styled(ButtonBase)(({ theme }) => {
    const scale = fontScale(theme);
    return {
        display: 'flex',
        justifyContent: 'flex-start',
        gap: '0.75rem',
        minWidth: 0,
        minHeight: '3.625rem',
        padding: '0.5rem 0.75rem',
        borderTop: `1px solid ${theme.palette.divider}`,
        borderLeft: `1px solid ${theme.palette.divider}`,
        textAlign: 'left',
        color: theme.palette.text.primary,
        '& > svg': { width: '2.25rem', height: '2.25rem' },
        '&:hover:not([aria-disabled])': {
            backgroundColor: theme.palette.action.hover,
        },
        '&[aria-disabled]': {
            cursor: 'not-allowed',
            '& > *': { opacity: 0.55 },
        },
        // The panel clips what is outside it.
        '&.Mui-focusVisible': { outlineOffset: '-3px' },
        // Two across in a phone's width, where "Zuordnungsspiel" fits on a
        // line only if everything shrinks a little (#529).
        [`@container set-page (min-width: ${19.5 * scale}rem) and (max-width: ${24 * scale}rem)`]:
            {
                gap: '0.5rem',
                padding: '0.5rem 0.625rem',
                '& > svg': { width: '2rem', height: '2rem' },
            },
        [wide(theme)]: {
            minHeight: '4.5rem',
            padding: '0.625rem 1.25rem',
            '& > svg': { width: '2.75rem', height: '2.75rem' },
        },
    };
}) as typeof ButtonBase;

export const ModeLabel = styled(Typography)(({ theme }) => {
    const scale = fontScale(theme);
    return {
        minWidth: 0,
        overflowWrap: 'break-word',
        lineHeight: 1.2,
        fontSize: `calc(${scale} * clamp(0.8125rem, 4.1cqi, 0.9375rem))`,
        [wide(theme)]: { fontSize: theme.typography.subtitle1.fontSize },
    };
}) as typeof Typography;
