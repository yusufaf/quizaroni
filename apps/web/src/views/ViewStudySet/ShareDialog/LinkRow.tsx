import type { Ref } from 'react';
import { useRef } from 'react';
import { ContentCopyRounded } from '@mui/icons-material/';
import { Button, Stack, TextField } from '@mui/material/';
import { useForkRef } from '@mui/material/utils';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';

// select() leaves read-only inputs unselected on iOS Safari.
const selectLink = (input: HTMLInputElement | HTMLTextAreaElement) =>
    input.setSelectionRange(0, input.value.length);

type Props = {
    id: string;
    label: string;
    url: string;
    inputRef?: Ref<HTMLInputElement>;
};

/** A read-only link with its Copy button. */
const LinkRow = ({ id, label, url, inputRef }: Props) => {
    const { t } = useTranslation();
    const linkRef = useRef<HTMLInputElement>(null);
    const fieldRef = useForkRef(linkRef, inputRef);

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
        <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            sx={{ pt: 1, width: '100%' }}
        >
            <TextField
                id={id}
                label={label}
                value={url}
                fullWidth
                inputRef={fieldRef}
                InputProps={{ readOnly: true }}
                onFocus={(event) => selectLink(event.target)}
            />
            <Button
                variant="contained"
                startIcon={<ContentCopyRounded />}
                onClick={handleCopy}
                // The dialog can hold two of these; the field's label says
                // which link this one copies.
                aria-describedby={`${id}-label`}
                sx={{ flexShrink: 0 }}
            >
                {t('dialogs.share.copy')}
            </Button>
        </Stack>
    );
};

export default LinkRow;
