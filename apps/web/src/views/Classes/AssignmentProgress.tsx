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
import {
    ArrowBack as ArrowBackIcon,
    Download as DownloadIcon,
} from '@mui/icons-material';
import { meetsTarget } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { LoadingIndicator } from 'shared/components';
import useBrowserTitle from 'shared/hooks/useBrowserTitle';
import { formatDue, formatStudyTime } from 'shared/utilities/assignments';
import { downloadFile } from 'shared/utilities/general';
import { isHttpStatus } from 'state/api/apiClient';
import { useAssignmentProgress } from 'state/api/classesAPI';
import { useTeacherStatus } from 'state/api/teacherAPI';
import NotFound from 'views/NotFound/NotFound';
import {
    assignmentResultsCsv,
    assignmentResultsFileName,
    STATUS_KEYS,
} from './assignmentResultsCsv';
import { assignmentSettingsChips } from './assignmentSettingsSummary';

// A class manager's view of one assignment: each current student's
// completion, best accuracy, study time and whether they were late.
const AssignmentProgress = () => {
    const { t } = useTranslation();
    const { t: tStudy } = useTranslation('study');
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

    const { assignment, students, missedCards } = progress.data;
    const { targetAccuracy } = assignment.settings;
    const exportCsv = () =>
        downloadFile(
            assignmentResultsCsv(students, t),
            assignmentResultsFileName(assignment.title),
            'text/csv;charset=utf-8'
        );
    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Stack spacing={3}>
                <Stack
                    direction="row"
                    justifyContent="space-between"
                    alignItems="center"
                >
                    <Button
                        component={RouterLink}
                        to={`/classes/${encodeURIComponent(classId)}`}
                        startIcon={<ArrowBackIcon />}
                    >
                        {t('classes.assignments.progress.back')}
                    </Button>
                    <Button
                        variant="outlined"
                        startIcon={<DownloadIcon />}
                        disabled={students.length === 0}
                        onClick={exportCsv}
                    >
                        {t('classes.assignments.progress.exportCsv')}
                    </Button>
                </Stack>
                <Stack spacing={1}>
                    <Typography variant="h4" component="h1">
                        {assignment.title}
                    </Typography>
                    <Typography color="text.secondary">
                        {assignment.setTitle}
                    </Typography>
                    <Stack
                        direction="row"
                        spacing={0.5}
                        useFlexGap
                        flexWrap="wrap"
                    >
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
                        {assignmentSettingsChips(
                            assignment.settings,
                            t,
                            tStudy
                        ).map((label) => (
                            <Chip
                                key={label}
                                size="small"
                                variant="outlined"
                                label={label}
                            />
                        ))}
                    </Stack>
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
                                            {meetsTarget(
                                                s.bestAccuracy,
                                                targetAccuracy
                                            ) && (
                                                <Chip
                                                    size="small"
                                                    color="success"
                                                    variant="outlined"
                                                    sx={{ ml: 1 }}
                                                    label={t(
                                                        'classes.assignments.settings.metTarget'
                                                    )}
                                                />
                                            )}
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
                {students.length > 0 && (
                    <Stack spacing={1}>
                        <Typography variant="h6" component="h2">
                            {t('classes.assignments.progress.missed.title')}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                            {t('classes.assignments.progress.missed.caption')}
                        </Typography>
                        {missedCards.length === 0 ? (
                            <Typography color="text.secondary">
                                {t('classes.assignments.progress.missed.empty')}
                            </Typography>
                        ) : (
                            <TableContainer
                                component={Paper}
                                variant="outlined"
                            >
                                <Table
                                    size="small"
                                    aria-label={t(
                                        'classes.assignments.progress.missed.tableLabel'
                                    )}
                                >
                                    <TableHead>
                                        <TableRow>
                                            <TableCell>
                                                {t(
                                                    'classes.assignments.progress.missed.card'
                                                )}
                                            </TableCell>
                                            <TableCell align="right">
                                                {t(
                                                    'classes.assignments.progress.missed.missedBy'
                                                )}
                                            </TableCell>
                                            <TableCell align="right">
                                                {t(
                                                    'classes.assignments.progress.missed.missRate'
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {missedCards.map((card) => (
                                            <TableRow key={card.cardUUID}>
                                                <TableCell
                                                    component="th"
                                                    scope="row"
                                                >
                                                    {card.prompt || (
                                                        <Typography
                                                            component="span"
                                                            fontStyle="italic"
                                                            color="text.secondary"
                                                        >
                                                            {t(
                                                                'classes.assignments.progress.missed.noText'
                                                            )}
                                                        </Typography>
                                                    )}
                                                    {card.deleted && (
                                                        <Chip
                                                            size="small"
                                                            variant="outlined"
                                                            label={t(
                                                                'classes.assignments.progress.missed.deleted'
                                                            )}
                                                            sx={{ ml: 1 }}
                                                        />
                                                    )}
                                                </TableCell>
                                                <TableCell align="right">
                                                    {card.missedBy}
                                                </TableCell>
                                                <TableCell align="right">
                                                    {`${Math.round((card.misses / card.answers) * 100)}%`}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </TableContainer>
                        )}
                    </Stack>
                )}
            </Stack>
        </Container>
    );
};

export default AssignmentProgress;
