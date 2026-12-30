import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    Box,
    Card,
    CardContent,
    Typography,
    LinearProgress,
    Zoom,
    Grow,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { CheckCircle } from '@mui/icons-material';
import { PASTA_CONFETTI } from 'shared/theme/pasta';
import { fireConfetti } from 'shared/utilities/confetti';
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
import {
    checkPair,
    claimTile,
    tileKey,
    type MatchTile,
    type PairResult,
} from 'shared/utilities/matchingTiles';
import {
    cardsInRound,
    openRound,
    roundCount,
} from 'shared/utilities/matchingRounds';
import { getSides } from 'shared/utilities/studySettings';
import { useResumeCheck } from './shared/useResumeCheck';
import { useScrollToTop } from './shared/useScrollToTop';
import { VisuallyHidden } from 'shared/components/VisuallyHidden/VisuallyHidden';
import { shuffle } from 'shared/utilities/shuffle';
import { pickCards } from 'shared/utilities/studyCardFilter';
import { BasePage } from 'styles/AppStyles';
import { cardTextProps } from 'shared/utilities/cardLanguage';
import { cardTextSx } from 'styles/cardText';
import { useShortcuts } from 'shared/keyboard/useShortcuts';
import useHaptics from 'shared/hooks/useHaptics';
import useTimeout from 'shared/hooks/useTimeout';
import { useTranslation } from 'react-i18next';
import { StudyLoading } from './shared/StudyLoadState';

const TILE_FADE_MS = 300;
// How long a cleared board stays up before the next round or the results.
const ROUND_DELAY_MS = 600;
const FINISH_DELAY_MS = 1000;

const secondsSince = (iso: string) =>
    Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));

type Props = {
    studysetId: string;
    studyset: StudiedSet;
    // The set's cards this session studies (#424), and their filter's key.
    cards: CardType[];
    cardFilter: string;
    assignmentId?: string;
};

