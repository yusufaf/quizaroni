import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';

type Props = { text: string; sx?: SxProps<Theme> };

/** Two lines of text, with a button for the rest only when there is more. */
const ClampedText = ({ text, sx }: Props) => {
    const { t } = useTranslation();
    const id = useId();
    const textRef = useRef<HTMLParagraphElement>(null);
    const [expanded, setExpanded] = useState(false);
    const [isCut, setIsCut] = useState(false);

    useEffect(() => setExpanded(false), [text]);

    useLayoutEffect(() => {
        const element = textRef.current;
        // Expanded, nothing is cut off, but the button has to stay.
        if (!element || expanded) return;
        const measure = () =>
            setIsCut(element.scrollHeight > element.clientHeight + 1);
        measure();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [text, expanded]);

    return (
        <Box sx={sx}>
            <Typography
                ref={textRef}
                id={id}
                component="p"
                sx={{
                    overflowWrap: 'anywhere',
                    ...(!expanded && {
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                    }),
                }}
            >
                {text}
            </Typography>
            {isCut && (
                <Button
                    size="small"
                    color="inherit"
                    aria-expanded={expanded}
                    aria-controls={id}
                    onClick={() => setExpanded(!expanded)}
                    sx={{
                        minHeight: '2.75rem',
                        ml: '-0.3125rem',
                        textDecoration: 'underline',
                        textUnderlineOffset: '0.1875rem',
                    }}
                >
                    {expanded
                        ? t('viewStudySet.showLess')
                        : t('viewStudySet.showMore')}
                </Button>
            )}
        </Box>
    );
};

export default ClampedText;
