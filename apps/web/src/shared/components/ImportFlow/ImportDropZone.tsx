import { useRef, useState } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material/';
import { CloudUpload as CloudUploadIcon } from '@mui/icons-material';

type Props = {
    prompt: string;
    detail?: string;
    busyText?: string | false;
    // Not clickable, but keeps focus, which a disabled button would drop.
    ariaDisabled?: boolean;
    disabled?: boolean;
    minHeight: string;
    onClick: () => void;
    // The first dropped file, and how many there were.
    onDropFile: (file: File | null, count: number) => void;
};

// A button that opens the file picker and also takes dropped files.
const ImportDropZone = ({
    prompt,
    detail,
    busyText,
    ariaDisabled,
    disabled,
    minHeight,
    onClick,
    onDropFile,
}: Props) => {
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const dragCounterRef = useRef<number>(0);

    const handleDragEnter = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current += 1;
        if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
            setIsDragging(true);
        }
    };

    const handleDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current -= 1;
        if (dragCounterRef.current === 0) {
            setIsDragging(false);
        }
    };

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
        dragCounterRef.current = 0;
        const { files } = e.dataTransfer;
        onDropFile(files.item(0), files.length);
    };

    return (
        // The drag handlers sit outside the button: a disabled button gets no
        // pointer events, and the browser would open a file dropped then.
        <Box
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            sx={{ position: 'relative' }}
        >
            <ButtonBase
                onClick={onClick}
                disabled={disabled}
                aria-disabled={ariaDisabled || undefined}
                sx={{
                    width: '100%',
                    minHeight,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.75rem',
                    border: '2px dashed',
                    borderColor: isDragging ? 'primary.main' : 'divider',
                    borderRadius: '0.5rem',
                    transition: 'border-color 0.2s ease',
                }}
            >
                <CloudUploadIcon
                    sx={{
                        fontSize: 48,
                        color: isDragging ? 'primary.main' : 'text.secondary',
                    }}
                />
                <Typography
                    component="span"
                    variant="body2"
                    color={isDragging ? 'primary.main' : 'text.secondary'}
                    align="center"
                >
                    {prompt}
                </Typography>
                {detail && (
                    <Typography
                        component="span"
                        variant="caption"
                        color="text.secondary"
                        align="center"
                    >
                        {detail}
                    </Typography>
                )}
                {busyText && (
                    <Typography
                        component="span"
                        variant="caption"
                        color="text.secondary"
                    >
                        {busyText}
                    </Typography>
                )}
            </ButtonBase>
        </Box>
    );
};

export default ImportDropZone;
