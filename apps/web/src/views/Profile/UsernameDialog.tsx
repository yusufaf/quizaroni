import { type FormEvent, useId, useState } from 'react';
import {
    Button,
    Dialog,
    DialogContent,
    DialogContentText,
    TextField,
} from '@mui/material';
import { isValidUsername } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import StandardDialogTitle from 'shared/components/StandardDialogTitle/StandardDialogTitle';
import { StyledDialogActions } from 'shared/styles/AppStyles';
import { useChangeUsername } from './useChangeUsername';

type Props = {
    open: boolean;
    title: string;
    /** What the change does to things already shared. */
    note?: string;
    current: string | null;
    onClose: () => void;
    onChanged?: () => void;
};

const UsernameDialog = ({
    open,
    title,
    note,
    current,
    onClose,
    onChanged,
}: Props) => {
    const { t } = useTranslation(['profile', 'common']);
    const noteId = useId();
    const [username, setUsername] = useState('');
    const { changeUsername, isPending } = useChangeUsername();

    const trimmed = username.trim();
    const isValid = isValidUsername(trimmed);

    const onSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (!isValid || trimmed === current || isPending) return;
        if (!(await changeUsername(trimmed))) return;
        setUsername('');
        onChanged?.();
        onClose();
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            fullWidth
            maxWidth="xs"
            aria-describedby={note ? noteId : undefined}
        >
            <StandardDialogTitle title={title} onClose={onClose} />
            <form onSubmit={(e) => void onSubmit(e)}>
                <DialogContent
                    sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
                >
                    {note && (
                        <DialogContentText id={noteId}>
                            {note}
                        </DialogContentText>
                    )}
                    <TextField
                        autoFocus
                        autoComplete="off"
                        label={t('account.usernameLabel')}
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        error={trimmed !== '' && !isValid}
                        helperText={t('account.usernameRule')}
                    />
                </DialogContent>
                <StyledDialogActions>
                    <Button onClick={onClose}>
                        {t('common:buttons.cancel')}
                    </Button>
                    <Button
                        type="submit"
                        variant="contained"
                        disabled={!isValid || trimmed === current || isPending}
                    >
                        {t('common:buttons.save')}
                    </Button>
                </StyledDialogActions>
            </form>
        </Dialog>
    );
};

export default UsernameDialog;
