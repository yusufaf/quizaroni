import { FormEvent, useState } from 'react';
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    MenuItem,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
import { ASSIGNMENT_TITLE_MAX } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { useClassSets, useCreateAssignment } from 'state/api/classesAPI';

type Props = { open: boolean; onClose: () => void; classId: string };

const titleFor = (setTitle: string) =>
    setTitle.trim().slice(0, ASSIGNMENT_TITLE_MAX);

const CreateAssignmentDialog = ({ open, onClose, classId }: Props) => {
    const { t } = useTranslation();
    const sets = useClassSets(classId);
    const create = useCreateAssignment(classId);
    const [studysetUUID, setStudysetUUID] = useState('');
    const [title, setTitle] = useState('');
    // The title follows the chosen set until the teacher types their own.
    const [titleEdited, setTitleEdited] = useState(false);
    // datetime-local value, in the teacher's local time; empty means no date.
    const [due, setDue] = useState('');

    const loaded = !sets.isPending && !sets.isError;
    const options = sets.data ?? [];
    const trimmed = title.trim();
    const dueTime = due ? new Date(due).getTime() : null;
    // A set unshared since it was picked no longer counts as chosen.
    const chosen = options.some((s) => s.studysetUUID === studysetUUID);
    const valid =
        chosen &&
        trimmed.length >= 1 &&
        trimmed.length <= ASSIGNMENT_TITLE_MAX &&
        (dueTime === null || !Number.isNaN(dueTime));

    const reset = () => {
        setStudysetUUID('');
        setTitle('');
        setTitleEdited(false);
        setDue('');
    };

    // A create in flight keeps the dialog open; the form clears once the
    // dialog has finished closing, so each opening starts empty.
    const close = () => {
        if (!create.isPending) onClose();
    };

    const chooseSet = (id: string) => {
        setStudysetUUID(id);
        if (!titleEdited) {
            const set = options.find((s) => s.studysetUUID === id);
            setTitle(set ? titleFor(set.title) : '');
        }
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        // The form stays filled while the dialog fades out; it must not
        // submit again then.
        if (!open || !valid || create.isPending) return;
        try {
            await create.mutateAsync({
                studysetUUID,
                title: trimmed,
                dueAt:
                    dueTime === null ? null : new Date(dueTime).toISOString(),
            });
            onClose();
        } catch {
            toast.error(t('classes.assignments.createFailed'));
        }
    };

    return (
        <Dialog
            open={open}
            onClose={close}
            fullWidth
            maxWidth="xs"
            PaperProps={{ component: 'form', onSubmit: handleSubmit }}
            TransitionProps={{ onExited: reset }}
        >
            <DialogTitle>{t('classes.assignments.dialogTitle')}</DialogTitle>
            <DialogContent>
                {sets.isError ? (
                    <Alert severity="error" role="alert">
                        {t('classes.assignments.loadFailed')}
                    </Alert>
                ) : loaded && options.length === 0 ? (
                    <Typography color="text.secondary">
                        {t('classes.assignments.noSets')}
                    </Typography>
                ) : (
                    <Stack spacing={2} sx={{ pt: 1 }}>
                        <TextField
                            select
                            label={t('classes.assignments.setLabel')}
                            value={chosen ? studysetUUID : ''}
                            onChange={(e) => chooseSet(e.target.value)}
                            disabled={!loaded}
                            fullWidth
                            required
                        >
                            {options.map((set) => (
                                <MenuItem
                                    key={set.studysetUUID}
                                    value={set.studysetUUID}
                                >
                                    {set.title}
                                </MenuItem>
                            ))}
                        </TextField>
                        <TextField
                            label={t('classes.assignments.titleLabel')}
                            value={title}
                            onChange={(e) => {
                                setTitle(e.target.value);
                                setTitleEdited(true);
                            }}
                            inputProps={{ maxLength: ASSIGNMENT_TITLE_MAX }}
                            fullWidth
                            required
                        />
                        <TextField
                            type="datetime-local"
                            label={t('classes.assignments.dueLabel')}
                            value={due}
                            onChange={(e) => setDue(e.target.value)}
                            InputLabelProps={{ shrink: true }}
                            fullWidth
                        />
                    </Stack>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={close} disabled={create.isPending}>
                    {t('buttons.cancel')}
                </Button>
                <Button
                    type="submit"
                    variant="contained"
                    disabled={!open || !loaded || !valid || create.isPending}
                >
                    {t('classes.assignments.create')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default CreateAssignmentDialog;
