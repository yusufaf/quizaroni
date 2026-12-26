import { FiberManualRecord, Stop } from '@mui/icons-material';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    LinearProgress,
    Typography,
} from '@mui/material';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    MAX_SECONDS,
    useRecorder,
    type RecorderNotice,
} from 'shared/audio/recorder/useRecorder';
import type { CardSide } from 'shared/types';

type Props = {
    association: CardSide;
    open: boolean;
    /** Uploads the take. False keeps the dialog open, so it isn't lost. */
    onAdd: (file: File) => Promise<boolean>;
    onClose: () => void;
    onExited: () => void;
};

const clock = (seconds: number) => {
    const whole = Math.floor(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** Records a clip for one side of a card: record, listen, then add it. */
const RecordDialog = ({
    association,
    open,
    onAdd,
    onClose,
    onExited,
}: Props) => {
    const { t } = useTranslation();
    const titleId = useId();
    const {
        phase,
        notice,
        take,
        seconds,
        level,
        start,
        stop,
        cancelStart,
        discard,
    } = useRecorder();
    const [confirming, setConfirming] = useState(false);
    const [adding, setAdding] = useState(false);

    const preview = useRef<HTMLAudioElement>(null);
    const closed = useRef(false);

    // Off the record button: a second press meant to stop, just after the
    // limit did, would start again.
    useEffect(() => {
        if (take) preview.current?.focus();
    }, [take]);

    const recording = phase === 'recording';
    const busy = phase === 'starting' || phase === 'processing' || adding;

    const close = () => {
        closed.current = true;
        discard();
        setConfirming(false);
        onClose();
    };
    const requestClose = () => {
        // An upload goes on, and a message says how it ended.
        if (adding) close();
        // Escape while recording ends the take instead of losing it.
        else if (recording) stop();
        else if (take && phase === 'starting') cancelStart();
        else if (take || phase === 'processing') setConfirming(true);
        else close();
    };

    const add = async () => {
        if (!take || adding) return;
        setAdding(true);
        const added = await onAdd(take.file);
        setAdding(false);
        if (added && !closed.current) close();
    };

    const noticeText: Record<RecorderNotice, string> = {
        denied: t('recorder.denied'),
        noMic: t('recorder.noMic'),
        failed: t('recorder.failed'),
        tooShort: t('recorder.tooShort'),
        limit: t('recorder.limit'),
        interrupted: t('recorder.interrupted'),
    };
    // Said by screen readers, so nothing while the microphone is on: it would
    // end up in the recording.
    const status = () => {
        if (phase === 'starting' || recording) return '';
        if (phase === 'processing') return t('recorder.processing');
        if (notice) return noticeText[notice];
        return phase === 'ready' ? t('recorder.ready') : '';
    };

    const primaryLabel = () => {
        if (phase === 'starting') return t('recorder.starting');
        if (recording) return t('recorder.stop');
        return take ? t('recorder.again') : t('recorder.start');
    };

    return (
        <Dialog
            open={open}
            onClose={requestClose}
            aria-labelledby={titleId}
            fullWidth
            maxWidth="xs"
            TransitionProps={{ onExited }}
        >
            <DialogTitle id={titleId}>
                {confirming
                    ? t('recorder.discardTitle')
                    : association === 'term'
                      ? t('recorder.titleTerm')
                      : t('recorder.titleDefinition')}
            </DialogTitle>
            {confirming ? (
                <DialogActions>
                    <Button autoFocus onClick={() => setConfirming(false)}>
                        {t('recorder.keep')}
                    </Button>
                    <Button color="error" variant="contained" onClick={close}>
                        {t('recorder.discard')}
                    </Button>
                </DialogActions>
            ) : (
                <>
                    <DialogContent>
                        <DialogContentText variant="body2" sx={{ mb: 2 }}>
                            {t('recorder.whoCanHear')}
                        </DialogContentText>
                        {recording && (
                            <Box sx={{ mb: 2 }}>
                                <Typography component="p">
                                    {t('recorder.recording')}{' '}
                                    {`${clock(seconds)} / ${clock(MAX_SECONDS)}`}
                                </Typography>
                                <LinearProgress
                                    aria-hidden
                                    variant="determinate"
                                    value={level * 100}
                                    sx={{
                                        mt: 1,
                                        height: '0.5rem',
                                        borderRadius: '0.25rem',
                                    }}
                                />
                            </Box>
                        )}
                        <Typography
                            role="status"
                            sx={{ '&:not(:empty)': { mb: 2 } }}
                        >
                            {status()}
                        </Typography>
                        {take && phase === 'ready' && (
                            // Speech the user just recorded has no captions.
                            // eslint-disable-next-line jsx-a11y/media-has-caption
                            <audio
                                ref={preview}
                                controls
                                src={take.url}
                                aria-label={t('recorder.preview')}
                                style={{ width: '100%', marginBottom: '1rem' }}
                            />
                        )}
                        {/* One button for every step, so focus stays on it. */}
                        <Button
                            autoFocus
                            fullWidth
                            variant={take ? 'outlined' : 'contained'}
                            color={recording ? 'error' : 'primary'}
                            aria-disabled={busy}
                            startIcon={
                                recording ? <Stop /> : <FiberManualRecord />
                            }
                            onClick={() => {
                                if (busy) return;
                                if (recording) stop();
                                else void start();
                            }}
                        >
                            {primaryLabel()}
                        </Button>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={requestClose} disabled={recording}>
                            {t('buttons.cancel')}
                        </Button>
                        <Button
                            variant="contained"
                            onClick={() => void add()}
                            disabled={!take || phase !== 'ready'}
                            aria-disabled={adding}
                        >
                            {adding ? t('recorder.adding') : t('recorder.add')}
                        </Button>
                    </DialogActions>
                </>
            )}
        </Dialog>
    );
};

export default RecordDialog;
