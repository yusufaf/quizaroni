import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Dialog,
    DialogContent,
    DialogContentText,
    FormControl,
    FormControlLabel,
    FormLabel,
    Radio,
    RadioGroup,
    TextField,
} from '@mui/material';
import {
    REPORT_DETAILS_MAX_CHARS,
    REPORT_REASONS,
    type ReportReason,
} from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { isHttpStatus } from 'state/api/apiClient';
import { useReportSet } from 'state/api/reportsAPI';
import { StyledDialogActions } from 'styles/AppStyles';

type Props = {
    open: boolean;
    studysetUUID: string;
    onClose: () => void;
    onReported: () => void;
};

const TOAST_OPTIONS = { position: toast.POSITION.BOTTOM_LEFT };

const errorKey = (error: unknown) => {
    if (isHttpStatus(error, 403)) return 'report.ownSet';
    if (isHttpStatus(error, 404)) return 'report.unavailable';
    if (isHttpStatus(error, 429)) return 'report.rateLimited';
    return 'report.error';
};

const ReportSetDialog = ({
    open,
    studysetUUID,
    onClose,
    onReported,
}: Props) => {
    const { t } = useTranslation();
    const { mutateAsync, isPending } = useReportSet();
    const [reason, setReason] = useState<ReportReason | null>(null);
    const [details, setDetails] = useState('');
    const [error, setError] = useState<ReturnType<typeof errorKey> | null>(
        null
    );
    // isPending only flips after a render, so a fast double Enter would
    // otherwise send two reports.
    const inFlight = useRef(false);
    // False once closed or unmounted, when the alert below can't be seen.
    const visible = useRef(false);
    useEffect(() => {
        visible.current = open;
        return () => {
            visible.current = false;
        };
    }, [open]);

    const onSubmit = async (event: FormEvent) => {
        event.preventDefault();
        // A portal's events still bubble to the React parent.
        event.stopPropagation();
        if (reason === null || inFlight.current) return;
        inFlight.current = true;
        setError(null);
        try {
            const { status } = await mutateAsync({
                studysetUUID,
                reason,
                ...(details.trim() ? { details: details.trim() } : {}),
            });
            if (status === 'reported') {
                toast.success(t('report.success'), TOAST_OPTIONS);
            } else {
                toast.info(t('report.already'), TOAST_OPTIONS);
            }
            onReported();
            onClose();
        } catch (err) {
            const key = errorKey(err);
            if (visible.current) setError(key);
            else toast.error(t(key), TOAST_OPTIONS);
        } finally {
            inFlight.current = false;
        }
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            fullWidth
            maxWidth="sm"
        >
            <StandardDialogTitle title={t('report.title')} onClose={onClose} />
            <form onSubmit={onSubmit}>
                <DialogContent>
                    <DialogContentText>{t('report.intro')}</DialogContentText>
                    <FormControl sx={{ mt: 2 }}>
                        <FormLabel id="report-reason-label">
                            {t('report.reasonLabel')}
                        </FormLabel>
                        <RadioGroup
                            aria-labelledby="report-reason-label"
                            name="report-reason"
                            value={reason ?? ''}
                            onChange={(e) =>
                                setReason(e.target.value as ReportReason)
                            }
                        >
                            {REPORT_REASONS.map((value) => (
                                <FormControlLabel
                                    key={value}
                                    value={value}
                                    control={<Radio />}
                                    label={t(`report.reasons.${value}`)}
                                />
                            ))}
                        </RadioGroup>
                    </FormControl>
                    <TextField
                        id="report-details"
                        label={t('report.detailsLabel')}
                        value={details}
                        onChange={(e) => setDetails(e.target.value)}
                        inputProps={{ maxLength: REPORT_DETAILS_MAX_CHARS }}
                        fullWidth
                        multiline
                        minRows={3}
                        sx={{ mt: 2 }}
                    />
                    {error && (
                        <Alert severity="error" role="alert" sx={{ mt: 2 }}>
                            {t(error)}
                        </Alert>
                    )}
                </DialogContent>
                <StyledDialogActions>
                    <Button variant="text" onClick={onClose}>
                        {t('buttons.cancel')}
                    </Button>
                    <Button
                        type="submit"
                        variant="contained"
                        disabled={reason === null || isPending}
                    >
                        {t('report.submit')}
                    </Button>
                </StyledDialogActions>
            </form>
        </Dialog>
    );
};

export default ReportSetDialog;
