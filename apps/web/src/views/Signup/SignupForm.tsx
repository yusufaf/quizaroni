import { FormEvent, useEffect, useRef, useState } from 'react';
import {
    Link as RouterLink,
    useLocation,
    useSearchParams,
} from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
    Alert,
    Box,
    Button,
    Link,
    Paper,
    TextField,
    Typography,
} from '@mui/material';
import { AuthRequestError } from 'shared/auth/session/sessionClient';
import { useSession } from 'shared/auth/session/SessionProvider';
import OrgBrand from 'shared/components/OrgBrand/OrgBrand';
import PasswordField from 'shared/components/PasswordField/PasswordField';
import useBrowserTitle from 'hooks/useBrowserTitle';
import { useAgeCheck } from 'state/api/authProvidersAPI';
import { useBranding } from 'state/api/brandingAPI';
import { authErrorMessage } from 'views/Login/authErrorMessage';
import SignedInRedirect from 'views/Login/SignedInRedirect';
import SocialSignIn from 'views/Login/SocialSignIn';
import { useOAuthError } from 'views/Login/useOAuthError';
import {
    LoginContainer as SignupContainer,
    LoginPageContainer as SignupPageContainer,
    LoginTitle as SignupTitle,
} from 'views/Login/LoginStyles';
import { passwordLengthOk } from 'views/Login/passwordRules';
import { trackEvent } from '../../analytics/events';
import { signupSource } from '../../analytics/signupMarker';
import BirthDateQuestion from './BirthDateQuestion';

const NAME_MAX = 100;

type FieldErrors = Partial<Record<'name' | 'password' | 'confirm', string>>;

const SignupForm = () => {
    const { t } = useTranslation(['auth', 'common']);
    useBrowserTitle(t('common:pageTitles.signUp'));
    const branding = useBranding();
    const { isAuthenticated, signUp } = useSession();
    const location = useLocation();
    const [params] = useSearchParams();
    const inviteToken = params.get('invite') || undefined;
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
    const [pending, setPending] = useState(false);
    const oauthError = useOAuthError(t);
    const [error, setError] = useState<string | null>(oauthError);
    const ageCheck = useAgeCheck();
    const [answered, setAnswered] = useState(false);
    const refusalRef = useRef<HTMLDivElement>(null);
    const refused = ageCheck.status === 'failed';
    const showForm =
        ageCheck.status === 'off' || ageCheck.status === 'passed';

    // The button that had focus is gone once the answer is refused.
    useEffect(() => {
        if (refused && answered) refusalRef.current?.focus();
    }, [refused, answered]);

    if (isAuthenticated && !pending) return <SignedInRedirect />;

    const validate = (): FieldErrors => {
        const errors: FieldErrors = {};
        const trimmed = name.trim();
        if (trimmed.length < 1 || trimmed.length > NAME_MAX) {
            errors.name = t('errors.nameRequired');
        }
        if (!passwordLengthOk(password)) {
            errors.password = t('errors.passwordLength');
        }
        if (confirm !== password) errors.confirm = t('errors.passwordMismatch');
        return errors;
    };

    const hasOrg = branding.name !== null;

    const onAnswered = async (passed: boolean) => {
        setError(null);
        setAnswered(true);
        await ageCheck.record(passed);
    };

    const onSubmit = async (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        const errors = validate();
        setFieldErrors(errors);
        if (Object.keys(errors).length > 0) return;
        setPending(true);
        try {
            await signUp({
                name: name.trim(),
                email: email.trim(),
                password,
                ...(inviteToken ? { inviteToken } : {}),
            });
            trackEvent('signup', {
                method: 'email',
                source: signupSource(location.state?.from),
            });
        } catch (err) {
            setError(authErrorMessage(err, t));
            setPending(false);
            // The pass ran out while the form was open: ask again.
            if (
                err instanceof AuthRequestError &&
                err.code === 'AGE_CHECK_REQUIRED'
            ) {
                void ageCheck.refresh();
            }
        }
    };

    const loginLine = (
        <Typography variant="body2" sx={{ mt: 2 }}>
            {t('signup.haveAccount')}{' '}
            <Link component={RouterLink} to="/login" state={location.state}>
                {t('signup.loginLink')}
            </Link>
        </Typography>
    );

    return (
        <SignupPageContainer>
            {isAuthenticated && <SignedInRedirect />}
            <Paper elevation={6}>
                <SignupContainer>
                    <OrgBrand nameId="signup-org" sx={{ mb: 2 }} />
                    <SignupTitle variant="h5" as="h1" id="signup-title">
                        {t('signup.title')}
                    </SignupTitle>
                    {error && !refused && (
                        <Alert severity="error" role="alert" sx={{ mt: 2 }}>
                            {error}
                        </Alert>
                    )}
                    {refused && (
                        <Alert
                            ref={refusalRef}
                            severity="error"
                            tabIndex={-1}
                            sx={{ mt: 2 }}
                        >
                            {t('signup.refused')}
                        </Alert>
                    )}
                    {ageCheck.status === 'needed' && (
                        <BirthDateQuestion
                            onAnswered={onAnswered}
                            onError={setError}
                        />
                    )}
                    {showForm && (
                        <>
                            {!inviteToken && (
                                <SocialSignIn mode="signup" onError={setError} />
                            )}
                            <Box
                                component="form"
                                // The name field takes focus on load, past
                                // the title and the organization.
                                aria-labelledby={
                                    hasOrg
                                        ? 'signup-title signup-org'
                                        : 'signup-title'
                                }
                                noValidate
                                onSubmit={onSubmit}
                                sx={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: 2,
                                    mt: 2,
                                    minWidth: { sm: 360 },
                                }}
                            >
                                {inviteToken && (
                                    <Alert severity="info">
                                        {t('signup.inviteNotice')}
                                    </Alert>
                                )}
                                <TextField
                                    id="signup-name"
                                    label={t('fields.name')}
                                    autoComplete="name"
                                    required
                                    autoFocus
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    error={Boolean(fieldErrors.name)}
                                    helperText={fieldErrors.name}
                                />
                                <TextField
                                    id="signup-email"
                                    label={t('fields.email')}
                                    type="email"
                                    autoComplete="email"
                                    required
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                />
                                <PasswordField
                                    id="signup-password"
                                    label={t('fields.password')}
                                    autoComplete="new-password"
                                    required
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    error={Boolean(fieldErrors.password)}
                                    helperText={
                                        fieldErrors.password ?? t('hints.password')
                                    }
                                />
                                <PasswordField
                                    id="signup-confirm"
                                    label={t('fields.confirmPassword')}
                                    autoComplete="new-password"
                                    required
                                    value={confirm}
                                    onChange={(e) => setConfirm(e.target.value)}
                                    error={Boolean(fieldErrors.confirm)}
                                    helperText={fieldErrors.confirm}
                                />
                                <Button
                                    type="submit"
                                    variant="contained"
                                    disabled={pending}
                                >
                                    {t('signup.submit')}
                                </Button>
                            </Box>
                        </>
                    )}
                    {loginLine}
                </SignupContainer>
            </Paper>
        </SignupPageContainer>
    );
};

export default SignupForm;
