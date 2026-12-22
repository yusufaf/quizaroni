import { useState } from 'react';
import {
    Button,
    Chip,
    IconButton,
    ListItem,
    Menu,
    MenuItem,
    Stack,
    Typography,
} from '@mui/material';
import {
    CheckCircleOutline as CheckCircleOutlineIcon,
    DeleteOutline as DeleteIcon,
} from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import type { AssignableStudyMode } from '@quizaroni/shared-types';
import {
    assignmentStudyPath,
    attemptsLeft,
    formatDue,
    isOverdue,
} from 'shared/utilities/assignments';
import type { ClassAssignment } from 'state/api/classesAPI';
import { useStudySessionStore } from 'state/stores/studySession';
import { modeLabel } from './assignmentSettingsSummary';

type Props = {
    assignment: ClassAssignment;
    // The Due list spans classes, so it names each one.
    showClass: boolean;
    canStart: boolean;
    // A manager's link to the per-student results.
    progressTo?: string;
    onDelete?: () => void;
    deleting?: boolean;
};

// Opens the allowed mode, or a menu of them. With no attempts left, only an
// unfinished session that already has answers can be finished (#280).
const StartButton = ({ assignment }: { assignment: ClassAssignment }) => {
    const { t } = useTranslation();
    const { t: tStudy } = useTranslation('study');
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const { modes, maxAttempts } = assignment.settings;
    // A mode string, so the selector's result stays stable.
    const resumable = useStudySessionStore((s): AssignableStudyMode | null => {
        const active = s.activeSession;
        return active?.assignmentId === assignment.id &&
            active.answers.length > 0 &&
            (modes as readonly string[]).includes(active.mode)
            ? (active.mode as AssignableStudyMode)
            : null;
    });
    const left = attemptsLeft(maxAttempts, assignment.attemptsByViewer);

    if (left === 0) {
        return resumable ? (
            <Button
                variant="contained"
                component={RouterLink}
                to={assignmentStudyPath(assignment, resumable)}
            >
                {t('classes.assignments.resume')}
            </Button>
        ) : (
            <Button variant="contained" disabled>
                {t('classes.assignments.start')}
            </Button>
        );
    }
    if (modes.length === 1) {
        return (
            <Button
                variant="contained"
                component={RouterLink}
                to={assignmentStudyPath(assignment, modes[0])}
            >
                {t('classes.assignments.start')}
            </Button>
        );
    }
    const menuId = `assignment-modes-${assignment.id}`;
    return (
        <>
            <Button
                variant="contained"
                aria-haspopup="menu"
                aria-controls={anchor ? menuId : undefined}
                aria-expanded={anchor ? 'true' : undefined}
                onClick={(e) => setAnchor(e.currentTarget)}
            >
                {t('classes.assignments.start')}
            </Button>
            <Menu
                id={menuId}
                anchorEl={anchor}
                open={anchor !== null}
                onClose={() => setAnchor(null)}
                MenuListProps={{
                    'aria-label': t('classes.assignments.chooseMode'),
                }}
            >
                {modes.map((mode) => (
                    <MenuItem
                        key={mode}
                        component={RouterLink}
                        to={assignmentStudyPath(assignment, mode)}
                        onClick={() => setAnchor(null)}
                    >
                        {modeLabel(mode, tStudy)}
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
};

const AssignmentItem = ({
    assignment,
    showClass,
    canStart,
    progressTo,
    onDelete,
    deleting = false,
}: Props) => {
    const { t } = useTranslation();
    // Finished work isn't overdue from the student's side.
    const completed = assignment.completedByViewer;
    const overdue = !completed && isOverdue(assignment.dueAt);
    const left = canStart
        ? attemptsLeft(
              assignment.settings.maxAttempts,
              assignment.attemptsByViewer
          )
        : null;
    return (
        <ListItem
            disableGutters
            secondaryAction={
                onDelete && (
                    <IconButton
                        edge="end"
                        aria-label={t('classes.assignments.delete', {
                            title: assignment.title,
                        })}
                        onClick={onDelete}
                        disabled={deleting}
                    >
                        <DeleteIcon />
                    </IconButton>
                )
            }
        >
            <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1.5}
                alignItems={{ xs: 'flex-start', sm: 'center' }}
                sx={{ width: '100%', pr: onDelete ? 6 : 0 }}
            >
                <Stack spacing={0.5} sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography fontWeight={600}>{assignment.title}</Typography>
                    <Typography variant="body2" color="text.secondary">
                        {(showClass
                            ? [assignment.className, assignment.setTitle]
                            : [assignment.setTitle]
                        ).join(' · ')}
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
                        {!assignment.visibleToStudents && (
                            <Chip
                                size="small"
                                color="warning"
                                variant="outlined"
                                label={t('classes.assignments.notVisible')}
                            />
                        )}
                        {completed && (
                            <Chip
                                size="small"
                                color="success"
                                icon={<CheckCircleOutlineIcon />}
                                label={t('classes.assignments.completed')}
                            />
                        )}
                        {overdue && (
                            <Chip
                                size="small"
                                color="error"
                                label={t('classes.assignments.overdue')}
                            />
                        )}
                        {left !== null && (
                            <Chip
                                size="small"
                                variant="outlined"
                                label={
                                    left === 0
                                        ? t(
                                              'classes.assignments.noAttemptsLeft'
                                          )
                                        : t(
                                              'classes.assignments.attemptsLeft',
                                              {
                                                  count: left,
                                              }
                                          )
                                }
                            />
                        )}
                    </Stack>
                </Stack>
                {progressTo && (
                    <Button
                        variant="outlined"
                        component={RouterLink}
                        to={progressTo}
                    >
                        {t('classes.assignments.viewProgress')}
                    </Button>
                )}
                {canStart && <StartButton assignment={assignment} />}
            </Stack>
        </ListItem>
    );
};

export default AssignmentItem;
