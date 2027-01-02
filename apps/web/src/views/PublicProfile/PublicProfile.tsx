import { Alert, Box, Button, Skeleton, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { useAuth } from 'shared/auth/useAuth';
import { VisuallyHidden } from 'shared/components/VisuallyHidden/VisuallyHidden';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { useDisplayFont } from 'shared/hooks/useDisplayFont';
import { PUBLIC_PROFILE_SETTINGS } from 'shared/utilities/profilePaths';
import { isHttpStatus } from 'state/api/apiClient';
import {
    useOwnPublicProfile,
    useProfileSets,
    usePublicProfile,
} from 'state/api/publicProfileAPI';
import { useGetUser } from 'state/api/usersAPI';
import { fontScale } from 'views/ViewStudySet/layout';
import ProfileHeader from './ProfileHeader';
import ProfileSets from './ProfileSets';
import TrophyCase from './TrophyCase';

type MessageProps = {
    title: string;
    body: string;
    action: string;
    to: string;
};

const Message = ({ title, body, action, to }: MessageProps) => {
    const displayFont = useDisplayFont();

    return (
        <Box
            sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 2,
                maxWidth: '35rem',
                py: { xs: 1, sm: 3 },
            }}
        >
            <Typography
                component="h1"
                sx={(theme) => ({
                    ...displayFont,
                    lineHeight: 1.12,
                    fontSize: {
                        xs: `${2 * fontScale(theme)}rem`,
                        sm: `${2.625 * fontScale(theme)}rem`,
                    },
                })}
            >
                {title}
            </Typography>
            <Typography>{body}</Typography>
            <Button variant="contained" component={RouterLink} to={to}>
                {action}
            </Button>
        </Box>
    );
};

const Loading = () => {
    const { t } = useTranslation('publicProfile');
    return (
        <>
            <Box
                aria-hidden="true"
                sx={{ display: 'flex', alignItems: 'center', gap: 3 }}
            >
                <Skeleton
                    variant="circular"
                    sx={{
                        flex: 'none',
                        width: { xs: '4.5rem', lg: '7.25rem' },
                        height: { xs: '4.5rem', lg: '7.25rem' },
                    }}
                />
                <Box sx={{ flex: 1 }}>
                    <Skeleton width="40%" height="3rem" />
                    <Skeleton width="70%" />
                </Box>
            </Box>
            <Skeleton
                aria-hidden="true"
                variant="rectangular"
                height="12rem"
                sx={{ borderRadius: '0.75rem' }}
            />
            <VisuallyHidden role="status">{t('page.loading')}</VisuallyHidden>
        </>
    );
};

const PublicProfile = () => {
    const { t } = useTranslation(['publicProfile', 'explore']);
    const { username = '' } = useParams();
    const { isAuthenticated } = useAuth();
    const user = useGetUser({ enabled: isAuthenticated });
    const isOwn =
        isAuthenticated &&
        user.data?.user?.username?.toLowerCase() === username.toLowerCase();
    const { data: profile, error, refetch } = usePublicProfile(username);
    // ProfileSets shows these. Asked for here so they load at the same time.
    useProfileSets(username);
    // Even with a copy from before it was turned off.
    const isGone = isHttpStatus(error, 404);
    // Only someone's own page says why it isn't there.
    const own = useOwnPublicProfile({ enabled: isOwn && isGone });
    const isCheckingOwner =
        (isAuthenticated && user.isLoading) || own.isLoading;

    const whyGone = (): MessageProps => {
        const toSettings = {
            action: t('page.edit'),
            to: PUBLIC_PROFILE_SETTINGS,
        };
        const toExplore = { action: t('page.goExplore'), to: '/explore' };
        switch (isOwn ? own.data?.availability : undefined) {
            case 'ok':
                return {
                    title: t('page.offTitle'),
                    body: t('page.offBody'),
                    ...toSettings,
                    action: t('page.setUp'),
                };
            case 'taken_down':
                return {
                    title: t('settings.downTitle'),
                    body: t('settings.downBody'),
                    ...toSettings,
                };
            case 'made_by_teacher':
                return {
                    title: t('settings.cantTitle'),
                    body: t('settings.madeByTeacher'),
                    ...toExplore,
                };
            case 'teachers_only':
                return {
                    title: t('settings.cantTitle'),
                    body: t('settings.teachersOnly'),
                    ...toExplore,
                };
            default:
                return {
                    title: t('page.goneTitle'),
                    body: t('page.goneBody'),
                    ...toExplore,
                };
        }
    };
    const gone = isGone && !isCheckingOwner ? whyGone() : undefined;
    useBrowserTitle(gone?.title ?? profile?.username ?? username);

    const body = () => {
        if (gone) return <Message {...gone} />;
        if (isGone) return <Loading />;
        if (profile) {
            const hasTrophies = profile.pinnedSets.length > 0;
            const others = profile.setCount - profile.pinnedSets.length;
            return (
                <>
                    <ProfileHeader
                        key={profile.username}
                        profile={profile}
                        isOwn={isOwn}
                    />
                    {hasTrophies && (
                        <TrophyCase
                            username={profile.username}
                            sets={profile.pinnedSets}
                            canSave={!isOwn}
                        />
                    )}
                    {(others > 0 || !hasTrophies) && (
                        <ProfileSets
                            username={profile.username}
                            count={others}
                            hasTrophies={hasTrophies}
                            canSave={!isOwn}
                        />
                    )}
                </>
            );
        }
        if (error) {
            return (
                <Alert
                    severity="error"
                    role="alert"
                    action={
                        <Button
                            color="inherit"
                            size="small"
                            onClick={() => void refetch()}
                        >
                            {t('explore:community.retry')}
                        </Button>
                    }
                >
                    {t('page.error')}
                </Alert>
            );
        }
        return <Loading />;
    };

    return (
        <Box
            sx={{
                display: 'flex',
                flexDirection: 'column',
                gap: { xs: '1.375rem', sm: '1.5rem' },
                boxSizing: 'border-box',
                width: '100%',
                maxWidth: '90rem',
                mx: 'auto',
                pt: { xs: '1.125rem', sm: '1.5rem', lg: '1.75rem' },
                pb: { xs: '1.75rem', sm: '3rem' },
                px: { xs: '0.75rem', sm: '1.75rem', lg: '4rem' },
            }}
        >
            {body()}
        </Box>
    );
};

export default PublicProfile;
