import { AddToDrive } from '@mui/icons-material';
import { Alert, Box, Button, Link, Typography } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { DATE_FORMATS, TIME_FORMATS } from 'shared/constants';
import type { User } from 'shared/types';
import { isHttpStatus } from 'state/api/apiClient';
import {
    useConnectDrive,
    useDisconnectDrive,
    useDriveBackup,
    useRunDriveBackup,
} from 'state/api/driveBackupAPI';
import { formatDateUsingPreferred } from 'utilities/general';
import { ActionHeader, ActionSection } from './ProfileStyles';

const RESULT_PARAM = 'drive';
const CONNECT_ERRORS = {
    cancelled: 'driveBackup.connectCancelled',
    expired: 'driveBackup.connectExpired',
    permission: 'driveBackup.connectPermission',
    failed: 'driveBackup.connectFailed',
} as const;
const PROBLEMS = {
    reconnect: 'driveBackup.problemReconnect',
    drive_full: 'driveBackup.problemDriveFull',
    too_large: 'driveBackup.problemTooLarge',
    stale: 'driveBackup.problemStale',
} as const;

const connectErrorOf = (result: string | null) =>
    result && Object.hasOwn(CONNECT_ERRORS, result)
        ? CONNECT_ERRORS[result as keyof typeof CONNECT_ERRORS]
        : null;

type Props = { userData: User };

// Connecting, running and ending the weekly backup to Google Drive. Renders
// nothing on a server that doesn't offer it.
const DriveBackupSection = ({ userData }: Props) => {
    const { t } = useTranslation('profile');
    const [searchParams, setSearchParams] = useSearchParams();
    // Set when Google has just sent the user back here.
    const [result, setResult] = useState(() => searchParams.get(RESULT_PARAM));
    // Whether to say how the backup went: only for one the user is waiting on.
    const [waiting, setWaiting] = useState(result === 'connected');
    const headingRef = useRef<HTMLHeadingElement>(null);

    const { data } = useDriveBackup();
    const connect = useConnectDrive();
    const run = useRunDriveBackup();
    const disconnect = useDisconnectDrive();
    const status = data?.enabled ? data : undefined;
    const shown = status !== undefined;

    useEffect(() => {
        if (!searchParams.has(RESULT_PARAM)) return;
        const rest = new URLSearchParams(searchParams);
        rest.delete(RESULT_PARAM);
        setSearchParams(rest, { replace: true });
    }, [searchParams, setSearchParams]);

    const cameBack = useRef(result !== null);
    useEffect(() => {
        if (!shown || !cameBack.current) return;
        cameBack.current = false;
        headingRef.current?.focus();
    }, [shown]);

    if (!status) return null;

    const { connected, email, lastSuccessAt, problem, running } = status;
    const connectError = connectErrorOf(result);
    const { preferredDateFormat, preferredTimeFormat } = userData.metadata;

    const handleConnect = async () => {
        if (connect.isPending) return;
        try {
            window.location.assign(await connect.mutateAsync());
        } catch {
            toast.error(t('driveBackup.connectFailed'));
        }
    };

    const handleRun = async () => {
        if (running || run.isPending) return;
        setResult(null);
        setWaiting(true);
        try {
            await run.mutateAsync();
        } catch (error) {
            setWaiting(false);
            toast.error(
                isHttpStatus(error, 429)
                    ? t('driveBackup.runLimited')
                    : t('driveBackup.runNotStarted')
            );
        }
    };

    const handleDisconnect = async () => {
        if (disconnect.isPending) return;
        setResult(null);
        setWaiting(false);
        try {
            await disconnect.mutateAsync();
            // The button that had focus is gone.
            headingRef.current?.focus();
            toast.success(t('driveBackup.disconnected'));
        } catch {
            toast.error(t('driveBackup.disconnectFailed'));
        }
    };

    const progress = () => {
        if (running || run.isPending) return t('driveBackup.running');
        if (!waiting || !connected) return '';
        // The alert says why, but it doesn't change when the same problem
        // comes back.
        if (problem) return t('driveBackup.runProblem');
        return status.retrying
            ? t('driveBackup.runFailed')
            : t('driveBackup.done');
    };

    const connectButton = (label: string) => (
        <Button
            variant="contained"
            onClick={handleConnect}
            aria-disabled={connect.isPending}
        >
            {label}
        </Button>
    );

    return (
        <ActionSection sx={{ width: '100%', maxWidth: '36rem' }}>
            <ActionHeader>
                <AddToDrive />
                <Typography
                    variant="h6"
                    component="h2"
                    ref={headingRef}
                    tabIndex={-1}
                >
                    {t('driveBackup.title')}
                </Typography>
            </ActionHeader>
            <Typography variant="body2">{t('driveBackup.intro')}</Typography>
            <Typography variant="body2">
                {t('driveBackup.notIncluded')}
            </Typography>

            {connectError && (
                <Alert severity="error" role="alert">
                    {t(connectError)}
                </Alert>
            )}
            {problem && (
                <Alert severity="warning" role="alert">
                    {t(PROBLEMS[problem])}
                </Alert>
            )}

            {connected && (
                <Box>
                    {(email || problem !== 'reconnect') && (
                        <Typography variant="body2">
                            {email
                                ? t('driveBackup.account', { email })
                                : t('driveBackup.accountUnknown')}
                        </Typography>
                    )}
                    <Typography variant="body2">
                        {lastSuccessAt
                            ? t('driveBackup.last', {
                                  date: formatDateUsingPreferred(
                                      lastSuccessAt,
                                      preferredDateFormat ?? DATE_FORMATS.MDY,
                                      preferredTimeFormat ??
                                          TIME_FORMATS.TWELVE_HOUR
                                  ),
                              })
                            : t('driveBackup.never')}
                    </Typography>
                </Box>
            )}

            <Typography variant="body2" role="status">
                {progress()}
            </Typography>

            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {!connected && connectButton(t('driveBackup.connect'))}
                {connected &&
                    (problem === 'reconnect' ? (
                        connectButton(t('driveBackup.reconnect'))
                    ) : (
                        <Button
                            variant="contained"
                            onClick={handleRun}
                            aria-disabled={running || run.isPending}
                        >
                            {t('driveBackup.run')}
                        </Button>
                    ))}
                {connected && (
                    <Button variant="outlined" onClick={handleDisconnect}>
                        {t('driveBackup.disconnect')}
                    </Button>
                )}
            </Box>

            {connected && (
                <Typography variant="body2" color="text.secondary">
                    {t('driveBackup.disconnectNote')}{' '}
                    <Link
                        href="https://myaccount.google.com/connections"
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        {t('driveBackup.googleAccess')}
                    </Link>
                </Typography>
            )}
            <Typography variant="body2" color="text.secondary">
                {t('driveBackup.restoreNote')}{' '}
                <Link component={RouterLink} to="/import">
                    {t('driveBackup.restoreLink')}
                </Link>
            </Typography>
        </ActionSection>
    );
};

export default DriveBackupSection;
