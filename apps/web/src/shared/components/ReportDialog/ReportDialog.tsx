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
    type ProfileReportReason,
    REPORT_DETAILS_MAX_CHARS,
    type ReportReason,
} from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { isHttpStatus } from 'state/api/apiClient';
import { StyledDialogActions } from 'styles/AppStyles';

type Reason = ReportReason | ProfileReportReason;

type Props<R extends Reason> = {
    open: boolean;
    title: string;
    intro: string;
    reasons: readonly R[];
    messages: { already: string; own: string; unavailable: string };
    send: (input: {
        reason: R;
        details?: string;
    }) => Promise<{ status: 'reported' | 'already_reported' }>;
    onClose: () => void;
    onReported: () => void;
    onExited?: () => void;
};

const TOAST_OPTIONS = { position: toast.POSITION.BOTTOM_LEFT };

/** Reports a public set or profile to the people who run the server. */
const ReportDialog = <R extends Reason>({
    open,
    title,
    intro,
    reasons,
    messages,
    send,
    onClose,
    onReported,
    onExited,
}: Props<R>) => {
    const { t } = useTranslation();
    const [isPending, setIsPending] = useState(false);
    const [reason, setReason] = useState<R | null>(null);
    const [details, setDetails] = useState('');
    const [error, setError] = useState<string | null>(null);

    const errorText = (error: unknown) => {
        if (isHttpStatus(error, 403)) return messages.own;
        if (isHttpStatus(error, 404)) return messages.unavailable;
        if (isHttpStatus(error, 429)) return t('report.rateLimited');
        return t('report.error');
    };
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
        setIsPending(true);
        setError(null);
        try {
            const { status } = await send({
                reason,
                ...(details.trim() ? { details: details.trim() } : {}),
            });
            if (status === 'reported') {
                toast.success(t('report.success'), TOAST_OPTIONS);
            } else {
                toast.info(messages.already, TOAST_OPTIONS);
            }
            onReported();
            onClose();
        } catch (err) {
            const text = errorText(err);
            if (visible.current) setError(text);
            else toast.error(text, TOAST_OPTIONS);
        } finally {
            inFlight.current = false;
            setIsPending(false);
        }
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            fullWidth
            maxWidth="sm"
            TransitionProps={{ onExited }}
        >
            <StandardDialogTitle title={title} onClose={onClose} />
            <form onSubmit={onSubmit}>
                <DialogContent>
                    <DialogContentText>{intro}</DialogContentText>
                    <FormControl sx={{ mt: 2 }}>
                        <FormLabel id="report-reason-label">
                            {t('report.reasonLabel')}
                        </FormLabel>
                        <RadioGroup
                            aria-labelledby="report-reason-label"
                            name="report-reason"
                            value={reason ?? ''}
                            onChange={(e) => setReason(e.target.value as R)}
                        >
                            {reasons.map((value) => (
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
                            {error}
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

export default ReportDialog;
