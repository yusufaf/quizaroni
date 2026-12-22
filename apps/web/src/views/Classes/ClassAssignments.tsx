import { useEffect, useState } from 'react';
import { Alert, Box, Button, List, Stack, Typography } from '@mui/material';
import { Add as AddIcon } from '@mui/icons-material';
import type { ClassRole } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { LoadingIndicator } from 'shared/components';
import { INITIAL_CONFIRM_DIALOG_PROPS } from 'shared/constants';
import {
    type ClassAssignment,
    useClassAssignments,
    useDeleteAssignment,
} from 'state/api/classesAPI';
import { useGlobalStore } from 'state/stores/global';
import AssignmentItem from './AssignmentItem';
import CreateAssignmentDialog from './CreateAssignmentDialog';

type Props = {
    classId: string;
    viewerRole: ClassRole;
};

// Teachers assign and delete; students start them. The owner deletes any
// assignment, a co-teacher only their own.
const ClassAssignments = ({ classId, viewerRole }: Props) => {
    const { t } = useTranslation();
    const assignments = useClassAssignments(classId);
    const remove = useDeleteAssignment(classId);
    const setConfirmDialogProps = useGlobalStore(
        (state) => state.setConfirmDialogProps
    );
    const [creating, setCreating] = useState(false);
    const isStudent = viewerRole === 'student';

    // The dialog is global, so browser Back would leave it open over the next
    // page, where a failed delete can't report its error.
    useEffect(
        () => () => setConfirmDialogProps({ ...INITIAL_CONFIRM_DIALOG_PROPS }),
        [classId, setConfirmDialogProps]
    );

    if (assignments.isPending) return <LoadingIndicator />;
    if (assignments.isError) {
        return (
            <Alert severity="error" role="alert">
                {t('classes.assignments.loadFailed')}
            </Alert>
        );
    }

    // Asks even with "Confirm destructive actions" off, because this deletes
    // other people's work.
    const handleDelete = ({ id, title }: ClassAssignment) =>
        setConfirmDialogProps({
            open: true,
            type: '',
            title: t('classes.assignments.deleteConfirm.title', { title }),
            dialogMessage: t('classes.assignments.deleteConfirm.body'),
            confirmButtonText: t('classes.assignments.deleteConfirm.action'),
            destructive: true,
            onConfirm: () =>
                remove.mutate(id, {
                    onError: () =>
                        toast.error(t('classes.assignments.deleteFailed')),
                }),
        });

    return (
        <Stack spacing={2}>
            {!isStudent && (
                <Box>
                    <Button
                        variant="contained"
                        startIcon={<AddIcon />}
                        onClick={() => setCreating(true)}
                    >
                        {t('classes.assignments.new')}
                    </Button>
                </Box>
            )}
            {assignments.data.length === 0 ? (
                <Typography color="text.secondary">
                    {t('classes.assignments.empty')}
                </Typography>
            ) : (
                <List>
                    {assignments.data.map((a) => (
                        <AssignmentItem
                            key={a.id}
                            assignment={a}
                            showClass={false}
                            canStart={isStudent}
                            progressTo={
                                isStudent
                                    ? undefined
                                    : `/classes/${classId}/assignments/${a.id}`
                            }
                            onDelete={
                                !isStudent &&
                                (viewerRole === 'owner' || a.createdByViewer)
                                    ? () => handleDelete(a)
                                    : undefined
                            }
                            deleting={remove.isPending}
                        />
                    ))}
                </List>
            )}
            {!isStudent && (
                <CreateAssignmentDialog
                    open={creating}
                    onClose={() => setCreating(false)}
                    classId={classId}
                />
            )}
        </Stack>
    );
};

export default ClassAssignments;
