import { useState } from 'react';
import {
    Alert,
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
import { useReportImage } from 'state/api/imagesAPI';

type Props = {
    image: { pageId: number; title: string };
    onReported: () => void;
    /** After the closing animation, when focus can move. */
    onExited: () => void;
};

const errorKey = (error: unknown) => {
    if (!navigator.onLine) return 'imageSearch.offline';
    return isHttpStatus(error, 429) ? 'report.rateLimited' : 'report.error';
};

const ReportImageDialog = ({ image, onReported, onExited }: Props) => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(true);
    const report = useReportImage();

    const close = () => {
        if (!report.isPending) setOpen(false);
    };
    const send = () => {
        if (report.isPending) return;
        report.mutate(image.pageId, {
            onSuccess: ({ status }) => {
                if (status === 'allowed') {
                    toast.info(t('imageSearch.reportReviewed'));
                } else {
                    toast.success(t('report.success'));
                    onReported();
                }
                setOpen(false);
            },
        });
    };

    return (
        <Dialog
            open={open}
            onClose={close}
            fullWidth
            maxWidth="xs"
            aria-labelledby="report-image-title"
            aria-describedby="report-image-body"
            TransitionProps={{ onExited }}
        >
            <DialogTitle
                id="report-image-title"
                sx={{ overflowWrap: 'anywhere' }}
            >
                {t('imageSearch.reportTitle', { title: image.title })}
            </DialogTitle>
            <DialogContent>
                <DialogContentText id="report-image-body">
                    {t('imageSearch.reportBody')}
                </DialogContentText>
                {report.isError && (
                    <Alert severity="error" role="alert" sx={{ mt: 2 }}>
                        {t(errorKey(report.error))}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={close} aria-disabled={report.isPending}>
                    {t('buttons.cancel')}
                </Button>
                <Button
                    variant="contained"
                    onClick={send}
                    aria-disabled={report.isPending}
                >
                    {t('report.action')}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default ReportImageDialog;
