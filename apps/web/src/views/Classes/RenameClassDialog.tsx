import { FormEvent, useState } from 'react';
import {
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    TextField,
} from '@mui/material';
import { CLASS_NAME_MAX } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { useRenameClass } from 'state/api/classesAPI';

type Props = {
    open: boolean;
    onClose: () => void;
    classId: string;
    name: string;
};

const RenameClassDialog = ({ open, onClose, classId, name }: Props) => {
    const { t } = useTranslation();
    const rename = useRenameClass(classId);
    const [value, setValue] = useState(name);
    // Start from the current name each time the dialog opens.
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) setValue(name);
    }
    const trimmed = value.trim();
    const valid =
        trimmed.length >= 1 &&
        trimmed.length <= CLASS_NAME_MAX &&
        trimmed !== name;

    // A pending rename closes the dialog when it lands, so keep it open and
    // the field fixed until then.
    const close = () => {
        if (!rename.isPending) onClose();
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (!valid || rename.isPending) return;
        try {
            await rename.mutateAsync(trimmed);
            toast.success(t('classes.rename.renamed', { name: trimmed }));
            onClose();
        } catch {
            toast.error(t('classes.rename.failed'));
        }
    };

    return (
        <Dialog
            open={open}
            onClose={close}
            fullWidth
            maxWidth="xs"
            PaperProps={{ component: 'form', onSubmit: handleSubmit }}
        >
            <DialogTitle>{t('classes.rename.title')}</DialogTitle>
            <DialogContent>
                <TextField
                    autoFocus
                    margin="dense"
                    label={t('classes.rename.nameLabel')}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    inputProps={{
                        maxLength: CLASS_NAME_MAX,
                        // Not disabled: that would drop focus before a retry.
                        readOnly: rename.isPending,
                    }}
                    fullWidth
                    required
                />
            </DialogContent>
            <DialogActions>
                <Button onClick={close} disabled={rename.isPending}>
                    {t('buttons.cancel')}
                </Button>
                <Button
                    type="submit"
                    variant="contained"
                    disabled={!valid || rename.isPending}
                >
                    {t('classes.rename.submit')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default RenameClassDialog;
