import { useRef, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Chip,
    Paper,
    Stack,
    Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import AuthorLink from 'shared/components/AuthorLink/AuthorLink';
import {
    errorCodeOf,
    type ReportedProfile,
    useDismissProfileReports,
    useRemoveUsername,
    useReportedProfiles,
    useTakeDownProfile,
} from 'state/api/adminAPI';
import RemoveUsernameDialog from './RemoveUsernameDialog';
import { type RemovableUsername, removableUsername } from './removableUsername';

const NAMESPACES = ['admin', 'common'] as const;

const nameOf = ({ user }: ReportedProfile) =>
    user.username === null ? user.name : `@${user.username}`;

const Version = ({
    username,
    about,
}: {
    username: string | null;
    about: string;
}) => {
    const { t } = useTranslation('admin');
    return (
        <Typography
            component="dd"
            variant="body2"
            sx={{ m: 0, overflowWrap: 'anywhere' }}
        >
            {username === null
                ? t('profileReports.noUsername')
                : `@${username}`}
            <br />
            {about || t('profileReports.noAbout')}
        </Typography>
    );
};

type ItemProps = {
    report: ReportedProfile;
    busy: boolean;
    onTakeDown: () => void;
    onRemoveUsername: (target: RemovableUsername, button: HTMLElement) => void;
    onDismiss: () => void;
};

const ReportedProfileItem = ({
    report,
    busy,
    onTakeDown,
    onRemoveUsername,
    onDismiss,
}: ItemProps) => {
    const { t } = useTranslation(NAMESPACES);
    const { user, profile } = report;
    const name = nameOf(report);
    const removable = user.isAdmin ? null : removableUsername(user);

    return (
        <Paper variant="outlined" sx={{ p: 2 }} component="li">
            <Stack spacing={1}>
                <Stack
                    direction="row"
                    spacing={1}
                    alignItems="center"
                    flexWrap="wrap"
                    useFlexGap
                >
                    <Typography
                        variant="subtitle1"
                        component="h3"
                        sx={{ overflowWrap: 'anywhere' }}
                    >
                        {profile.enabled &&
                        !profile.takenDown &&
                        user.username !== null ? (
                            <AuthorLink username={user.username}>
                                {name}
                            </AuthorLink>
                        ) : (
                            name
                        )}
                    </Typography>
                    {!profile.enabled && (
                        <Chip
                            size="small"
                            label={t('profileReports.turnedOff')}
                        />
                    )}
                </Stack>
                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ overflowWrap: 'anywhere' }}
                >
                    {[user.name, user.email].filter(Boolean).join(' · ')}
                </Typography>
                <Typography variant="body2">
                    {t('reports.summary', {
                        count: report.reportCount,
                        date: new Date(
                            report.latestReportedAt
                        ).toLocaleString(),
                    })}
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {report.reasons.map(({ reason, count }) => (
                        <Chip
                            key={reason}
                            size="small"
                            variant="outlined"
                            label={`${t(`common:report.reasons.${reason}`)} · ${count}`}
                        />
                    ))}
                </Stack>
                {report.details.length > 0 && (
                    <Stack
                        component="ul"
                        spacing={1}
                        aria-label={t('reports.details')}
                        sx={{ m: 0, pl: 3 }}
                    >
                        {report.details.map(({ text, createdAt }, i) => (
                            <Typography
                                key={`${createdAt}-${i}`}
                                component="li"
                                variant="body2"
                                sx={{
                                    overflowWrap: 'anywhere',
                                    whiteSpace: 'pre-wrap',
                                }}
                            >
                                {text}
                            </Typography>
                        ))}
                    </Stack>
                )}
                <Box
                    component="dl"
                    sx={{
                        m: 0,
                        display: 'grid',
                        gridTemplateColumns: {
                            xs: 'minmax(0, 1fr)',
                            sm: 'repeat(2, minmax(0, 1fr))',
                        },
                        gap: 2,
                    }}
                >
                    <Stack spacing={0.5}>
                        <Typography component="dt" variant="subtitle2">
                            {t('profileReports.whenReported')}
                        </Typography>
                        {report.reported.map((version) => (
                            <Version
                                key={`${version.username} ${version.about}`}
                                {...version}
                            />
                        ))}
                    </Stack>
                    <Stack spacing={0.5}>
                        <Typography component="dt" variant="subtitle2">
                            {t('profileReports.now')}
                        </Typography>
                        <Version
                            username={user.username}
                            about={profile.about}
                        />
                    </Stack>
                </Box>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {!profile.takenDown && (
                        <Button
                            size="small"
                            color="error"
                            disabled={busy}
                            onClick={onTakeDown}
                            aria-label={t('profileReports.takeDownFor', {
                                name,
                            })}
                        >
                            {t('profileReports.takeDown')}
                        </Button>
                    )}
                    {removable && (
                        <Button
                            size="small"
                            color="error"
                            disabled={busy}
                            onClick={(e) =>
                                onRemoveUsername(removable, e.currentTarget)
                            }
                            aria-label={t('profileReports.removeUsernameFor', {
                                name,
                            })}
                        >
                            {t('profileReports.removeUsername')}
                        </Button>
                    )}
                    <Button
                        size="small"
                        disabled={busy}
                        onClick={onDismiss}
                        aria-label={t('reports.dismissFor', { title: name })}
                    >
                        {t('reports.dismiss')}
                    </Button>
                </Stack>
            </Stack>
        </Paper>
    );
};

