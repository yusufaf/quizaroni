import {
    Alert,
    Button,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Stack,
} from '@mui/material';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    type SocialProvider,
    startSocialSignIn,
} from 'shared/auth/session/sessionClient';
import { useSession } from 'shared/auth/session/SessionProvider';
import PasswordField from 'shared/components/PasswordField/PasswordField';
import {
    errorCodeOf,
    useDeleteUser,
    useUserDeletionInfo,
} from 'state/api/adminAPI';
import { isHttpStatus } from 'state/api/apiClient';
import { useAuthProviders } from 'state/api/authProvidersAPI';
import { ownerLabel } from './ownerLabel';

const NAMESPACES = ['admin', 'common', 'profile'] as const;

const PROVIDER_LABELS: Record<SocialProvider, string> = {
    google: 'Google',
    github: 'GitHub',
};

type ErrorKey =
    | 'wrongPassword'
    | 'sessionExpired'
    | 'rateLimited'
    | 'reauthFailed'
    | 'adminAccount'
    | 'notFound'
    | 'failed';

const errorKeyOf = (err: unknown): ErrorKey => {
    const code = errorCodeOf(err);
    if (code === 'INVALID_PASSWORD') return 'wrongPassword';
    if (code === 'SESSION_EXPIRED') return 'sessionExpired';
    if (code === 'ADMIN_ACCOUNT') return 'adminAccount';
    if (isHttpStatus(err, 404)) return 'notFound';
    if (isHttpStatus(err, 429)) return 'rateLimited';
    return 'failed';
};

type Props = {
    open: boolean;
    userId: string;
    reauthFailed?: boolean;
    onClose: () => void;
    onDeleted: (label: string) => void;
    onExited: () => void;
};

