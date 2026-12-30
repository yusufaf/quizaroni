import {
    useState,
    useEffect,
    useCallback,
    useMemo,
    useRef,
    KeyboardEvent,
    MouseEvent,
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
    Stack,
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
import {
    cardTextProps,
    hasTwoLanguages,
    listenTo,
} from 'shared/utilities/cardLanguage';
import { cardTextSx } from 'styles/cardText';
import { useTranslation } from 'react-i18next';
import { hasModifier } from 'shared/keyboard/guards';
import { useShortcuts } from 'shared/keyboard/useShortcuts';
import { stringSimilarity } from 'shared/utilities/stringSimilarity';
import useHaptics from 'shared/hooks/useHaptics';
import useTimeout from 'shared/hooks/useTimeout';
import { StudyLoading } from './shared/StudyLoadState';
import CardText from 'components/CardText/CardText';
import { useShowsMath } from 'components/CardText/useShowsMath';
import { dateLocale } from 'i18n/languages';
import {
    createMarker,
    findSlip,
    likenessTo,
    hintTextFor,
} from 'shared/utilities/checkAnswer';
import { judgeAnswer } from 'shared/utilities/judgeAnswer';
import { languageName } from 'shared/utilities/languageNames';
import DirectionButton from './shared/DirectionButton';
import LetterButtons from './shared/LetterButtons';
import SelfMark from './shared/SelfMark';
import TypedResult, { type TypedOutcome } from './shared/TypedResult';

type Props = {
    studysetId: string;
    studyset: StudiedSet;
    // The set's cards this session studies (#424), and their filter's key.
    cards: CardType[];
    cardFilter: string;
    assignmentId?: string;
};

type Result = TypedOutcome & {
    // The card it belongs to, so the next one never shows it for a moment.
    cardKey: string;
    seconds: number;
    /** False while the student can still say they were right. */
    isSaved: boolean;
};

// The best an answer can earn when it's right with a note, or because the
// student says so: Good.
const NEARLY_RIGHT_QUALITY = 4;

// Leaves focus in the answer field, so a phone's keyboard stays open.
const keepFocus = (e: MouseEvent) => e.preventDefault();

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
    const { termLanguage = '', definitionLanguage = '' } =
        studyset.metadata ?? {};
    const isLanguageSet = hasTwoLanguages(studyset.metadata);
    const directionOf = isLanguageSet ? studysetId : undefined;
    const lastSettings = useLastSessionSettings(
        STUDY_MODES.TYPE_WRITE,
        activeSession,
        directionOf
    );
    const changeSettings = useChangeSettings(
        STUDY_MODES.TYPE_WRITE,
        cards,
        directionOf
    );

    const { light: hapticLight, sessionComplete: hapticSessionComplete } =
        useHaptics({ guest });
    const { schedule: scheduleAdvance, clear: cancelAdvance } = useTimeout();

    const [typed, setTyped] = useState({ cardKey: '', text: '' });
    const [hintsUsed, setHintsUsed] = useState(0);
    const [showHints, setShowHints] = useState(false);
    const [storedResult, setStoredResult] = useState<Result>();
    const [showResults, setShowResults] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [sessionResult, setSessionResult] =
        useState<StudySessionResult | null>(null);
    const [answerStartTime, setAnswerStartTime] = useState(Date.now());
    // Seconds taken, once the answer to a card with math is shown.
    const [revealed, setRevealed] = useState<{
        cardKey: string | undefined;
        seconds: number;
    }>();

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
    // Nobody should have to type LaTeX to be marked right, so students mark
    // these answers themselves.
    const answerHasMath = useShowsMath(currentCard?.[side] ?? '');
    // Kept with its card, so the next one never shows its answer for a moment.
    const revealedAfter =
        revealed?.cardKey === cardKey ? revealed?.seconds : undefined;
    const isSelfMarked = answerHasMath || revealedAfter !== undefined;
    // Kept with its card too: clearing it once the next card shows is too late
    // for someone already typing.
    const userAnswer = typed.cardKey === cardKey ? typed.text : '';
    const result = storedResult?.cardKey === cardKey ? storedResult : undefined;

    const fieldRef = useRef<HTMLTextAreaElement>(null);
    // The result can open below the screen on a small one.
    const resultRef = useRef<HTMLDivElement>(null);
    const wasRightRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (result) resultRef.current?.scrollIntoView({ block: 'nearest' });
    }, [result]);

    const resetAnswerState = () => {
        setHintsUsed(0);
        setShowHints(false);
        setStoredResult(undefined);
        setRevealed(undefined);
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

    const difficulty = activeSession?.settings.difficulty || 'medium';
    // Other cards of the set decide some marks, so it needs all of them.
    const markTyped = useMemo(
        () =>
            isLanguageSet
                ? createMarker(studyset.cards, {
                      termLanguage,
                      definitionLanguage,
                  })
                : undefined,
        [isLanguageSet, studyset.cards, termLanguage, definitionLanguage]
    );
    const answerLanguage = side === 'term' ? termLanguage : definitionLanguage;
    const setAnswers = useMemo(
        () => (isLanguageSet ? studyset.cards.map((card) => card[side]) : []),
        [isLanguageSet, studyset.cards, side]
    );
    const languageNames = isLanguageSet
        ? {
              term: languageName(termLanguage, dateLocale()),
              definition: languageName(definitionLanguage, dateLocale()),
          }
        : undefined;

    const markAnswer = (card: CardType): TypedOutcome => {
        const { answer } = sidesFor(card, side);
        if (!markTyped) {
            return {
                verdict: checkAnswer(userAnswer, answer, difficulty)
                    ? 'correct'
                    : 'wrong',
            };
        }
        const mark = markTyped(userAnswer, card.cardUUID, side);
        const verdict = judgeAnswer(
            mark,
            difficulty,
            assignmentId
                ? likenessTo(userAnswer, answer, answerLanguage)
                : undefined
        );
        if (verdict !== 'correct' && verdict !== 'note') return { verdict };
        const slip = findSlip(userAnswer, answer, answerLanguage);
        if (mark === 'typo') return { verdict, slip: 'spelling' };
        if (mark === 'part') return { verdict, slip: 'missing' };
        // Another card with the same prompt has it exactly as typed, so
        // there's nothing to correct.
        return { verdict, slip: mark === 'correct' && slip ? 'other' : slip };
    };

    const secondsTaken = () =>
        Math.floor((Date.now() - answerStartTime) / 1000);

    const handleReveal = () => {
        hapticLight();
        setRevealed({ cardKey, seconds: secondsTaken() });
    };

    const handleSelfMark = (correct: boolean) => {
        if (!currentCard || revealedAfter === undefined) return;
        hapticLight();
        saveAnswer(currentCard, correct, revealedAfter, NEARLY_RIGHT_QUALITY);
        handleNext();
    };

    const handleSubmit = () => {
        if (!currentCard || !activeSession) return;

        hapticLight();

        const outcome = markAnswer(currentCard);
        const { verdict } = outcome;
        const isRight = verdict === 'correct' || verdict === 'note';
        const seconds = secondsTaken();
        // An assignment needs a mark nobody can change.
        const isSaved = isRight || !!assignmentId;
        if (isSaved) {
            saveAnswer(
                currentCard,
                isRight,
                seconds,
                verdict === 'note' ? NEARLY_RIGHT_QUALITY : undefined
            );
        }
        setStoredResult({ ...outcome, cardKey, seconds, isSaved });

        // A note is there to be read.
        if (verdict === 'correct' && activeSession.settings.autoAdvance) {
            scheduleAdvance(handleNext, 2500);
        }
    };

    const handleGiveUp = () => {
        if (!currentCard) return;
        hapticLight();
        const seconds = secondsTaken();
        saveAnswer(currentCard, false, seconds);
        setStoredResult({ cardKey, verdict: 'wrong', seconds, isSaved: true });
    };

    /** Saves an answer that was still open, then shows the next card. */
    const handleContinue = (wasRight = false) => {
        if (currentCard && result && !result.isSaved) {
            saveAnswer(
                currentCard,
                wasRight,
                result.seconds,
                NEARLY_RIGHT_QUALITY
            );
        }
        handleNext();
    };

    const pressButton = (action: () => void) => (e: MouseEvent) => {
        // Pressed with a key, so the button has focus and is about to go.
        if (e.detail === 0) fieldRef.current?.focus();
        action();
    };

    const saveAnswer = (
        card: CardType,
        correct: boolean,
        timeSpent: number,
        maxQuality = 5
    ) => {
        let scoreToAdd = 0;
        let quality = 1;

        if (correct) {
            scoreToAdd = SCORING.CORRECT_ANSWER;
            quality = Math.min(
                maxQuality,
                hintsUsed === 0 ? 5 : hintsUsed === 1 ? 4 : 3
            );

            // Deduct hint penalties
            scoreToAdd += hintsUsed * SCORING.HINT_PENALTY;
            scoreToAdd = Math.max(0, scoreToAdd);

            incrementScore(scoreToAdd);
            updateStreak(true);
        } else {
            quality = 1;
            updateStreak(false);
        }

        // Update progress and record answer
        updateCardProgress(card.cardUUID, quality);
        recordAnswer({
            cardUUID: card.cardUUID,
            correct,
            timeSpent,
            hintsUsed,
            answer: userAnswer,
        });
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

    // Leaving with a saved result open and coming back lands on the same card,
    // which would save a second answer for it.
    useEffect(() => {
        // From the store: the resume check may have just replaced the session.
        const session = useStudySessionStore.getState().activeSession;
        const card = session?.cards[session.currentCardIndex];
        if (session?.answers.some((a) => a.cardUUID === card?.cardUUID)) {
            handleNext();
        }
    }, [cardKey]);

    const isClose = result?.verdict === 'close';

    const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        // Ctrl+1 and the like belong to the browser.
        if (hasModifier(e.nativeEvent)) return;
        if (isClose) {
            // Japanese input, for one, hides which key it was.
            const key = e.key === 'Process' ? e.code.slice(-1) : e.key;
            if (key === '1' || key === '2') {
                e.preventDefault();
                if (!e.repeat) handleContinue(key === '1');
                return;
            }
        }
        // In Japanese, for one, Enter also picks the word being typed. Safari
        // has stopped composing by then, and only the old key code tells.
        const { isComposing, keyCode } = e.nativeEvent;
        if (e.key !== 'Enter' || isComposing || keyCode === 229) return;
        // Working something out can take several lines.
        if (isSelfMarked && e.shiftKey) return;
        e.preventDefault();
        // Holding Enter to submit would skip the result.
        if (e.repeat) return;
        if (isSelfMarked) {
            if (revealedAfter === undefined) handleReveal();
        } else if (result) {
            // Only the student can say what a close answer is.
            if (!isClose) handleContinue();
        } else if (userAnswer.trim()) {
            handleSubmit();
        }
    };

    useShortcuts([
        {
            id: 'typewrite.next',
            keys: ['Enter'],
            scope: 'study:typewrite',
            descriptionKey: 'shortcuts.actions.confirm',
            handler: (e) => {
                if (!e.repeat) handleContinue();
            },
            // The answer field handles its own Enter, and on "I was right" it
            // must press the button.
            when: () =>
                !!result &&
                !isClose &&
                !wasRightRef.current?.contains(document.activeElement),
        },
        {
            id: 'typewrite.countRight',
            keys: ['1'],
            scope: 'study:typewrite',
            descriptionKey: 'shortcuts.actions.countRight',
            handler: (e) => {
                if (!e.repeat) handleContinue(true);
            },
            when: () => isClose,
        },
        {
            id: 'typewrite.countWrong',
            keys: ['2'],
            scope: 'study:typewrite',
            descriptionKey: 'shortcuts.actions.countWrong',
            handler: (e) => {
                if (!e.repeat) handleContinue(false);
            },
            when: () => isClose,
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
    const isLastCard =
        activeSession.currentCardIndex === activeSession.cards.length - 1;
    const { answerWith } = activeSession.settings;
    const hintText = isLanguageSet
        ? hintTextFor(correctAnswer, answerLanguage)
        : correctAnswer;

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
                            {languageNames && answerWith !== 'mixed' && (
                                <DirectionButton
                                    names={languageNames}
                                    answerWith={answerWith}
                                    isWaiting={
                                        answerWith !== side && !isLastCard
                                    }
                                    onSwitch={(next) =>
                                        changeSettings({
                                            ...activeSession.settings,
                                            answerWith: next,
                                        })
                                    }
                                />
                            )}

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
                                <CardText text={sides.prompt} />
                            </Typography>
                            <ClipButtons
                                centered
                                clips={clipsOn(
                                    currentCard.files,
                                    sides.promptSide
                                )}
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
                                {languageNames
                                    ? t('typeWriteStudy.typeInLanguage', {
                                          language:
                                              languageNames[sides.answerSide],
                                      })
                                    : sides.answerSide === 'term'
                                      ? t('typeWriteStudy.typeTermBelow')
                                      : t('typeWriteStudy.typeDefinitionBelow')}
                            </Typography>

                            {/* Answer Input */}
                            <TextField
                                fullWidth
                                inputRef={fieldRef}
                                inputProps={{
                                    'aria-label': t(
                                        'typeWriteStudy.answerLabel'
                                    ),
                                    'aria-readonly': !!result,
                                    lang: answerLanguage || undefined,
                                    // Phones "fix" one language into another.
                                    ...(isLanguageSet && {
                                        autoComplete: 'off',
                                        autoCorrect: 'off',
                                        autoCapitalize: 'off',
                                        spellCheck: false,
                                    }),
                                }}
                                multiline
                                rows={isLanguageSet && !isSelfMarked ? 1 : 4}
                                value={userAnswer}
                                // Disabling it, or making it read-only, would
                                // close a phone's keyboard between cards.
                                onChange={(e) => {
                                    if (!result) {
                                        setTyped({
                                            cardKey,
                                            text: e.target.value,
                                        });
                                    }
                                }}
                                onKeyDown={handleKeyDown}
                                disabled={revealedAfter !== undefined}
                                placeholder={t(
                                    'typeWriteStudy.answerPlaceholder'
                                )}
                                variant="outlined"
                                sx={{ mb: '1.5rem' }}
                            />

                            {!isSelfMarked && !result && (
                                <LetterButtons
                                    answers={setAnswers}
                                    lang={answerLanguage}
                                    fieldRef={fieldRef}
                                />
                            )}

                            {isSelfMarked && (
                                <SelfMark
                                    // So the next card's answer is focused too.
                                    key={cardKey}
                                    answer={correctAnswer}
                                    textProps={cardTextProps(
                                        studyset.metadata,
                                        sides.answerSide
                                    )}
                                    isRevealed={revealedAfter !== undefined}
                                    onReveal={handleReveal}
                                    onMark={handleSelfMark}
                                />
                            )}

                            {/* Hints Section */}
                            {!isSelfMarked && (
                                <Box sx={{ mb: '1.5rem' }}>
                                    <Button
                                        startIcon={<Lightbulb />}
                                        onMouseDown={keepFocus}
                                        onClick={handleUseHint}
                                        disabled={!!result || hintsUsed >= 3}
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
                                                        theme.palette.primary
                                                            .main,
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
                                                            letter: hintText.charAt(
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
                                                                hintText.substring(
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
                                                            count: hintText.length,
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
                            )}

                            {/* Submit Button */}
                            {!result && !isSelfMarked && (
                                <Stack
                                    direction="row"
                                    justifyContent="center"
                                    flexWrap="wrap"
                                    useFlexGap
                                    gap="1rem"
                                >
                                    <Button
                                        variant="contained"
                                        size="large"
                                        onMouseDown={keepFocus}
                                        onClick={pressButton(handleSubmit)}
                                        disabled={!userAnswer.trim()}
                                        sx={{ minWidth: '10rem' }}
                                    >
                                        {t('actions.submitAnswer')}
                                    </Button>
                                    <Button
                                        variant="outlined"
                                        size="large"
                                        onMouseDown={keepFocus}
                                        onClick={pressButton(handleGiveUp)}
                                    >
                                        {t('typeWriteStudy.dontKnow')}
                                    </Button>
                                </Stack>
                            )}

                            <Box
                                ref={resultRef}
                                sx={{ scrollMarginBottom: '1.5rem' }}
                            >
                                <TypedResult
                                    outcome={result}
                                    answer={correctAnswer}
                                    textProps={cardTextProps(
                                        studyset.metadata,
                                        sides.answerSide
                                    )}
                                    sound={
                                        // Moving on would cut it off.
                                        <Box onClickCapture={cancelAdvance}>
                                            <ClipButtons
                                                centered
                                                clips={clipsOn(
                                                    currentCard.files,
                                                    sides.answerSide
                                                )}
                                                listen={listenTo(
                                                    studyset.metadata,
                                                    sides.answerSide,
                                                    correctAnswer
                                                )}
                                            />
                                        </Box>
                                    }
                                    canDispute={!result?.isSaved}
                                    isLastCard={isLastCard}
                                    wasRightRef={wasRightRef}
                                    onContinue={(wasRight, e) =>
                                        pressButton(() =>
                                            handleContinue(wasRight)
                                        )(e)
                                    }
                                />
                            </Box>

                            {/* Difficulty Info */}
                            {!isSelfMarked && !result && (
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
                                        return t(
                                            'typeWriteStudy.difficultyLine',
                                            {
                                                level: t(levelKey),
                                            }
                                        );
                                    })()}
                                </Typography>
                            )}
                        </CardContent>
                    </Box>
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
                languageNames={languageNames}
            />
        </BasePage>
    );
};

export default TypeWriteStudy;
