import {
    Button,
    Chip,
    IconButton,
    ListItem,
    Stack,
    Typography,
} from '@mui/material';
import {
    CheckCircleOutline as CheckCircleOutlineIcon,
    DeleteOutline as DeleteIcon,
} from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import {
    assignmentStudyPath,
    formatDue,
    isOverdue,
} from 'shared/utilities/assignments';
import type { ClassAssignment } from 'state/api/classesAPI';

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
                {canStart && (
                    <Button
                        variant="contained"
                        component={RouterLink}
                        to={assignmentStudyPath(assignment)}
                    >
                        {t('classes.assignments.start')}
                    </Button>
                )}
            </Stack>
        </ListItem>
    );
};

export default AssignmentItem;
