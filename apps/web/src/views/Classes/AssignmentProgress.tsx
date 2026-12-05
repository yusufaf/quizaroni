import {
    Alert,
    Button,
    Chip,
    Container,
    Paper,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Typography,
} from '@mui/material';
import { ArrowBack as ArrowBackIcon } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { LoadingIndicator } from 'shared/components';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { formatDue, formatStudyTime } from 'shared/utilities/assignments';
import { isHttpStatus } from 'state/api/apiClient';
import {
    type StudentProgress,
    useAssignmentProgress,
} from 'state/api/classesAPI';
import { useTeacherStatus } from 'state/api/teacherAPI';
import NotFound from 'views/NotFound/NotFound';

const STATUS_KEYS = {
    not_started: 'classes.assignments.progress.status.notStarted',
    in_progress: 'classes.assignments.progress.status.inProgress',
    completed: 'classes.assignments.progress.status.completed',
} as const satisfies Record<StudentProgress['status'], string>;

// A class manager's view of one assignment: each current student's
// completion, best accuracy, study time and whether they were late.
const AssignmentProgress = () => {
    const { t } = useTranslation();
    const { classId = '', assignmentId = '' } = useParams();
    const status = useTeacherStatus();
    const progress = useAssignmentProgress(classId, assignmentId);
    useBrowserTitle(progress.data?.assignment.title ?? t('pageTitles.class'));

    if (status.isPending || (status.data?.enabled && progress.isPending)) {
        return <LoadingIndicator />;
    }
    if (
        status.data?.enabled === false ||
        isHttpStatus(progress.error, 404) ||
        isHttpStatus(progress.error, 403)
    ) {
        return <NotFound />;
    }
    if (status.isError || progress.isError || !progress.data) {
        return (
            <Container maxWidth="md" sx={{ py: 4 }}>
                <Alert severity="error" role="alert">
                    {t('classes.assignments.progress.loadFailed')}
                </Alert>
            </Container>
        );
    }

    const { assignment, students } = progress.data;
    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Stack spacing={3}>
                <div>
                    <Button
                        component={RouterLink}
                        to={`/classes/${encodeURIComponent(classId)}`}
                        startIcon={<ArrowBackIcon />}
                    >
                        {t('classes.assignments.progress.back')}
                    </Button>
                </div>
                <Stack spacing={1}>
                    <Typography variant="h4" component="h1">
                        {assignment.title}
                    </Typography>
                    <Typography color="text.secondary">
                        {assignment.setTitle}
                    </Typography>
                    <div>
                        <Chip
                            size="small"
                            label={
                                assignment.dueAt
                                    ? t('classes.assignments.dueOn', {
                                          date: formatDue(assignment.dueAt),
                                      })
                                    : t('classes.assignments.noDueDate')
                            }
                        />
                    </div>
                </Stack>
                {students.length === 0 ? (
                    <Typography color="text.secondary">
                        {t('classes.assignments.progress.noStudents')}
                    </Typography>
                ) : (
                    <TableContainer component={Paper} variant="outlined">
                        <Table
                            size="small"
                            aria-label={t(
                                'classes.assignments.progress.tableLabel'
                            )}
                        >
                            <TableHead>
                                <TableRow>
                                    <TableCell>
                                        {t(
                                            'classes.assignments.progress.student'
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        {t(
                                            'classes.assignments.progress.statusHeader'
                                        )}
                                    </TableCell>
                                    <TableCell align="right">
                                        {t(
                                            'classes.assignments.progress.accuracy'
                                        )}
                                    </TableCell>
                                    <TableCell align="right">
                                        {t('classes.assignments.progress.time')}
                                    </TableCell>
                                    <TableCell>
                                        {t(
                                            'classes.assignments.progress.lateHeader'
                                        )}
                                    </TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {students.map((s) => (
                                    <TableRow key={s.userId}>
                                        <TableCell component="th" scope="row">
                                            {s.name}
                                        </TableCell>
                                        <TableCell>
                                            {t(STATUS_KEYS[s.status])}
                                        </TableCell>
                                        <TableCell align="right">
                                            {s.bestAccuracy === null
                                                ? '—'
                                                : `${Math.round(s.bestAccuracy)}%`}
                                        </TableCell>
                                        <TableCell align="right">
                                            {formatStudyTime(
                                                s.timeSpentSeconds
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            {s.late && (
                                                <Chip
                                                    size="small"
                                                    color="error"
                                                    label={t(
                                                        'classes.assignments.progress.late'
                                                    )}
                                                />
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </TableContainer>
                )}
            </Stack>
        </Container>
    );
};

export default AssignmentProgress;