const MatchingStudy = ({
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
        updateCardProgress,
        incrementScore,
        recordAnswer,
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
        STUDY_MODES.MATCHING,
        assignmentId,
        cardFilter,
        guest
    )
        ? storedSession
        : null;
    const lastSettings = useLastSessionSettings(
        STUDY_MODES.MATCHING,
        activeSession
    );
    const changeSettings = useChangeSettings(STUDY_MODES.MATCHING, cards);

    const { light: hapticLight, sessionComplete: hapticSessionComplete } =
        useHaptics({ guest });
    const { schedule: scheduleAdvance, clear: cancelAdvance } = useTimeout();

    const [termCards, setTermCards] = useState<MatchTile[]>([]);
    const [definitionCards, setDefinitionCards] = useState<MatchTile[]>([]);
    const [selectedCards, setSelectedCards] = useState<MatchTile[]>([]);
    const [matchedPairs, setMatchedPairs] = useState<Set<string>>(new Set());
    const [timeElapsed, setTimeElapsed] = useState(0);
    const [showResults, setShowResults] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [sessionResult, setSessionResult] =
        useState<StudySessionResult | null>(null);
    const [incorrectAttempts, setIncorrectAttempts] = useState(0);
    const [highlightIndex, setHighlightIndex] = useState(0);
    // The round on the board, counted from 0. Set only with its tiles.
    const [dealt, setDealt] = useState<{
        sessionId: string;
        round: number;
    } | null>(null);
    const [announcement, setAnnouncement] = useState('');
    const pageRef = useScrollToTop(`${dealt?.sessionId}:${dealt?.round}`);

    // Initialize session
    useEffect(() => {
        if (cards.length > 0 && !activeSession) {
            startSession({
                studysetUUID: studysetId,
                mode: STUDY_MODES.MATCHING,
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

    // Builds the board from the session: a new session (Study again, or the
    // one started behind the results) gets a fresh board even when its cards
    // are the same array, and a settings change keeps the matched tiles.
    // Matching records an answer only on a match, so answers are the matches.
    useEffect(() => {
        if (!activeSession?.cards.length) return;
        if (dealt && dealt.sessionId === (activeSession.sessionId ?? '')) {
            dealRound(activeSession, dealt.round);
            return;
        }
        // The resume check can replace a finished session right after it was
        // dealt; its pending finish mustn't end the new one.
        cancelAdvance();
        const matched = new Set(activeSession.answers.map((a) => a.cardUUID));
        dealRound(activeSession, openRound(activeSession.cards, matched));
        // Left between the last match and the results.
        if (activeSession.cards.every((c) => matched.has(c.cardUUID))) {
            scheduleAdvance(handleGameComplete, FINISH_DELAY_MS);
        }
    }, [
        activeSession?.sessionId,
        activeSession?.cards,
        activeSession?.settings.answerWith,
    ]);

    // Cards picked in a wrong pair this session; their match counts as
    // missed (#427). Wrong pairs aren't kept across a resume.
    const missedRef = useRef(new Set<string>());
    useEffect(() => {
        missedRef.current = new Set();
    }, [activeSession?.sessionId]);

    // Timer. Read from the session's start, as the results are, so the two
    // agree after a resume too.
    const startTime = activeSession?.startTime;
    useEffect(() => {
        if (!startTime || showResults) return;

        const tick = () => setTimeElapsed(secondsSince(startTime));
        tick();
        const interval = setInterval(tick, 1000);

        return () => clearInterval(interval);
    }, [activeSession?.sessionId, startTime, showResults]);

    const dealRound = (session: StudySessionState, round: number) => {
        const sessionId = session.sessionId ?? '';
        const matched = new Set(session.answers.map((a) => a.cardUUID));
        const sides = cardsInRound(session.cards, round).map((card) => ({
            card,
            ...getSides(card, session.settings.answerWith, sessionId),
        }));
        const terms: MatchTile[] = sides.map(
            ({ card, prompt, promptSide }) => ({
                id: `prompt-${card.cardUUID}`,
                text: prompt,
                side: promptSide,
                column: 'prompt',
                cardUUID: card.cardUUID,
                key: tileKey(card, promptSide),
                matched: matched.has(card.cardUUID),
            })
        );

        const definitions: MatchTile[] = sides.map(
            ({ card, answer, answerSide }) => ({
                id: `answer-${card.cardUUID}`,
                text: answer,
                side: answerSide,
                column: 'answer',
                cardUUID: card.cardUUID,
                key: tileKey(card, answerSide),
                matched: matched.has(card.cardUUID),
            })
        );

        setTermCards(terms);
        setDefinitionCards(shuffle(definitions));
        setMatchedPairs(matched);
        setSelectedCards([]);
        setDealt({ sessionId, round });
    };

    const advanceRound = (round: number) => {
        // Settings can change while the cleared board is up.
        const { activeSession: current } = useStudySessionStore.getState();
        if (!current) return;
        dealRound(current, round);
        setHighlightIndex(0);
    };

    const totalCards = activeSession?.cards.length ?? 0;
    const rounds = roundCount(totalCards);
    const round = dealt?.round ?? 0;
    const roundLabel =
        dealt && rounds > 1
            ? t('matching.round', { round: round + 1, total: rounds })
            : '';

    // Waits until the region is on the page and the results dialog, which
    // hides the page from screen readers, has closed.
    useEffect(() => {
        setAnnouncement('');
        if (showResults || !roundLabel) return;
        const id = setTimeout(() => setAnnouncement(roundLabel), 500);
        return () => clearTimeout(id);
    }, [roundLabel, showResults, dealt?.sessionId]);

    const handleCardClick = (card: MatchTile) => {
        if (card.matched || selectedCards.some((c) => c.id === card.id)) return;

        const newSelected = [...selectedCards, card];
        setSelectedCards(newSelected);

        if (newSelected.length === 2) {
            const [first, second] = newSelected;
            if (first && second) {
                checkMatch(first, second);
            }
        }
    };

    const checkMatch = (card1: MatchTile, card2: MatchTile) => {
        const sameColumn = card1.column === card2.column;
        const [prompt, answer] =
            card1.column === 'prompt' ? [card1, card2] : [card2, card1];
        const result: PairResult = sameColumn
            ? { kind: 'wrong' }
            : checkPair(prompt, answer, termCards, definitionCards);

        if (result.kind === 'match') {
            // Correct match
            const { cardUUID } = result;
            hapticLight();
            const newMatched = new Set(matchedPairs);
            newMatched.add(cardUUID);
            setMatchedPairs(newMatched);

            // Update cards as matched
            setTermCards((prev) => claimTile(prev, prompt, cardUUID));
            setDefinitionCards((prev) => claimTile(prev, answer, cardUUID));

            // Calculate score with time bonus
            const baseScore = SCORING.CORRECT_ANSWER;
            const timeBonus = Math.max(0, SCORING.TIME_BONUS_MAX - timeElapsed);
            incrementScore(baseScore + timeBonus);

            // Update card progress
            updateCardProgress(cardUUID, 4);

            // Record answer
            recordAnswer({
                cardUUID,
                correct: !missedRef.current.has(cardUUID),
                timeSpent: timeElapsed,
                hintsUsed: 0,
            });

            const cleared = termCards.every((tile) =>
                newMatched.has(tile.cardUUID)
            );
            if (cleared && round + 1 < rounds) {
                scheduleAdvance(() => advanceRound(round + 1), ROUND_DELAY_MS);
            } else if (cleared) {
                scheduleAdvance(handleGameComplete, FINISH_DELAY_MS);

                // Trigger confetti
                fireConfetti({
                    particleCount: 150,
                    spread: 100,
                    origin: { y: 0.6 },
                    colors: PASTA_CONFETTI,
                });
            }

            setSelectedCards([]);
        } else {
            // Incorrect match. Two tiles from the same column aren't a
            // guess at a pair, so they don't count as a miss. Neither does a
            // right pair whose card is already matched.
            if (!sameColumn && result.kind === 'wrong') {
                missedRef.current.add(card1.cardUUID);
                missedRef.current.add(card2.cardUUID);
            }
            setIncorrectAttempts((prev) => prev + 1);
            setTimeout(() => {
                setSelectedCards([]);
            }, 800);
        }
    };

    const handleGameComplete = () => {
        if (!activeSession) return;

        hapticSessionComplete();
        const result = endSession();
        setSessionResult(result);
        setShowResults(true);
    };

    // The tiles aren't focusable, so the browser won't scroll to them.
    const highlightedRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        highlightedRef.current?.scrollIntoView({ block: 'nearest' });
    }, [highlightIndex]);

    // Combined, linear view of both columns (terms first, then definitions)
    // so number keys and arrow highlight can address every tile by index.
    const matchTiles = [...termCards, ...definitionCards];

    useShortcuts([
        {
            id: 'matching.select',
            keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
            scope: 'study:matching',
            descriptionKey: 'shortcuts.actions.selectTile',
            handler: (e) => {
                const tile = matchTiles[Number(e.key) - 1];
                if (tile) handleCardClick(tile);
            },
        },
        {
            id: 'matching.move',
            keys: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'],
            scope: 'study:matching',
            descriptionKey: 'shortcuts.actions.moveHighlight',
            handler: (e) => {
                setHighlightIndex((i) => {
                    if (matchTiles.length === 0) return 0;
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                        return (i - 1 + matchTiles.length) % matchTiles.length;
                    }
                    return (i + 1) % matchTiles.length;
                });
            },
        },
        {
            id: 'matching.confirm',
            keys: ['Enter'],
            scope: 'study:matching',
            descriptionKey: 'shortcuts.actions.confirm',
            handler: () => {
                const tile = matchTiles[highlightIndex];
                if (tile) handleCardClick(tile);
            },
        },
    ]);

    // The tiles are rebuilt by the board effect when the session changes;
    // this resets the rest of the game.
    const resetBoard = () => {
        cancelAdvance();
        setTimeElapsed(0);
        setIncorrectAttempts(0);
        setHighlightIndex(0);
    };

    const handleAudioToggle = () => {
        if (!activeSession) return;
        changeSettings({
            ...activeSession.settings,
            audioEnabled: !activeSession.settings.audioEnabled,
        });
    };

    const handleStudyAgain = () => {
        resetBoard();
        setShowResults(false);
        setSessionResult(null);
        startSession({
            studysetUUID: studysetId,
            mode: STUDY_MODES.MATCHING,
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
        resetBoard();
        setShowResults(false);
        setSessionResult(null);
        startSession({
            studysetUUID: studysetId,
            mode: STUDY_MODES.MATCHING,
            cards: retry,
            retryCardUUIDs: retry.map((c) => c.cardUUID),
            settings: lastSettings.current,
        });
    };

    const getTimerColor = () => {
        const avgTimePerCard =
            timeElapsed / Math.max(1, matchedPairs.size || 1);
        if (avgTimePerCard < 5) return 'success';
        if (avgTimePerCard < 10) return 'warning';
        return 'error';
    };

    const headers = {
        definition: ['matching.terms', 'matching.definitions'],
        term: ['matching.definitions', 'matching.terms'],
        mixed: ['matching.questions', 'matching.answers'],
    } as const;
    const [promptHeader, answerHeader] =
        headers[activeSession?.settings.answerWith ?? 'definition'];

    const progress =
        totalCards > 0 ? (matchedPairs.size / totalCards) * 100 : 0;

    if (
        !activeSession ||
        !activeSession.cards ||
        activeSession.cards.length === 0
    ) {
        return <StudyLoading />;
    }

    // Don't render if cards haven't been initialized yet
    if (termCards.length === 0 || definitionCards.length === 0) {
        return <StudyLoading />;
    }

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
                currentCard={matchedPairs.size}
                totalCards={totalCards}
                score={activeSession.score}
                streak={activeSession.streak}
                audioEnabled={activeSession.settings.audioEnabled}
                onToggleAudio={handleAudioToggle}
                onSettings={() => setShowSettings(true)}
            />
            <StudyCredit credits={studyset.credits} />

            {/* Timer and Progress */}
            <Box sx={{ px: '2rem', py: '1rem' }}>
                <Box
                    sx={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        columnGap: '1rem',
                        mb: '0.5rem',
                    }}
                >
                    <Typography variant="body2" color="text.secondary">
                        {t('matching.time', {
                            time: `${Math.floor(timeElapsed / 60)}:${(timeElapsed % 60).toString().padStart(2, '0')}`,
                        })}
                    </Typography>
                    {roundLabel && (
                        <Typography variant="body2" color="text.secondary">
                            {roundLabel}
                        </Typography>
                    )}
                    <Typography variant="body2" color="text.secondary">
                        {t('matching.matched', {
                            matched: matchedPairs.size,
                            total: totalCards,
                        })}
                    </Typography>
                </Box>
                <VisuallyHidden role="status" aria-live="polite">
                    {announcement}
                </VisuallyHidden>
                <LinearProgress
                    variant="determinate"
                    value={progress}
                    color={getTimerColor()}
                    sx={{
                        height: '0.5rem',
                        borderRadius: '0.25rem',
                    }}
                />
            </Box>

            {/* Matching Grid */}
            <Box
                sx={{
                    flex: 1,
                    px: '2rem',
                    pt: '4rem',
                    pb: 'max(1rem, var(--safe-area-bottom))',
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '2rem',
                    alignItems: 'start',
                    maxWidth: '80rem',
                    mx: 'auto',
                    width: '100%',
                }}
            >
                {/* Terms Column */}
                <Box
                    sx={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '1rem',
                    }}
                >
                    <Typography
                        variant="h6"
                        component="h2"
                        sx={{
                            fontWeight: 600,
                            textAlign: 'center',
                            mb: '0.5rem',
                        }}
                    >
                        {t(promptHeader)}
                    </Typography>
                    {termCards.map((card, index) => (
                        <Grow in key={card.id} timeout={TILE_FADE_MS}>
                            <Card
                                ref={
                                    highlightIndex === index
                                        ? highlightedRef
                                        : undefined
                                }
                                onClick={() => handleCardClick(card)}
                                sx={{
                                    scrollMargin: '0.5rem',
                                    outline:
                                        highlightIndex === index
                                            ? '3px solid'
                                            : undefined,
                                    outlineColor: 'secondary.main',
                                    outlineOffset: '2px',
                                    cursor: card.matched
                                        ? 'default'
                                        : 'pointer',
                                    transition: 'all 0.3s ease',
                                    borderRadius: '0.75rem',
                                    backgroundColor: card.matched
                                        ? (theme) =>
                                              alpha(
                                                  theme.palette.success.main,
                                                  0.1
                                              )
                                        : selectedCards.some(
                                                (c) => c.id === card.id
                                            )
                                          ? 'other.accentFill.main'
                                          : 'background.paper',
                                    color: selectedCards.some(
                                        (c) => c.id === card.id
                                    )
                                        ? 'other.accentFill.contrastText'
                                        : 'text.primary',
                                    opacity: card.matched ? 0.6 : 1,
                                    border: card.matched
                                        ? '2px solid'
                                        : '1px solid',
                                    borderColor: card.matched
                                        ? 'success.main'
                                        : 'divider',
                                    transform: selectedCards.some(
                                        (c) => c.id === card.id
                                    )
                                        ? 'scale(1.05)'
                                        : 'scale(1)',
                                    '&:hover': {
                                        transform: card.matched
                                            ? 'scale(1)'
                                            : 'scale(1.02)',
                                        boxShadow: card.matched ? undefined : 4,
                                    },
                                }}
                            >
                                <CardContent
                                    sx={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        minHeight: '4rem',
                                    }}
                                >
                                    <Typography
                                        variant="body1"
                                        {...(card.side &&
                                            cardTextProps(
                                                studyset.metadata,
                                                card.side
                                            ))}
                                        sx={{
                                            fontWeight: 500,
                                            ...cardTextSx,
                                            flex: 1,
                                        }}
                                    >
                                        {card.text}
                                    </Typography>
                                    <Zoom in={card.matched}>
                                        <CheckCircle
                                            sx={{
                                                color: 'success.main',
                                                ml: '0.5rem',
                                            }}
                                        />
                                    </Zoom>
                                </CardContent>
                            </Card>
                        </Grow>
                    ))}
                </Box>

                {/* Definitions Column */}
                <Box
                    sx={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '1rem',
                    }}
                >
                    <Typography
                        variant="h6"
                        component="h2"
                        sx={{
                            fontWeight: 600,
                            textAlign: 'center',
                            mb: '0.5rem',
                        }}
                    >
                        {t(answerHeader)}
                    </Typography>
                    {definitionCards.map((card, index) => (
                        <Grow in key={card.id} timeout={TILE_FADE_MS}>
                            <Card
                                ref={
                                    highlightIndex === termCards.length + index
                                        ? highlightedRef
                                        : undefined
                                }
                                onClick={() => handleCardClick(card)}
                                sx={{
                                    scrollMargin: '0.5rem',
                                    outline:
                                        highlightIndex ===
                                        termCards.length + index
                                            ? '3px solid'
                                            : undefined,
                                    outlineColor: 'secondary.main',
                                    outlineOffset: '2px',
                                    cursor: card.matched
                                        ? 'default'
                                        : 'pointer',
                                    transition: 'all 0.3s ease',
                                    borderRadius: '0.75rem',
                                    backgroundColor: card.matched
                                        ? (theme) =>
                                              alpha(
                                                  theme.palette.success.main,
                                                  0.1
                                              )
                                        : selectedCards.some(
                                                (c) => c.id === card.id
                                            )
                                          ? 'other.accentFill.main'
                                          : 'background.paper',
                                    color: selectedCards.some(
                                        (c) => c.id === card.id
                                    )
                                        ? 'other.accentFill.contrastText'
                                        : 'text.primary',
                                    opacity: card.matched ? 0.6 : 1,
                                    border: card.matched
                                        ? '2px solid'
                                        : '1px solid',
                                    borderColor: card.matched
                                        ? 'success.main'
                                        : 'divider',
                                    transform: selectedCards.some(
                                        (c) => c.id === card.id
                                    )
                                        ? 'scale(1.05)'
                                        : 'scale(1)',
                                    '&:hover': {
                                        transform: card.matched
                                            ? 'scale(1)'
                                            : 'scale(1.02)',
                                        boxShadow: card.matched ? undefined : 4,
                                    },
                                }}
                            >
                                <CardContent
                                    sx={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        minHeight: '4rem',
                                    }}
                                >
                                    <Typography
                                        variant="body1"
                                        {...(card.side &&
                                            cardTextProps(
                                                studyset.metadata,
                                                card.side
                                            ))}
                                        sx={{
                                            fontWeight: 500,
                                            ...cardTextSx,
                                            flex: 1,
                                        }}
                                    >
                                        {card.text}
                                    </Typography>
                                    <Zoom in={card.matched}>
                                        <CheckCircle
                                            sx={{
                                                color: 'success.main',
                                                ml: '0.5rem',
                                            }}
                                        />
                                    </Zoom>
                                </CardContent>
                            </Card>
                        </Grow>
                    ))}
                </Box>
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

export default MatchingStudy;
