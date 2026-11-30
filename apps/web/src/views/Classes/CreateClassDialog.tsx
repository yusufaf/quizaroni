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
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useCreateClass } from 'state/api/classesAPI';

type Props = { open: boolean; onClose: () => void };

const CreateClassDialog = ({ open, onClose }: Props) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [name, setName] = useState('');
    const create = useCreateClass();
    const trimmed = name.trim();
    const valid = trimmed.length >= 1 && trimmed.length <= CLASS_NAME_MAX;

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (!valid) return;
        try {
            const created = await create.mutateAsync(trimmed);
            navigate(`/classes/${created.id}`);
        } catch {
            toast.error(t('classes.create.failed'));
        }
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            fullWidth
            maxWidth="xs"
            PaperProps={{ component: 'form', onSubmit: handleSubmit }}
        >
            <DialogTitle>{t('classes.create.title')}</DialogTitle>
            <DialogContent>
                <TextField
                    autoFocus
                    margin="dense"
                    label={t('classes.create.nameLabel')}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    inputProps={{ maxLength: CLASS_NAME_MAX }}
                    fullWidth
                    required
                />
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>{t('buttons.cancel')}</Button>
                <Button
                    type="submit"
                    variant="contained"
                    disabled={!valid || create.isPending}
                >
                    {t('classes.create.submit')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default CreateClassDialog;
