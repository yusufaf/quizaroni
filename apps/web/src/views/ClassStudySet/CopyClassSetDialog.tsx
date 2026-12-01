import {
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { isHttpStatus } from 'state/api/apiClient';
import { useCopyPublicStudyset } from 'state/api/studysetsAPI';

type Props = {
    open: boolean;
    onClose: () => void;
    studysetUUID: string;
};

// A copy leaves the class behind, so say so before making it.
const CopyClassSetDialog = ({ open, onClose, studysetUUID }: Props) => {
    const { t } = useTranslation();
    const copy = useCopyPublicStudyset();

    const handleCopy = async () => {
        try {
            await copy.mutateAsync({ studysetUUID });
            toast.success(t('classSet.copySuccess'));
            onClose();
        } catch (error) {
            toast.error(
                isHttpStatus(error, 404)
                    ? t('classSet.copyUnavailable')
                    : t('classSet.copyFailed')
            );
        }
    };

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
            <DialogTitle>{t('classSet.copyTitle')}</DialogTitle>
            <DialogContent>
                <DialogContentText>{t('classSet.copyBody')}</DialogContentText>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>{t('buttons.cancel')}</Button>
                <Button
                    variant="contained"
                    onClick={handleCopy}
                    disabled={copy.isPending}
                >
                    {t('classSet.copyConfirm')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default CopyClassSetDialog;
