import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
    Box,
    Button,
    Card,
    CardContent,
    IconButton,
    Typography,
    Stepper,
    Step,
    StepLabel,
    Fade,
    Tooltip,
    useTheme,
} from '@mui/material';
import {
    ArrowBack,
    ArrowForward,
    Replay,
    VolumeUp,
    VolumeOff,
} from '@mui/icons-material';
import {
    motion,
    AnimatePresence,
    useMotionValue,
    useTransform,
    useReducedMotion,
    type PanInfo,
} from 'framer-motion';
import { useGetUser } from 'state/api/usersAPI';
import {
    isSessionFor,
    useStudySessionStore,
    whenProgressSaved,
} from 'state/stores/studySession';
import { StudiedSet } from 'shared/types';
import { STUDY_MODES, DEFAULT_USER_RESPONSE } from 'shared/constants';
import StudyHeader from './shared/StudyHeader';
import { useGuestStudy } from './shared/GuestStudyContext';
import StudyCredit from './shared/StudyCredit';
import StudyResults, { type ReviewLeft } from './shared/StudyResults';
import SettingsDialog from './shared/SettingsDialog';
import { useLastSessionSettings } from './shared/useLastSessionSettings';
import { useChangeSettings } from './shared/useChangeSettings';
import { useScrollToTop } from './shared/useScrollToTop';
import { getSides } from 'shared/utilities/studySettings';
import { clipsOn } from 'shared/utilities/cardFiles';
import {
    playSounds,
    preloadClips,
    stopCardAudio,
} from 'shared/audio/cardAudio';
import { soundsFor } from 'shared/audio/soundsFor';
import { useResumeCheck } from './shared/useResumeCheck';
import { pickCards } from 'shared/utilities/studyCardFilter';
import {
    buildReviewQueue,
    pickReviewSession,
} from 'shared/utilities/reviewQueue';
import { BasePage } from 'styles/AppStyles';
import { cardTextProps, listenTo } from 'shared/utilities/cardLanguage';
import { cardTextSx } from 'styles/cardText';
import CardMedia from 'components/CardMedia/CardMedia';
import TooltipIconButton from 'components/TooltipIconButton/TooltipIconButton';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useCardProgressVersion } from 'shared/hooks/useCardProgressVersion';
import { useShortcuts } from 'shared/keyboard/useShortcuts';
import { cardProgressRepository } from 'state/local/repositories';
import {
    newProgress,
    projectInterval,
    GRADE_QUALITY,
    type Grade,
} from 'shared/utilities/srs';
import type {
    Card as CardType,
    CardProgress,
    StudySessionResult,
    StudySessionSettings,
    StudySessionState,
    UUID,
} from 'shared/types';
import { useNextChapter } from 'views/Textbooks/useSetChapter';
import { resolveSwipe, SWIPE_DISTANCE_THRESHOLD } from './swipeGesture';
import useHaptics from 'shared/hooks/useHaptics';
import useTimeout from 'shared/hooks/useTimeout';
import { StudyLoading, StudyUnavailable } from './shared/StudyLoadState';

type Props = {
    studysetId: string;
    studyset: StudiedSet;
    // The set's cards this session studies (#424), and their filter's key.
    cards: CardType[];
    cardFilter: string;
    reviewMode?: boolean;
    assignmentId?: string;
};

// The face turned away is only hidden visually. React 18 has no `inert` prop
// and passes the attribute through as a string.
const inertWhen = (hidden: boolean) => (hidden ? { inert: '' } : {});

