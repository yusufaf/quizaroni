import { FormEvent, useState } from 'react';
import { Button, Stack, TextField } from '@mui/material';
import { STREAM_TEXT_MAX } from '@quizaroni/shared-types';
import { toast } from 'react-toastify';

type Props = {
    label: string;
    submitLabel: string;
    // Shown in a toast when onSubmit rejects; the text stays for a retry.
    failedMessage: string;
    onSubmit: (body: string) => Promise<unknown>;
    size?: 'small' | 'medium';
};

const StreamTextForm = ({
    label,
    submitLabel,
    failedMessage,
    onSubmit,
    size = 'medium',
}: Props) => {
    const [value, setValue] = useState('');
    const [pending, setPending] = useState(false);
    const trimmed = value.trim();

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (trimmed === '' || pending) return;
        setPending(true);
        try {
            await onSubmit(trimmed);
            setValue('');
        } catch {
            toast.error(failedMessage);
        } finally {
            setPending(false);
        }
    };

    return (
        <Stack
            component="form"
            onSubmit={handleSubmit}
            direction="row"
            spacing={1}
            alignItems="flex-start"
        >
            <TextField
                label={label}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                multiline
                minRows={size === 'small' ? 1 : 2}
                size={size}
                fullWidth
                inputProps={{
                    maxLength: STREAM_TEXT_MAX,
                    // Not disabled: that would drop focus before a retry.
                    readOnly: pending,
                }}
            />
            <Button
                type="submit"
                variant={size === 'small' ? 'text' : 'contained'}
                disabled={trimmed === '' || pending}
            >
                {submitLabel}
            </Button>
        </Stack>
    );
};

export default StreamTextForm;
