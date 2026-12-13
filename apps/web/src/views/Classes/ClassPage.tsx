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
import { MoreVert } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useSession } from 'shared/auth/session/SessionProvider';
import { LoadingIndicator } from 'shared/components';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { isHttpStatus } from 'state/api/apiClient';
import {
    useClass,
    useDeleteClass,
    useLeaveClass,
} from 'state/api/classesAPI';
import { useTeacherStatus } from 'state/api/teacherAPI';
import NotFound from 'views/NotFound/NotFound';
import ClassAssignments from './ClassAssignments';
import ClassSets from './ClassSets';
import ClassInvites from './ClassInvites';
import InvitePanel from './InvitePanel';
import People from './People';
import RenameClassDialog from './RenameClassDialog';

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
    const [manageAnchor, setManageAnchor] = useState<HTMLElement | null>(
        null
    );
    const [renaming, setRenaming] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [tab, setTab] = useState(0);
    useBrowserTitle(detail.data?.name ?? t('pageTitles.class'));

    if (status.isPending || (status.data?.enabled && detail.isPending)) {
        return <LoadingIndicator />;
    }
    if (status.isError) {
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
    if (detail.isError) {
        return (
            <Container maxWidth="md" sx={{ py: 4 }}>
                <Alert severity="error" role="alert">
                    {t('classes.loadFailed')}
                </Alert>
            </Container>
        );
    }
    const cls = detail.data;
    if (!cls) return <LoadingIndicator />;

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
                        value={tab}
                        onChange={(_, value: number) => setTab(value)}
                        aria-label={t('classes.tabsLabel')}
                    >
                        <Tab
                            label={t('classes.sets.tab')}
                            id="class-tab-sets"
                            aria-controls="class-tabpanel-sets"
                        />
                        <Tab
                            label={t('classes.assignments.tab')}
                            id="class-tab-assignments"
                            aria-controls="class-tabpanel-assignments"
                        />
                        <Tab
                            label={t('classes.people.tab')}
                            id="class-tab-people"
                            aria-controls="class-tabpanel-people"
                        />
                    </Tabs>
                    <Box
                        role="tabpanel"
                        id="class-tabpanel-sets"
                        aria-labelledby="class-tab-sets"
                        hidden={tab !== 0}
                        sx={{ pt: 2 }}
                    >
                        {tab === 0 && (
                            <ClassSets classId={cls.id} viewerRole={cls.role} />
                        )}
                    </Box>
                    <Box
                        role="tabpanel"
                        id="class-tabpanel-assignments"
                        aria-labelledby="class-tab-assignments"
                        hidden={tab !== 1}
                        sx={{ pt: 2 }}
                    >
                        {tab === 1 && (
                            <ClassAssignments
                                classId={cls.id}
                                viewerRole={cls.role}
                            />
                        )}
                    </Box>
                    <Box
                        role="tabpanel"
                        id="class-tabpanel-people"
                        aria-labelledby="class-tab-people"
                        hidden={tab !== 2}
                        sx={{ pt: 2 }}
                    >
                        {tab === 2 && (
                            <People
                                classId={cls.id}
                                className={cls.name}
                                viewerRole={cls.role}
                                viewerId={viewerId}
                            />
                        )}
                    </Box>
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
                    sx={{ color: 'error.main' }}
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
