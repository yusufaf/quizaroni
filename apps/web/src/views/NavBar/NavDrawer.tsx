import { useState } from 'react';
import {
    Box,
    Divider,
    Drawer,
    IconButton,
    List,
    ListItem,
    ListItemButton,
    ListItemIcon,
    ListItemText,
    Typography,
} from '@mui/material/';
import {
    Campaign,
    Close,
    Feedback,
    HelpOutline,
    Logout as LogoutIcon,
    Menu,
    School,
    UploadFile,
} from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from 'shared/auth/useAuth';
import { useClassesEnabled } from 'state/api/teacherAPI';
import { useFeedbackEnabled } from 'state/api/feedbackAPI';
import {
    docsLinkProps,
    docsUrl,
    NewTabHint,
} from 'shared/components/DocsLink/DocsLink';
import UserAvatar from 'shared/components/UserAvatar/UserAvatar';
import {
    activeNavLinkSx,
    AuthenticationButton,
    LoginButtonsContainer,
} from './NavStyles';
import OrgBrand from 'shared/components/OrgBrand/OrgBrand';
import DarkModeToggleButton from './DarkModeToggleButton';
import { useGlobalStore } from 'state/stores/global';
import { useLogout } from 'hooks/useLogout';
import { ROUTES } from 'shared/constants';
import { setReturnState } from 'shared/utilities/setReturnState';

/**
 * Mobile-only secondary menu. Primary destinations (Home, Explore, Create,
 * Settings/Login) live in MobileBottomNav; this drawer covers what the bottom
 * bar has no room for: import, feedback (when the server takes it), dark mode,
 * and the full auth block (login/signup/logout), which previously had no
 * mobile entry point at all.
 */
