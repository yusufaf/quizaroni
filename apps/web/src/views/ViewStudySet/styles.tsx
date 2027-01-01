import {
    Button,
    Card,
    Chip,
    DialogContent,
    FormControl,
    Paper,
    Tab,
    Tabs,
    TextField,
    Typography,
} from '@mui/material';
import { styled } from '@mui/material/styles';
import {
    BasePage,
    BoldTypography,
    SimpleFlexContainer,
    SpacedFlexContainer,
} from 'styles/AppStyles';
import { SET_PAGE_CONTAINER, wide } from './layout';

export const ViewStudysetPage = styled(BasePage)(({ theme }) => ({
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
    marginTop: '0.5rem',
    // The side gutters are set in ViewStudySet.tsx, from the side panels.
    padding: '0 1rem 2rem',
    position: 'relative',
    [theme.breakpoints.up('sm')]: {
        gap: '0.875rem',
        marginTop: '0.875rem',
    },
}));

// Everything above the cards. Not the whole page: a container would become the
// frame for the side panels' fixed tabs.
export const SetTop = styled('div')({
    ...SET_PAGE_CONTAINER,
    display: 'flex',
    flexDirection: 'column',
    gap: 'inherit',
});

export const CardsSection = styled('section')({
    ...SET_PAGE_CONTAINER,
    display: 'flex',
    flexDirection: 'column',
    gap: 'inherit',
});

export const TitleRow = styled('div')(({ theme }) => ({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: '0.5rem',
    [wide(theme)]: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '1.5rem',
    },
}));

export const SetTitle = styled(Typography)(({ theme }) => ({
    minWidth: 0,
    maxWidth: '100%',
    lineHeight: 1.2,
    overflowWrap: 'anywhere',
    hyphens: 'auto',
    [wide(theme)]: { fontSize: theme.typography.pxToRem(28) },
})) as typeof Typography;

/* Actions Section */
export const ActionButtons = styled('div')(({ theme }) => ({
    display: 'flex',
    flexWrap: 'wrap',
    flexShrink: 0,
    maxWidth: '100%',
    gap: '0.5rem',
    '& .wide-only': { display: 'none' },
    [wide(theme)]: {
        '& .wide-only': { display: 'inline-flex' },
    },
}));

export const ActionButton = styled(Button)(({ theme }) => ({
    minWidth: '2.75rem',
    minHeight: '2.75rem',
    gap: '0.5rem',
    padding: '0.25rem 0.75rem',
    backgroundColor: theme.palette.background.paper,
    '& .MuiButton-startIcon': { margin: 0 },
    [wide(theme)]: { padding: '0.25rem 1rem' },
}));

/* Details */
export const SetDetailsSection = styled('div')({
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
});

export const DetailsRow = styled('div')(({ theme }) => ({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: '0.25rem',
    [wide(theme)]: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '0.25rem 1.125rem',
    },
}));

export const LabelsRow = styled('div')({
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '0.25rem 0.5rem',
    minWidth: 0,
    // A long label is cut short instead of widening the page.
    maxWidth: '100%',
    '& .label': {
        textDecoration: 'underline',
        textUnderlineOffset: '0.1875rem',
    },
});

export const StudyModesSection = styled('section')({
    display: 'flex',
    flexDirection: 'column',
    // The tile grid picks its columns from this section's width (#529).
    containerType: 'inline-size',
});

export const StudyModeGrid = styled('div')({
    flex: 1,
    display: 'grid',
    // Three columns only once each tile fits the longest one-word label
    // ("Zuordnungsspiel"), so labels wrap between words, not inside them.
    // `minmax(0, 1fr)` lets tiles shrink so labels wrap instead of clipping.
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gridAutoRows: '1fr',
    gap: '0.75rem',
    '@container (min-width: 42rem)': {
        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    },
});

export const MasteryList = styled('ul')({
    listStyle: 'none',
    padding: 0,
    margin: '0.5rem 0 0',
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: '1rem',
    rowGap: '0.25rem',
});

export const MasteryItem = styled('li')({
    display: 'flex',
    alignItems: 'center',
    gap: '0.375rem',
});

export const StudyModePaper = styled(Paper)(({ theme }) => ({
    '--pasta-bg': theme.palette.other.surface,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.375rem 0.75rem',
    minHeight: '5.75rem',
    padding: '0.75rem',
    position: 'relative',
    textAlign: 'center',
    userSelect: 'none',
    color: theme.palette.text.primary,
    backgroundColor: theme.palette.other.surface,
    border: `1px solid ${theme.palette.divider}`,
    borderRadius: '0.625rem',
    '&:hover:not([aria-disabled])': {
        borderColor: theme.palette.text.primary,
    },
    '&[aria-disabled]': {
        cursor: 'not-allowed',
        borderStyle: 'dashed',
        filter: 'grayscale(1)',
        opacity: 0.55,
    },
    // The shape sits beside the label once both fit.
    '@container (min-width: 26rem)': {
        flexDirection: 'row',
        justifyContent: 'flex-start',
        textAlign: 'left',
    },
})) as typeof Paper;

