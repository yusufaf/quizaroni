import { useState } from 'react';
import {
    Alert,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    FormGroup,
    Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { LoadingIndicator } from 'shared/components';
import { useAddClassSets } from 'state/api/classesAPI';
import { useGetAllStudysets } from 'state/api/studysetsAPI';

type Props = {
    open: boolean;
    onClose: () => void;
    classId: string;
    existing: ReadonlySet<string>;
};

// A teacher picks from their own library; only sets they own can be shared.
const AddClassSetsDialog = ({ open, onClose, classId, existing }: Props) => {
    const { t } = useTranslation();
    const library = useGetAllStudysets();
    const add = useAddClassSets(classId);
    const [selected, setSelected] = useState<Set<string>>(new Set());

    const candidates = (library.data?.studysets ?? []).filter(
        (s) => !existing.has(s.studysetUUID)
    );

    const close = () => {
        setSelected(new Set());
        add.reset();
        onClose();
    };

    const toggle = (id: string) =>
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const handleAdd = async () => {
        try {
            await add.mutateAsync([...selected]);
            close();
        } catch {
            // The alert below shows the failure.
        }
    };

    return (
        <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
            <DialogTitle>{t('classes.sets.addTitle')}</DialogTitle>
            <DialogContent>
                {add.isError && (
                    <Alert severity="error" role="alert" sx={{ mb: 2 }}>
                        {t('classes.sets.addFailed')}
                    </Alert>
                )}
                {library.isLoading ? (
                    <LoadingIndicator />
                ) : candidates.length === 0 ? (
                    <Typography color="text.secondary">
                        {t('classes.sets.addEmpty')}
                    </Typography>
                ) : (
                    <FormGroup>
                        {candidates.map((set) => (
                            <FormControlLabel
                                key={set.studysetUUID}
                                control={
                                    <Checkbox
                                        checked={selected.has(set.studysetUUID)}
                                        onChange={() =>
                                            toggle(set.studysetUUID)
                                        }
                                    />
                                }
                                label={set.title}
                            />
                        ))}
                    </FormGroup>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={close}>{t('buttons.cancel')}</Button>
                <Button
                    variant="contained"
                    onClick={handleAdd}
                    disabled={selected.size === 0 || add.isPending}
                >
                    {t('classes.sets.addSubmit')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default AddClassSetsDialog;
