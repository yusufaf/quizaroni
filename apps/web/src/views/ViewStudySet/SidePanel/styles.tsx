import { ButtonBase } from '@mui/material';
import { styled } from '@mui/material/styles';
import type { SxProps, Theme } from '@mui/material/styles';

// Holds both panels' triggers. Below `lg` they are buttons in a row that stays
// in reach while the cards scroll. Above it they are fixed to the edges, so the
// row leaves the page's flow.
export const SidePanelTriggers = styled('div')(({ theme }) => ({
    position: 'absolute',
    [theme.breakpoints.down('lg')]: {
        position: 'sticky',
        top: 0,
        zIndex: 2,
        display: 'flex',
        gap: '0.5rem',
        padding: 'calc(0.5rem + env(safe-area-inset-top, 0px)) 0 0.5rem',
        // One line in every language, so triggersScrollPadding holds: the
        // longer second label gives way.
        '& > button': { minWidth: 0, minHeight: '2.75rem' },
        '& > button:first-of-type': { flexShrink: 0 },
        '& .label': {
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
        },
        backgroundColor: theme.palette.background.default,
    },
}));

// Focus scrolling stops below that row (WCAG 2.4.11).
export const triggersScrollPadding = (theme: Theme) => ({
    html: {
        [theme.breakpoints.down('lg')]: {
            scrollPaddingTop: 'calc(4rem + env(safe-area-inset-top, 0px))',
        },
    },
});

export const SidePanelTab = styled(ButtonBase, {
    shouldForwardProp: (prop) => prop !== 'side',
})<{ side: 'left' | 'right' }>(({ theme, side }) => ({
    position: 'fixed',
    top: '50%',
    transform: 'translateY(-50%)',
    [side]: 0,
    zIndex: theme.zIndex.fab - 1,
    width: '2.5rem',
    padding: '1rem 0',
    gap: '0.5rem',
    // Not rotated, so Japanese keeps its own vertical form.
    writingMode: 'vertical-rl',
    whiteSpace: 'nowrap',
    fontFamily: theme.typography.fontFamily,
    fontSize: '0.9375rem',
    fontWeight: 600,
    color: theme.palette.text.primary,
    backgroundColor: theme.palette.background.paper,
    border: `1px solid ${theme.palette.text.secondary}`,
    [side === 'left' ? 'borderLeft' : 'borderRight']: 0,
    borderRadius:
        side === 'left' ? '0 0.75rem 0.75rem 0' : '0.75rem 0 0 0.75rem',
    boxShadow: theme.shadows[2],
    '&:hover': {
        borderColor: theme.palette.text.primary,
        backgroundColor: theme.palette.other.surface,
    },
}));

export const panelPaper = (
    side: 'left' | 'right',
    isWideScreen: boolean
): SxProps<Theme> => ({
    width: 'min(24rem, calc(100vw - 3rem))',
    backgroundImage: 'none',
    ...(!isWideScreen && { paddingTop: 'env(safe-area-inset-top, 0px)' }),
    ...(isWideScreen && {
        [side]: '1.5rem',
        top: '5rem',
        // The right one also ends above the scroll-to-top button.
        height: `calc(100vh - ${side === 'left' ? '6.5rem' : '10rem'} - var(--footer-overlap, 0px))`,
        zIndex: (theme) => theme.zIndex.fab - 1,
        border: 1,
        borderColor: 'divider',
        borderRadius: '0.75rem',
        boxShadow: 8,
    }),
});
