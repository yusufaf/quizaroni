import {
    Button,
    Dialog,
    DialogContent,
    DialogContentText,
} from '@mui/material/';
import { useTranslation } from 'react-i18next';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { StyledDialogActions } from 'styles/AppStyles';

type Props = {
    onStay: () => void;
    onLeave: () => void;
};

/**
 * Asks before leaving a page with unsaved changes. Staying is the default:
 * it has focus, and Escape or the close button choose it too.
 */
const UnsavedChangesDialog = ({ onStay, onLeave }: Props) => {
    const { t } = useTranslation();

    return (
        <Dialog
            open
            onClose={onStay}
            aria-describedby="unsaved-changes-body"
            fullWidth
        >
            <StandardDialogTitle
                title={t('unsavedChanges.title')}
                onClose={onStay}
            />
            <DialogContent sx={{ paddingBottom: 0 }}>
                <DialogContentText id="unsaved-changes-body">
                    {t('unsavedChanges.body')}
                </DialogContentText>
            </DialogContent>
            <StyledDialogActions>
                <Button autoFocus onClick={onStay}>
                    {t('unsavedChanges.stay')}
                </Button>
                <Button variant="contained" color="error" onClick={onLeave}>
                    {t('unsavedChanges.leave')}
                </Button>
            </StyledDialogActions>
        </Dialog>
    );
};

export default UnsavedChangesDialog;
