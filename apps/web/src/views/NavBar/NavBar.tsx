import { Add, Logout as LogoutIcon } from '@mui/icons-material';
import logoUrl from '../../resources/logo.webp';
import {
    AppBar,
    Toolbar,
    Tooltip,
    Typography,
    useMediaQuery,
} from '@mui/material/';
import { lazy, Suspense, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import ProfileDropdown from 'views/Profile/ProfileDropdown';
import { useTheme } from 'theme/useTheme';
import { ROUTES } from 'shared/constants';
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
    StyledAccountIcon,
    StyledNavLink,
} from './NavStyles';
import DarkModeToggleButton from './DarkModeToggleButton';
import { useAuth } from 'shared/auth/useAuth';
import { useClassesEnabled } from 'state/api/teacherAPI';
import { QUERY_PARAMS } from 'shared/constants';
import { useCreateStudysetAction } from 'hooks/useCreateStudysetAction';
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

    const { isAuthenticated: authenticated } = useAuth();
    const classesEnabled = useClassesEnabled();

    const navigate = useNavigate();

    const [showDropdown, setShowDropdown] = useState(false);
    const dropdownRef = useRef(null);
    const { createAndOpen: handleCreateStudyset } = useCreateStudysetAction();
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
                    }}
                >
                    <img
                        src={logoUrl}
                        alt={t('nav.logoAlt')}
                        style={{
                            width: '40px',
                            height: '40px',
                            borderRadius: '8px',
                        }}
                    />
                    <Typography
                        color="primary"
                        sx={{
                            fontSize: { xs: '2rem', md: '1.5rem', lg: '2rem' },
                            fontWeight: 700,
                        }}
                    >
                        Quizaroni
                    </Typography>
                </div>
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
                                onClick={handleCreateStudyset}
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
                                                `/profile?${QUERY_PARAMS.PROFILE_TAB}=Achievements`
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
                                        onClick={() => navigate(ROUTES.LOGIN)}
                                    >
                                        {t('nav.login')}
                                    </AuthenticationButton>
                                    <AuthenticationButton
                                        variant="contained"
                                        onClick={() => navigate(ROUTES.SIGNUP)}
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
                                        <StyledAccountIcon />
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
