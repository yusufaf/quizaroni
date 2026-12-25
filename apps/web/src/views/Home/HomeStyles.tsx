import {
    BasePage,
    BoldTypography,
    SimpleFlexContainer,
} from 'styles/AppStyles';
import styled from '@emotion/styled';
import { Link } from 'react-router-dom';
import { Box, Card, Chip, Paper, Typography } from '@mui/material';

export const HomePage = styled(BasePage)(({ theme }) => ({
    marginTop: '0',
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'center',
    // Modest, fluid padding — the centered, max-width paper handles wide
    // screens, so we no longer reserve a huge fixed gutter.
    padding: '1rem',
    [theme.breakpoints.up('sm')]: {
        padding: '1.5rem',
    },
    [theme.breakpoints.up('md')]: {
        padding: '2rem',
    },
    background: `linear-gradient(to bottom, ${theme.palette.background.default}, ${theme.palette.other.gradientEnd})`,
}));

export const HomePaper = styled(Paper)(({ theme }) => ({
    width: '100%',
    maxWidth: '70rem',
    minWidth: 0,
    boxShadow:
        theme.palette.mode === 'dark'
            ? '0 8px 32px rgba(0, 0, 0, 0.4)'
            : '0 8px 32px rgba(0, 0, 0, 0.08)',
}));

export const HomeContainer = styled(Box)(({ theme }) => ({
    width: '100%',
    minWidth: 0,
    boxSizing: 'border-box',
    padding: '0.75rem',
    borderRadius: '0.75rem',
    [theme.breakpoints.up('sm')]: {
        padding: '1.25rem',
    },
}));

export const HomeSetsHeading = styled(BoldTypography)({
    letterSpacing: '0.5px',
    fontWeight: 700,
}) as typeof Typography;

export const HomeSetsContainer = styled('div')({
    display: 'flex',
    flexDirection: 'column',
    // minWidth: 0 lets the DataGrid scroll its columns internally instead of
    // forcing the whole page wider than the viewport.
    minWidth: 0,
    width: '100%',
    height: '40rem',
    marginTop: '1rem',
});

export const HomeSetGrid = styled('div')({
    display: 'grid',
    // Fluid columns that reflow from 1 up to 3+ across as space allows;
    // min() keeps a single card from overflowing on very narrow screens.
    gridTemplateColumns: 'repeat(auto-fill, minmax(min(18rem, 100%), 1fr))',
    // Long labels wrap, so a card may need more than the usual height.
    gridAutoRows: 'minmax(18rem, auto)',
    gap: '1.5rem',
    justifyContent: 'center',
});

/* Folder View */
export const FolderGrid = styled('ul')({
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(min(14rem, 100%), 1fr))',
    gap: '1rem',
    listStyle: 'none',
    margin: '0 0 1.5rem',
    padding: 0,
    // Focused only from code, when the tile to return to is gone.
    '&:focus': { outline: 'none' },
});

export const FolderTile = styled(Link)(({ theme }) => ({
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    padding: '1rem',
    borderRadius: '0.75rem',
    border: `1px solid ${theme.palette.divider}`,
    color: theme.palette.text.primary,
    textDecoration: 'none',
    '&:hover': {
        background: theme.palette.action.hover,
        borderColor: theme.palette.primary.main,
    },
    '&:focus-visible': {
        outline: `2px solid ${theme.palette.primary.main}`,
        outlineOffset: '2px',
    },
}));

export const FolderName = styled(Typography)({
    fontWeight: 600,
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
});

/* Grid View - Card Styling */
export const HomeSetCard = styled(Card)(({ theme }) => ({
    height: '100%',
    width: '100%',
    maxWidth: '24rem',
    padding: '1.25rem',
    transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
    cursor: 'pointer',
    border: `1px solid transparent`,
    boxShadow:
        theme.palette.mode === 'dark'
            ? '0 2px 8px rgba(0, 0, 0, 0.3)'
            : '0 2px 8px rgba(0, 0, 0, 0.06)',
    '&&': {
        borderRadius: '0.75rem',
    },
    '&:hover': {
        background: theme.palette.action.hover,
        boxShadow:
            theme.palette.mode === 'dark'
                ? '0 8px 24px rgba(0, 0, 0, 0.5)'
                : '0 8px 24px rgba(0, 0, 0, 0.12)',
        transform: 'translateY(-4px)',
        borderColor: theme.palette.primary.main,
    },
}));

export const CardContent = styled('div')({
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
});

export const CardTitle = styled(Typography)({
    fontWeight: 700,
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
}) as typeof Typography;

export const CardDescription = styled(Typography)(({ theme }) => ({
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    color: theme.palette.text.secondary,
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    minHeight: '2.5rem',
    marginBottom: 'auto',
}));

export const CardInfo = styled('div')({
    marginTop: '1.5rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
});

export const TermsLabel = styled(Typography)(({ theme }) => ({
    fontWeight: 600,
    color: theme.palette.text.secondary,
    fontSize: '0.875rem',
}));

export const SpacedContainer = styled(SimpleFlexContainer)({
    justifyContent: 'space-between',
});

export const CardBottom = styled(SpacedContainer)({
    flexWrap: 'wrap',
    gap: '0.5rem',
});

export const LabelChip = styled(Chip)({});

/* Actions Menu Styling */
// export const

/* HTML View */
export const HomeHTMLTableWrapper = styled('div')(({ theme }) => ({
    overflowY: 'auto',
    '&::-webkit-scrollbar': {
        width: '0.5rem',
    },
    '&::-webkit-scrollbar-thumb': {
        background: theme.palette.grey[500],
        borderRadius: '0.25rem',
    },
}));

export const HomeHTMLTable = styled('table')({
    width: '100%',
});

export const HTMLTableThead = styled('thead')({
    textAlign: 'left',
});
