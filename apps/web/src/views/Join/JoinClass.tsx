import { useEffect, useRef } from 'react';
import { Alert, Button, Container, Stack, Typography } from '@mui/material';
import {
    INVITE_TOKEN_PATTERN,
    normalizeJoinCode,
} from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import {
    Link as RouterLink,
    useLocation,
    useNavigate,
    useParams,
} from 'react-router-dom';
import { toast } from 'react-toastify';
import { providerName } from 'shared/auth/session/providers';
import { useSession } from 'shared/auth/session/SessionProvider';
import { LoadingIndicator } from 'shared/components';
import OrgBrand from 'shared/components/OrgBrand/OrgBrand';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { isHttpStatus } from 'state/api/apiClient';
import { useAuthProviders } from 'state/api/authProvidersAPI';
import {
    type JoinSource,
    useJoinClass,
    useJoinPreview,
} from 'state/api/classesAPI';
import { useClassesEnabled } from 'state/api/teacherAPI';
import NotFound from 'views/NotFound/NotFound';

const Page = ({ children }: { children: React.ReactNode }) => (
    <Container maxWidth="sm" sx={{ py: 6 }}>
        <Stack spacing={2}>
            <OrgBrand />
            {children}
        </Stack>
    </Container>
);

const sourceFrom = (params: {
    code?: string;
    token?: string;
}): JoinSource | null => {
    if (params.token !== undefined) {
        return INVITE_TOKEN_PATTERN.test(params.token)
            ? { kind: 'invite', token: params.token }
            : null;
    }
    const code = normalizeJoinCode(params.code ?? '');
    return code === null ? null : { kind: 'code', code };
};

// Sign-up and log-in come back here with joinClass set.
const SignInButtons = () => {
    const { t } = useTranslation();
    const location = useLocation();
    const providers = useAuthProviders();
    const state = { from: location.pathname, joinClass: true };
    return (
        <>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                {providers?.registrationOpen && (
                    <Button
                        variant="contained"
                        component={RouterLink}
                        to="/signUp"
                        state={state}
                    >
                        {t('classes.join.signUp')}
                    </Button>
                )}
                <Button
                    variant={
                        providers?.registrationOpen ? 'outlined' : 'contained'
                    }
                    component={RouterLink}
                    to="/login"
                    state={state}
                >
                    {t('classes.join.logIn')}
                </Button>
            </Stack>
            {providers && !providers.registrationOpen && (
                <Typography variant="body2" color="text.secondary">
                    {providers.oidcSignUp
                        ? t('classes.join.oidcSignUp', {
                              provider: providerName('oidc', providers),
                          })
                        : t('classes.join.inviteOnly')}
                </Typography>
            )}
        </>
    );
};

// Public: a class join link or invite link shows the class before sign-up.
// Signing up or in from here comes back with joinClass set, and the join then
// happens once.
const JoinClass = () => {
    const { t } = useTranslation();
    const params = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const isInvite = params.token !== undefined;
    const source = sourceFrom(params);
    const { isAuthenticated } = useSession();
    const classesEnabled = useClassesEnabled();
    const preview = useJoinPreview(source);
    const join = useJoinClass();
    const autoJoined = useRef(false);
    useBrowserTitle(t('pageTitles.joinClass'));

    const runJoin = async (from: JoinSource) => {
        try {
            const result = await join.mutateAsync(from);
            toast.success(t('classes.join.joined', { name: result.name }));
            navigate(`/classes/${result.classId}`, { replace: true });
        } catch {
            // Shown from join.error below.
        }
    };

    const wantsAutoJoin = location.state?.joinClass === true;
    const readyToJoin =
        isAuthenticated && source !== null && preview.data?.classId === null;
    useEffect(() => {
        if (!wantsAutoJoin || !readyToJoin || autoJoined.current || !source) {
            return;
        }
        autoJoined.current = true;
        void runJoin(source);
        // runJoin and source are recreated each render; the ref keeps this to
        // one call.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wantsAutoJoin, readyToJoin]);

    const missing =
        source === null ||
        (preview.isError && isHttpStatus(preview.error, 404));
    if (missing) {
        if (isAuthenticated && classesEnabled) {
            return (
                <Page>
                    <Alert severity="warning">
                        {isInvite
                            ? t('classes.join.inviteInvalid')
                            : t('classes.join.noMatch')}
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
    // A shared address used up the anonymous budget; signing in moves the
    // check onto this person's own limits.
    if (
        preview.isError &&
        !isAuthenticated &&
        isHttpStatus(preview.error, 429)
    ) {
        return (
            <Page>
                <Alert severity="warning" role="alert">
                    {t('classes.join.tooManyAnonymous')}
                </Alert>
                <SignInButtons />
            </Page>
        );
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

    const { class: target, classId, role } = preview.data;
    const joinErrorText = (error: unknown) => {
        if (isHttpStatus(error, 429)) return t('classes.join.tooMany');
        if (isHttpStatus(error, 409)) return t('classes.join.notTeacher');
        return t('classes.join.failed');
    };
    const joinError = join.error ? joinErrorText(join.error) : null;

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
            {role === 'co_teacher' && (
                <Typography>{t('classes.join.coTeacherInvite')}</Typography>
            )}
            {joinError && (
                <Alert severity="error" role="alert">
                    {joinError}
                </Alert>
            )}
            {!isAuthenticated && (
                <>
                    <Typography>{t('classes.join.signInPrompt')}</Typography>
                    <SignInButtons />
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
            {isAuthenticated && classId === null && source !== null && (
                <Button
                    variant="contained"
                    onClick={() => void runJoin(source)}
                    disabled={join.isPending}
                >
                    {t('classes.join.submit')}
                </Button>
            )}
        </Page>
    );
};

export default JoinClass;
