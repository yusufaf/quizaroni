import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    Box,
    Card,
    CardContent,
    Radio,
    RadioGroup,
    FormControlLabel,
    Button,
    Typography,
    LinearProgress,
    Alert,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { CheckCircle, Cancel } from '@mui/icons-material';
import { motion, AnimatePresence } from 'framer-motion';
import { isSessionFor, useStudySessionStore } from 'state/stores/studySession';
import {
    Card as CardType,
    CardSide,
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
import { shuffle } from 'shared/utilities/shuffle';
import { pickCards } from 'shared/utilities/studyCardFilter';
import { BasePage } from 'styles/AppStyles';
import {
    cardTextProps,
    hasTwoLanguages,
    listenTo,
} from 'shared/utilities/cardLanguage';
import { createMarker } from 'shared/utilities/checkAnswer';
import { cardTextSx } from 'styles/cardText';
import { useShortcuts } from 'shared/keyboard/useShortcuts';
import useHaptics from 'shared/hooks/useHaptics';
import useTimeout from 'shared/hooks/useTimeout';
import { useTranslation } from 'react-i18next';
import { StudyLoading } from './shared/StudyLoadState';
import CardText from 'components/CardText/CardText';

type Props = {
    studysetId: string;
    studyset: StudiedSet;
    // The set's cards this session studies (#424), and their filter's key.
    cards: CardType[];
    cardFilter: string;
    assignmentId?: string;
};

type QuizOption = {
    // Text is read from the card at render, so an edit shows on resume (#244).
    cardUUID?: string;
    isCorrect: boolean;
    // Translated at render time so placeholders follow language changes
    placeholderNumber?: number;
};

const MultipleChoiceStudy = ({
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
        STUDY_MODES.MULTIPLE_CHOICE,
        assignmentId,
        cardFilter,
        guest
    )
        ? storedSession
        : null;
    const lastSettings = useLastSessionSettings(
        STUDY_MODES.MULTIPLE_CHOICE,
        activeSession
    );
    const changeSettings = useChangeSettings(
        STUDY_MODES.MULTIPLE_CHOICE,
        cards
    );

    const { light: hapticLight, sessionComplete: hapticSessionComplete } =
        useHaptics({ guest });
    const { schedule: scheduleAdvance, clear: cancelAdvance } = useTimeout();

    const [selectedOption, setSelectedOption] = useState<number | null>(null);
    const [showFeedback, setShowFeedback] = useState(false);
    const [isCorrect, setIsCorrect] = useState(false);
    const [timeRemaining, setTimeRemaining] = useState(100);
    const [quizOptions, setQuizOptions] = useState<QuizOption[]>([]);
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
                mode: STUDY_MODES.MULTIPLE_CHOICE,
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
    // A settings change keeps the key, so an answered card keeps its options
    // and feedback; the next card or session changes it.
    const { cardKey, side } = useFrozenAnswerSide(activeSession, currentCard);
    const promptSide = side === 'term' ? 'definition' : 'term';
    usePromptAudio({
        card: currentCard,
        cardKey,
        side: promptSide,
        enabled: !!activeSession?.settings.audioEnabled && !showResults,
    });
    const pageRef = useScrollToTop(cardKey);

    // The feedback opens above the options, which can be off screen from Submit.
    const feedbackRef = useRef<HTMLDivElement>(null);
    const nextRef = useRef<HTMLButtonElement>(null);
    const questionRef = useRef<HTMLParagraphElement>(null);
    useEffect(() => {
        if (!showFeedback) return;
        feedbackRef.current?.scrollIntoView({ block: 'nearest' });
        // Time can run out while the settings are open.
        if (!document.activeElement?.closest('.MuiModal-root')) {
            // Scrolling to the button could hide the feedback again.
            nextRef.current?.focus({ preventScroll: true });
        }
    }, [showFeedback]);
    const cardsByUUID = useMemo(
        () =>
            new Map(
                [...studyset.cards, ...(activeSession?.cards ?? [])].map(
                    (c) => [c.cardUUID, c]
                )
            ),
        [studyset.cards, activeSession?.cards]
    );
    const optionText = (option: QuizOption) =>
        option.cardUUID ? (cardsByUUID.get(option.cardUUID)?.[side] ?? '') : '';

    const resetAnswerState = () => {
        setSelectedOption(null);
        setShowFeedback(false);
        setTimeRemaining(100);
        setAnswerStartTime(Date.now());
    };

    const markTyped = useMemo(
        () =>
            studyset.metadata && hasTwoLanguages(studyset.metadata)
                ? createMarker(studyset.cards, studyset.metadata)
                : undefined,
        [studyset.cards, studyset.metadata]
    );

    // Generate quiz options when the card changes
    useEffect(() => {
        if (cardKey && currentCard && activeSession) {
            const options = generateOptions(currentCard, studyset.cards, side);
            setQuizOptions(options);
            // The button is about to go, and focus with it.
            if (nextRef.current && nextRef.current === document.activeElement) {
                questionRef.current?.focus({ preventScroll: true });
            }
            resetAnswerState();
        }
    }, [cardKey]);

    // Timer
    useEffect(() => {
        // The next session already waits behind the results.
        if (
            !activeSession?.settings?.timedMode ||
            showFeedback ||
            showResults ||
            !currentCard
        )
            return;

        const timePerCard = activeSession.settings.timePerCard || 30;
        const interval = setInterval(() => {
            setTimeRemaining((prev) => {
                const newTime = prev - 100 / (timePerCard * 10);
                if (newTime <= 0) {
                    handleSubmit(true);
                    return 0;
                }
                return newTime;
            });
        }, 100);

        return () => clearInterval(interval);
    }, [activeSession?.settings, showFeedback, showResults, currentCard]);

    // Distractors come from the whole set, so a small subset or a retry
    // still gets real ones. In a language set, another card can hold a second
    // right answer, which would be marked wrong. Repeated or empty texts are skipped before the
    // three are picked, so no two options read the same.
    const generateOptions = (
        correctCard: CardType,
        pool: CardType[],
        answerSide: CardSide
    ): QuizOption[] => {
        const options: QuizOption[] = [
            { cardUUID: correctCard.cardUUID, isCorrect: true },
        ];
        const normalize = (card: CardType) =>
            card[answerSide].trim().toLowerCase();
        const seen = new Set([normalize(correctCard)]);

        const otherCards = pool.filter(
            (card) => card.cardUUID !== correctCard.cardUUID
        );
        const shuffledOthers = shuffle(otherCards);
        const isAlsoRight = (card: CardType) => {
            const verdict = markTyped?.(
                card[answerSide],
                correctCard.cardUUID,
                answerSide
            );
            return verdict === 'correct' || verdict === 'note';
        };

        for (const card of shuffledOthers) {
            if (options.length === 4) break;
            const text = normalize(card);
            if (!text || seen.has(text) || isAlsoRight(card)) continue;
            seen.add(text);
            options.push({
                cardUUID: card.cardUUID,
                isCorrect: false,
            });
        }

        // Fill with placeholders if not enough cards
        while (options.length < 4) {
            options.push({
                isCorrect: false,
                placeholderNumber: options.length + 1,
            });
        }

        return shuffle(options);
    };

    const handleSubmit = useCallback(
        (isTimeout = false) => {
            if (showFeedback || !currentCard) return;

            // Skip on timer-driven auto-submit: some browsers require recent
            // user activation for navigator.vibrate() and silently no-op
            // otherwise, so only fire it for the direct user gesture.
            if (!isTimeout) hapticLight();

            const correctIndex = quizOptions.findIndex((opt) => opt.isCorrect);
            const answeredCorrectly =
                selectedOption === correctIndex ||
                (isTimeout && selectedOption === null);
            const actuallyCorrect =
                !isTimeout && selectedOption === correctIndex;

            setIsCorrect(actuallyCorrect);
            setShowFeedback(true);

            // Calculate time bonus
            const timeSpent = Math.floor((Date.now() - answerStartTime) / 1000);
            let scoreToAdd = 0;
            let quality = 1;

            if (actuallyCorrect) {
                scoreToAdd = SCORING.CORRECT_ANSWER;
                quality = 4;

                // Time bonus
                if (activeSession?.settings?.timedMode && timeRemaining > 50) {
                    const bonus = Math.floor(
                        SCORING.TIME_BONUS_MAX * (timeRemaining / 100)
                    );
                    scoreToAdd += bonus;
                }

                incrementScore(scoreToAdd);
                updateStreak(true);
            } else {
                quality = 1;
                updateStreak(false);
            }

            // Update card progress and record answer
            updateCardProgress(currentCard.cardUUID, quality);
            recordAnswer({
                cardUUID: currentCard.cardUUID,
                correct: actuallyCorrect,
                timeSpent,
                hintsUsed: 0,
                selectedOption: selectedOption ?? undefined,
            });

            if (actuallyCorrect && activeSession?.settings.autoAdvance) {
                scheduleAdvance(handleNext, 2000);
            }
        },
        [
            selectedOption,
            quizOptions,
            showFeedback,
            timeRemaining,
            currentCard,
            answerStartTime,
            activeSession,
            hapticLight,
            scheduleAdvance,
        ]
    );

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

    // Leaving with the feedback open and coming back lands on the same card,
    // which would save a second answer for it.
    useEffect(() => {
        // From the store: the resume check may have just replaced the session.
        const session = useStudySessionStore.getState().activeSession;
        const card = session?.cards[session.currentCardIndex];
        if (session?.answers.some((a) => a.cardUUID === card?.cardUUID)) {
            handleNext();
        }
    }, [cardKey]);

    useShortcuts([
        {
            id: 'mc.select',
            keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
            scope: 'study:mc',
            descriptionKey: 'shortcuts.actions.selectOption',
            handler: (e) => {
                const idx = Number(e.key) - 1;
                if (idx >= 0 && idx < quizOptions.length) {
                    setSelectedOption(idx);
                }
            },
            when: () => !showFeedback,
        },
        {
            id: 'mc.submit',
            keys: ['Enter'],
            scope: 'study:mc',
            descriptionKey: 'shortcuts.actions.submit',
            handler: () => handleSubmit(),
            when: () => !showFeedback && selectedOption !== null,
        },
        {
            id: 'mc.next',
            keys: ['Enter'],
            scope: 'study:mc',
            descriptionKey: 'shortcuts.actions.confirm',
            handler: (e) => {
                // Holding Enter to submit would skip the feedback.
                if (!e.repeat) handleNext();
            },
            when: () => showFeedback,
        },
    ]);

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
            mode: STUDY_MODES.MULTIPLE_CHOICE,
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
            mode: STUDY_MODES.MULTIPLE_CHOICE,
            cards: retry,
            retryCardUUIDs: retry.map((c) => c.cardUUID),
            settings: lastSettings.current,
        });
    };

    const getTimerColor = () => {
        if (timeRemaining > 60) return 'success';
        if (timeRemaining > 30) return 'warning';
        return 'error';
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

    const correctIndex = quizOptions.findIndex((opt) => opt.isCorrect);
    const sides = sidesFor(currentCard, side);
    const isLastCard =
        activeSession.currentCardIndex === activeSession.cards.length - 1;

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
                scrollbarGutter: 'stable',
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

            {/* Main Quiz Area */}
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
                        overflow: 'visible',
                    }}
                >
                    <CardContent
                        sx={{
                            p: '2.5rem',
                            pb: 'max(2.5rem, var(--safe-area-bottom))',
                        }}
                    >
                        {/* Timer */}
                        {activeSession.settings.timedMode && (
                            <Box sx={{ mb: '2rem' }}>
                                <LinearProgress
                                    variant="determinate"
                                    value={timeRemaining}
                                    color={getTimerColor()}
                                    sx={{
                                        height: '0.5rem',
                                        borderRadius: '0.25rem',
                                    }}
                                />
                            </Box>
                        )}

                        {/* Question */}
                        <Typography
                            ref={questionRef}
                            tabIndex={-1}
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
                                outline: 'none',
                                ...cardTextSx,
                            }}
                        >
                            <CardText text={sides.prompt} />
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

                        {/* Always here: screen readers only announce changes to
                            a status they already know. */}
                        <Box role="status">
                            <AnimatePresence>
                                {showFeedback && (
                                    <motion.div
                                        ref={feedbackRef}
                                        style={{ scrollMarginBottom: '1.5rem' }}
                                        initial={{ opacity: 0, y: -20 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: -20 }}
                                    >
                                        <Alert
                                            // The status around it announces it.
                                            role="presentation"
                                            severity={
                                                isCorrect ? 'success' : 'error'
                                            }
                                            icon={
                                                isCorrect ? (
                                                    <CheckCircle />
                                                ) : (
                                                    <Cancel />
                                                )
                                            }
                                            sx={{ mb: '2rem', ...cardTextSx }}
                                        >
                                            <CardText
                                                text={
                                                    isCorrect
                                                        ? t(
                                                              'multipleChoice.correctFeedback'
                                                          )
                                                        : t(
                                                              'multipleChoice.incorrectFeedback',
                                                              {
                                                                  answer: sides.answer,
                                                              }
                                                          )
                                                }
                                            />
                                        </Alert>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </Box>

                        {/* Options */}
                        <RadioGroup
                            value={
                                selectedOption !== null ? selectedOption : ''
                            }
                            onChange={(e) =>
                                !showFeedback &&
                                setSelectedOption(Number(e.target.value))
                            }
                        >
                            <Box
                                sx={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '1rem',
                                }}
                            >
                                {quizOptions.map((option, index) => {
                                    const isThisCorrect =
                                        index === correctIndex;
                                    const isThisSelected =
                                        selectedOption === index;
                                    const showCorrectHighlight =
                                        showFeedback && isThisCorrect;
                                    const showWrongHighlight =
                                        showFeedback &&
                                        isThisSelected &&
                                        !isCorrect;

                                    return (
                                        <Card
                                            key={index}
                                            variant="outlined"
                                            sx={{
                                                p: '1rem',
                                                cursor: showFeedback
                                                    ? 'default'
                                                    : 'pointer',
                                                transition: 'all 0.2s ease',
                                                backgroundColor:
                                                    showCorrectHighlight
                                                        ? (theme) =>
                                                              alpha(
                                                                  theme.palette
                                                                      .success
                                                                      .main,
                                                                  0.1
                                                              )
                                                        : showWrongHighlight
                                                          ? (theme) =>
                                                                alpha(
                                                                    theme
                                                                        .palette
                                                                        .error
                                                                        .main,
                                                                    0.1
                                                                )
                                                          : 'background.paper',
                                                borderColor:
                                                    showCorrectHighlight
                                                        ? 'success.main'
                                                        : showWrongHighlight
                                                          ? 'error.main'
                                                          : 'divider',
                                                borderWidth:
                                                    showCorrectHighlight ||
                                                    showWrongHighlight
                                                        ? 2
                                                        : 1,
                                                '&:hover': {
                                                    backgroundColor:
                                                        showFeedback
                                                            ? undefined
                                                            : 'action.hover',
                                                },
                                            }}
                                            onClick={() =>
                                                !showFeedback &&
                                                setSelectedOption(index)
                                            }
                                        >
                                            <FormControlLabel
                                                value={index}
                                                control={
                                                    <Radio
                                                        disabled={showFeedback}
                                                        icon={
                                                            showWrongHighlight ? (
                                                                <Cancel color="error" />
                                                            ) : undefined
                                                        }
                                                        checkedIcon={
                                                            showCorrectHighlight ? (
                                                                <CheckCircle color="success" />
                                                            ) : showWrongHighlight ? (
                                                                <Cancel color="error" />
                                                            ) : undefined
                                                        }
                                                    />
                                                }
                                                label={
                                                    <Typography
                                                        {...(!option.placeholderNumber &&
                                                            cardTextProps(
                                                                studyset.metadata,
                                                                sides.answerSide
                                                            ))}
                                                        sx={{
                                                            ...cardTextSx,
                                                            fontWeight:
                                                                isThisSelected
                                                                    ? 600
                                                                    : 400,
                                                        }}
                                                    >
                                                        {option.placeholderNumber ? (
                                                            t(
                                                                'multipleChoice.optionPlaceholder',
                                                                {
                                                                    n: option.placeholderNumber,
                                                                }
                                                            )
                                                        ) : (
                                                            <CardText
                                                                text={optionText(
                                                                    option
                                                                )}
                                                            />
                                                        )}
                                                    </Typography>
                                                }
                                                sx={{ width: '100%', m: 0 }}
                                            />
                                        </Card>
                                    );
                                })}
                            </Box>
                        </RadioGroup>

                        <Box
                            sx={{
                                mt: '2rem',
                                display: 'flex',
                                justifyContent: 'center',
                            }}
                        >
                            {showFeedback ? (
                                <Button
                                    key="next"
                                    ref={nextRef}
                                    variant="contained"
                                    size="large"
                                    // It replaces Submit Answer, so a
                                    // double-click there ends on it.
                                    onClick={(e) => {
                                        if (e.detail < 2) handleNext();
                                    }}
                                    // A held Enter would press it at once.
                                    onKeyDown={(e) => {
                                        if (e.repeat) e.preventDefault();
                                    }}
                                    sx={{ minWidth: '10rem' }}
                                >
                                    {isLastCard
                                        ? t('actions.finish')
                                        : t('actions.nextCard')}
                                </Button>
                            ) : (
                                <Button
                                    key="submit"
                                    variant="contained"
                                    size="large"
                                    onClick={() => handleSubmit()}
                                    disabled={selectedOption === null}
                                    sx={{ minWidth: '10rem' }}
                                >
                                    {t('actions.submitAnswer')}
                                </Button>
                            )}
                        </Box>
                    </CardContent>
                </Card>
            </Box>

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

export default MultipleChoiceStudy;