const NavDrawer = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const { isAuthenticated: authenticated } = useAuth();
    const classesEnabled = useClassesEnabled();
    const feedbackEnabled = useFeedbackEnabled();
    const setFeedbackDialogOpen = useGlobalStore(
        (state) => state.setFeedbackDialogOpen
    );
    const handleLogout = useLogout();

    const [openDrawer, setOpenDrawer] = useState(false);

    const handleCloseDrawer = () => {
        setOpenDrawer(false);
    };

    const handleToggleDrawer = () => {
        setOpenDrawer(!openDrawer);
    };

    const handleOpenFeedback = () => {
        handleCloseDrawer();
        setFeedbackDialogOpen(true);
    };

    const handleLogoutClick = () => {
        handleCloseDrawer();
        void handleLogout();
    };

    return (
        <>
            <Drawer
                open={openDrawer}
                onClose={handleCloseDrawer}
                PaperProps={{
                    'aria-label': t('nav.menu'),
                    sx: {
                        minWidth: '16rem',
                        maxWidth: 'min(20rem, 85vw)',
                        p: 1,
                        display: 'flex',
                        flexDirection: 'column',
                        paddingBottom: 'var(--safe-area-bottom)',
                    },
                }}
            >
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        px: 1,
                        py: 0.5,
                    }}
                >
                    <Typography sx={{ fontWeight: 700 }}>Quizaroni</Typography>
                    <IconButton
                        onClick={handleCloseDrawer}
                        aria-label={t('buttons.close')}
                    >
                        <Close />
                    </IconButton>
                </Box>
                <OrgBrand sx={{ px: 1, py: 0.5 }} />
                <List sx={{ flex: 1 }}>
                    {authenticated && (
                        <ListItem disablePadding>
                            <ListItemButton
                                component={NavLink}
                                to="/settings"
                                onClick={handleCloseDrawer}
                                sx={activeNavLinkSx}
                            >
                                <ListItemIcon sx={{ minWidth: '2rem' }}>
                                    <UserAvatar size={1.5} />
                                </ListItemIcon>
                                <ListItemText primary={t('nav.settings')} />
                            </ListItemButton>
                        </ListItem>
                    )}
                    {authenticated && classesEnabled && (
                        <ListItem disablePadding>
                            <ListItemButton
                                component={NavLink}
                                to="/classes"
                                onClick={handleCloseDrawer}
                                sx={activeNavLinkSx}
                            >
                                <ListItemIcon sx={{ minWidth: '2rem' }}>
                                    <School />
                                </ListItemIcon>
                                <ListItemText primary={t('nav.classes')} />
                            </ListItemButton>
                        </ListItem>
                    )}
                    {authenticated && (
                        <ListItem disablePadding>
                            <ListItemButton
                                component={NavLink}
                                to="/import"
                                onClick={handleCloseDrawer}
                                sx={activeNavLinkSx}
                            >
                                <ListItemIcon sx={{ minWidth: '2rem' }}>
                                    <UploadFile />
                                </ListItemIcon>
                                <ListItemText primary={t('nav.import')} />
                            </ListItemButton>
                        </ListItem>
                    )}
                    {authenticated && feedbackEnabled && (
                        <ListItem disablePadding>
                            <ListItemButton
                                onClick={handleOpenFeedback}
                                sx={{ borderRadius: '0.5rem' }}
                            >
                                <ListItemIcon sx={{ minWidth: '2rem' }}>
                                    <Feedback />
                                </ListItemIcon>
                                <ListItemText primary={t('nav.feedback')} />
                            </ListItemButton>
                        </ListItem>
                    )}
                    <ListItem disablePadding>
                        <ListItemButton
                            component="a"
                            href={docsUrl()}
                            {...docsLinkProps}
                            onClick={handleCloseDrawer}
                            sx={{ borderRadius: '0.5rem' }}
                        >
                            <ListItemIcon sx={{ minWidth: '2rem' }}>
                                <HelpOutline />
                            </ListItemIcon>
                            <ListItemText
                                primary={
                                    <>
                                        {t('nav.docs')}
                                        <NewTabHint />
                                    </>
                                }
                            />
                        </ListItemButton>
                    </ListItem>
                    <ListItem disablePadding>
                        <ListItemButton
                            component="a"
                            href={docsUrl('/whats-new/')}
                            {...docsLinkProps}
                            onClick={handleCloseDrawer}
                            sx={{ borderRadius: '0.5rem' }}
                        >
                            <ListItemIcon sx={{ minWidth: '2rem' }}>
                                <Campaign />
                            </ListItemIcon>
                            <ListItemText
                                primary={
                                    <>
                                        {t('nav.whatsNew')}
                                        <NewTabHint />
                                    </>
                                }
                            />
                        </ListItemButton>
                    </ListItem>
                    <ListItem
                        secondaryAction={<DarkModeToggleButton />}
                        sx={{ borderRadius: '0.5rem' }}
                    >
                        <ListItemText primary={t('nav.darkMode')} />
                    </ListItem>
                    <Divider sx={{ my: 1 }} />
                    {authenticated ? (
                        <ListItem disablePadding>
                            <ListItemButton
                                onClick={handleLogoutClick}
                                sx={{ borderRadius: '0.5rem' }}
                            >
                                <ListItemIcon sx={{ minWidth: '2rem' }}>
                                    <LogoutIcon />
                                </ListItemIcon>
                                <ListItemText primary={t('nav.logout')} />
                            </ListItemButton>
                        </ListItem>
                    ) : (
                        <ListItem>
                            <LoginButtonsContainer
                                sx={{ flexDirection: 'column', width: '100%' }}
                            >
                                <AuthenticationButton
                                    onClick={() => {
                                        handleCloseDrawer();
                                        void navigate(ROUTES.LOGIN, {
                                            state: setReturnState(location),
                                        });
                                    }}
                                    variant="outlined"
                                    fullWidth
                                >
                                    {t('nav.login')}
                                </AuthenticationButton>
                                <AuthenticationButton
                                    onClick={() => {
                                        handleCloseDrawer();
                                        void navigate(ROUTES.SIGNUP, {
                                            state: setReturnState(location),
                                        });
                                    }}
                                    variant="contained"
                                    fullWidth
                                >
                                    {t('nav.signup')}
                                </AuthenticationButton>
                            </LoginButtonsContainer>
                        </ListItem>
                    )}
                </List>
            </Drawer>
            <IconButton
                onClick={handleToggleDrawer}
                sx={{ ml: 'auto' }}
                aria-label={t('nav.openMenu')}
                aria-expanded={openDrawer}
                aria-haspopup="dialog"
            >
                <Menu />
            </IconButton>
        </>
    );
};
export default NavDrawer;
