import { FormEvent, useState } from 'react';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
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
import { ExpandMore as ExpandMoreIcon } from '@mui/icons-material';
import {
    ASSIGNMENT_TITLE_MAX,
    DEFAULT_ASSIGNMENT_SETTINGS,
} from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import {
    useAssignmentDefaults,
    useClassSets,
    useCreateAssignment,
} from 'state/api/classesAPI';
import AssignmentSettingsFields from './AssignmentSettingsFields';
import {
    applyDraftEdit,
    changedSettings,
    draftToSettings,
    NO_EDITS,
    settingsToDraft,
} from './assignmentSettingsDraft';
import { assignmentSettingsChips } from './assignmentSettingsSummary';

type Props = { open: boolean; onClose: () => void; classId: string };

const titleFor = (setTitle: string) =>
    setTitle.trim().slice(0, ASSIGNMENT_TITLE_MAX);

const CreateAssignmentDialog = ({ open, onClose, classId }: Props) => {
    const { t } = useTranslation();
    const { t: tStudy } = useTranslation('study');
    const sets = useClassSets(classId);
    const create = useCreateAssignment(classId);
    const defaults = useAssignmentDefaults(open);
    // Only the teacher's changes are kept: the shown settings are the
    // instance defaults with these on top, and only these are sent, so the
    // server applies its defaults to the rest even before they load here.
    const [edits, setEdits] = useState(NO_EDITS);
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
    const draft = {
        ...settingsToDraft(defaults.data ?? DEFAULT_ASSIGNMENT_SETTINGS),
        ...edits.edits,
    };
    const settings = draftToSettings(draft);
    const summary = settings
        ? assignmentSettingsChips(settings, t, tStudy).join(' · ') ||
          t('classes.assignments.settings.noRestrictions')
        : null;
    const valid =
        settings !== null &&
        chosen &&
        trimmed.length >= 1 &&
        trimmed.length <= ASSIGNMENT_TITLE_MAX &&
        (dueTime === null || !Number.isNaN(dueTime));

    const reset = () => {
        setStudysetUUID('');
        setTitle('');
        setTitleEdited(false);
        setDue('');
        setEdits(NO_EDITS);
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
        if (!open || !valid || !settings || create.isPending) return;
        const changed = changedSettings(settings, edits.dirty);
        try {
            await create.mutateAsync({
                studysetUUID,
                title: trimmed,
                dueAt:
                    dueTime === null ? null : new Date(dueTime).toISOString(),
                ...(changed ? { settings: changed } : {}),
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
            maxWidth="sm"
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
                        <Accordion disableGutters variant="outlined">
                            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                                <Stack spacing={0.25}>
                                    <Typography fontWeight={600}>
                                        {t(
                                            'classes.assignments.settings.section'
                                        )}
                                    </Typography>
                                    {summary && (
                                        <Typography
                                            variant="body2"
                                            color="text.secondary"
                                        >
                                            {summary}
                                        </Typography>
                                    )}
                                    {settings === null && (
                                        <Typography
                                            variant="body2"
                                            color="error"
                                        >
                                            {t(
                                                'classes.assignments.settings.invalid'
                                            )}
                                        </Typography>
                                    )}
                                    {!defaults.isSuccess && (
                                        <Typography
                                            variant="caption"
                                            color="text.secondary"
                                        >
                                            {t(
                                                'classes.assignments.settings.defaultsPending'
                                            )}
                                        </Typography>
                                    )}
                                </Stack>
                            </AccordionSummary>
                            <AccordionDetails>
                                <AssignmentSettingsFields
                                    value={draft}
                                    onChange={(next, changed) =>
                                        setEdits((current) =>
                                            applyDraftEdit(
                                                current,
                                                next,
                                                changed
                                            )
                                        )
                                    }
                                    disabled={create.isPending}
                                />
                            </AccordionDetails>
                        </Accordion>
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
