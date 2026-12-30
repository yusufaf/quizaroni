import { FormEvent, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Alert, Box, Button, Paper, Typography } from '@mui/material';
import { useSession } from 'shared/auth/session/SessionProvider';
import PasswordField from 'shared/components/PasswordField/PasswordField';
import { toReturnPath } from 'shared/utilities/returnPath';
import OrgBrand from 'shared/components/OrgBrand/OrgBrand';
import useBrowserTitle from 'hooks/useBrowserTitle';
import { authErrorMessage } from 'views/Login/authErrorMessage';
import {
    LoginContainer,
    LoginPageContainer,
    LoginTitle,
} from 'views/Login/LoginStyles';
import { passwordLengthOk } from 'views/Login/passwordRules';

type FieldErrors = Partial<Record<'password' | 'confirm', string>>;

// Where a teacher-created account lands until its temporary password is
// changed (#275); any signed-in credential account can use it.
const ChangePasswordForm = () => {
    const { t } = useTranslation(['auth', 'common']);
    useBrowserTitle(t('common:pageTitles.changePassword'));
    const { user, changePassword, signOut } = useSession();
    const location = useLocation();
    const navigate = useNavigate();
    const [current, setCurrent] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const onSubmit = async (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        const errors: FieldErrors = {};
        if (!passwordLengthOk(password)) {
            errors.password = t('errors.passwordLength');
        }
        if (confirm !== password) errors.confirm = t('errors.passwordMismatch');
        setFieldErrors(errors);
        if (Object.keys(errors).length > 0) return;
        setPending(true);
        try {
            await changePassword({
                currentPassword: current,
                newPassword: password,
            });
            void navigate(toReturnPath(location.state?.from) ?? '/', {
                replace: true,
            });
        } catch (err) {
            setError(authErrorMessage(err, t));
            setPending(false);
        }
    };

    return (
        <LoginPageContainer>
            <Paper elevation={6}>
                <LoginContainer>
                    <OrgBrand sx={{ mb: 2 }} />
                    <LoginTitle variant="h5" as="h1">
                        {t('changePassword.title')}
                    </LoginTitle>
                    {user?.mustChangePassword && (
                        <Typography variant="body2" sx={{ mt: 1 }}>
                            {t('changePassword.intro')}
                        </Typography>
                    )}
                    <Box
                        component="form"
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
                        {error && (
                            <Alert severity="error" role="alert">
                                {error}
                            </Alert>
                        )}
                        <PasswordField
                            id="change-current"
                            label={t('changePassword.current')}
                            autoComplete="current-password"
                            required
                            autoFocus
                            value={current}
                            onChange={(e) => setCurrent(e.target.value)}
                        />
                        <PasswordField
                            id="change-new"
                            label={t('changePassword.new')}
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
                            id="change-confirm"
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
                            {t('changePassword.submit')}
                        </Button>
                        <Button
                            variant="text"
                            onClick={() => void signOut()}
                            disabled={pending}
                        >
                            {t('changePassword.signOut')}
                        </Button>
                    </Box>
                </LoginContainer>
            </Paper>
        </LoginPageContainer>
    );
};

export default ChangePasswordForm;
