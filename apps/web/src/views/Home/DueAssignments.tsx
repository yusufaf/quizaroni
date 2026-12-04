import { Alert, Box, List, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useDueAssignments } from 'state/api/classesAPI';
import { useClassesEnabled } from 'state/api/teacherAPI';
import AssignmentItem from 'views/Classes/AssignmentItem';

// A student's assignments across their classes. Renders nothing while
// classrooms are off, while loading, or when nothing is due.
const DueAssignments = () => {
    const { t } = useTranslation();
    const enabled = useClassesEnabled();
    const due = useDueAssignments();

    if (!enabled) return null;
    if (due.isError) {
        return (
            <Alert severity="error" role="alert" sx={{ mb: 2 }}>
                {t('classes.assignments.dueLoadFailed')}
            </Alert>
        );
    }
    if (!due.data || due.data.length === 0) return null;

    return (
        <Box component="section" sx={{ mb: 3 }}>
            <Typography variant="h6" component="h2">
                {t('classes.assignments.dueHeading')}
            </Typography>
            <List>
                {due.data.map((a) => (
                    <AssignmentItem
                        key={a.id}
                        assignment={a}
                        showClass
                        canStart
                    />
                ))}
            </List>
        </Box>
    );
};

export default DueAssignments;
