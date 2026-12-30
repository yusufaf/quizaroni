import { useEffect, useRef } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { cardTextProps } from 'shared/utilities/cardLanguage';
import AnswerText from './AnswerText';

type Props = {
    answer: string;
    textProps: ReturnType<typeof cardTextProps>;
    isRevealed: boolean;
    onReveal: () => void;
    onMark: (correct: boolean) => void;
};

/** Shows the answer when asked, then lets students say if they had it. */
const SelfMark = ({
    answer,
    textProps,
    isRevealed,
    onReveal,
    onMark,
}: Props) => {
    const { t } = useTranslation('study');
    const answerRef = useRef<HTMLDivElement>(null);
    // The button that had focus is gone, and this is what to read next.
    useEffect(() => {
        if (isRevealed) answerRef.current?.focus();
    }, [isRevealed]);

    if (!isRevealed) {
        return (
            <Stack alignItems="center" gap="1rem">
                <Typography
                    variant="body2"
                    color="text.secondary"
                    textAlign="center"
                >
                    {t('typeWriteStudy.selfMarkHint')}
                </Typography>
                <Button variant="contained" size="large" onClick={onReveal}>
                    {t('typeWriteStudy.showAnswer')}
                </Button>
            </Stack>
        );
    }
    return (
        <>
            <Box
                ref={answerRef}
                tabIndex={-1}
                role="group"
                aria-label={t('typeWriteStudy.correctAnswer')}
                sx={{ mb: '1.5rem', '&:focus': { outline: 'none' } }}
            >
                <AnswerText
                    label={t('typeWriteStudy.correctAnswer')}
                    answer={answer}
                    textProps={textProps}
                    isLabelHidden
                />
            </Box>
            <Stack
                direction="row"
                justifyContent="center"
                flexWrap="wrap"
                useFlexGap
                gap="1rem"
            >
                <Button
                    variant="outlined"
                    size="large"
                    onClick={() => onMark(false)}
                >
                    {t('typeWriteStudy.wasWrong')}
                </Button>
                <Button
                    variant="contained"
                    size="large"
                    onClick={() => onMark(true)}
                >
                    {t('typeWriteStudy.wasRight')}
                </Button>
            </Stack>
        </>
    );
};

export default SelfMark;
