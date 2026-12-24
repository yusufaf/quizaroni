import { useRef, useState } from 'react';
import {
    Alert,
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Link,
    Paper,
    Stack,
    Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import {
    type ReportedSet,
    useDismissReports,
    useHideOwnerSets,
    useHideReportedSet,
    useReportedSets,
    useUnpublishReportedSet,
} from 'state/api/adminAPI';
import { usePublishEnabled } from 'state/api/publishAPI';

const NAMESPACES = ['admin', 'common', 'explore'] as const;

// Display names aren't unique, and hiding everything by the wrong owner is
// slow to undo.
const ownerLabel = ({ name, username, email }: ReportedSet['owner']) => {
    const handle = username ? `@${username}` : email;
    return handle ? `${name} (${handle})` : name;
};

type ItemProps = {
    set: ReportedSet;
    title: string;
    busy: boolean;
    onHide: (button: HTMLElement) => void;
    onHideOwner: (button: HTMLElement) => void;
    onUnpublish: () => void;
    onDismiss: () => void;
};

const ReportedSetItem = ({
    set,
    title,
    busy,
    onHide,
    onHideOwner,
    onUnpublish,
    onDismiss,
}: ItemProps) => {
    const { t } = useTranslation(NAMESPACES);
    // `listed` is what the database says; with publishing off, the public
    // page is unavailable all the same.
    const viewable = usePublishEnabled() !== false && set.listed;
    const { name, username, email, listedSets } = set.owner;
    const hasOtherListedSets = listedSets > (set.listed ? 1 : 0);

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
                        {viewable ? (
                            <Link
                                component={RouterLink}
                                to={`/view/${set.studysetUUID}`}
                            >
                                {title}
                            </Link>
                        ) : (
                            title
                        )}
                    </Typography>
                    {!viewable && (
                        <Chip size="small" label={t('reports.notPublic')} />
                    )}
                </Stack>
                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ overflowWrap: 'anywhere' }}
                >
                    {[name, username && `@${username}`, email]
                        .filter(Boolean)
                        .join(' · ')}
                </Typography>
                <Typography variant="body2">
                    {t('reports.summary', {
                        count: set.reportCount,
                        date: new Date(set.latestReportedAt).toLocaleString(),
                    })}
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {set.reasons.map(({ reason, count }) => (
                        <Chip
                            key={reason}
                            size="small"
                            variant="outlined"
                            label={`${t(`common:report.reasons.${reason}`)} · ${count}`}
                        />
                    ))}
                </Stack>
                {set.details.length > 0 && (
                    <Stack
                        component="ul"
                        spacing={1}
                        aria-label={t('reports.details')}
                        sx={{ m: 0, pl: 3 }}
                    >
                        {set.details.map(({ text, createdAt }, i) => (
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
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    <Button
                        size="small"
                        color="error"
                        disabled={busy}
                        onClick={(e) => onHide(e.currentTarget)}
                        aria-label={t('reports.hideFor', { title })}
                    >
                        {t('reports.hide')}
                    </Button>
                    {hasOtherListedSets && (
                        <Button
                            size="small"
                            color="error"
                            disabled={busy}
                            onClick={(e) => onHideOwner(e.currentTarget)}
                            aria-label={t('reports.hideOwnerFor', {
                                name: ownerLabel(set.owner),
                            })}
                        >
                            {t('reports.hideOwner')}
                        </Button>
                    )}
                    {set.listed && (
                        <Button
                            size="small"
                            disabled={busy}
                            onClick={onUnpublish}
                            aria-label={t('reports.unpublishFor', { title })}
                        >
                            {t('reports.unpublish')}
                        </Button>
                    )}
                    <Button
                        size="small"
                        disabled={busy}
                        onClick={onDismiss}
                        aria-label={t('reports.dismissFor', { title })}
                    >
                        {t('reports.dismiss')}
                    </Button>
                </Stack>
            </Stack>
        </Paper>
    );
};

type SetTarget = { studysetUUID: string; title: string };
type ConfirmTarget =
    | ({ kind: 'set' } & SetTarget)
    | { kind: 'owner'; userId: string; name: string; total: number };

type Callbacks = { onSuccess?: () => void; onSettled?: () => void };

// Reports on public sets (#570). Every action closes all of a set's reports,
// so its item leaves the list.
const ReportsSection = () => {
    const { t } = useTranslation(NAMESPACES);
    const reports = useReportedSets();
    const hide = useHideReportedSet();
    const hideOwner = useHideOwnerSets();
    const unpublish = useUnpublishReportedSet();
    const dismiss = useDismissReports();
    const decisions = [hide, hideOwner, unpublish, dismiss];
    const busy = decisions.some((d) => d.isPending);

    const headingRef = useRef<HTMLHeadingElement>(null);
    const confirmButtonRef = useRef<HTMLElement | null>(null);
    const [done, setDone] = useState('');
    // Kept until the dialog has faded out, so the name doesn't vanish early.
    const [target, setTarget] = useState<ConfirmTarget | null>(null);
    const [confirming, setConfirming] = useState(false);
    const confirmed = target?.kind === 'owner' ? hideOwner : hide;

    const start = () => {
        if (busy) return false;
        setDone('');
        for (const d of decisions) d.reset();
        return true;
    };
    const decide = (
        decision: typeof hide,
        { studysetUUID, title }: SetTarget,
        o: Callbacks
    ) => {
        if (!start()) return;
        decision.mutate(studysetUUID, {
            onSuccess: ({ status }) => {
                setDone(t(`reports.${status}`, { title }));
                o.onSuccess?.();
            },
            onSettled: o.onSettled,
        });
    };
    const askFirst = (button: HTMLElement, next: ConfirmTarget) => {
        confirmButtonRef.current = button;
        // onExited reads them; Cancel isn't a success.
        hide.reset();
        hideOwner.reset();
        setTarget(next);
        setConfirming(true);
    };
    const confirm = () => {
        if (!target) return;
        const onSettled = () => setConfirming(false);
        if (target.kind === 'set') {
            decide(hide, target, { onSettled });
            return;
        }
        if (!start()) return;
        const { userId, name } = target;
        hideOwner.mutate(userId, {
            onSuccess: () => setDone(t('reports.ownerHidden', { name })),
            onSettled,
        });
    };
    const focusHeading = () => headingRef.current?.focus();

    const list = () => {
        if (reports.isPending) return <Typography>{t('loading')}</Typography>;
        if (reports.isError) {
            return (
                <Alert severity="error" role="alert">
                    {t('loadFailed')}
                </Alert>
            );
        }
        if (reports.data.length === 0) {
            return <Typography>{t('reports.empty')}</Typography>;
        }
        return (
            <Stack
                component="ul"
                spacing={2}
                sx={{ listStyle: 'none', p: 0, m: 0 }}
            >
                {reports.data.map((set) => {
                    const item = {
                        studysetUUID: set.studysetUUID,
                        title: set.title || t('explore:tile.untitled'),
                    };
                    return (
                        <ReportedSetItem
                            key={set.studysetUUID}
                            set={set}
                            title={item.title}
                            busy={busy}
                            onHide={(button) =>
                                askFirst(button, { kind: 'set', ...item })
                            }
                            onHideOwner={(button) =>
                                askFirst(button, {
                                    kind: 'owner',
                                    userId: set.owner.id,
                                    name: ownerLabel(set.owner),
                                    total: set.owner.listedSets,
                                })
                            }
                            onUnpublish={() =>
                                decide(unpublish, item, {
                                    onSuccess: focusHeading,
                                })
                            }
                            onDismiss={() =>
                                decide(dismiss, item, {
                                    onSuccess: focusHeading,
                                })
                            }
                        />
                    );
                })}
            </Stack>
        );
    };

    const closeConfirm = () => {
        if (!confirmed.isPending) setConfirming(false);
    };

    return (
        <Stack spacing={2} component="section" aria-labelledby="admin-reports">
            <Typography
                variant="h5"
                component="h2"
                id="admin-reports"
                ref={headingRef}
                tabIndex={-1}
                sx={{ outline: 'none' }}
            >
                {t('reports.title')}
            </Typography>
            <Typography variant="body2">{t('reports.intro')}</Typography>
            <Typography
                role="status"
                variant="body2"
                sx={{ overflowWrap: 'anywhere' }}
            >
                {done}
            </Typography>
            {decisions.some((d) => d.isError) && (
                <Alert severity="error" role="alert">
                    {t('reports.failed')}
                </Alert>
            )}
            {list()}
            <Dialog
                open={confirming}
                onClose={closeConfirm}
                fullWidth
                maxWidth="xs"
                aria-labelledby="admin-hide-title"
                TransitionProps={{
                    // The closing dialog puts focus back on the button that
                    // opened it, but after a success that button unmounts, and
                    // after a failure it is still disabled at that point.
                    onExited: () => {
                        if (confirmed.isSuccess) focusHeading();
                        else confirmButtonRef.current?.focus();
                        setTarget(null);
                    },
                }}
            >
                <DialogTitle
                    id="admin-hide-title"
                    sx={{ overflowWrap: 'anywhere' }}
                >
                    {target?.kind === 'owner'
                        ? t('reports.confirmOwnerTitle', { name: target.name })
                        : t('reports.confirmTitle', { title: target?.title })}
                </DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {target?.kind === 'owner'
                            ? t('reports.confirmOwnerBody', {
                                  total: target.total,
                              })
                            : t('reports.confirmBody')}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={closeConfirm} disabled={confirmed.isPending}>
                        {t('common:buttons.cancel')}
                    </Button>
                    <Button
                        variant="contained"
                        color="error"
                        disabled={busy}
                        onClick={confirm}
                    >
                        {t(
                            target?.kind === 'owner'
                                ? 'reports.hideOwner'
                                : 'reports.hide'
                        )}
                    </Button>
                </DialogActions>
            </Dialog>
        </Stack>
    );
};

export default ReportsSection;