export const StudyModeTitle = styled(BoldTypography)({
    fontSize: '1rem',
    lineHeight: 1.2,
    // Let long labels wrap and break instead of clipping against the tile edge.
    overflowWrap: 'anywhere',
    wordBreak: 'break-word',
    hyphens: 'auto',
    // Phone-width columns: "Zuordnungsspiel" fits a two-column tile only at
    // this size.
    '@container (max-width: 20rem)': {
        fontSize: '0.8125rem',
    },
}) as typeof Typography;

export const CategoryTab = styled(Tab)({
    textTransform: 'none',
    minWidth: '3rem',
    padding: '0.75rem 0.625rem',
});

export const CategoryTabs = styled(Tabs)({
    maxWidth: '25rem',
    minWidth: 0,
});

export const CardFiltersContainer = styled(SpacedFlexContainer)({
    // Wrap the filter groups onto a second row rather than overflowing when
    // there isn't enough horizontal space (e.g. drawer open / small screens).
    flexWrap: 'wrap',
    gap: '0.5rem 0.875rem',
    '& .MuiIconButton-root, & .MuiToggleButton-root': {
        minWidth: '2.75rem',
        minHeight: '2.75rem',
    },
    '& .MuiInputBase-root': { minHeight: '2.75rem' },
});

// Search, sort and layout stay together when the filters wrap.
export const CardControls = styled('div')({
    display: 'flex',
    flexWrap: 'wrap',
    flexGrow: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: '0.5rem 1rem',
});

export const CardSearchField = styled(TextField)(({ theme }) => ({
    flex: '1 1 100%',
    '& .MuiInputBase-root': {
        backgroundColor: theme.palette.background.paper,
    },
    [wide(theme)]: {
        flex: '1 1 12rem',
        maxWidth: '20rem',
    },
}));

export const SortControls = styled(SimpleFlexContainer)(({ theme }) => ({
    flex: '1 1 auto',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: '0.5rem',
    minWidth: 0,
    [wide(theme)]: { flex: 'none' },
}));

export const SortCardsDropdown = styled(FormControl)(({ theme }) => ({
    flex: '1 1 6rem',
    minWidth: 0,
    '& .MuiInputBase-root': {
        backgroundColor: theme.palette.background.paper,
    },
    [wide(theme)]: { flex: 'none', width: '12.5rem' },
}));

/* Cards */

// The theme gives a card its border.
export const ViewFlashsetCard = styled(Card)(({ theme }) => ({
    padding: '0.5rem 0.5rem 1rem 1rem',
    borderRadius: '0.75rem',
    [theme.breakpoints.up('sm')]: {
        padding: '0.75rem 1rem 1.25rem 1.25rem',
    },
}));

export const CategoryChips = styled(SimpleFlexContainer, {
    shouldForwardProp: (prop) => prop !== 'hasIndex',
})<{
    hasIndex?: boolean;
}>(({ hasIndex = true }) => ({
    marginLeft: hasIndex ? '1rem' : '0',
    gap: '0.5rem',
}));

export const CategoryChip = styled(Chip)({
    maxWidth: '10rem',
});

export const CARD_BUTTON_SX = { width: '2.75rem', height: '2.75rem' } as const;

export const ViewFlashCardActions = styled('div')({
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    marginLeft: 'auto',
});

export const ViewCardContainer = styled('div')(({ theme }) => ({
    display: 'flex',
    // Stack term/definition on small screens so neither column gets crushed.
    flexDirection: 'column',
    gap: '0.625rem',
    [theme.breakpoints.up('sm')]: {
        flexDirection: 'row',
        gap: '3rem',
    },
}));

export const ViewCardInfo = styled('div')({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    flex: '1',
    minWidth: '0',
    wordWrap: 'break-word',
});

export const ViewCardText = styled(Typography)({});

export const NoCardsMessage = styled(BoldTypography)({});

export const UpdateCardsButton = styled(Button)(({ theme }) => ({
    alignSelf: 'center',
    width: '100%',
    minHeight: '2.75rem',
    backgroundColor: theme.palette.background.paper,
    [theme.breakpoints.up('sm')]: {
        width: 'auto',
        minWidth: '13.75rem',
    },
}));

// Download Dialog
export const DownloadDialogContent = styled(DialogContent)({
    display: 'flex',
    flexDirection: 'column',
});

// Grid View Styles
export const ViewCardsGridContainer = styled('div')({
    display: 'grid',
    // min() keeps a single column from overflowing on very narrow screens.
    gridTemplateColumns: 'repeat(auto-fill, minmax(min(18rem, 100%), 1fr))',
    gap: '0.875rem',
});

export const ViewGridCard = styled(Card)({
    padding: '1rem',
    borderRadius: '0.75rem',
});

export const GridCardContent = styled('div')({
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
});

export const GridCardSection = styled('div')({
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
});
