import { FormEvent, useState } from 'react';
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
import { useSession } from 'shared/auth/session/SessionProvider';
import OrgBrand from 'shared/components/OrgBrand/OrgBrand';
import PasswordField from 'shared/components/PasswordField/PasswordField';
import useBrowserTitle from 'hooks/useBrowserTitle';
import { useBranding } from 'state/api/brandingAPI';
import { authErrorMessage } from './authErrorMessage';
import SignedInRedirect from './SignedInRedirect';
import SocialSignIn from './SocialSignIn';
import { useOAuthError } from './useOAuthError';
import { LoginContainer, LoginPageContainer, LoginTitle } from './LoginStyles';

const LoginForm = () => {
    const { t } = useTranslation(['auth', 'common']);
    useBrowserTitle(t('common:pageTitles.login'));
    const { isAuthenticated, signIn } = useSession();
    const location = useLocation();
    const [searchParams] = useSearchParams();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [pending, setPending] = useState(false);
    const hasOrg = useBranding().name !== null;
    const oauthError = useOAuthError(t);
    const [error, setError] = useState<string | null>(oauthError);

    if (isAuthenticated && !pending) return <SignedInRedirect />;

    const onSubmit = async (event: FormEvent) => {
        event.preventDefault();
        setPending(true);
        setError(null);
        try {
            await signIn({ email: email.trim(), password });
        } catch (err) {
            setError(authErrorMessage(err, t));
            setPending(false);
        }
    };

    return (
        <LoginPageContainer>
            {isAuthenticated && <SignedInRedirect />}
            <Paper elevation={6}>
                <LoginContainer>
                    <OrgBrand nameId="login-org" sx={{ mb: 2 }} />
                    <LoginTitle variant="h5" as="h1" id="login-title">
                        {t('login.title')}
                    </LoginTitle>
                    {location.state?.notice === 'passwordReset' && (
                        <Alert severity="success" role="status" sx={{ mt: 2 }}>
                            {t('login.passwordResetNotice')}
                        </Alert>
                    )}
                    {searchParams.get('accountDeleted') === '1' && (
                        <Alert severity="success" role="status" sx={{ mt: 2 }}>
                            {t('login.accountDeletedNotice')}
                        </Alert>
                    )}
                    {error && (
                        <Alert severity="error" role="alert" sx={{ mt: 2 }}>
                            {error}
                        </Alert>
                    )}
                    <SocialSignIn mode="login" onError={setError} />
                    <Box
                        component="form"
                        // The email field takes focus on load, past the
                        // title and the organization.
                        aria-labelledby={
                            hasOrg ? 'login-title login-org' : 'login-title'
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
                        <TextField
                            id="login-email"
                            label={t('fields.emailOrUsername')}
                            type="text"
                            autoComplete="username"
                            required
                            autoFocus
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                        />
                        <PasswordField
                            id="login-password"
                            label={t('fields.password')}
                            autoComplete="current-password"
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                        />
                        <Typography variant="body2">
                            <Link component={RouterLink} to="/forgot-password">
                                {t('login.forgotLink')}
                            </Link>
                        </Typography>
                        <Button
                            type="submit"
                            variant="contained"
                            disabled={pending}
                        >
                            {t('login.submit')}
                        </Button>
                        <Typography variant="body2">
                            {t('login.noAccount')}{' '}
                            <Link
                                component={RouterLink}
                                to="/signUp"
                                state={location.state}
                            >
                                {t('login.signUpLink')}
                            </Link>
                        </Typography>
                    </Box>
                </LoginContainer>
            </Paper>
        </LoginPageContainer>
    );
};

export default LoginForm;
