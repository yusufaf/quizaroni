import { useEffect, useRef } from 'react';
import { Alert, Button, Container, Stack, Typography } from '@mui/material';
import { normalizeJoinCode } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import {
    Link as RouterLink,
    useLocation,
    useNavigate,
    useParams,
} from 'react-router-dom';
import { toast } from 'react-toastify';
import { useSession } from 'shared/auth/session/SessionProvider';
import { LoadingIndicator } from 'shared/components';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { isHttpStatus } from 'state/api/apiClient';
import { useAuthProviders } from 'state/api/authProvidersAPI';
import { useJoinClass, useJoinPreview } from 'state/api/classesAPI';
import { useClassesEnabled } from 'state/api/teacherAPI';
import NotFound from 'views/NotFound/NotFound';

const Page = ({ children }: { children: React.ReactNode }) => (
    <Container maxWidth="sm" sx={{ py: 6 }}>
        <Stack spacing={2}>{children}</Stack>
    </Container>
);

// Public: a class join link shows the class before sign-up. Signing up or in
// from here comes back with joinClass set, and the join then happens once.
const JoinClass = () => {
    const { t } = useTranslation();
    const params = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const code = normalizeJoinCode(params.code ?? '');
    const { isAuthenticated } = useSession();
    const providers = useAuthProviders();
    const classesEnabled = useClassesEnabled();
    const preview = useJoinPreview(code);
    const join = useJoinClass();
    const autoJoined = useRef(false);
    useBrowserTitle(t('pageTitles.joinClass'));

    const runJoin = async (joinCode: string) => {
        try {
            const result = await join.mutateAsync(joinCode);
            toast.success(t('classes.join.joined', { name: result.name }));
            navigate(`/classes/${result.classId}`, { replace: true });
        } catch {
            // Shown from join.error below.
        }
    };

    const wantsAutoJoin = location.state?.joinClass === true;
    const readyToJoin =
        isAuthenticated && code !== null && preview.data?.classId === null;
    useEffect(() => {
        if (!wantsAutoJoin || !readyToJoin || autoJoined.current || !code) {
            return;
        }
        autoJoined.current = true;
        void runJoin(code);
        // runJoin is recreated each render; the ref keeps this to one call.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wantsAutoJoin, readyToJoin, code]);

    const missing =
        code === null || (preview.isError && isHttpStatus(preview.error, 404));
    if (missing) {
        if (isAuthenticated && classesEnabled) {
            return (
                <Page>
                    <Alert severity="warning">
                        {t('classes.join.noMatch')}
                    </Alert>
                    <Button component={RouterLink} to="/classes">
                        {t('classes.join.backToClasses')}
                    </Button>
                </Page>
            );
        }
        // Anonymous, or the flag is off: the two look the same by design.
        return <NotFound />;
    }
    if (preview.isError) {
        return (
            <Page>
                <Alert severity="error" role="alert">
                    {isHttpStatus(preview.error, 429)
                        ? t('classes.join.tooMany')
                        : t('classes.join.loadFailed')}
                </Alert>
            </Page>
        );
    }
    if (preview.isPending) return <LoadingIndicator />;

    const { class: target, classId } = preview.data;
    const joinError = join.error
        ? isHttpStatus(join.error, 429)
            ? t('classes.join.tooMany')
            : t('classes.join.failed')
        : null;

    return (
        <Page>
            <Typography variant="h4" component="h1">
                {t('classes.join.title', { name: target.name })}
            </Typography>
            {target.teacherName && (
                <Typography color="text.secondary">
                    {t('classes.join.teacher', { name: target.teacherName })}
                </Typography>
            )}
            {joinError && (
                <Alert severity="error" role="alert">
                    {joinError}
                </Alert>
            )}
            {!isAuthenticated && (
                <>
                    <Typography>{t('classes.join.signInPrompt')}</Typography>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                        {providers?.registrationOpen && (
                            <Button
                                variant="contained"
                                component={RouterLink}
                                to="/signUp"
                                state={{
                                    from: location.pathname,
                                    joinClass: true,
                                }}
                            >
                                {t('classes.join.signUp')}
                            </Button>
                        )}
                        <Button
                            variant={
                                providers?.registrationOpen
                                    ? 'outlined'
                                    : 'contained'
                            }
                            component={RouterLink}
                            to="/login"
                            state={{
                                from: location.pathname,
                                joinClass: true,
                            }}
                        >
                            {t('classes.join.logIn')}
                        </Button>
                    </Stack>
                    {providers && !providers.registrationOpen && (
                        <Typography variant="body2" color="text.secondary">
                            {t('classes.join.inviteOnly')}
                        </Typography>
                    )}
                </>
            )}
            {isAuthenticated && classId !== null && (
                <>
                    <Typography>{t('classes.join.alreadyMember')}</Typography>
                    <Button
                        variant="contained"
                        component={RouterLink}
                        to={`/classes/${classId}`}
                    >
                        {t('classes.join.openClass')}
                    </Button>
                </>
            )}
            {isAuthenticated && classId === null && code !== null && (
                <Button
                    variant="contained"
                    onClick={() => void runJoin(code)}
                    disabled={join.isPending}
                >
                    {t('classes.join.submit')}
                </Button>
            )}
        </Page>
    );
};

export default JoinClass;
