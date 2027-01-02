import { lazy, useId, useRef, useState } from 'react';
import {
    EditOutlined,
    Flag,
    IosShare,
    MoreHoriz,
    OutlinedFlag,
} from '@mui/icons-material';
import {
    Box,
    Button,
    ListItemIcon,
    Menu,
    MenuItem,
    Typography,
} from '@mui/material';
import type { PublicProfile } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useAuth } from 'shared/auth/useAuth';
import MountOnFirstOpen from 'shared/components/MountOnFirstOpen/MountOnFirstOpen';
import PastaShape from 'shared/components/PastaShape/PastaShape';
import PublicAvatar from 'shared/components/PublicAvatar/PublicAvatar';
import { DISPLAY_FONT } from 'shared/theme/fonts';
import {
    profilePath,
    PUBLIC_PROFILE_SETTINGS,
} from 'shared/utilities/profilePaths';
import { fontScale } from 'views/ViewStudySet/layout';

const ReportProfileDialog = lazy(() => import('./ReportProfileDialog'));

const TOAST_OPTIONS = { position: toast.POSITION.BOTTOM_LEFT };

// A phone's own share sheet beats a copied link; a computer's rarely does.
const sharesNatively = () =>
    typeof navigator.share === 'function' &&
    window.matchMedia?.('(pointer: coarse)').matches;

const ShareButton = ({ username }: { username: string }) => {
    const { t } = useTranslation('publicProfile');

    const onShare = async () => {
        const url = `${window.location.origin}${profilePath(username)}`;
        try {
            if (sharesNatively()) {
                await navigator.share({ title: username, url });
                return;
            }
            await navigator.clipboard.writeText(url);
            toast.success(t('page.linkCopied'), TOAST_OPTIONS);
        } catch (error) {
            // They closed the share sheet.
            if (error instanceof DOMException && error.name === 'AbortError') {
                return;
            }
            toast.error(t('page.copyFailed'), TOAST_OPTIONS);
        }
    };

    return (
        <Button
            variant="outlined"
            color="inherit"
            startIcon={<IosShare />}
            onClick={() => void onShare()}
            sx={{ flex: { xs: 1, sm: 'none' } }}
        >
            {t('page.share')}
        </Button>
    );
};

