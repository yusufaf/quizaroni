import { useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    IconButton,
    Menu,
    MenuItem,
    Stack,
    Tab,
    Tabs,
    Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { MoreVert } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useSession } from 'shared/auth/session/SessionProvider';
import { LoadingIndicator } from 'shared/components';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { isHttpStatus } from 'state/api/apiClient';
import { useClass, useDeleteClass, useLeaveClass } from 'state/api/classesAPI';
import { useTeacherStatus } from 'state/api/teacherAPI';
import NotFound from 'views/NotFound/NotFound';
import ClassAssignments from './ClassAssignments';
import ClassLeaderboard from './ClassLeaderboard';
import ClassSets from './ClassSets';
import ClassStream from './ClassStream';
import ClassInvites from './ClassInvites';
import InvitePanel from './InvitePanel';
import People from './People';
import RenameClassDialog from './RenameClassDialog';

const TAB_KEYS = [
    'stream',
    'sets',
    'assignments',
    'people',
    'leaderboard',
] as const;
type TabKey = (typeof TAB_KEYS)[number];
const isTabKey = (value: string | null): value is TabKey =>
    (TAB_KEYS as readonly (string | null)[]).includes(value);

// Classrooms, still behind the instance's QZ_CLASSES flag.
const ClassPage = () => {
    const { t } = useTranslation();
    const { classId = '' } = useParams();
    const status = useTeacherStatus();
    const detail = useClass(classId);
    const navigate = useNavigate();
    const viewerId = useSession().user?.id ?? null;
    // Kept here, not in a child: leaving or deleting makes this page's
    // queries 404, and the navigation must still run.
    const leave = useLeaveClass(classId);
    const remove = useDeleteClass(classId);
    const [leaving, setLeaving] = useState(false);
    const [manageAnchor, setManageAnchor] = useState<HTMLElement | null>(null);
    const [renaming, setRenaming] = useState(false);
    const [deleting, setDeleting] = useState(false);
    // In the URL, so a set can link to its leaderboard and Back returns to the
    // same tab. Replaced, so Back leaves the class in one step.
    const [params, setParams] = useSearchParams();
    const tabParam = params.get('tab');
    const tab = isTabKey(tabParam) ? tabParam : null;
    const setTab = (value: TabKey) =>
        setParams({ tab: value }, { replace: true });
    useBrowserTitle(detail.data?.name ?? t('pageTitles.class'));

    if (status.isPending || (status.data?.enabled && detail.isPending)) {
        return <LoadingIndicator />;
    }
    // A refetch that fails keeps the data already loaded, and the page with it.
    if (!status.data) {
        return (
            <Container maxWidth="md" sx={{ py: 4 }}>
                <Alert severity="error" role="alert">
                    {t('classes.loadFailed')}
                </Alert>
            </Container>
        );
    }
    if (!status.data.enabled || isHttpStatus(detail.error, 404)) {
        return <NotFound />;
    }
    const cls = detail.data;
    if (!cls && detail.isError) {
        return (
            <Container maxWidth="md" sx={{ py: 4 }}>
                <Alert severity="error" role="alert">
                    {t('classes.loadFailed')}
                </Alert>
            </Container>
        );
    }
    if (!cls) return <LoadingIndicator />;
    // The status has loaded by now, so the default tab never flips.
    const streamOn = status.data.stream === true;
    // While a teacher has it off, only students with something to delete still
    // see the tab.
    const { leaderboard } = cls;
    const leaderboardOn =
        !!leaderboard &&
        (leaderboard.enabled || leaderboard.joined || cls.role !== 'student');
    const fallback: TabKey = streamOn ? 'stream' : 'sets';
    const current: TabKey =
        tab === null ||
        (tab === 'stream' && !streamOn) ||
        (tab === 'leaderboard' && !leaderboardOn)
            ? fallback
            : tab;
    const panel = (key: TabKey) => ({
        role: 'tabpanel',
        id: `class-tabpanel-${key}`,
        'aria-labelledby': `class-tab-${key}`,
        hidden: current !== key,
        sx: { pt: 2 },
    });

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Stack spacing={3}>
                <Stack
                    direction="row"
                    spacing={2}
                    alignItems="center"
                    justifyContent="space-between"
                >
                    <Typography variant="h4" component="h1">
                        {cls.name}
                    </Typography>
                    {cls.role === 'owner' ? (
                        <IconButton
                            aria-label={t('classes.manage.label')}
                            aria-haspopup="menu"
                            onClick={(e) => setManageAnchor(e.currentTarget)}
                        >
                            <MoreVert />
                        </IconButton>
                    ) : (
                        <Button
                            variant="outlined"
                            color="error"
                            onClick={() => setLeaving(true)}
                        >
                            {t('classes.leave.button')}
                        </Button>
                    )}
                </Stack>
                {cls.joinCode !== null && (
                    <>
                        <InvitePanel cls={cls} />
                        <ClassInvites classId={cls.id} viewerRole={cls.role} />
                    </>
                )}
                <Box>
                    <Tabs
                        value={current}
                        onChange={(_, value: TabKey) => setTab(value)}
                        aria-label={t('classes.tabsLabel')}
                        variant="scrollable"
                        allowScrollButtonsMobile
                    >
                        {streamOn && (
                            <Tab
                                value="stream"
                                label={t('classes.stream.tab')}
                                id="class-tab-stream"
                                aria-controls="class-tabpanel-stream"
                            />
                        )}
                        <Tab
                            value="sets"
                            label={t('classes.sets.tab')}
                            id="class-tab-sets"
                            aria-controls="class-tabpanel-sets"
                        />
                        <Tab
                            value="assignments"
                            label={t('classes.assignments.tab')}
                            id="class-tab-assignments"
                            aria-controls="class-tabpanel-assignments"
                        />
                        <Tab
                            value="people"
                            label={t('classes.people.tab')}
                            id="class-tab-people"
                            aria-controls="class-tabpanel-people"
                        />
                        {leaderboardOn && (
                            <Tab
                                value="leaderboard"
                                label={t('classes.leaderboard.tab')}
                                id="class-tab-leaderboard"
                                aria-controls="class-tabpanel-leaderboard"
                            />
                        )}
                    </Tabs>
                    {streamOn && (
                        <Box {...panel('stream')}>
                            {/* Keyed: the route reuses this page when only
                                the class id changes, and each class needs
                                its own live connection. */}
                            {current === 'stream' && (
                                <ClassStream key={cls.id} classId={cls.id} />
                            )}
                        </Box>
                    )}
                    <Box {...panel('sets')}>
                        {current === 'sets' && (
                            <ClassSets classId={cls.id} viewerRole={cls.role} />
                        )}
                    </Box>
                    <Box {...panel('assignments')}>
                        {current === 'assignments' && (
                            <ClassAssignments
                                classId={cls.id}
                                viewerRole={cls.role}
                            />
                        )}
                    </Box>
                    <Box {...panel('people')}>
                        {current === 'people' && (
                            <People
                                classId={cls.id}
                                className={cls.name}
                                viewerRole={cls.role}
                                viewerId={viewerId}
                            />
                        )}
                    </Box>
                    {leaderboardOn && (
                        <Box {...panel('leaderboard')}>
                            {current === 'leaderboard' && (
                                <ClassLeaderboard
                                    key={cls.id}
                                    classId={cls.id}
                                    viewerRole={cls.role}
                                    status={leaderboard}
                                    setId={params.get('set')}
                                    onSetChange={(set) =>
                                        setParams(
                                            {
                                                tab: 'leaderboard',
                                                ...(set ? { set } : {}),
                                            },
                                            { replace: true }
                                        )
                                    }
                                />
                            )}
                        </Box>
                    )}
                </Box>
            </Stack>
            <Menu
                anchorEl={manageAnchor}
                open={manageAnchor !== null}
                onClose={() => setManageAnchor(null)}
            >
                <MenuItem
                    onClick={() => {
                        setManageAnchor(null);
                        setRenaming(true);
                    }}
                >
                    {t('classes.rename.action')}
                </MenuItem>
                <MenuItem
                    onClick={() => {
                        setManageAnchor(null);
                        setDeleting(true);
                    }}
                    sx={{
                        color: 'error.main',
                        // The theme sets the text colour of a focused item.
                        '&.Mui-focusVisible': {
                            color: 'error.main',
                            bgcolor: (theme) =>
                                alpha(
                                    theme.palette.error.main,
                                    theme.palette.action.hoverOpacity
                                ),
                        },
                    }}
                >
                    {t('classes.delete.action')}
                </MenuItem>
            </Menu>
            {cls.role === 'owner' && (
                <RenameClassDialog
                    open={renaming}
                    onClose={() => setRenaming(false)}
                    classId={cls.id}
                    name={cls.name}
                />
            )}
            <Dialog
                open={deleting}
                onClose={() => {
                    if (!remove.isPending) setDeleting(false);
                }}
                fullWidth
                maxWidth="xs"
            >
                <DialogTitle>
                    {t('classes.delete.title', { name: cls.name })}
                </DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t('classes.delete.body')}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button
                        onClick={() => setDeleting(false)}
                        disabled={remove.isPending}
                    >
                        {t('buttons.cancel')}
                    </Button>
                    <Button
                        variant="contained"
                        color="error"
                        disabled={remove.isPending}
                        onClick={() =>
                            remove.mutate(undefined, {
                                onSuccess: () => {
                                    toast.success(
                                        t('classes.delete.deleted', {
                                            name: cls.name,
                                        })
                                    );
                                    void navigate('/classes', {
                                        replace: true,
                                    });
                                },
                                onError: () =>
                                    toast.error(t('classes.delete.failed')),
                            })
                        }
                    >
                        {t('classes.delete.action')}
                    </Button>
                </DialogActions>
            </Dialog>
            <Dialog
                open={leaving}
                onClose={() => setLeaving(false)}
                fullWidth
                maxWidth="xs"
            >
                <DialogTitle>
                    {t('classes.leave.title', { name: cls.name })}
                </DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {cls.role === 'co_teacher'
                            ? `${t('classes.leave.body')} ${t('classes.leave.setsUnshared')}`
                            : t('classes.leave.body')}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setLeaving(false)}>
                        {t('buttons.cancel')}
                    </Button>
                    <Button
                        variant="contained"
                        color="error"
                        disabled={leave.isPending}
                        onClick={() =>
                            leave.mutate(undefined, {
                                onSuccess: () => {
                                    toast.success(
                                        t('classes.leave.left', {
                                            name: cls.name,
                                        })
                                    );
                                    void navigate('/classes', {
                                        replace: true,
                                    });
                                },
                                onError: () =>
                                    toast.error(t('classes.leave.failed')),
                            })
                        }
                    >
                        {t('classes.leave.action')}
                    </Button>
                </DialogActions>
            </Dialog>
        </Container>
    );
};

export default ClassPage;
