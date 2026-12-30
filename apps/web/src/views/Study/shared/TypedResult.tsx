import { Box, Button, Stack, Typography } from '@mui/material';
import { VisuallyHidden } from 'components/VisuallyHidden/VisuallyHidden';
import type { MouseEvent, ReactNode, RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { cardTextProps } from 'shared/utilities/cardLanguage';
import type { Slip } from 'shared/utilities/checkAnswer';
import type { Verdict } from 'shared/utilities/judgeAnswer';
import AnswerText from './AnswerText';

export type TypedOutcome = {
    verdict: Verdict;
    /** What to say about the card's answer, if the verdict isn't enough. */
    slip?: Slip | 'spelling';
};

type Props = {
    outcome: TypedOutcome | undefined;
    answer: string;
    textProps: ReturnType<typeof cardTextProps>;
    /** The answer's play buttons. */
    sound: ReactNode;
    canDispute: boolean;
    isLastCard: boolean;
    wasRightRef: RefObject<HTMLButtonElement>;
    onContinue: (wasRight: boolean, e: MouseEvent) => void;
};

const SLIP_LABELS = {
    accents: 'typeWriteStudy.noteAccents',
    missing: 'typeWriteStudy.noteInFull',
    article: 'typeWriteStudy.noteArticle',
    spelling: 'typeWriteStudy.noteSpelling',
    other: 'typeWriteStudy.cardSays',
} as const;

const VERDICTS = {
    correct: ['typeWriteStudy.feedbackCorrect', 'success.main'],
    note: ['typeWriteStudy.feedbackCorrect', 'success.main'],
    close: ['typeWriteStudy.feedbackClose', 'text.primary'],
    wrong: ['typeWriteStudy.feedbackIncorrect', 'error.main'],
} as const;

const KeyHint = ({ children }: { children: string }) => (
    <Box component="span" aria-hidden sx={{ mr: '0.5rem', opacity: 0.7 }}>
        {children}
    </Box>
);

/** The mark for a typed answer, and what to do with it. */
const TypedResult = ({
    outcome,
    answer,
    textProps,
    sound,
    canDispute,
    isLastCard,
    wasRightRef,
    onContinue,
}: Props) => {
    const { t } = useTranslation('study');
    const isClose = outcome?.verdict === 'close';
    const [verdict, color] = VERDICTS[outcome?.verdict ?? 'wrong'];
    const label = isClose
        ? t('typeWriteStudy.cardSays')
        : outcome?.slip
          ? t(SLIP_LABELS[outcome.slip])
          : outcome?.verdict === 'wrong'
            ? t('typeWriteStudy.correctAnswer')
            : undefined;
    const button = (wasRight: boolean) => ({
        size: 'large' as const,
        // Leaves focus in the answer field, so a phone's keyboard stays open.
        onMouseDown: (e: MouseEvent) => e.preventDefault(),
        onClick: (e: MouseEvent) => onContinue(wasRight, e),
    });

    return (
        <>
            {/* Always here: screen readers only announce changes to a status
                they already know. */}
            <Box role="status">
                {outcome && (
                    <>
                        <Typography
                            variant="h6"
                            component="p"
                            textAlign="center"
                            color={color}
                        >
                            {t(verdict)}
                        </Typography>
                        {label && (
                            <AnswerText
                                label={label}
                                answer={answer}
                                textProps={textProps}
                            />
                        )}
                        {isClose && (
                            <VisuallyHidden>
                                {t('typeWriteStudy.closeKeys')}
                            </VisuallyHidden>
                        )}
                    </>
                )}
            </Box>
            {outcome && (
                <>
                    {sound}
                    <Stack
                        direction="row"
                        justifyContent="center"
                        flexWrap="wrap"
                        useFlexGap
                        gap="1rem"
                        mt="1rem"
                    >
                        {isClose ? (
                            <>
                                <Button
                                    {...button(true)}
                                    variant="outlined"
                                    aria-keyshortcuts="1"
                                >
                                    <KeyHint>1</KeyHint>
                                    {t('typeWriteStudy.countRight')}
                                </Button>
                                <Button
                                    {...button(false)}
                                    variant="outlined"
                                    aria-keyshortcuts="2"
                                >
                                    <KeyHint>2</KeyHint>
                                    {t('typeWriteStudy.countWrong')}
                                </Button>
                            </>
                        ) : (
                            <>
                                {canDispute && (
                                    <Button
                                        {...button(true)}
                                        ref={wasRightRef}
                                        variant="outlined"
                                    >
                                        {t('typeWriteStudy.wasRight')}
                                    </Button>
                                )}
                                <Button {...button(false)} variant="contained">
                                    {isLastCard
                                        ? t('actions.finish')
                                        : t('actions.nextCard')}
                                </Button>
                            </>
                        )}
                    </Stack>
                </>
            )}
        </>
    );
};

export default TypedResult;
