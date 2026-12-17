import { ContentCopyRounded } from '@mui/icons-material/';
import {
    Button,
    Dialog,
    DialogContent,
    Stack,
    TextField,
    Typography,
} from '@mui/material/';
import { useRef } from 'react';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import StandardDialogTitle from 'components/StandardDialogTitle/StandardDialogTitle';
import { Studyset } from 'shared/types';

// select() leaves read-only inputs unselected on iOS Safari.
const selectLink = (input: HTMLInputElement | HTMLTextAreaElement) =>
    input.setSelectionRange(0, input.value.length);

type Props = {
    open: boolean;
    onClose: () => void;
    studyset: Studyset | undefined;
    // Omitted when publishing is unavailable, which hides the hint's button.
    onOpenPublish?: () => void;
    // false when the server has publishing off (QZ_PUBLISH); undefined while
    // loading or unknown.
    publishEnabled?: boolean;
};

const ShareDialog = ({
    open,
    onClose,
    studyset,
    onOpenPublish,
    publishEnabled,
}: Props) => {
    const { t } = useTranslation();
    const linkRef = useRef<HTMLInputElement>(null);

    const studysetUUID = studyset?.studysetUUID;
    // A stale cached publiclyViewable never shows a dead link once the server
    // says publishing is off.
    const isPublished =
        publishEnabled !== false &&
        !!studysetUUID &&
        studyset?.metadata?.publiclyViewable === true;
    const url = `${window.location.origin}/view/${studysetUUID}`;

    // A missing navigator.clipboard (insecure origin) throws here too.
    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(url);
            toast.success(t('dialogs.share.copied'), {
                position: toast.POSITION.BOTTOM_LEFT,
            });
        } catch {
            // The toast asks the user to copy by hand, so have the link ready.
            // focus() fires no focus event if the field already has focus.
            const link = linkRef.current;
            if (link) {
                link.focus();
                selectLink(link);
            }
            toast.error(t('dialogs.share.copyFailed'), {
                position: toast.POSITION.BOTTOM_LEFT,
            });
        }
    };

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
            <StandardDialogTitle
                title={t('dialogs.share.title')}
                onClose={onClose}
            />
            <DialogContent>
                {isPublished ? (
                    <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={1}
                        sx={{ pt: 1 }}
                    >
                        <TextField
                            id="share-link"
                            label={t('dialogs.share.linkLabel')}
                            value={url}
                            fullWidth
                            inputRef={linkRef}
                            InputProps={{ readOnly: true }}
                            onFocus={(event) => selectLink(event.target)}
                        />
                        <Button
                            variant="contained"
                            startIcon={<ContentCopyRounded />}
                            onClick={handleCopy}
                            sx={{ flexShrink: 0 }}
                        >
                            {t('dialogs.share.copy')}
                        </Button>
                    </Stack>
                ) : (
                    <Stack spacing={2} alignItems="flex-start" sx={{ pt: 1 }}>
                        <Typography>
                            {publishEnabled === false
                                ? t('dialogs.share.publishingOff')
                                : t('dialogs.share.notPublished')}
                        </Typography>
                        {onOpenPublish && (
                            <Button variant="contained" onClick={onOpenPublish}>
                                {t('publish.menuPublish')}
                            </Button>
                        )}
                    </Stack>
                )}
            </DialogContent>
        </Dialog>
    );
};

export default ShareDialog;