// Reports on public profiles (#936). Every action closes all of a profile's
// reports, so its item leaves the list. Most servers never have one, so the
// section shows up with the first.
const ReportedProfilesSection = () => {
    const { t } = useTranslation(NAMESPACES);
    const reports = useReportedProfiles();
    const takeDown = useTakeDownProfile();
    const removeUsername = useRemoveUsername();
    const dismiss = useDismissProfileReports();
    const decisions = [takeDown, removeUsername, dismiss];
    const busy = decisions.some((d) => d.isPending);
    const failed = decisions.find((d) => d.isError);

    const headingRef = useRef<HTMLHeadingElement>(null);
    const removeButtonRef = useRef<HTMLElement | null>(null);
    const [done, setDone] = useState('');
    // Kept until the dialog has faded out, so the name doesn't vanish early.
    const [target, setTarget] = useState<RemovableUsername | null>(null);
    const [confirming, setConfirming] = useState(false);

    const focusHeading = () => headingRef.current?.focus();
    const decide = (
        decision: typeof takeDown,
        { id, username }: { id: string; username: string | null },
        message: string,
        o: { onSuccess?: () => void; onSettled?: () => void }
    ) => {
        if (busy) return;
        setDone('');
        for (const d of decisions) d.reset();
        decision.mutate(
            { userId: id, username },
            {
                onSuccess: () => {
                    setDone(message);
                    o.onSuccess?.();
                },
                onSettled: o.onSettled,
            }
        );
    };

    const items = reports.data ?? [];
    const isEmpty = items.length === 0;
    // Another admin can empty the list while the dialog is open.
    if (isEmpty && !reports.isError && !done && !failed && !target) return null;

    return (
        <Stack
            spacing={2}
            component="section"
            aria-labelledby="admin-profile-reports"
        >
            <Typography
                variant="h5"
                component="h2"
                id="admin-profile-reports"
                ref={headingRef}
                tabIndex={-1}
                sx={{ outline: 'none' }}
            >
                {t('profileReports.title')}
            </Typography>
            <Typography variant="body2">{t('profileReports.intro')}</Typography>
            <Typography
                role="status"
                variant="body2"
                sx={{ overflowWrap: 'anywhere' }}
            >
                {done}
            </Typography>
            {failed && (
                <Alert severity="error" role="alert">
                    {t(
                        errorCodeOf(failed.error) === 'USERNAME_CHANGED'
                            ? 'profileReports.changed'
                            : 'reports.failed'
                    )}
                </Alert>
            )}
            {reports.isError ? (
                <Alert severity="error" role="alert">
                    {t('loadFailed')}
                </Alert>
            ) : isEmpty ? (
                <Typography>{t('profileReports.empty')}</Typography>
            ) : (
                <Stack
                    component="ul"
                    spacing={2}
                    sx={{ listStyle: 'none', p: 0, m: 0 }}
                >
                    {items.map((report) => {
                        const name = nameOf(report);
                        return (
                            <ReportedProfileItem
                                key={report.user.id}
                                report={report}
                                busy={busy}
                                onTakeDown={() =>
                                    decide(
                                        takeDown,
                                        report.user,
                                        t('profileReports.takenDown', { name }),
                                        { onSuccess: focusHeading }
                                    )
                                }
                                onRemoveUsername={(user, button) => {
                                    removeButtonRef.current = button;
                                    // onExited reads it; Cancel isn't a success.
                                    removeUsername.reset();
                                    setTarget(user);
                                    setConfirming(true);
                                }}
                                onDismiss={() =>
                                    decide(
                                        dismiss,
                                        report.user,
                                        t('reports.dismissed', { title: name }),
                                        { onSuccess: focusHeading }
                                    )
                                }
                            />
                        );
                    })}
                </Stack>
            )}
            {target && (
                <RemoveUsernameDialog
                    open={confirming}
                    username={target.username}
                    email={target.email}
                    busy={busy}
                    onClose={() => setConfirming(false)}
                    onConfirm={() =>
                        decide(
                            removeUsername,
                            target,
                            t('profileReports.usernameRemoved', {
                                name: `@${target.username}`,
                            }),
                            { onSettled: () => setConfirming(false) }
                        )
                    }
                    // After a success the button that opened it is gone, and
                    // after a failure it was still disabled when MUI tried it.
                    onExited={() => {
                        if (removeUsername.isSuccess) focusHeading();
                        else removeButtonRef.current?.focus();
                        setTarget(null);
                    }}
                />
            )}
        </Stack>
    );
};

export default ReportedProfilesSection;