const MoreOptions = ({ username }: { username: string }) => {
    const { t } = useTranslation(['publicProfile', 'common']);
    const { isAuthenticated } = useAuth();
    const menuId = useId();
    const buttonRef = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const [reporting, setReporting] = useState(false);
    const [reported, setReported] = useState(false);

    return (
        <>
            <Button
                ref={buttonRef}
                variant="outlined"
                color="inherit"
                aria-label={t('page.moreOptions')}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                onClick={() => setOpen(true)}
                sx={{ minWidth: '2.75rem', px: 1 }}
            >
                <MoreHoriz />
            </Button>
            <Menu
                id={menuId}
                anchorEl={buttonRef.current}
                open={open}
                onClose={() => setOpen(false)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                MenuListProps={{ 'aria-label': t('page.moreOptions') }}
            >
                {isAuthenticated ? (
                    <MenuItem
                        disabled={reported}
                        onClick={() => {
                            setOpen(false);
                            setReporting(true);
                        }}
                    >
                        <ListItemIcon>
                            {reported ? <Flag /> : <OutlinedFlag />}
                        </ListItemIcon>
                        {reported
                            ? t('common:report.reported')
                            : t('report.action')}
                    </MenuItem>
                ) : (
                    <MenuItem
                        component={RouterLink}
                        to="/login"
                        state={{ from: profilePath(username) }}
                    >
                        <ListItemIcon>
                            <OutlinedFlag />
                        </ListItemIcon>
                        {t('report.action')}
                    </MenuItem>
                )}
            </Menu>
            <MountOnFirstOpen open={reporting}>
                <ReportProfileDialog
                    open={reporting}
                    username={username}
                    onClose={() => setReporting(false)}
                    onReported={() => setReported(true)}
                    // The menu item that opened it is gone by now.
                    onExited={() => buttonRef.current?.focus()}
                />
            </MountOnFirstOpen>
        </>
    );
};

type Props = { profile: PublicProfile; isOwn: boolean };

const ProfileHeader = ({ profile, isOwn }: Props) => {
    const { t } = useTranslation(['publicProfile', 'common']);
    const { username, about, favoriteSubject, favoritePasta, setCount } =
        profile;

    const facts = [
        favoriteSubject && {
            label: t('facts.subject'),
            value: t(`common:subjects.${favoriteSubject}`),
        },
        favoritePasta && {
            label: t('facts.pasta'),
            value: (
                <>
                    <PastaShape name={favoritePasta} size="1.75rem" />
                    {t(`common:landing.pasta.${favoritePasta}`)}
                </>
            ),
        },
        setCount > 0 && { label: t('facts.publicSets'), value: setCount },
    ].filter((fact) => !!fact);

    return (
        <Box
            sx={{
                display: 'grid',
                columnGap: { xs: '0.875rem', sm: '1.125rem', lg: '1.5rem' },
                rowGap: { xs: '0.75rem', sm: '0.375rem' },
                alignItems: 'center',
                gridTemplateColumns: {
                    xs: 'auto minmax(0, 1fr)',
                    sm: 'auto minmax(0, 1fr) auto',
                },
                gridTemplateAreas: {
                    xs: '"avatar name" "text text" "actions actions"',
                    sm: '"avatar name actions" "avatar text text"',
                },
            }}
        >
            <PublicAvatar
                username={username}
                hasAvatar={profile.hasAvatar}
                sx={{
                    gridArea: 'avatar',
                    alignSelf: { xs: 'center', sm: 'start' },
                    width: { xs: '4.5rem', sm: '5.5rem', lg: '7.25rem' },
                    height: { xs: '4.5rem', sm: '5.5rem', lg: '7.25rem' },
                    fontSize: { xs: '2.25rem', lg: '3.5rem' },
                    border: '3px solid',
                    borderColor: 'text.primary',
                    boxSizing: 'border-box',
                }}
            />
            <Typography
                component="h1"
                sx={(theme) => {
                    const long = username.length > 20;
                    return {
                        gridArea: 'name',
                        alignSelf: { xs: 'center', sm: 'end' },
                        fontFamily: DISPLAY_FONT,
                        fontWeight: 400,
                        lineHeight: 1.1,
                        overflowWrap: 'anywhere',
                        fontSize: {
                            xs: `${(long ? 1.625 : 2) * fontScale(theme)}rem`,
                            sm: `${2.625 * fontScale(theme)}rem`,
                        },
                    };
                }}
            >
                {username}
            </Typography>
            <Box
                sx={{
                    gridArea: 'text',
                    alignSelf: 'start',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: { xs: '0.75rem', sm: '0.375rem' },
                    // Nothing to hold apart from the rows around it.
                    '&:empty': { display: 'none' },
                }}
            >
                {about && (
                    <Typography
                        sx={{
                            maxWidth: '42.5rem',
                            overflowWrap: 'anywhere',
                            whiteSpace: 'pre-line',
                        }}
                    >
                        {about}
                    </Typography>
                )}
                {facts.length > 0 && (
                    <Box
                        component="dl"
                        sx={{
                            m: 0,
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: { xs: '0.125rem 1.5rem', sm: '0.125rem 2rem' },
                        }}
                    >
                        {facts.map(({ label, value }) => (
                            <Box
                                key={label}
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 1,
                                    minHeight: '2rem',
                                }}
                            >
                                <Typography
                                    component="dt"
                                    color="text.secondary"
                                >
                                    {label}
                                </Typography>
                                <Typography
                                    component="dd"
                                    sx={{
                                        m: 0,
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 0.75,
                                        fontWeight: 600,
                                        '--pasta-bg': (theme) =>
                                            theme.palette.background.default,
                                    }}
                                >
                                    {value}
                                </Typography>
                            </Box>
                        ))}
                    </Box>
                )}
            </Box>
            <Box
                sx={{
                    gridArea: 'actions',
                    alignSelf: 'start',
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 1,
                    '& .MuiButton-root': { minHeight: '2.75rem' },
                }}
            >
                {isOwn && (
                    <Button
                        component={RouterLink}
                        to={PUBLIC_PROFILE_SETTINGS}
                        variant="outlined"
                        color="inherit"
                        startIcon={<EditOutlined />}
                        sx={{ flex: { xs: 1, sm: 'none' } }}
                    >
                        {t('page.edit')}
                    </Button>
                )}
                <ShareButton username={username} />
                {!isOwn && <MoreOptions username={username} />}
            </Box>
        </Box>
    );
};

export default ProfileHeader;
