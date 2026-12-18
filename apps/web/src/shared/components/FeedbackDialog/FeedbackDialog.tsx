import {
    Button,
    TextField,
    Dialog,
    DialogContent,
    DialogContentText,
    Link,
} from '@mui/material';
import { StyledDialogActions } from 'styles/AppStyles';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { useState } from 'react';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { NewTabHint } from 'shared/components/DocsLink/DocsLink';
import { FEEDBACK_MAX_CHARS, GITHUB_NEW_ISSUE_URL } from 'shared/constants';
import { isHttpStatus } from 'state/api/apiClient';
import { useSendFeedback } from 'state/api/feedbackAPI';
import { useGlobalStore } from 'state/stores/global';

const FeedbackDialog = () => {
    const { t } = useTranslation();
    const { feedbackDialogOpen: open, setFeedbackDialogOpen } =
        useGlobalStore();
    const { mutate, isPending } = useSendFeedback();
    const [feedbackText, setFeedbackText] = useState<string>('');

    const onClose = () => {
        setFeedbackDialogOpen(false);
    };

    const onSubmit = () => {
        mutate(feedbackText.trim(), {
            onSuccess: () => {
                toast.success(t('feedbackDialog.sent'));
                setFeedbackText('');
                onClose();
            },
            // The text stays, so the user can try again.
            onError: (err) => {
                toast.error(
                    t(
                        isHttpStatus(err, 429)
                            ? 'feedbackDialog.rateLimited'
                            : 'feedbackDialog.failed'
                    )
                );
            },
        });
    };

    return (
        <div>
            <Dialog open={open} onClose={onClose}>
                <StandardDialogTitle
                    title={t('feedbackDialog.title')}
                    onClose={onClose}
                />
                <DialogContent>
                    <DialogContentText>
                        {t('feedbackDialog.body')}
                    </DialogContentText>
                    <TextField
                        label={t('feedbackDialog.label')}
                        value={feedbackText}
                        onChange={(e) => setFeedbackText(e.target.value)}
                        inputProps={{ maxLength: FEEDBACK_MAX_CHARS }}
                        autoFocus
                        fullWidth
                        variant="outlined"
                        multiline={true}
                        minRows={4}
                        sx={{
                            marginTop: '1rem',
                        }}
                    />
                    <Link
                        href={GITHUB_NEW_ISSUE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        variant="body2"
                        sx={{ display: 'inline-block', marginTop: '0.75rem' }}
                    >
                        {t('feedbackDialog.reportBug')}
                        <NewTabHint />
                    </Link>
                </DialogContent>
                <StyledDialogActions>
                    <Button variant="text" onClick={onClose}>
                        {t('buttons.cancel')}
                    </Button>
                    <Button
                        variant="contained"
                        disabled={!feedbackText.trim() || isPending}
                        onClick={onSubmit}
                    >
                        {t('buttons.submit')}
                    </Button>
                </StyledDialogActions>
            </Dialog>
        </div>
    );
};

export default FeedbackDialog;
