import { useEffect } from 'react';
import {
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    Button,
    Typography,
    Box,
    LinearProgress,
    Chip,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { EmojiEvents, CheckCircle, Timer, Whatshot } from '@mui/icons-material';
import { motion, AnimatePresence } from 'framer-motion';
import { PASTA_CONFETTI } from 'shared/theme/pasta';
import { fireConfetti } from 'shared/utilities/confetti';
import { skippedCardCount } from 'shared/utilities/gamification';
import type { Studyset, StudySessionResult } from 'shared/types';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { meetsTarget } from '@quizaroni/shared-types';
import { PRESET_ACHIEVEMENTS } from 'shared/constants';
import { useGamificationStore } from 'state/stores/gamification';
import type { NextChapter } from 'views/Textbooks/useSetChapter';
import { useAssignmentSession } from './AssignmentSessionContext';
import GuestResults from './GuestResults';
import StudyCredit from './StudyCredit';

type ReviewCounts = { dueCount: number; newCount: number };

// What a finished Review leaves in the set, and what of it the next session
// takes. 'loading' while the last grades save and the queue reloads.
export type ReviewLeft =
    | 'loading'
    | 'failed'
    | (ReviewCounts & { next: ReviewCounts });

type Props = {
    open: boolean;
    result: StudySessionResult | null;
    onStudyAgain: () => void;
    // Offered only when the result has missed cards (#427).
    onRetryMissed?: () => void;
    credits: Studyset['credits'];
    // Review only: says what is left instead of giving a score.
    reviewLeft?: ReviewLeft;
    // Offered once a review leaves nothing to do in a textbook chapter.
    nextChapter?: NextChapter;
};

const StudyResults = ({
    open,
    result,
    onStudyAgain,
    onRetryMissed,
    credits,
    reviewLeft,
    nextChapter,
}: Props) => {
    const { t, i18n } = useTranslation(['study', 'profile']);
    const navigate = useNavigate();
    // An assignment's settings (#280): hidden results leave out every score,
    // and after the last attempt the only way on is home, so the session
    // that starts behind this dialog never becomes a refused attempt.
    const assignment = useAssignmentSession();
    const hideResults = assignment?.settings.hideResults ?? false;
    const target = assignment?.settings.targetAccuracy ?? null;
    const lastAttempt = assignment?.attemptsLeft === 0;
    const getAchievementById = useGamificationStore(
        (s) => s.getAchievementById
    );

    const getAchievementLabel = (achievementId: string) => {
        const preset = Object.values(PRESET_ACHIEVEMENTS).find(
            (p) => p.id === achievementId
        );
        if (preset) {
            return t(`achievements.presets.${preset.i18nKey}.title`, {
                ns: 'profile',
            });
        }
        const achievement = getAchievementById(achievementId);
        return achievement?.title ?? achievementId;
    };

    const getAchievementIcon = (achievementId: string) => {
        const preset = Object.values(PRESET_ACHIEVEMENTS).find(
            (p) => p.id === achievementId
        );
        if (preset) return preset.icon;
        return getAchievementById(achievementId)?.icon ?? '🏅';
    };

    const skipped = result ? skippedCardCount(result) : 0;

    useEffect(() => {
        if (
            open &&
            result &&
            !hideResults &&
            skipped === 0 &&
            result.accuracy >= 80
        ) {
            // Trigger confetti for high scores
            fireConfetti({
                particleCount: 100,
                spread: 70,
                origin: { y: 0.6 },
                colors: PASTA_CONFETTI,
            });
        }
    }, [open, result, hideResults, skipped]);

    if (!result) return null;

    // Escape and a click outside do the same as the button (#763).
    const close = () =>
        navigate(lastAttempt ? '/' : `/view/${result.studysetUUID}`);

    const {
        totalCards,
        correctAnswers,
        score,
        timeSpent,
        accuracy,
        streak,
        achievements,
    } = result;
    const missedCount = result.missedCardUUIDs?.length ?? 0;
    const firstTry = result.assignmentAccuracy;
    const showTarget =
        !hideResults && target !== null && typeof firstTry === 'number';

    const getPerformanceMessage = () => {
        if (accuracy >= 95) return t('results.outstanding');
        if (accuracy >= 80) return t('results.greatJob');
        if (accuracy >= 60) return t('results.goodWork');
        return t('results.keepPracticing');
    };

    const left = typeof reviewLeft === 'object' ? reviewLeft : null;
    const nextSize = left ? left.next.dueCount + left.next.newCount : 0;
    const isDone = left !== null && nextSize === 0;
    const describeCounts = ({ dueCount, newCount }: ReviewCounts) =>
        new Intl.ListFormat(i18n.language, {
            type: 'unit',
            style: 'short',
        }).format([
            ...(dueCount > 0
                ? [t('review.dueCount', { count: dueCount })]
                : []),
            ...(newCount > 0
                ? [t('review.newCount', { count: newCount })]
                : []),
        ]);
    const getReviewStatus = () => {
        if (reviewLeft === 'loading') return t('loading');
        if (!left) return '';
        return nextSize > 0
            ? t('results.stillToDo', { cards: describeCounts(left) })
            : t('review.caughtUp');
    };
    const canStudyAgain = !lastAttempt && reviewLeft !== 'loading';

    const formatTime = (seconds: number) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
    };

    return (
        <Dialog
            open={open}
            onClose={close}
            fullWidth
            maxWidth="sm"
            PaperProps={{
                sx: {
                    borderRadius: '1rem',
                    padding: '1rem',
                },
            }}
        >
            <DialogTitle>
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.5rem',
                    }}
                >
                    <EmojiEvents
                        sx={{ fontSize: '2rem', color: 'primary.main' }}
                    />
                    <Typography
                        variant="h5"
                        component="span"
                        sx={{ fontWeight: 700 }}
                    >
                        {hideResults
                            ? t('results.hiddenTitle')
                            : reviewLeft || skipped > 0
                              ? t('results.sessionDone')
                              : getPerformanceMessage()}
                    </Typography>
                </Box>
            </DialogTitle>

            <DialogContent>
                <Box
                    sx={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '2rem',
                        py: '1rem',
                    }}
                >
                    {result.guest && (
                        <GuestResults studysetUUID={result.studysetUUID} />
                    )}
                    {hideResults && (
                        <Typography color="text.secondary" textAlign="center">
                            {t('results.hiddenBody')}
                        </Typography>
                    )}
                    {reviewLeft && (
                        <Box sx={{ textAlign: 'center' }}>
                            <Typography variant="h6" component="p">
                                {t('results.cardsStudied', {
                                    count: result.answeredCards ?? totalCards,
                                })}
                            </Typography>
                            <Typography role="status" color="text.secondary">
                                {getReviewStatus()}
                            </Typography>
                        </Box>
                    )}
                    {!hideResults && skipped > 0 && (
                        <Typography color="text.secondary" textAlign="center">
                            {t('results.cardsSkipped', { count: skipped })}
                        </Typography>
                    )}
                    {/* Score Display */}
                    {!hideResults && !reviewLeft && (
                        <Box
                            sx={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: '0.5rem',
                            }}
                        >
                            <Typography variant="body2" color="text.secondary">
                                {t('results.totalScore')}
                            </Typography>
                            <Typography
                                variant="h3"
                                sx={{
                                    fontWeight: 800,
                                    color: 'primary.main',
                                }}
                            >
                                {score}
                            </Typography>
                        </Box>
                    )}

                    {/* Statistics Grid */}
                    <Box
                        sx={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(2, 1fr)',
                            gap: '1.5rem',
                        }}
                    >
                        {/* Correct Answers */}
                        {!hideResults && (
                            <Box
                                sx={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    gap: '0.5rem',
                                    p: '1rem',
                                    borderRadius: '0.75rem',
                                    backgroundColor: (theme) =>
                                        alpha(theme.palette.success.main, 0.1),
                                }}
                            >
                                <CheckCircle
                                    sx={{
                                        fontSize: '2rem',
                                        color: 'success.main',
                                    }}
                                />
                                <Typography
                                    variant="h6"
                                    component="p"
                                    sx={{ fontWeight: 600 }}
                                >
                                    {correctAnswers}/{totalCards}
                                </Typography>
                                <Typography variant="body2">
                                    {t('results.correct')}
                                </Typography>
                            </Box>
                        )}

                        {/* Accuracy */}
                        {!hideResults && (
                            <Box
                                sx={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    gap: '0.5rem',
                                    p: '1rem',
                                    borderRadius: '0.75rem',
                                    backgroundColor: 'other.surface',
                                }}
                            >
                                <Typography
                                    variant="h6"
                                    component="p"
                                    sx={{ fontWeight: 600 }}
                                >
                                    {accuracy}%
                                </Typography>
                                <LinearProgress
                                    variant="determinate"
                                    aria-label={t('results.accuracy')}
                                    value={accuracy}
                                    sx={{
                                        width: '100%',
                                        height: '0.5rem',
                                        borderRadius: '0.25rem',
                                    }}
                                />
                                <Typography variant="body2">
                                    {t('results.accuracy')}
                                </Typography>
                            </Box>
                        )}

                        {/* Time Spent */}
                        <Box
                            sx={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: '0.5rem',
                                p: '1rem',
                                borderRadius: '0.75rem',
                                backgroundColor: (theme) =>
                                    alpha(theme.palette.info.main, 0.1),
                            }}
                        >
                            <Timer
                                sx={{ fontSize: '2rem', color: 'info.main' }}
                            />
                            <Typography variant="h6" component="p" sx={{ fontWeight: 600 }}>
                                {formatTime(timeSpent)}
                            </Typography>
                            <Typography variant="body2">
                                {t('results.time')}
                            </Typography>
                        </Box>

                        {/* Streak */}
                        {!hideResults && (
                            <Box
                                sx={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    gap: '0.5rem',
                                    p: '1rem',
                                    borderRadius: '0.75rem',
                                    backgroundColor: (theme) =>
                                        alpha(theme.palette.error.main, 0.1),
                                }}
                            >
                                <Whatshot
                                    sx={{
                                        fontSize: '2rem',
                                        color: 'error.main',
                                    }}
                                />
                                <Typography
                                    variant="h6"
                                    component="p"
                                    sx={{ fontWeight: 600 }}
                                >
                                    {streak}
                                </Typography>
                                <Typography variant="body2">
                                    {t('results.bestStreak')}
                                </Typography>
                            </Box>
                        )}
                    </Box>

                    {/* Informational only: completion never reads it. */}
                    {showTarget && (
                        <Typography textAlign="center">
                            {t(
                                meetsTarget(firstTry, target)
                                    ? 'results.targetReached'
                                    : 'results.targetNotYet',
                                { target, score: Math.round(firstTry) }
                            )}
                        </Typography>
                    )}

                    {/* New Achievements */}
                    <AnimatePresence>
                        {!hideResults && achievements.length > 0 && (
                            <Box
                                component={motion.div}
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -20 }}
                                sx={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '0.75rem',
                                }}
                            >
                                <Typography
                                    variant="subtitle1"
                                    sx={{ fontWeight: 600 }}
                                >
                                    {t('results.newAchievements')}
                                </Typography>
                                <Box
                                    sx={{
                                        display: 'flex',
                                        flexWrap: 'wrap',
                                        gap: '0.5rem',
                                    }}
                                >
                                    {achievements.map(
                                        (achievementId, index) => (
                                            <Chip
                                                key={achievementId}
                                                label={`${getAchievementIcon(achievementId)} ${getAchievementLabel(achievementId)}`}
                                                color="primary"
                                                component={motion.div}
                                                // @ts-ignore
                                                initial={{ scale: 0 }}
                                                animate={{ scale: 1 }}
                                                transition={{
                                                    delay: index * 0.1,
                                                }}
                                            />
                                        )
                                    )}
                                </Box>
                            </Box>
                        )}
                    </AnimatePresence>
                </Box>
                <StudyCredit credits={credits} />
            </DialogContent>

            {/* Stacked on phones, where up to three buttons don't fit. */}
            <DialogActions
                disableSpacing
                sx={{
                    px: '1.5rem',
                    pb: '1rem',
                    gap: '0.5rem',
                    flexDirection: { xs: 'column-reverse', sm: 'row' },
                    alignItems: 'stretch',
                }}
            >
                <Button
                    onClick={close}
                    variant={isDone && !nextChapter ? 'contained' : 'outlined'}
                    size="large"
                >
                    {t(lastAttempt ? 'unavailable.home' : 'results.backToSet')}
                </Button>
                {onRetryMissed && missedCount > 0 && (
                    <Button
                        onClick={onRetryMissed}
                        variant="outlined"
                        size="large"
                    >
                        {t('results.studyMissed', { count: missedCount })}
                    </Button>
                )}
                {canStudyAgain && !left && (
                    <Button
                        onClick={onStudyAgain}
                        variant="contained"
                        size="large"
                    >
                        {t('results.studyAgain')}
                    </Button>
                )}
                {isDone && nextChapter && (
                    <Button
                        onClick={() => navigate(nextChapter.path)}
                        variant="contained"
                        size="large"
                    >
                        {nextChapter.label}
                    </Button>
                )}
                {left && nextSize > 0 && (
                    <Button
                        onClick={onStudyAgain}
                        variant="contained"
                        size="large"
                        sx={{ flexDirection: 'column', lineHeight: 1.3 }}
                    >
                        <span>
                            {t('results.studyMore', { number: nextSize })}
                        </span>
                        <Typography variant="caption">
                            {describeCounts(left.next)}
                        </Typography>
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
};

export default StudyResults;