const FlashcardsStudy = ({
    studysetId,
    studyset,
    cards,
    cardFilter,
    reviewMode = false,
    assignmentId,
}: Props) => {
    const { t } = useTranslation('study');
    const guest = useGuestStudy();
    const navigate = useNavigate();
    const theme = useTheme();
    const { data: userData = DEFAULT_USER_RESPONSE } = useGetUser({
        enabled: !guest,
    });
    const ttsVoice = userData.user?.metadata?.ttsVoice;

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
    const sessionMode = reviewMode
        ? STUDY_MODES.REVIEW
        : STUDY_MODES.FLASHCARDS;
    const activeSession = isSessionFor(
        storedSession,
        studysetId,
        sessionMode,
        assignmentId,
        cardFilter,
        guest
    )
        ? storedSession
        : null;
    const lastSettings = useLastSessionSettings(sessionMode, activeSession);
    const progressVersion = useCardProgressVersion();

    const [flipped, setFlippedState] = useState(false);
    // The face that is up, ahead of the render: when auto-advance moves on
    // from a timer, the new card renders before `flipped` resets, and its
    // answer must not play.
    const flippedRef = useRef(false);
    const setFlipped = (value: boolean) => {
        flippedRef.current = value;
        setFlippedState(value);
    };
    const [showRating, setShowRating] = useState(false);
    const [hasRated, setHasRated] = useState(false);
    const [showResults, setShowResults] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [sessionResult, setSessionResult] =
        useState<StudySessionResult | null>(null);
    const [lightboxOpen, setLightboxOpen] = useState(false);
    const lightboxCooldownRef = useRef(false);

    // Review's progress for the set (#428), and the new-card limit as it
    // was when it loaded.
    const [reviewState, setReviewState] = useState<{
        due: Set<UUID>;
        studied: Set<UUID>;
        newLimit: number;
    } | null>(null);
    // Bumped when a review session ends, to reload the queue (#526).
    const [reviewLoads, setReviewLoads] = useState(0);
    // Set when a review session ends, and cleared when its results are
    // closed or a session starts from them. A ref, not showResults: when
    // auto-advance ends the session from a timer, the store update renders
    // (and runs the init effect) before the state updates do (#526).
    const reviewEnded = useRef(false);
    const [dueFailed, setDueFailed] = useState(false);
    const [cardProgress, setCardProgress] = useState<CardProgress | null>(null);

    // Swipe gesture state (Issue #26). dragX/dragY drive the card's position
    // and derived tilt/overlay-opacity; didDragRef suppresses the synthetic
    // click that follows a drag release so a swipe never also fires a flip.
    const dragX = useMotionValue(0);
    const dragY = useMotionValue(0);
    const prefersReducedMotion = useReducedMotion();
    const tilt = useTransform(dragX, [-300, 0, 300], [-12, 0, 12]);
    const againOpacity = useTransform(
        dragX,
        [-SWIPE_DISTANCE_THRESHOLD, -20, 0],
        [1, 0, 0]
    );
    const goodOpacity = useTransform(
        dragX,
        [0, 20, SWIPE_DISTANCE_THRESHOLD],
        [0, 0, 1]
    );
    const didDragRef = useRef(false);
    const { light: hapticLight, sessionComplete: hapticSessionComplete } =
        useHaptics({ guest });
    const { schedule: scheduleAdvance, clear: cancelAdvance } = useTimeout();

    // Review studies the due cards within the subset, then up to the limit
    // of never-studied ones (#428), a session at a time.
    const reviewQueue = useMemo(
        () =>
            reviewMode && reviewState
                ? buildReviewQueue(
                      cards,
                      reviewState.due,
                      reviewState.studied,
                      reviewState.newLimit
                  )
                : undefined,
        [reviewMode, reviewState, cards]
    );
    const reviewSession = useMemo(
        () =>
            reviewQueue && reviewState
                ? pickReviewSession(
                      reviewQueue,
                      reviewState.due,
                      reviewState.newLimit
                  )
                : undefined,
        [reviewQueue, reviewState]
    );
    const sessionCards = useMemo(
        () =>
            reviewMode
                ? reviewSession && [
                      ...reviewSession.dueCards,
                      ...reviewSession.newCards,
                  ]
                : cards,
        [reviewMode, reviewSession, cards]
    );
    const newCardUUIDs = useMemo(
        () => reviewSession?.newCards.map((c) => c.cardUUID),
        [reviewSession]
    );
    // Where Shuffle off puts the cards back: in review, most overdue first.
    const inRetry = !!activeSession?.retryCardUUIDs;
    const setOrder = useMemo(() => {
        if (!reviewState || inRetry) return cards;
        const byId = new Map(cards.map((c) => [c.cardUUID, c]));
        return [
            ...[...reviewState.due].flatMap((id) => byId.get(id) ?? []),
            ...cards.filter((c) => !reviewState.due.has(c.cardUUID)),
        ];
    }, [cards, reviewState, inRetry]);
    const changeSettings = useChangeSettings(sessionMode, setOrder);
    // Not after a review of only some of its cards.
    const nextChapter = useNextChapter(
        reviewMode && !assignmentId && cardFilter === 'all'
            ? studyset
            : undefined
    );
    // For the results of a finished review, from the reloaded queue.
    const reviewLeft = useMemo((): ReviewLeft => {
        if (dueFailed) return 'failed';
        if (!reviewQueue || !reviewSession || !reviewState) return 'loading';
        return {
            dueCount: reviewQueue.dueCards.length,
            newCount: cards.filter((c) => !reviewState.studied.has(c.cardUUID))
                .length,
            next: {
                dueCount: reviewSession.dueCards.length,
                newCount: reviewSession.newCards.length,
            },
        };
    }, [dueFailed, reviewQueue, reviewSession, reviewState, cards]);

    // Initialize session
    useEffect(() => {
        // In review mode, wait until the review queue has loaded.
        if (reviewMode && !reviewQueue) return;
        // No review session starts behind the results: the next one comes
        // from the reloaded queue once they close (#526).
        if (reviewEnded.current) return;

        if (sessionCards && sessionCards.length > 0 && !activeSession) {
            startSession({
                studysetUUID: studysetId,
                mode: sessionMode,
                cards: sessionCards,
                ...(newCardUUIDs && { newCardUUIDs }),
                settings: lastSettings.current,
            });
        }
    }, [
        sessionCards,
        sessionMode,
        studysetId,
        activeSession,
        reviewMode,
        reviewQueue,
        newCardUUIDs,
        // Closing the results changes no other dependency.
        showResults,
    ]);

    // A retry session is checked against its own cards: in review they are
    // usually no longer due, since grading moved them out (#427).
    // A resumed review is checked against its own unanswered cards that are
    // still due or new, not the fresh queue: with more than one session due,
    // that holds a card this session never had. A card studied elsewhere
    // drops out and restarts it. A new card studied without being answered
    // here (graded in another mode) makes the session stale: expect the fresh
    // queue, so it restarts with the next new cards or the caught-up page,
    // even if those cards have since come due (#428).
    const expectedCards = useMemo(() => {
        if (activeSession?.retryCardUUIDs) {
            return pickCards(cards, activeSession.retryCardUUIDs);
        }
        const resumedNew = activeSession?.newCardUUIDs;
        if (!reviewState || !resumedNew) return sessionCards;
        const answered = new Set(
            activeSession.answers.map((a) => a.cardUUID)
        );
        const stale = resumedNew.some(
            (id) => reviewState.studied.has(id) && !answered.has(id)
        );
        if (stale) return sessionCards;
        const pending = pickCards(
            cards,
            activeSession.cards
                .map((c) => c.cardUUID)
                .filter(
                    (id) =>
                        !answered.has(id) &&
                        (reviewState.due.has(id) ||
                            !reviewState.studied.has(id))
                )
        );
        return pending;
    }, [
        activeSession?.retryCardUUIDs,
        activeSession?.newCardUUIDs,
        activeSession?.answers,
        activeSession?.cards,
        reviewState,
        cards,
        sessionCards,
    ]);
    // A review left after its last answer: start the next session.
    const reviewFinished =
        !!reviewMode &&
        !!activeSession?.cards.every((c) =>
            activeSession.answers.some((a) => a.cardUUID === c.cardUUID)
        );
    useResumeCheck(
        activeSession,
        studyset.cards,
        expectedCards,
        reviewFinished
    );

    // In review mode, load which cards are due and which are new before
    // starting the session.
    useEffect(() => {
        if (!reviewMode) {
            setReviewState(null);
            return;
        }
        let cancelled = false;
        setDueFailed(false);
        void (async () => {
            try {
                // The finished session's last grades may still be saving.
                if (reviewLoads > 0) {
                    await whenProgressSaved();
                    if (cancelled) return;
                }
                const state =
                    await cardProgressRepository.getReviewState(studysetId);
                if (!cancelled) {
                    setReviewState({
                        ...state,
                        newLimit: lastSettings.current.newCardsPerSession,
                    });
                }
            } catch (error) {
                if (cancelled) return;
                console.error('Could not load the review cards', error);
                setDueFailed(true);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [reviewMode, studysetId, reviewLoads]);

    const shownCard = activeSession?.cards?.[activeSession.currentCardIndex];
    const shownSides =
        activeSession &&
        shownCard &&
        getSides(
            shownCard,
            activeSession.settings.answerWith,
            activeSession.sessionId ?? ''
        );
    const audioOn = !!activeSession?.settings?.audioEnabled && !showResults;

    // Only the answer is ever read aloud: the prompt's text is on screen, and
    // reading it out was never asked for.
    const playFace = (answerUp: boolean) => {
        if (!shownCard || !shownSides) return;
        const side = answerUp ? shownSides.answerSide : shownSides.promptSide;
        playSounds(
            soundsFor({
                clips: clipsOn(shownCard.files, side),
                text: shownCard[side],
                readAloud: answerUp,
                lang:
                    side === 'term'
                        ? studyset.metadata?.termLanguage
                        : studyset.metadata?.definitionLanguage,
            }),
            ttsVoice
        );
    };

    // Plays the face that is up when a card appears or Audio is turned on.
    // Flips play from their own handler: Safari may block sound that doesn't
    // start in the tap itself. Not on the card object, which a sync can
    // replace mid-card.
    useEffect(() => {
        // Not checked against hasRated, which still belongs to the last card
        // when auto-advance shows this one.
        if (audioOn) playFace(flippedRef.current);
        return stopCardAudio;
    }, [
        activeSession?.sessionId,
        activeSession?.currentCardIndex,
        shownCard?.cardUUID,
        shownSides?.answerSide,
        audioOn,
    ]);

    useEffect(() => {
        const nextCard =
            activeSession?.cards?.[activeSession.currentCardIndex + 1];
        for (const card of [shownCard, nextCard]) {
            preloadClips([
                ...clipsOn(card?.files, 'term'),
                ...clipsOn(card?.files, 'definition'),
            ]);
        }
    }, [activeSession?.cards, activeSession?.currentCardIndex]);

    // Load SM-2 progress for the current card so grade buttons can preview
    // intervals. Runs again when reviews arrive from another device, but not
    // once the card is graded, so the labels don't change as they fade out.
    useEffect(() => {
        const cardUUID =
            activeSession?.cards?.[activeSession?.currentCardIndex ?? 0]
                ?.cardUUID;
        // Nothing schedules a guest's cards, so there's no interval to show.
        if (guest || !cardUUID || hasRated) return;
        let cancelled = false;
        void (async () => {
            const existing = await cardProgressRepository.getByCard(cardUUID);
            if (!cancelled) {
                setCardProgress(existing ?? newProgress(cardUUID));
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [
        activeSession?.cards,
        activeSession?.currentCardIndex,
        progressVersion,
        hasRated,
        guest,
    ]);

    // Keyboard shortcuts must be registered unconditionally (before any early
    // return) so the hook order stays stable across loading/loaded renders. The
    // handler/`when` closures below reference values defined later in render;
    // they are only invoked on keypress, by which point those are initialized.
    // useShortcuts keeps the latest bindings via a ref, so fresh state is used.
    useShortcuts([
        {
            id: 'flashcards.flip',
            keys: [' ', 'Enter'],
            scope: 'study:flashcards',
            descriptionKey: 'shortcuts.actions.flip',
            handler: () => handleFlip(),
            when: () => !showResults && !hasRated,
        },
        {
            id: 'flashcards.replay',
            keys: ['r'],
            scope: 'study:flashcards',
            descriptionKey: 'shortcuts.actions.replay',
            handler: () => playFace(flipped),
            when: () => !showResults,
        },
        {
            id: 'flashcards.grade',
            keys: ['1', '2', '3', '4'],
            scope: 'study:flashcards',
            descriptionKey: 'shortcuts.actions.gradeGood',
            handler: (e) => {
                const grade = gradeKeyMap[e.key];
                if (grade) handleGrade(grade);
            },
            when: () => flipped && !hasRated && !showResults,
        },
        {
            id: 'flashcards.prev',
            keys: ['ArrowLeft'],
            scope: 'study:flashcards',
            descriptionKey: 'shortcuts.actions.prev',
            handler: () => handlePrevious(),
            when: () => !showResults,
        },
        {
            id: 'flashcards.next',
            keys: ['ArrowRight'],
            scope: 'study:flashcards',
            descriptionKey: 'shortcuts.actions.next',
            handler: () => handleNext(),
            when: () => !showResults,
        },
    ]);

    const pageRef = useScrollToTop(
        `${activeSession?.sessionId}:${activeSession?.currentCardIndex}`
    );

    // Plain functions, declared before the early returns so the results-only
    // page below can use them.
    const resetCardFace = () => {
        setFlipped(false);
        setShowRating(false);
        setHasRated(false);
        dragX.set(0);
        dragY.set(0);
    };

    const closeResults = () => {
        reviewEnded.current = false;
        setShowResults(false);
    };

    const handleStudyAgain = () => {
        cancelAdvance();
        closeResults();
        setSessionResult(null);
        resetCardFace();
        // Review with nothing due and no new cards shows the caught-up page
        // instead; one whose queue is still reloading starts when it loads.
        if (!sessionCards?.length) return;
        startSession({
            studysetUUID: studysetId,
            mode: sessionMode,
            cards: sessionCards,
            ...(newCardUUIDs && { newCardUUIDs }),
            settings: lastSettings.current,
        });
    };

    // Studies just the cards missed in the session that ended (#427), due or
    // not.
    const handleRetryMissed = () => {
        const retry = pickCards(cards, sessionResult?.missedCardUUIDs ?? []);
        if (!retry.length) {
            handleStudyAgain();
            return;
        }
        cancelAdvance();
        closeResults();
        setSessionResult(null);
        startSession({
            studysetUUID: studysetId,
            mode: sessionMode,
            cards: retry,
            retryCardUUIDs: retry.map((c) => c.cardUUID),
            settings: lastSettings.current,
        });
        resetCardFace();
    };

    // Assignment accuracy is per session, so no partial retries.
    const onRetryMissed = assignmentId ? undefined : handleRetryMissed;

    // A finished review shows its results on their own; the next session
    // starts from the reloaded queue (#526).
    if (reviewMode && showResults && !activeSession) {
        return (
            <BasePage>
                <StudyResults
                    open
                    result={sessionResult}
                    credits={studyset.credits}
                    reviewLeft={reviewLeft}
                    nextChapter={nextChapter}
                    onStudyAgain={handleStudyAgain}
                    onRetryMissed={onRetryMissed}
                />
            </BasePage>
        );
    }

    // A resumed review session waits for the due list (#244): until then it
    // may still hold deleted cards or old text, so don't show or grade it. A
    // retry doesn't depend on the due list.
    if (reviewMode && sessionCards === undefined && !inRetry) {
        return dueFailed ? (
            <StudyUnavailable reason="failed" studysetId={studysetId} />
        ) : (
            <StudyLoading />
        );
    }

    // Review mode with nothing due and no new cards: show a caught-up state
    // instead of a session.
    if (reviewMode && sessionCards?.length === 0 && !inRetry && !showResults) {
        return (
            <BasePage
                sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    height: '100vh',
                    gap: '1rem',
                }}
            >
                <Typography
                    variant="h4"
                    component="h1"
                    sx={{ fontWeight: 600 }}
                >
                    {t('review.caughtUp')}
                </Typography>
                <Typography variant="body1" color="text.secondary">
                    {t('review.caughtUpSubtitle')}
                </Typography>
                {nextChapter && (
                    <Button
                        variant="contained"
                        onClick={() => navigate(nextChapter.path)}
                        sx={{ mt: 2 }}
                    >
                        {nextChapter.label}
                    </Button>
                )}
                <Button
                    variant={nextChapter ? 'outlined' : 'contained'}
                    onClick={() => navigate(`/view/${studysetId}`)}
                    sx={{ mt: nextChapter ? 0 : 2 }}
                >
                    {t('results.backToSet')}
                </Button>
                <StudyCredit credits={studyset.credits} />
            </BasePage>
        );
    }

    if (
        !activeSession ||
        !activeSession.cards ||
        activeSession.cards.length === 0
    ) {
        return <StudyLoading />;
    }

    const currentCard = activeSession.cards[activeSession.currentCardIndex];
    const isLastCard =
        activeSession.currentCardIndex === activeSession.cards.length - 1;
    const isFirstCard = activeSession.currentCardIndex === 0;

    if (!currentCard) {
        return <StudyLoading />;
    }

    const sides = getSides(
        currentCard,
        activeSession.settings.answerWith,
        activeSession.sessionId ?? ''
    );

    const intervalLabel = (grade: Grade): string => {
        if (!cardProgress) return '';
        const days = projectInterval(cardProgress, grade);
        return days < 1 ? '<1d' : `${days}d`;
    };

    const GRADES: Grade[] = ['again', 'hard', 'good', 'easy'];

    const handleCardClick = () => {
        if (
            !hasRated &&
            !lightboxOpen &&
            !lightboxCooldownRef.current &&
            !didDragRef.current
        ) {
            handleFlip();
        }
    };

    const handleDragStart = () => {
        didDragRef.current = true;
    };

    const handleDragEnd = (
        _event: MouseEvent | TouchEvent | PointerEvent,
        info: PanInfo
    ) => {
        // Clear the drag flag on the next tick so the click that follows
        // pointerup on some browsers still sees it as a drag.
        setTimeout(() => {
            didDragRef.current = false;
        }, 0);

        const action = resolveSwipe({
            offset: info.offset,
            velocity: info.velocity,
            canGrade: flipped && !hasRated && !showResults,
            // Vertical swipe only flips term -> definition. Once flipped, an
            // up-leaning diagonal drag during a grading swipe must not flip
            // the card back and hide the rating controls.
            canFlip:
                !flipped &&
                !hasRated &&
                !lightboxOpen &&
                !lightboxCooldownRef.current,
        });

        if (action.type === 'grade') {
            handleGrade(action.grade);
        } else if (action.type === 'flip') {
            handleFlip();
        }
    };

    const handleLightboxChange = (isOpen: boolean) => {
        setLightboxOpen(isOpen);
        if (!isOpen) {
            // Set cooldown to prevent accidental flip when closing lightbox
            lightboxCooldownRef.current = true;
            setTimeout(() => {
                lightboxCooldownRef.current = false;
            }, 100);
        }
    };

    const handleGrade = (grade: Grade) => {
        if (hasRated) return;
        const quality = GRADE_QUALITY[grade];

        setHasRated(true);
        hapticLight();

        updateCardProgress(currentCard.cardUUID, quality);

        const isCorrect = quality >= 3;
        const timeSpent = Math.floor(
            (Date.now() - new Date(activeSession.startTime).getTime()) / 1000
        );
        recordAnswer({
            cardUUID: currentCard.cardUUID,
            correct: isCorrect,
            timeSpent,
            hintsUsed: 0,
        });

        if (isCorrect) {
            incrementScore(100);
            updateStreak(true);
        } else {
            updateStreak(false);
        }

        if (activeSession.settings.autoAdvance) {
            scheduleAdvance(() => {
                handleNext();
            }, 500);
        }
    };

    const handleNext = () => {
        cancelAdvance();
        if (isLastCard) {
            // End session and show results
            hapticSessionComplete();
            // Before endSession(): its store update can render, and run the
            // init effect, before this handler's state updates do.
            if (reviewMode) {
                reviewEnded.current = true;
                resetCardFace();
                setReviewState(null);
                setReviewLoads((n) => n + 1);
            }
            const result = endSession();
            setSessionResult(result);
            setShowResults(true);
        } else {
            updateCurrentCard(activeSession.currentCardIndex + 1);
            setFlipped(false);
            setShowRating(false);
            setHasRated(false);
            dragX.set(0);
            dragY.set(0);
        }
    };

    const handlePrevious = () => {
        cancelAdvance();
        if (!isFirstCard) {
            updateCurrentCard(activeSession.currentCardIndex - 1);
            setFlipped(false);
            setShowRating(false);
            setHasRated(false);
            dragX.set(0);
            dragY.set(0);
        }
    };

    const handleFlip = () => {
        hapticLight();
        setFlipped(!flipped);
        stopCardAudio();
        if (!flipped) {
            setShowRating(true);
            if (audioOn && !hasRated) playFace(true);
        }
    };

    const gradeKeyMap: Record<string, Grade> = {
        '1': 'again',
        '2': 'hard',
        '3': 'good',
        '4': 'easy',
    };

    const handleAudioToggle = () => {
        if (!activeSession) return;
        changeSettings({
            ...activeSession.settings,
            audioEnabled: !activeSession.settings.audioEnabled,
        });
    };

    const handleSettingsSave = (newSettings: StudySessionSettings) => {
        // A flipped card would show the new answer side already revealed.
        if (
            newSettings.answerWith !== activeSession.settings.answerWith &&
            flipped &&
            !hasRated
        ) {
            resetCardFace();
        }
        changeSettings(newSettings);
    };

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

            {/* Stepper - at top */}
            <Box
                sx={{
                    width: '100%',
                    maxWidth: '50rem',
                    mx: 'auto',
                    pt: { xs: '1rem', sm: '4rem' },
                    pb: { xs: '1rem', sm: '1.5rem' },
                    px: '2rem',
                }}
            >
                <Stepper
                    activeStep={activeSession.currentCardIndex}
                    alternativeLabel
                >
                    {activeSession.cards.map((card) => (
                        <Step key={card.cardUUID}>
                            <StepLabel />
                        </Step>
                    ))}
                </Stepper>
            </Box>

            {/* Main Card Area */}
            <Box
                sx={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'center',
                    px: { xs: '1rem', sm: '2rem' },
                }}
            >
                {/* Card Container. On phones the arrows wrap below the card,
                    so it gets the full width. */}
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexWrap: { xs: 'wrap', sm: 'nowrap' },
                        gap: { xs: '0.5rem 2rem', sm: '2rem' },
                        width: '100%',
                    }}
                >
                    {/* Previous Button */}
                    <TooltipIconButton
                        label={t('actions.previousCard')}
                        onClick={handlePrevious}
                        disabled={isFirstCard}
                        color="primary"
                        sx={{ fontSize: '3rem' }}
                    >
                        <ArrowBack fontSize="inherit" />
                    </TooltipIconButton>

                    {/* Flashcard */}
                    <AnimatePresence mode="wait">
                        <Box
                            key={currentCard.cardUUID}
                            sx={{
                                position: 'relative',
                                perspective: '1000px',
                                width: { xs: '100%', sm: '50rem' },
                                order: { xs: -1, sm: 0 },
                                // Short enough on phones to keep the ratings
                                // and arrows on screen.
                                minHeight: { xs: '22rem', sm: '30rem' },
                                display: 'grid',
                                gridTemplateColumns: 'minmax(0, 1fr)',
                            }}
                        >
                            {/* Swipe overlay labels - siblings of the flipping
                                card so back-face mirroring never flips their
                                left/right placement. */}
                            <motion.div
                                style={{
                                    opacity: againOpacity,
                                    position: 'absolute',
                                    top: '1.5rem',
                                    left: '1.5rem',
                                    zIndex: 2,
                                    pointerEvents: 'none',
                                    padding: '0.5rem 1rem',
                                    borderRadius: '0.5rem',
                                    border: '0.15rem solid',
                                    borderColor: theme.palette.error.main,
                                    color: theme.palette.error.main,
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                }}
                            >
                                {t('ratings.again')}
                            </motion.div>
                            <motion.div
                                style={{
                                    opacity: goodOpacity,
                                    position: 'absolute',
                                    top: '1.5rem',
                                    right: '1.5rem',
                                    zIndex: 2,
                                    pointerEvents: 'none',
                                    padding: '0.5rem 1rem',
                                    borderRadius: '0.5rem',
                                    border: '0.15rem solid',
                                    borderColor: theme.palette.success.main,
                                    color: theme.palette.success.main,
                                    fontWeight: 700,
                                    textTransform: 'uppercase',
                                }}
                            >
                                {t('ratings.good')}
                            </motion.div>
                            <motion.div
                                initial={{ rotateY: 0 }}
                                animate={{ rotateY: flipped ? 180 : 0 }}
                                transition={{ duration: 0.6, type: 'spring' }}
                                style={{
                                    width: '100%',
                                    display: 'grid',
                                    gridTemplateColumns: 'minmax(0, 1fr)',
                                    position: 'relative',
                                    transformStyle: 'preserve-3d',
                                    cursor: hasRated ? 'default' : 'pointer',
                                    x: dragX,
                                    y: dragY,
                                    rotate: prefersReducedMotion ? 0 : tilt,
                                }}
                                // Flipped cards only swipe sideways, so an
                                // up or down swipe can scroll the page.
                                drag={
                                    !hasRated &&
                                    !lightboxOpen &&
                                    (flipped ? 'x' : true)
                                }
                                dragDirectionLock
                                dragElastic={0.6}
                                dragConstraints={{
                                    left: 0,
                                    right: 0,
                                    top: 0,
                                    bottom: 0,
                                }}
                                onDragStart={handleDragStart}
                                onDragEnd={handleDragEnd}
                                onClick={handleCardClick}
                            >
                                {/* Both faces share one grid cell, so the
                                    card is as tall as the taller face. */}
                                {/* Front of card (the prompt) */}
                                <Card
                                    {...inertWhen(flipped)}
                                    elevation={8}
                                    sx={{
                                        position: 'relative',
                                        gridArea: '1 / 1',
                                        width: '100%',
                                        backfaceVisibility: 'hidden',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        borderRadius: '1rem',
                                    }}
                                >
                                    <CardContent
                                        sx={{
                                            display: 'flex',
                                            flexDirection: 'column',
                                            alignItems: 'center',
                                            // Clears the "Click to flip" hint.
                                            py: '4rem',
                                        }}
                                    >
                                        <Typography
                                            variant="h4"
                                            component="p"
                                            {...cardTextProps(
                                                studyset.metadata,
                                                sides.promptSide
                                            )}
                                            sx={{
                                                textAlign: 'center',
                                                fontWeight: 600,
                                                ...cardTextSx,
                                            }}
                                        >
                                            {sides.prompt}
                                        </Typography>
                                        <CardMedia
                                            listen={listenTo(
                                                studyset.metadata,
                                                sides.promptSide,
                                                sides.prompt
                                            )}
                                            files={currentCard.files}
                                            side={sides.promptSide}
                                            hideImages={
                                                activeSession.settings
                                                    .hideImages
                                            }
                                            hideNames
                                            maxHeight="20vh"
                                            onLightboxChange={
                                                handleLightboxChange
                                            }
                                        />
                                    </CardContent>
                                    <Typography
                                        variant="body2"
                                        color="text.secondary"
                                        sx={{
                                            textAlign: 'center',
                                            position: 'absolute',
                                            bottom: '1.5rem',
                                        }}
                                    >
                                        Click to flip
                                    </Typography>
                                </Card>

                                {/* Back of card (the answer) */}
                                <Card
                                    {...inertWhen(!flipped)}
                                    elevation={8}
                                    sx={{
                                        position: 'relative',
                                        gridArea: '1 / 1',
                                        width: '100%',
                                        backfaceVisibility: 'hidden',
                                        transform: 'rotateY(180deg)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        borderRadius: '1rem',
                                        backgroundColor: 'other.accentFill.main',
                                        color: 'other.accentFill.contrastText',
                                    }}
                                >
                                    <CardContent
                                        sx={{
                                            flex: 1,
                                            display: 'flex',
                                            flexDirection: 'column',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                        }}
                                    >
                                        <Typography
                                            variant="h4"
                                            component="p"
                                            {...cardTextProps(
                                                studyset.metadata,
                                                sides.answerSide
                                            )}
                                            sx={{
                                                textAlign: 'center',
                                                fontWeight: 600,
                                                ...cardTextSx,
                                            }}
                                        >
                                            {sides.answer}
                                        </Typography>
                                        <CardMedia
                                            listen={listenTo(
                                                studyset.metadata,
                                                sides.answerSide,
                                                sides.answer
                                            )}
                                            files={currentCard.files}
                                            side={sides.answerSide}
                                            hideImages={
                                                activeSession.settings
                                                    .hideImages
                                            }
                                            maxHeight="20vh"
                                            onLightboxChange={
                                                handleLightboxChange
                                            }
                                        />
                                    </CardContent>

                                    {/* Grading Section */}
                                    <Fade in={showRating && !hasRated}>
                                        <Box
                                            sx={{
                                                p: '1.5rem',
                                                // Off the accent fill, which
                                                // hid the accent buttons.
                                                backgroundColor:
                                                    'background.paper',
                                                color: 'text.primary',
                                                width: '100%',
                                                borderBottomLeftRadius: '1rem',
                                                borderBottomRightRadius: '1rem',
                                            }}
                                        >
                                            <Typography
                                                variant="body2"
                                                sx={{
                                                    mb: '0.75rem',
                                                    textAlign: 'center',
                                                }}
                                            >
                                                {t('review.ratePrompt')}
                                            </Typography>
                                            <Box
                                                sx={{
                                                    display: {
                                                        xs: 'grid',
                                                        sm: 'flex',
                                                    },
                                                    gridTemplateColumns:
                                                        'repeat(2, minmax(0, 1fr))',
                                                    justifyContent: 'center',
                                                    gap: '0.5rem',
                                                }}
                                            >
                                                {GRADES.map((grade) => (
                                                    <Button
                                                        key={grade}
                                                        variant="contained"
                                                        color={
                                                            grade === 'again'
                                                                ? 'error'
                                                                : 'primary'
                                                        }
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleGrade(grade);
                                                        }}
                                                        sx={{
                                                            flexDirection:
                                                                'column',
                                                            minWidth: '5rem',
                                                            textTransform:
                                                                'none',
                                                            lineHeight: 1.2,
                                                        }}
                                                    >
                                                        <span>
                                                            {t(
                                                                `ratings.${grade}`
                                                            )}
                                                        </span>
                                                        <Typography
                                                            variant="caption"
                                                        >
                                                            {intervalLabel(
                                                                grade
                                                            )}
                                                        </Typography>
                                                    </Button>
                                                ))}
                                            </Box>
                                        </Box>
                                    </Fade>
                                </Card>
                            </motion.div>
                        </Box>
                    </AnimatePresence>

                    {/* Next Button */}
                    <TooltipIconButton
                        label={
                            isLastCard
                                ? t('actions.finish')
                                : t('actions.nextCard')
                        }
                        onClick={handleNext}
                        disabled={!hasRated}
                        color="primary"
                        sx={{ fontSize: '3rem' }}
                    >
                        <ArrowForward fontSize="inherit" />
                    </TooltipIconButton>
                </Box>
            </Box>

            {/* Bottom Controls */}
            <Box
                sx={{
                    display: 'flex',
                    justifyContent: 'center',
                    gap: '1rem',
                    paddingBottom: 'max(0.5rem, var(--safe-area-bottom))',
                }}
            >
                <Tooltip title={t('actions.flipCard')}>
                    <IconButton
                        onClick={handleFlip}
                        color="primary"
                        size="large"
                    >
                        <Replay fontSize="inherit" />
                    </IconButton>
                </Tooltip>
                <Tooltip title={t('header.audio')}>
                    <IconButton
                        onClick={handleAudioToggle}
                        aria-label={t('header.audio')}
                        aria-pressed={activeSession.settings.audioEnabled}
                        color="primary"
                        size="large"
                    >
                        {activeSession.settings.audioEnabled ? (
                            <VolumeUp fontSize="inherit" />
                        ) : (
                            <VolumeOff fontSize="inherit" />
                        )}
                    </IconButton>
                </Tooltip>
            </Box>

            {/* Dialogs */}
            <StudyResults
                open={showResults}
                result={sessionResult}
                credits={studyset.credits}
                onStudyAgain={handleStudyAgain}
                onRetryMissed={onRetryMissed}
            />

            <SettingsDialog
                open={showSettings}
                settings={activeSession.settings}
                onClose={() => setShowSettings(false)}
                onSave={handleSettingsSave}
                showNewCardLimit={reviewMode}
            />
        </BasePage>
    );
};

export default FlashcardsStudy;
