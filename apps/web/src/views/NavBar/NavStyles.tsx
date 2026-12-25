import { styled } from '@mui/system';
import { Button, IconButton, Paper } from '@mui/material';
import { alpha, type SxProps, type Theme } from '@mui/material/styles';
import {
    AccountCircle,
    DarkMode,
    LightMode,
    KeyboardArrowDown,
} from '@mui/icons-material';
import { NavLink } from 'react-router-dom';

export const activeNavLinkSx: SxProps<Theme> = {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    borderRadius: '0.5rem',
    color: 'text.secondary',
    '&.active': {
        color: 'primary.main',
        backgroundColor: (theme) =>
            alpha(
                theme.palette.primary.main,
                theme.palette.mode === 'dark' ? 0.12 : 0.08
            ),
    },
};

// TODO: Change logo styling
export const AppLogo = styled('img')({
    position: 'absolute',
    height: '13rem',
    width: '13rem',
    left: '-1rem',
    marginTop: '1.25rem',
});

export const LoginButtonsContainer = styled('div')({
    display: 'flex',
    gap: '0.75rem',
});

export const StyledNavLink = styled(NavLink)(({ theme }) => ({
    fontSize: '1rem',
    fontWeight: 500,
    textDecoration: 'none',
    cursor: 'pointer',
    padding: '0.5rem 1rem',
    borderRadius: '2rem',
    transition: 'all 0.2s ease',
    color: theme.palette.text.secondary,
    '&:hover': {
        color: theme.palette.text.primary,
        backgroundColor: theme.palette.action.hover,
    },
    '&.active': {
        color: theme.palette.primary.main,
        backgroundColor: alpha(
            theme.palette.primary.main,
            theme.palette.mode === 'dark' ? 0.12 : 0.08
        ),
    },
}));

export const StyledDarkModeIcon = styled(DarkMode)(({ theme }) => ({
    color: theme.palette.text.secondary,
    fontSize: '1.5rem',
    transition: 'color 0.2s ease',
}));

export const StyledLightModeIcon = styled(LightMode)(({ theme }) => ({
    color: '#FFB74D',
    fontSize: '1.5rem',
    transition: 'color 0.2s ease',
}));

export const ProfileIconContainer = styled('div')(({ theme }) => ({
    display: 'flex',
    cursor: 'pointer',
    padding: '0.25rem',
    borderRadius: '50%',
    transition: 'all 0.2s ease',
    '&:hover': {
        backgroundColor: theme.palette.action.hover,
    },
}));

export const NavItemsContainer = styled('div')(({ theme }) => ({
    display: 'flex',
    alignItems: 'center',
    width: '100%',
    marginLeft: '1rem',
    padding: '0.5rem 0',
    transition: '0.2s ease',
    userSelect: 'none',
    [theme.breakpoints.up('lg')]: {
        marginLeft: '3rem',
    },
}));

export const NavLinksContainer = styled('nav')(({ theme }) => ({
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    gap: '0.5rem',
    // Below lg the longest labels (German, with a streak badge) only fit with
    // tighter spacing.
    [theme.breakpoints.down('lg')]: {
        gap: '0.25rem',
        '& > a': { paddingLeft: '0.5rem', paddingRight: '0.5rem' },
        '& > .MuiButton-root': { padding: '0.5rem 0.75rem' },
        '& > .MuiButton-root .MuiButton-startIcon': { display: 'none' },
    },
}));

export const NavRightActions = styled('div')({
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    gap: '0.25rem',
    marginLeft: 'auto',
});

export const AuthenticationButton = styled(Button)(({ theme }) => ({
    textTransform: 'none',
    display: 'flex',
    alignItems: 'center',
    fontSize: '0.9375rem',
    borderRadius: '2rem',
    padding: '0.375rem 1rem',
}));

export const CreateStudySetButton = styled(Button)(({ theme }) => ({
    textTransform: 'none',
    fontSize: '0.9375rem',
    fontWeight: 600,
    borderRadius: '2rem',
    padding: '0.5rem 1.25rem',
    boxShadow:
        theme.palette.mode === 'dark'
            ? `0 0 1rem ${alpha(theme.palette.other.accentFill.main, 0.2)}`
            : `0 0.125rem 0.5rem ${alpha(theme.palette.other.accentFill.main, 0.3)}`,
    transition: 'all 0.2s ease',
    '&:hover': {
        boxShadow:
            theme.palette.mode === 'dark'
                ? `0 0 1.25rem ${alpha(theme.palette.other.accentFill.main, 0.35)}`
                : `0 0.25rem 0.75rem ${alpha(theme.palette.other.accentFill.main, 0.4)}`,
        transform: 'translateY(-0.0625rem)',
    },
})) as typeof Button;

export const LogoutIconButton = styled(IconButton)(({ theme }) => ({
    color: theme.palette.text.secondary,
    transition: 'all 0.2s ease',
    '&:hover': {
        color: theme.palette.text.primary,
        backgroundColor: theme.palette.action.hover,
    },
}));

export const StyledAccountIcon = styled(AccountCircle)(({ theme }) => ({
    fontSize: '2rem',
    color: theme.palette.text.secondary,
    transition: 'color 0.2s ease',
    '&:hover': {
        color: theme.palette.text.primary,
    },
}));

export const StyledArrowIcon = styled(KeyboardArrowDown)({
    fontSize: '2rem',
});

export const AccountIconsContainer = styled('div')({
    display: 'flex',
    cursor: 'pointer',
});

export const BottomNavPaper = styled(Paper)(({ theme }) => ({
    display: 'flex',
    position: 'fixed',
    bottom: 0,
    left: 0,
    right: 0,
    // Below Drawer (1200) and Modal (1300) so the hamburger drawer and any
    // dialog overlay it; above Fab (1050) and page content.
    // Cast needed: unlike palette/breakpoints, zIndex resolves as `unknown`
    // on this styled() callback's theme param without it (verified - removing
    // the cast reproduces a TS18046 build error).
    zIndex: (theme as Theme).zIndex.appBar,
    borderTop: `1px solid ${theme.palette.divider}`,
    borderRadius: 0,
    // The box grows to cover the home indicator; padding keeps tap targets
    // above it. Tokens are defined in index.css and are 0px above md.
    height: 'calc(var(--bottom-nav-height) + var(--safe-area-bottom))',
    paddingBottom: 'var(--safe-area-bottom)',
    [theme.breakpoints.up('md')]: {
        display: 'none',
    },
    '& .Mui-focusVisible': {
        outline: `2px solid ${theme.palette.primary.main}`,
        outlineOffset: '-2px',
    },
}));