const DeleteUserDialog = ({
    open,
    userId,
    reauthFailed,
    onClose,
    onDeleted,
    onExited,
}: Props) => {
    const { t } = useTranslation(NAMESPACES);
    const { user: admin } = useSession();
    const {
        data: info,
        isFetching,
        error: loadError,
        refetch,
    } = useUserDeletionInfo(userId, open);
    const available = useAuthProviders();
    const deletion = useDeleteUser();
    const passwordRef = useRef<HTMLInputElement>(null);
    const [password, setPassword] = useState('');
    const [redirecting, setRedirecting] = useState(false);
    const [error, setError] = useState<ErrorKey | null>(
        reauthFailed ? 'reauthFailed' : null
    );

    const pending = deletion.isPending || redirecting;
    const label = info && ownerLabel(info);
    const needsPassword = info?.reauth === 'password';
    const refused = error === 'notFound' || error === 'adminAccount';
    const canConfirm =
        !!info &&
        !refused &&
        (needsPassword || info.recentSignInSecondsLeft > 0);
    const reauthProviders =
        info?.providers.filter((id) => available?.providers.includes(id)) ?? [];

    // The field is disabled while the request runs, so it can take focus only
    // once the answer has rendered.
    useEffect(() => {
        if (error === 'wrongPassword' && !pending && !isFetching) {
            passwordRef.current?.focus();
        }
    }, [error, pending, isFetching]);

    const close = () => {
        if (!pending) onClose();
    };

    const onSubmit = (e: FormEvent) => {
        e.preventDefault();
        if (!canConfirm || pending || !label) return;
        if (needsPassword && password === '') return;
        setError(null);
        deletion.mutate(
            { userId, ...(needsPassword && { password }) },
            {
                onSuccess: () => onDeleted(label),
                onError: (err) => {
                    const key = errorKeyOf(err);
                    setError(key);
                    setPassword('');
                    // How to confirm has changed, such as a password set in
                    // another tab.
                    if (
                        key === 'sessionExpired' ||
                        (key === 'wrongPassword' && !needsPassword)
                    ) {
                        void refetch();
                    }
                },
            }
        );
    };

    const reauthenticate = async (provider: SocialProvider) => {
        setRedirecting(true);
        setError(null);
        const back = `/admin?deleteUser=${encodeURIComponent(userId)}`;
        try {
            const url = await startSocialSignIn({
                provider,
                callbackURL: back,
                errorCallbackURL: back,
            });
            window.location.assign(url);
        } catch {
            setError('reauthFailed');
            setRedirecting(false);
        }
    };

    const errorText = (key: ErrorKey): string => {
        switch (key) {
            case 'adminAccount':
            case 'notFound':
            case 'failed':
                return t(`users.dialog.errors.${key}`);
            default:
                return t(`profile:deleteAccountDialog.errors.${key}`);
        }
    };

    const confirmation = () => {
        if (needsPassword) {
            return (
                <>
                    {/* Tells password managers whose password this is, so
                        they don't take the user search for the account. */}
                    <input
                        type="text"
                        name="username"
                        autoComplete="username"
                        value={admin?.email ?? ''}
                        readOnly
                        hidden
                    />
                    <PasswordField
                        fullWidth
                        size="small"
                        name="password"
                        autoComplete="current-password"
                        label={t('users.dialog.passwordLabel')}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        disabled={pending}
                        inputRef={passwordRef}
                    />
                </>
            );
        }
        if (canConfirm) {
            return (
                <DialogContentText>
                    {t('users.dialog.recentSignIn')}
                </DialogContentText>
            );
        }
        if (reauthProviders.length === 0) {
            return (
                <DialogContentText>
                    {t('users.dialog.reauthUnavailable')}
                </DialogContentText>
            );
        }
        return (
            <>
                <DialogContentText>
                    {t('users.dialog.reauthIntro')}
                </DialogContentText>
                {reauthProviders.map((provider) => (
                    <Button
                        key={provider}
                        variant="outlined"
                        disabled={pending}
                        onClick={() => void reauthenticate(provider)}
                    >
                        {t('profile:deleteAccountDialog.reauthButton', {
                            provider: PROVIDER_LABELS[provider],
                        })}
                    </Button>
                ))}
            </>
        );
    };

    const body = () => {
        if (isFetching) {
            return <CircularProgress sx={{ alignSelf: 'center' }} />;
        }
        if (!info) {
            const key = errorKeyOf(loadError);
            return (
                <Alert severity="error" role="alert">
                    {key === 'notFound' || key === 'adminAccount'
                        ? errorText(key)
                        : t('users.dialog.loadFailed')}
                </Alert>
            );
        }
        return (
            <>
                <DialogContentText>{t('users.dialog.intro')}</DialogContentText>
                {info.studysets > 0 && (
                    <DialogContentText>
                        {t('profile:deleteAccountDialog.studysetsDeleted', {
                            count: info.studysets,
                        })}
                        {info.publishedStudysets > 0 && (
                            <>
                                {' '}
                                {t(
                                    'profile:deleteAccountDialog.publishedDeleted',
                                    { count: info.publishedStudysets }
                                )}
                            </>
                        )}
                    </DialogContentText>
                )}
                {info.handedOverStudysets > 0 && (
                    <DialogContentText>
                        {t('users.dialog.handedOver', {
                            total: info.handedOverStudysets,
                        })}
                    </DialogContentText>
                )}
                {info.ownedClasses > 0 && (
                    <DialogContentText sx={{ fontWeight: 'bold' }}>
                        {t('users.dialog.classesDeleted', {
                            classes: info.ownedClasses,
                            students: info.classStudents,
                        })}
                    </DialogContentText>
                )}
                <DialogContentText>
                    {t('users.dialog.whatStays')}
                </DialogContentText>
                {!refused && confirmation()}
            </>
        );
    };

    return (
        <Dialog
            open={open}
            onClose={close}
            fullWidth
            maxWidth="xs"
            aria-labelledby="admin-delete-user-title"
            TransitionProps={{ onExited }}
        >
            <form onSubmit={onSubmit} noValidate>
                <DialogTitle
                    id="admin-delete-user-title"
                    sx={{ overflowWrap: 'anywhere' }}
                >
                    {label
                        ? t('users.dialog.title', { target: label })
                        : t('users.dialog.titleLoading')}
                </DialogTitle>
                <DialogContent>
                    <Stack spacing={2}>
                        {body()}
                        {error && !isFetching && (
                            <Alert severity="error" role="alert">
                                {errorText(error)}
                            </Alert>
                        )}
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={close} disabled={pending}>
                        {t('common:buttons.cancel')}
                    </Button>
                    {canConfirm && !isFetching && (
                        <Button
                            type="submit"
                            variant="contained"
                            color="error"
                            disabled={
                                pending || (needsPassword && password === '')
                            }
                        >
                            {deletion.isPending
                                ? t('profile:deleteAccountDialog.deleting')
                                : t('users.delete')}
                        </Button>
                    )}
                </DialogActions>
            </form>
        </Dialog>
    );
};

export default DeleteUserDialog;
