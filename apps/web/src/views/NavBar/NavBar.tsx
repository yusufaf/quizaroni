import { Add, Logout as LogoutIcon } from '@mui/icons-material';
import {
    AppBar,
    Toolbar,
    Tooltip,
    Typography,
    useMediaQuery,
} from '@mui/material/';
import { lazy, Suspense, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import ProfileDropdown from 'views/Profile/ProfileDropdown';
import { useTheme } from 'theme/useTheme';
import LogoMark from 'shared/components/LogoMark/LogoMark';
import OrgBrand from 'shared/components/OrgBrand/OrgBrand';
import UserAvatar from 'shared/components/UserAvatar/UserAvatar';
import { ROUTES } from 'shared/constants';
import { setReturnState } from 'shared/utilities/setReturnState';
import { DISPLAY_FONT } from 'shared/theme/fonts';
import NavDrawer from './NavDrawer';
import {
    AuthenticationButton,
    CreateStudySetButton,
    LoginButtonsContainer,
    LogoutIconButton,
    NavItemsContainer,
    NavLinksContainer,
    NavRightActions,
    ProfileIconContainer,
    StyledNavLink,
} from './NavStyles';
import DarkModeToggleButton from './DarkModeToggleButton';
import { useAuth } from 'shared/auth/useAuth';
import { useClassesEnabled } from 'state/api/teacherAPI';
import { QUERY_PARAMS } from 'shared/constants';
import { useLogout } from 'hooks/useLogout';

// Lazy: both read the local database (Dexie), which the landing page doesn't need.
const SyncStatusIndicator = lazy(() =>
    import('state/local/components/SyncStatusIndicator').then((m) => ({
        default: m.SyncStatusIndicator,
    }))
);
const StreakBadge = lazy(
    () => import('shared/components/StreakBadge/StreakBadge')
);

type Props = {};

const NavBar = (props: Props) => {
    const { t } = useTranslation();
    const { isDarkMode, toggleDarkMode, muiTheme } = useTheme();

    // TODO: Verify that a medium breakpoint works to handle mobile cases, can always add more breakpoints
    const isMobile = useMediaQuery(muiTheme.breakpoints.down('md'));

    // Below 1080 the longest labels already fill the bar. Up to 1280 there's
    // room for the logo, or for a short name if there's none.
    const showOrg = useMediaQuery(muiTheme.breakpoints.up(1080));
    const showOrgName = useMediaQuery(muiTheme.breakpoints.up(1280));

    const { isAuthenticated: authenticated } = useAuth();
    const classesEnabled = useClassesEnabled();

    const navigate = useNavigate();
    const location = useLocation();

    const [showDropdown, setShowDropdown] = useState(false);
    const dropdownRef = useRef(null);
    const handleLogout = useLogout();

    const displayDropdown = () => {
        setShowDropdown(true);
    };

    const closeDropdown = () => {
        setShowDropdown(false);
    };

    return (
        <AppBar
            position="static"
            color="inherit"
            elevation={0}
            sx={{
                zIndex: muiTheme.zIndex.drawer + 1,
                borderBottom: `1px solid ${muiTheme.palette.divider}`,
                paddingTop: 'env(safe-area-inset-top, 0px)',
            }}
        >
            <Toolbar>
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        flexShrink: 0,
                    }}
                >
                    <LogoMark label={t('nav.logoAlt')} size="2.75rem" />
                    <Typography
                        sx={{
                            fontFamily: DISPLAY_FONT,
                            fontSize: {
                                xs: '1.75rem',
                                md: '1.5rem',
                                lg: '1.75rem',
                            },
                        }}
                    >
                        Quizaroni
                    </Typography>
                </div>
                {showOrg && (
                    <OrgBrand
                        compact
                        hideName={!showOrgName}
                        sx={{
                            ml: 1.5,
                            pl: 1.5,
                            borderLeft: 1,
                            borderColor: 'divider',
                            // Gives way before the nav does.
                            flexShrink: 1000,
                        }}
                    />
                )}
                {isMobile && <NavDrawer />}
                {!isMobile && (
                    <NavItemsContainer>
                        <NavLinksContainer
                            aria-label={t('nav.primaryNavigation')}
                        >
                            <StyledNavLink to="/">
                                {t('nav.home')}
                            </StyledNavLink>
                            <StyledNavLink to="/explore">
                                {t('nav.explore')}
                            </StyledNavLink>
                            {authenticated && classesEnabled && (
                                <StyledNavLink to="/classes">
                                    {t('nav.classes')}
                                </StyledNavLink>
                            )}
                            <CreateStudySetButton
                                variant="contained"
                                component={RouterLink}
                                to={ROUTES.CREATE}
                                startIcon={<Add />}
                            >
                                {t('nav.createStudySet')}
                            </CreateStudySetButton>
                            {authenticated && (
                                <StyledNavLink to="/import">
                                    {t('nav.import')}
                                </StyledNavLink>
                            )}
                        </NavLinksContainer>
                        <NavRightActions>
                            <Suspense fallback={null}>
                                <SyncStatusIndicator />
                                {authenticated && (
                                    <StreakBadge
                                        onClick={() =>
                                            navigate(
                                                `/settings?${QUERY_PARAMS.PROFILE_TAB}=Achievements`
                                            )
                                        }
                                    />
                                )}
                            </Suspense>
                            {authenticated ? (
                                <Tooltip title={t('nav.logout')}>
                                    <LogoutIconButton
                                        onClick={() => handleLogout()}
                                    >
                                        <LogoutIcon />
                                    </LogoutIconButton>
                                </Tooltip>
                            ) : (
                                <LoginButtonsContainer>
                                    <AuthenticationButton
                                        variant="outlined"
                                        onClick={() =>
                                            navigate(ROUTES.LOGIN, {
                                                state: setReturnState(location),
                                            })
                                        }
                                    >
                                        {t('nav.login')}
                                    </AuthenticationButton>
                                    <AuthenticationButton
                                        variant="contained"
                                        onClick={() =>
                                            navigate(ROUTES.SIGNUP, {
                                                state: setReturnState(location),
                                            })
                                        }
                                    >
                                        {t('nav.signup')}
                                    </AuthenticationButton>
                                </LoginButtonsContainer>
                            )}
                            <DarkModeToggleButton />
                            {authenticated && (
                                <>
                                    <ProfileIconContainer
                                        onClick={displayDropdown}
                                        ref={dropdownRef}
                                    >
                                        <UserAvatar size={2} />
                                    </ProfileIconContainer>
                                    <ProfileDropdown
                                        showDropdown={showDropdown}
                                        dropdownRef={dropdownRef}
                                        onClose={closeDropdown}
                                    />
                                </>
                            )}
                        </NavRightActions>
                    </NavItemsContainer>
                )}
            </Toolbar>
        </AppBar>
    );
};

export default NavBar;
