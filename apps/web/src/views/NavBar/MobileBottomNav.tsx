import { useEffect } from 'react';
import { AddCircleOutline, Explore, Home, Login } from '@mui/icons-material';
import { BottomNavigation, BottomNavigationAction } from '@mui/material';
import { useAuth } from 'shared/auth/useAuth';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import UserAvatar from 'shared/components/UserAvatar/UserAvatar';
import { ROUTES } from 'shared/constants';
import { isStudyRoute } from 'shared/utilities/routes';
import { setReturnState } from 'shared/utilities/setReturnState';
import { BOTTOM_NAV_VALUES, getBottomNavValue } from './bottomNavRoutes';
import { BottomNavPaper } from './NavStyles';

/**
 * Fixed mobile primary navigation (< md / 900px). Visibility is driven by
 * CSS in BottomNavPaper, not useMediaQuery, so this renders unconditionally
 * on non-study routes and simply collapses to nothing on desktop widths.
 *
 * Selection is derived entirely from the URL via getBottomNavValue - there
 * is no onChange - so it can never desync from the current route (back
 * button, RequireAuth redirects, StreakBadge's /settings?tab=... link).
 */
const MobileBottomNav = () => {
    const { t } = useTranslation();
    const location = useLocation();
    const { pathname } = location;
    const { isAuthenticated: authenticated } = useAuth();
    const hiddenForStudy = isStudyRoute(pathname);

    // --bottom-nav-height only tracks viewport width (index.css), so
    // AppWrapper's padding-bottom - and both FABs' offset - would otherwise
    // stay reserved on /study/* even though the bar itself renders nothing
    // there, leaving a blank gap under the study surface. Zero the token at
    // the root while a study route is active so every consumer collapses
    // together, and restore it on route change/unmount.
    useEffect(() => {
        const root = document.documentElement;
        if (hiddenForStudy) {
            root.style.setProperty('--bottom-nav-height', '0px');
        } else {
            root.style.removeProperty('--bottom-nav-height');
        }
        return () => {
            root.style.removeProperty('--bottom-nav-height');
        };
    }, [hiddenForStudy]);

    // Study is a full-screen focus surface with its own header; the bar
    // would sit on top of the flip/grading controls and risks an accidental
    // tap abandoning an in-progress session.
    if (hiddenForStudy) return null;

    const value = getBottomNavValue(pathname);
    const ariaCurrent = (tab: string) =>
        value === tab ? ('page' as const) : undefined;

    const actionSx = {
        minWidth: 0,
        px: '0.25rem',
        color: 'text.secondary',
        '&.Mui-selected': {
            color: 'primary.main',
        },
        '& .MuiBottomNavigationAction-label': {
            color: 'text.secondary',
        },
        '&.Mui-selected .MuiBottomNavigationAction-label': {
            // Keep the label on text.primary and let the icon carry the
            // primary-color accent.
            color: 'text.primary',
            fontWeight: 600,
        },
    } as const;

    // A picture can't take the primary color like the other tabs' icons.
    const activeAvatarSx = {
        outline: '2px solid',
        outlineColor: 'primary.main',
        outlineOffset: '1px',
    } as const;

    return (
        <BottomNavPaper
            role="navigation"
            elevation={8}
            aria-label={t('nav.primaryNavigation')}
        >
            <BottomNavigation
                value={value}
                showLabels
                sx={{ width: '100%', backgroundColor: 'transparent' }}
            >
                <BottomNavigationAction
                    value={BOTTOM_NAV_VALUES.HOME}
                    component={RouterLink}
                    to="/"
                    label={t('nav.home')}
                    icon={<Home />}
                    aria-current={ariaCurrent(BOTTOM_NAV_VALUES.HOME)}
                    sx={actionSx}
                />
                <BottomNavigationAction
                    value={BOTTOM_NAV_VALUES.EXPLORE}
                    component={RouterLink}
                    to="/explore"
                    label={t('nav.explore')}
                    icon={<Explore />}
                    aria-current={ariaCurrent(BOTTOM_NAV_VALUES.EXPLORE)}
                    sx={actionSx}
                />
                <BottomNavigationAction
                    value={BOTTOM_NAV_VALUES.CREATE}
                    component={RouterLink}
                    to={ROUTES.CREATE}
                    label={t('nav.create')}
                    icon={<AddCircleOutline />}
                    aria-current={ariaCurrent(BOTTOM_NAV_VALUES.CREATE)}
                    sx={actionSx}
                />
                <BottomNavigationAction
                    value={BOTTOM_NAV_VALUES.ACCOUNT}
                    component={RouterLink}
                    to={authenticated ? '/settings' : ROUTES.LOGIN}
                    state={authenticated ? undefined : setReturnState(location)}
                    label={authenticated ? t('nav.settings') : t('nav.login')}
                    icon={
                        authenticated ? (
                            <UserAvatar
                                size={1.5}
                                sx={
                                    value === BOTTOM_NAV_VALUES.ACCOUNT
                                        ? activeAvatarSx
                                        : undefined
                                }
                            />
                        ) : (
                            <Login />
                        )
                    }
                    aria-current={ariaCurrent(BOTTOM_NAV_VALUES.ACCOUNT)}
                    sx={actionSx}
                />
            </BottomNavigation>
        </BottomNavPaper>
    );
};

export default MobileBottomNav;
