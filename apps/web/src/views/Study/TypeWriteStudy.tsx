import {
    useState,
    useEffect,
    useCallback,
    useMemo,
    KeyboardEvent,
} from 'react';
import {
    Box,
    Card,
    CardContent,
    TextField,
    Button,
    Typography,
    Collapse,
    Chip,
    Snackbar,
    Alert,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { Lightbulb } from '@mui/icons-material';
import { motion } from 'framer-motion';
import { isSessionFor, useStudySessionStore } from 'state/stores/studySession';
import {
    Card as CardType,
    StudiedSet,
    StudySessionResult,
    StudySessionState,
} from 'shared/types';
import { STUDY_MODES, SCORING } from 'shared/constants';
import StudyHeader from './shared/StudyHeader';
import { useGuestStudy } from './shared/GuestStudyContext';
import StudyCredit from './shared/StudyCredit';
import StudyResults from './shared/StudyResults';
import SettingsDialog from './shared/SettingsDialog';
import { useLastSessionSettings } from './shared/useLastSessionSettings';
import { useChangeSettings } from './shared/useChangeSettings';
import { useFrozenAnswerSide } from './shared/useFrozenAnswerSide';
import ClipButtons from 'components/CardMedia/ClipButtons';
import { usePromptAudio } from 'shared/audio/usePromptAudio';
import { clipsOn } from 'shared/utilities/cardFiles';
import { useScrollToTop } from './shared/useScrollToTop';
import { sidesFor } from 'shared/utilities/studySettings';
import { useResumeCheck } from './shared/useResumeCheck';
import { pickCards } from 'shared/utilities/studyCardFilter';
import { BasePage } from 'styles/AppStyles';
import { cardTextProps, listenTo } from 'shared/utilities/cardLanguage';
import { cardTextSx } from 'styles/cardText';
import { useTranslation } from 'react-i18next';
import { useShortcuts } from 'shared/keyboard/useShortcuts';
import { stringSimilarity } from 'shared/utilities/stringSimilarity';
import useHaptics from 'shared/hooks/useHaptics';
import useTimeout from 'shared/hooks/useTimeout';
import { StudyLoading } from './shared/StudyLoadState';

type Props = {
    studysetId: string;
    studyset: StudiedSet;
    // The set's cards this session studies (#424), and their filter's key.
    cards: CardType[];
    cardFilter: string;
    assignmentId?: string;
};

const TypeWriteStudy = ({
    studysetId,
    studyset,
    cards,
    cardFilter,
    assignmentId,
}: Props) => {
    const { t } = useTranslation('study');
    const guest = useGuestStudy();

    const {
        activeSession: storedSession,
        startSession: startStoredSession,
        endSession,
        updateCurrentCard,
        recordAnswer,
        updateCardProgress,
        incrementScore,
        updateStreak,
    } = useStudySessionStore();
    // Every session this view starts carries the assignment and guest tags,
    // if any.
    const startSession = useCallback(
        (config: Partial<StudySessionState>) =>
            startStoredSession({
                ...config,
                assignmentId,
                cardFilter,
                ...(guest && { guest }),
            }),
        [startStoredSession, assignmentId, cardFilter, guest]
    );
    const activeSession = isSessionFor(
        storedSession,
        studysetId,
        STUDY_MODES.TYPE_WRITE,
        assignmentId,
        cardFilter,
        guest
    )
        ? storedSession
        : null;
    const lastSettings = useLastSessionSettings(
        STUDY_MODES.TYPE_WRITE,
        activeSession
    );
    const changeSettings = useChangeSettings(STUDY_MODES.TYPE_WRITE, cards);

    const { light: hapticLight, sessionComplete: hapticSessionComplete } =
        useHaptics({ guest });
    const { schedule: scheduleAdvance, clear: cancelAdvance } = useTimeout();

    const [userAnswer, setUserAnswer] = useState('');
    const [hintsUsed, setHintsUsed] = useState(0);
    const [showHints, setShowHints] = useState(false);
    const [showFeedback, setShowFeedback] = useState(false);
    const [feedbackMessage, setFeedbackMessage] = useState('');
    const [isCorrect, setIsCorrect] = useState(false);
    const [showResults, setShowResults] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [sessionResult, setSessionResult] =
        useState<StudySessionResult | null>(null);
    const [answerStartTime, setAnswerStartTime] = useState(Date.now());

    // Initialize session
    useEffect(() => {
        if (cards.length > 0 && !activeSession) {
            startSession({
                studysetUUID: studysetId,
                mode: STUDY_MODES.TYPE_WRITE,
                cards,
                settings: lastSettings.current,
            });
        }
    }, [cards, studysetId, activeSession]);

    // A retry session is checked against its own cards, not the subset.
    const expectedCards = useMemo(
        () =>
            activeSession?.retryCardUUIDs
                ? pickCards(cards, activeSession.retryCardUUIDs)
                : cards,
        [activeSession?.retryCardUUIDs, cards]
    );
    useResumeCheck(activeSession, studyset.cards, expectedCards);

    const currentCard = activeSession?.cards[activeSession.currentCardIndex];
    // A settings change keeps the key, so an answered card keeps its
    // feedback; the next card or session changes it.
    const { cardKey, side } = useFrozenAnswerSide(activeSession, currentCard);
    const promptSide = side === 'term' ? 'definition' : 'term';
    usePromptAudio({
        card: currentCard,
        cardKey,
        side: promptSide,
        enabled: !!activeSession?.settings.audioEnabled && !showResults,
    });
    const pageRef = useScrollToTop(cardKey);

    const resetAnswerState = () => {
        setUserAnswer('');
        setHintsUsed(0);
        setShowHints(false);
        setShowFeedback(false);
        setAnswerStartTime(Date.now());
    };

    // Reset state when the card changes
    useEffect(() => {
        if (cardKey) {
            resetAnswerState();
        }
    }, [cardKey]);

    const checkAnswer = (
        answer: string,
        correctAnswer: string,
        difficulty: string
    ): boolean => {
        const normalizedAnswer = answer.toLowerCase().trim();
        const normalizedCorrect = correctAnswer.toLowerCase().trim();

        if (normalizedAnswer === normalizedCorrect) return true;

        const similarity = stringSimilarity(
            normalizedAnswer,
            normalizedCorrect
        );

        // Difficulty-based thresholds
        const thresholds = {
            easy: 0.75,
            medium: 0.85,
            hard: 0.95,
        };

        return similarity >= thresholds[difficulty as keyof typeof thresholds];
    };

    const handleSubmit = () => {
        if (!currentCard || !activeSession) return;

        hapticLight();

        const difficulty = activeSession.settings.difficulty || 'medium';
        const { answer } = sidesFor(currentCard, side);
        const correct = checkAnswer(userAnswer, answer, difficulty);

        setIsCorrect(correct);
        setShowFeedback(true);

        const timeSpent = Math.floor((Date.now() - answerStartTime) / 1000);
        let scoreToAdd = 0;
        let quality = 1;

        if (correct) {
            scoreToAdd = SCORING.CORRECT_ANSWER;
            quality = hintsUsed === 0 ? 5 : hintsUsed === 1 ? 4 : 3;

            // Deduct hint penalties
            scoreToAdd += hintsUsed * SCORING.HINT_PENALTY;
            scoreToAdd = Math.max(0, scoreToAdd);

            setFeedbackMessage(t('typeWriteStudy.feedbackCorrect'));
            incrementScore(scoreToAdd);
            updateStreak(true);
        } else {
            quality = 1;
            setFeedbackMessage(
                t('typeWriteStudy.feedbackIncorrect', { answer })
            );
            updateStreak(false);
        }

        // Update progress and record answer
        updateCardProgress(currentCard.cardUUID, quality);
        recordAnswer({
            cardUUID: currentCard.cardUUID,
            correct,
            timeSpent,
            hintsUsed,
            answer: userAnswer,
        });

        // Auto-advance after delay
        scheduleAdvance(() => {
            handleNext();
        }, 2500);
    };

    const handleNext = () => {
        cancelAdvance();
        if (!activeSession) return;

        const isLastCard =
            activeSession.currentCardIndex === activeSession.cards.length - 1;

        if (isLastCard) {
            hapticSessionComplete();
            const result = endSession();
            setSessionResult(result);
            setShowResults(true);
        } else {
            updateCurrentCard(activeSession.currentCardIndex + 1);
        }
    };

    const handleKeyPress = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Enter' && userAnswer.trim() && !showFeedback) {
            handleSubmit();
        }
    };

    useShortcuts([
        {
            id: 'typewrite.next',
            keys: ['Enter'],
            scope: 'study:typewrite',
            descriptionKey: 'shortcuts.actions.confirm',
            handler: () => handleNext(),
            // Only after feedback is shown. While typing, focus is in the input
            // so the global listener ignores Enter and handleKeyPress submits.
            when: () => showFeedback,
        },
    ]);

    const handleUseHint = () => {
        setHintsUsed((prev) => prev + 1);
        setShowHints(true);
    };

    const handleAudioToggle = () => {
        if (!activeSession) return;
        changeSettings({
            ...activeSession.settings,
            audioEnabled: !activeSession.settings.audioEnabled,
        });
    };

    const handleStudyAgain = () => {
        cancelAdvance();
        resetAnswerState();
        setShowResults(false);
        setSessionResult(null);
        startSession({
            studysetUUID: studysetId,
            mode: STUDY_MODES.TYPE_WRITE,
            cards,
            settings: lastSettings.current,
        });
    };

    // Studies just the cards missed in the session that ended (#427).
    const handleRetryMissed = () => {
        const retry = pickCards(cards, sessionResult?.missedCardUUIDs ?? []);
        if (!retry.length) {
            handleStudyAgain();
            return;
        }
        cancelAdvance();
        resetAnswerState();
        setShowResults(false);
        setSessionResult(null);
        startSession({
            studysetUUID: studysetId,
            mode: STUDY_MODES.TYPE_WRITE,
            cards: retry,
            retryCardUUIDs: retry.map((c) => c.cardUUID),
            settings: lastSettings.current,
        });
    };

    // `currentCard` is included deliberately: the session is persisted, so a
    // restored `currentCardIndex` can point past the end of a shortened deck.
    if (
        !activeSession ||
        !activeSession.cards ||
        activeSession.cards.length === 0 ||
        !currentCard
    ) {
        return <StudyLoading />;
    }

    const sides = sidesFor(currentCard, side);
    const correctAnswer = sides.answer;

    return (
        <BasePage
            ref={pageRef}
            data-study-page
            sx={{
                mt: 0,
                display: 'flex',
                flexDirection: 'column',
                height: '100vh',
                overflowX: 'hidden',
                overflowY: 'auto',
                backgroundColor: 'background.default',
            }}
        >
            <StudyHeader
                studysetTitle={studyset.title || ''}
                studysetUUID={studysetId}
                currentCard={activeSession.currentCardIndex + 1}
                totalCards={activeSession.cards.length}
                score={activeSession.score}
                streak={activeSession.streak}
                audioEnabled={activeSession.settings.audioEnabled}
                onToggleAudio={handleAudioToggle}
                onSettings={() => setShowSettings(true)}
            />
            <StudyCredit credits={studyset.credits} />

            {/* Top Spacer */}
            <Box sx={{ pt: '4rem' }} />

            {/* Main Content */}
            <Box
                sx={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'center',
                    px: '2rem',
                    pb: '2rem',
                }}
            >
                <Card
                    elevation={6}
                    sx={{
                        maxWidth: '50rem',
                        width: '100%',
                        borderRadius: '1rem',
                    }}
                >
                    <Box
                        component={motion.div}
                        initial={{ scale: 0.9, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        sx={{ borderRadius: 'inherit' }}
                    >
                        <CardContent
                            sx={{
                                p: '2.5rem',
                                pb: 'max(2.5rem, var(--safe-area-bottom))',
                            }}
                        >
                            {/* Term Display */}
                            <Typography
                                variant="h5"
                                component="p"
                                {...cardTextProps(
                                    studyset.metadata,
                                    sides.promptSide
                                )}
                                sx={{
                                    fontWeight: 600,
                                    mb: '2rem',
                                    textAlign: 'center',
                                    ...cardTextSx,
                                }}
                            >
                                {sides.prompt}
                            </Typography>
                            <ClipButtons
                                centered
                                clips={clipsOn(currentCard.files, sides.promptSide)}
                                listen={listenTo(
                                    studyset.metadata,
                                    sides.promptSide,
                                    sides.prompt
                                )}
                            />

                            <Typography
                                variant="body2"
                                color="text.secondary"
                                sx={{ mb: '1rem', textAlign: 'center' }}
                            >
                                {sides.answerSide === 'term'
                                    ? t('typeWriteStudy.typeTermBelow')
                                    : t('typeWriteStudy.typeDefinitionBelow')}
                            </Typography>

                            {/* Answer Input */}
                            <TextField
                                fullWidth
                                inputProps={{
                                    'aria-label': t(
                                        'typeWriteStudy.answerLabel'
                                    ),
                                }}
                                multiline
                                rows={4}
                                value={userAnswer}
                                onChange={(e) => setUserAnswer(e.target.value)}
                                onKeyPress={handleKeyPress}
                                disabled={showFeedback}
                                placeholder={t(
                                    'typeWriteStudy.answerPlaceholder'
                                )}
                                variant="outlined"
                                sx={{ mb: '1.5rem' }}
                            />

                            {/* Hints Section */}
                            <Box sx={{ mb: '1.5rem' }}>
                                <Button
                                    startIcon={<Lightbulb />}
                                    onClick={handleUseHint}
                                    disabled={showFeedback || hintsUsed >= 3}
                                    size="small"
                                    sx={{ mb: '1rem' }}
                                >
                                    {t('typeWriteStudy.useHint', {
                                        remaining: 3 - hintsUsed,
                                    })}
                                    {hintsUsed > 0
                                        ? ` ${t('typeWriteStudy.hintPenaltySuffix', { points: SCORING.HINT_PENALTY })}`
                                        : ''}
                                </Button>

                                <Collapse in={showHints}>
                                    <Box
                                        sx={{
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '0.5rem',
                                            p: '1rem',
                                            backgroundColor: (theme) =>
                                                alpha(
                                                    theme.palette.primary.main,
                                                    0.1
                                                ),
                                            borderRadius: '0.5rem',
                                            border: (theme) =>
                                                `1px solid ${alpha(theme.palette.primary.main, 0.3)}`,
                                        }}
                                    >
                                        {hintsUsed >= 1 && (
                                            <Chip
                                                label={t(
                                                    'typeWriteStudy.hint1FirstLetter',
                                                    {
                                                        letter: correctAnswer.charAt(
                                                            0
                                                        ),
                                                    }
                                                )}
                                                size="small"
                                                color="primary"
                                                variant="outlined"
                                            />
                                        )}
                                        {hintsUsed >= 2 && (
                                            <Chip
                                                label={t(
                                                    'typeWriteStudy.hint2FirstThree',
                                                    {
                                                        letters:
                                                            correctAnswer.substring(
                                                                0,
                                                                3
                                                            ),
                                                    }
                                                )}
                                                size="small"
                                                color="primary"
                                                variant="outlined"
                                            />
                                        )}
                                        {hintsUsed >= 3 && (
                                            <Chip
                                                label={t(
                                                    'typeWriteStudy.hint3Length',
                                                    {
                                                        count: correctAnswer.length,
                                                    }
                                                )}
                                                size="small"
                                                color="primary"
                                                variant="outlined"
                                            />
                                        )}
                                    </Box>
                                </Collapse>
                            </Box>

                            {/* Submit Button */}
                            {!showFeedback && (
                                <Box
                                    sx={{
                                        display: 'flex',
                                        justifyContent: 'center',
                                    }}
                                >
                                    <Button
                                        variant="contained"
                                        size="large"
                                        onClick={handleSubmit}
                                        disabled={!userAnswer.trim()}
                                        sx={{ minWidth: '10rem' }}
                                    >
                                        {t('actions.submitAnswer')}
                                    </Button>
                                </Box>
                            )}

                            {/* Difficulty Info */}
                            <Typography
                                variant="caption"
                                color="text.secondary"
                                sx={{
                                    display: 'block',
                                    mt: '1.5rem',
                                    textAlign: 'center',
                                }}
                            >
                                {(() => {
                                    const d =
                                        activeSession.settings.difficulty ||
                                        'medium';
                                    const levelKey =
                                        d === 'easy'
                                            ? 'typeWriteStudy.difficultyEasy'
                                            : d === 'hard'
                                              ? 'typeWriteStudy.difficultyHard'
                                              : 'typeWriteStudy.difficultyMedium';
                                    return t('typeWriteStudy.difficultyLine', {
                                        level: t(levelKey),
                                    });
                                })()}
                            </Typography>
                        </CardContent>
                    </Box>
                </Card>
            </Box>

            {/* Feedback Snackbar */}
            <Snackbar
                open={showFeedback}
                autoHideDuration={2500}
                onClose={() => setShowFeedback(false)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
            >
                <Alert
                    severity={isCorrect ? 'success' : 'error'}
                    sx={{
                        width: '100%',
                        maxHeight: 'calc(100vh - 3rem)',
                        fontSize: '1rem',
                        ...cardTextSx,
                    }}
                >
                    {feedbackMessage}
                </Alert>
            </Snackbar>

            {/* Dialogs */}
            <StudyResults
                open={showResults}
                result={sessionResult}
                credits={studyset.credits}
                onStudyAgain={handleStudyAgain}
                // Assignment accuracy is per session, so no partial retries.
                onRetryMissed={assignmentId ? undefined : handleRetryMissed}
            />

            <SettingsDialog
                open={showSettings}
                settings={activeSession.settings}
                onClose={() => setShowSettings(false)}
                onSave={changeSettings}
            />
        </BasePage>
    );
};

export default TypeWriteStudy;
