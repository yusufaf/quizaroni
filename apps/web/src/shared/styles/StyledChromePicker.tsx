import { styled } from '@mui/system';
import { ChromePicker } from 'react-color';

/**
 * Isolated in its own module (rather than AppStyles) so that react-color — only
 * needed by the two color-picker surfaces — does not get bundled into the
 * widely-imported AppStyles chunk.
 */
export const StyledChromePicker = styled(ChromePicker)(({ theme }) => ({
    '&.chrome-picker': {
        background: `${theme.palette.background.paper} !important`,
    },
    // react-color draws its fields for a white panel, with inline styles.
    '& input': {
        backgroundColor: `${theme.palette.background.paper} !important`,
        color: `${theme.palette.text.primary} !important`,
        boxShadow: `inset 0 0 0 1px ${theme.palette.divider} !important`,
    },
    '& label, & span': {
        color: `${theme.palette.text.secondary} !important`,
    },
    '& svg path': { fill: theme.palette.text.secondary },
    // Its light hover fill would hide the arrows in dark themes.
    '& svg': { background: 'transparent !important' },
}));
