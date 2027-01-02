import {
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Stack,
} from '@mui/material';
import { useTranslation } from 'react-i18next';

const NAMESPACES = ['admin', 'common'] as const;

type Props = {
    open: boolean;
    username: string;
    email: string;
    busy: boolean;
    onClose: () => void;
    onConfirm: () => void;
    onExited: () => void;
};

const RemoveUsernameDialog = ({
    open,
    username,
    email,
    busy,
    onClose,
    onConfirm,
    onExited,
}: Props) => {
    const { t } = useTranslation(NAMESPACES);
    const close = () => {
        if (!busy) onClose();
    };

    return (
        <Dialog
            open={open}
            onClose={close}
            fullWidth
            maxWidth="xs"
            aria-labelledby="admin-remove-username-title"
            TransitionProps={{ onExited }}
        >
            <DialogTitle
                id="admin-remove-username-title"
                sx={{ overflowWrap: 'anywhere' }}
            >
                {t('profileReports.confirmTitle', { name: `@${username}` })}
            </DialogTitle>
            <DialogContent>
                <Stack spacing={2}>
                    <DialogContentText>
                        {t('profileReports.confirmBody')}
                    </DialogContentText>
                    <DialogContentText
                        sx={{
                            fontWeight: 'fontWeightBold',
                            overflowWrap: 'anywhere',
                        }}
                    >
                        {t('profileReports.confirmSignIn', { email })}
                    </DialogContentText>
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={close} disabled={busy}>
                    {t('common:buttons.cancel')}
                </Button>
                <Button
                    variant="contained"
                    color="error"
                    disabled={busy}
                    onClick={onConfirm}
                >
                    {t('profileReports.removeUsername')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default RemoveUsernameDialog;
