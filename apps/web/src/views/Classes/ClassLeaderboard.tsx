import { useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    FormControlLabel,
    MenuItem,
    Paper,
    Stack,
    Switch,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from '@mui/material';
import {
    type ClassRole,
    LEADERBOARD_METRICS,
    LEADERBOARD_MIN_CARDS,
    LEADERBOARD_PERIODS,
    type LeaderboardMetric,
    type LeaderboardPeriod,
} from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { LoadingIndicator } from 'shared/components';
import { type ClassDetail, useClassSets } from 'state/api/classesAPI';
import {
    type LeaderboardFilters,
    useJoinLeaderboard,
    useLeaderboard,
    useLeaveLeaderboard,
    useSetLeaderboardEnabled,
} from 'state/api/leaderboardAPI';

const ALL_SETS = 'all';

const useFormatScore = () => {
    const { t } = useTranslation();
    return (metric: LeaderboardMetric, value: number) => {
        if (metric !== 'time') {
            return t(`classes.leaderboard.score.${metric}`, { count: value });
        }
        return value < 60
            ? t('classes.leaderboard.score.minutes', { minutes: value })
            : t('classes.leaderboard.score.hours', {
                  hours: Math.floor(value / 60),
                  minutes: value % 60,
              });
    };
};

const Board = ({
    classId,
    filters,
    joined,
}: {
    classId: string;
    filters: LeaderboardFilters;
    joined: boolean;
}) => {
    const { t } = useTranslation();
    const formatScore = useFormatScore();
    const board = useLeaderboard(classId, filters);

    if (board.isPending) return <LoadingIndicator />;
    if (board.isError) {
        return (
            <Alert severity="error" role="alert">
                {t('classes.leaderboard.loadFailed')}
            </Alert>
        );
    }
    const { metric, top, tied, you, participants } = board.data;

    return (
        <Stack spacing={1.5} aria-busy={board.isPlaceholderData}>
            {participants === 0 ? (
                <Typography color="text.secondary" role="status">
                    {t('classes.leaderboard.empty')}
                </Typography>
            ) : (
                <>
                    <TableContainer>
                        <Table
                            size="small"
                            aria-label={t('classes.leaderboard.tableLabel')}
                        >
                            <TableHead>
                                <TableRow>
                                    <TableCell>
                                        {t('classes.leaderboard.place')}
                                    </TableCell>
                                    <TableCell>
                                        {t('classes.leaderboard.student')}
                                    </TableCell>
                                    <TableCell align="right">
                                        {t(
                                            `classes.leaderboard.metric.${metric}`
                                        )}
                                    </TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {top.map((row, index) => (
                                    // Names can repeat, and rows have no id.
                                    <TableRow key={index} selected={row.isYou}>
                                        <TableCell>{row.place}</TableCell>
                                        <TableCell
                                            sx={{
                                                fontWeight: row.isYou
                                                    ? 700
                                                    : undefined,
                                                overflowWrap: 'anywhere',
                                            }}
                                        >
                                            {row.isYou
                                                ? t('classes.leaderboard.you', {
                                                      name: row.name,
                                                  })
                                                : row.name}
                                        </TableCell>
                                        <TableCell align="right">
                                            {formatScore(metric, row.value)}
                                        </TableCell>
                                    </TableRow>
                                ))}
                                {tied && (
                                    <TableRow>
                                        <TableCell>{tied.place}</TableCell>
                                        <TableCell>
                                            {t('classes.leaderboard.tied', {
                                                count: tied.count,
                                            })}
                                        </TableCell>
                                        <TableCell align="right">
                                            {formatScore(metric, tied.value)}
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </TableContainer>
                    <Typography
                        variant="body2"
                        color="text.secondary"
                        role="status"
                    >
                        {t('classes.leaderboard.participants', {
                            count: participants,
                        })}
                    </Typography>
                </>
            )}
            {you && !you.listed && (
                <Typography>
                    {t('classes.leaderboard.yourPlace', {
                        place: you.place,
                        total: participants,
                        score: formatScore(metric, you.value),
                    })}
                </Typography>
            )}
            {joined && !you && (
                <Typography>{t('classes.leaderboard.noScore')}</Typography>
            )}
        </Stack>
    );
};

const JoinPanel = ({ classId }: { classId: string }) => {
    const { t } = useTranslation();
    const join = useJoinLeaderboard(classId);
    return (
        <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={1.5} alignItems="flex-start">
                <Typography variant="h6" component="h2">
                    {t('classes.leaderboard.join.title')}
                </Typography>
                <Typography>{t('classes.leaderboard.join.seen')}</Typography>
                <Typography>{t('classes.leaderboard.join.stored')}</Typography>
                <Button
                    variant="contained"
                    disabled={join.isPending}
                    onClick={() =>
                        join.mutate(undefined, {
                            onError: () =>
                                toast.error(
                                    t('classes.leaderboard.join.failed')
                                ),
                        })
                    }
                >
                    {t('classes.leaderboard.join.button')}
                </Button>
            </Stack>
        </Paper>
    );
};

const LeaveButton = ({ classId }: { classId: string }) => {
    const { t } = useTranslation();
    const leave = useLeaveLeaderboard(classId);
    const [open, setOpen] = useState(false);
    return (
        <Box>
            <Button color="error" onClick={() => setOpen(true)}>
                {t('classes.leaderboard.leave.button')}
            </Button>
            <Dialog
                open={open}
                onClose={() => setOpen(false)}
                fullWidth
                maxWidth="xs"
            >
                <DialogTitle>
                    {t('classes.leaderboard.leave.title')}
                </DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t('classes.leaderboard.leave.body')}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setOpen(false)}>
                        {t('buttons.cancel')}
                    </Button>
                    <Button
                        variant="contained"
                        color="error"
                        disabled={leave.isPending}
                        onClick={() =>
                            leave.mutate(undefined, {
                                onSuccess: () => setOpen(false),
                                onError: () =>
                                    toast.error(
                                        t('classes.leaderboard.leave.failed')
                                    ),
                            })
                        }
                    >
                        {t('classes.leaderboard.leave.action')}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
};

const TeacherSwitch = ({
    classId,
    enabled,
}: {
    classId: string;
    enabled: boolean;
}) => {
    const { t } = useTranslation();
    const setEnabled = useSetLeaderboardEnabled(classId);
    return (
        <Box>
            <FormControlLabel
                control={
                    <Switch
                        checked={
                            setEnabled.isPending
                                ? setEnabled.variables
                                : enabled
                        }
                        disabled={setEnabled.isPending}
                        onChange={(e) =>
                            setEnabled.mutate(e.target.checked, {
                                onError: () =>
                                    toast.error(
                                        t('classes.leaderboard.teacher.failed')
                                    ),
                            })
                        }
                    />
                }
                label={t('classes.leaderboard.teacher.switch')}
            />
            <Typography variant="body2" color="text.secondary">
                {t(
                    enabled
                        ? 'classes.leaderboard.teacher.on'
                        : 'classes.leaderboard.teacher.off'
                )}
            </Typography>
        </Box>
    );
};

type Props = {
    classId: string;
    viewerRole: ClassRole;
    status: NonNullable<ClassDetail['leaderboard']>;
    // The set to rank by; null for all of them.
    setId: string | null;
    onSetChange: (setId: string | null) => void;
};

// Ranks the students who joined. Behind the instance's QZ_LEADERBOARDS flag.
const ClassLeaderboard = ({
    classId,
    viewerRole,
    status,
    setId,
    onSetChange,
}: Props) => {
    const { t } = useTranslation();
    const sets = useClassSets(classId);
    const [metric, setMetric] = useState<LeaderboardMetric>('days');
    const [period, setPeriod] = useState<LeaderboardPeriod>('week');
    // A set unshared meanwhile has no board of its own any more.
    const studysetUUID =
        sets.data?.find((s) => s.studysetUUID === setId)?.studysetUUID ?? null;
    const isStudent = viewerRole === 'student';

    return (
        <Stack spacing={3}>
            {!isStudent && (
                <TeacherSwitch classId={classId} enabled={status.enabled} />
            )}
            {isStudent && !status.enabled && (
                <Alert severity="info">{t('classes.leaderboard.off')}</Alert>
            )}
            {isStudent && status.enabled && !status.joined && (
                <JoinPanel classId={classId} />
            )}
            {status.enabled && (
                <Stack spacing={2}>
                    <ToggleButtonGroup
                        exclusive
                        size="small"
                        value={metric}
                        onChange={(_, value: LeaderboardMetric | null) => {
                            if (value) setMetric(value);
                        }}
                        aria-label={t('classes.leaderboard.rankBy')}
                        sx={{ flexWrap: 'wrap' }}
                    >
                        {LEADERBOARD_METRICS.map((m) => (
                            <ToggleButton key={m} value={m}>
                                {t(`classes.leaderboard.metric.${m}`)}
                            </ToggleButton>
                        ))}
                    </ToggleButtonGroup>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                        <TextField
                            select
                            size="small"
                            label={t('classes.leaderboard.period.label')}
                            value={period}
                            onChange={(e) =>
                                setPeriod(e.target.value as LeaderboardPeriod)
                            }
                            sx={{ minWidth: 160 }}
                        >
                            {LEADERBOARD_PERIODS.map((p) => (
                                <MenuItem key={p} value={p}>
                                    {t(`classes.leaderboard.period.${p}`)}
                                </MenuItem>
                            ))}
                        </TextField>
                        <TextField
                            select
                            size="small"
                            label={t('classes.leaderboard.set.label')}
                            value={studysetUUID ?? ALL_SETS}
                            onChange={(e) =>
                                onSetChange(
                                    e.target.value === ALL_SETS
                                        ? null
                                        : e.target.value
                                )
                            }
                            sx={{ minWidth: 200, maxWidth: { sm: 360 } }}
                        >
                            <MenuItem value={ALL_SETS}>
                                {t('classes.leaderboard.set.all')}
                            </MenuItem>
                            {sets.data?.map((s) => (
                                <MenuItem
                                    key={s.studysetUUID}
                                    value={s.studysetUUID}
                                >
                                    {s.title}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Stack>
                    <Typography variant="body2" color="text.secondary">
                        {t(`classes.leaderboard.help.${metric}`, {
                            min: LEADERBOARD_MIN_CARDS,
                        })}
                    </Typography>
                    {/* Not all sets first and then the linked one. */}
                    {setId !== null && sets.isPending ? (
                        <LoadingIndicator />
                    ) : (
                        <Board
                            classId={classId}
                            filters={{ metric, period, studysetUUID }}
                            joined={status.joined}
                        />
                    )}
                </Stack>
            )}
            {status.joined && <LeaveButton classId={classId} />}
        </Stack>
    );
};

export default ClassLeaderboard;
