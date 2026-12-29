import { useEffect, useRef } from 'react';
import { ArrowBack, Settings, VolumeOff, VolumeUp } from '@mui/icons-material';
import {
    AppBar,
    Toolbar,
    IconButton,
    Typography,
    Box,
    LinearProgress,
    Tooltip,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAssignmentSession } from './AssignmentSessionContext';

type Props = {
    studysetTitle: string;
    studysetUUID: string;
    currentCard: number;
    totalCards: number;
    score: number;
    streak: number;
    audioEnabled: boolean;
    onToggleAudio: () => void;
    onSettings: () => void;
};

const StudyHeader = ({
    studysetTitle,
    studysetUUID,
    currentCard,
    totalCards,
    score,
    streak,
    audioEnabled,
    onToggleAudio,
    onSettings,
}: Props) => {
    const navigate = useNavigate();
    const { t } = useTranslation(['study', 'common']);
    // An assignment can hide the score from students (#280).
    const hideResults = useAssignmentSession()?.settings.hideResults ?? false;
    const progress = totalCards > 0 ? (currentCard / totalCards) * 100 : 0;
    const barRef = useRef<HTMLElement>(null);

    // The header sticks inside the study page ([data-study-page]), which scrolls
    // on its own. Focus scrolling there stops below the header's live height,
    // which grows when its text wraps (WCAG 2.4.11).
    useEffect(() => {
        const bar = barRef.current;
        const scroller = bar?.closest<HTMLElement>('[data-study-page]');
        if (!bar || !scroller || typeof ResizeObserver === 'undefined') return;
        const update = () => {
            scroller.style.scrollPaddingTop = `${Math.ceil(bar.getBoundingClientRect().height) + 8}px`;
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(bar);
        return () => {
            observer.disconnect();
            scroller.style.removeProperty('scroll-padding-top');
        };
    }, []);

    const handleBack = () => {
        navigate(`/view/${studysetUUID}`);
    };

    return (
        <AppBar
            ref={barRef}
            position="sticky"
            sx={{
                top: 0,
                zIndex: (theme) => theme.zIndex.appBar,
                backgroundColor: 'background.paper',
                color: 'text.primary',
                boxShadow: 2,
                borderTop: (theme) =>
                    `1px solid ${alpha(theme.palette.primary.main, 0.2)}`,
            }}
        >
            <Toolbar
                sx={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: { xs: '0.25rem 1rem', md: '1rem' },
                    // Below md the score and card count get their own row, so
                    // the buttons always fit (#764).
                    flexWrap: { xs: 'wrap', md: 'nowrap' },
                    py: { xs: '0.5rem', md: 0 },
                }}
            >
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: { xs: '0.5rem', md: '1rem' },
                        flex: { xs: '1 1 0', md: '0 1 auto' },
                        minWidth: 0,
                    }}
                >
                    <Tooltip title={t('header.backToStudySet')}>
                        <IconButton onClick={handleBack} color="primary">
                            <ArrowBack />
                        </IconButton>
                    </Tooltip>
                    <Typography
                        variant="h6"
                        component="h1"
                        sx={{
                            fontWeight: 600,
                            maxWidth: '20rem',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {studysetTitle.trim() || t('common:home.untitledSet')}
                    </Typography>
                </Box>

                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: { xs: '0.5rem 1rem', md: '2rem' },
                        order: { xs: 1, md: 0 },
                        flex: { xs: '1 0 100%', md: 1 },
                        flexWrap: { xs: 'wrap', md: 'nowrap' },
                        justifyContent: 'center',
                    }}
                >
                    {!hideResults && streak > 0 && (
                        <Box
                            sx={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.5rem',
                                px: { xs: '0.75rem', md: '1rem' },
                                py: { xs: '0.25rem', md: '0.5rem' },
                                borderRadius: '1.5rem',
                                backgroundColor: (theme) =>
                                    alpha(theme.palette.error.main, 0.1),
                                border: (theme) =>
                                    `0.0625rem solid ${alpha(theme.palette.error.main, 0.3)}`,
                            }}
                        >
                            <Typography sx={{ fontSize: '1.25rem' }}>
                                🔥
                            </Typography>
                            <Typography
                                variant="body1"
                                sx={{ fontWeight: 600 }}
                            >
                                {t('header.streak', { count: streak })}
                            </Typography>
                        </Box>
                    )}

                    {!hideResults && (
                        <Box
                            sx={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.5rem',
                                px: { xs: '0.75rem', md: '1rem' },
                                py: { xs: '0.25rem', md: '0.5rem' },
                                borderRadius: '1.5rem',
                                backgroundColor: (theme) =>
                                    alpha(theme.palette.primary.main, 0.1),
                                border: (theme) =>
                                    `0.0625rem solid ${alpha(theme.palette.primary.main, 0.3)}`,
                            }}
                        >
                            <Typography
                                variant="body1"
                                sx={{ fontWeight: 600 }}
                            >
                                {t('header.score', { score })}
                            </Typography>
                        </Box>
                    )}

                    <Typography variant="body1" sx={{ fontWeight: 500 }}>
                        {t('header.progress', { current: currentCard, total: totalCards })}
                    </Typography>
                </Box>

                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                    }}
                >
                    <Tooltip title={t('header.audio')}>
                        <IconButton
                            onClick={onToggleAudio}
                            aria-label={t('header.audio')}
                            aria-pressed={audioEnabled}
                            color={audioEnabled ? 'primary' : 'default'}
                        >
                            {audioEnabled ? <VolumeUp /> : <VolumeOff />}
                        </IconButton>
                    </Tooltip>
                    <Tooltip title={t('header.settings')}>
                        <IconButton onClick={onSettings}>
                            <Settings />
                        </IconButton>
                    </Tooltip>
                </Box>
            </Toolbar>

            <LinearProgress
                variant="determinate"
                value={progress}
                aria-label={t('header.progress', {
                    current: currentCard,
                    total: totalCards,
                })}
                sx={{
                    height: '0.25rem',
                    '& .MuiLinearProgress-bar': {
                        transition: 'transform 0.3s ease',
                    },
                }}
            />
        </AppBar>
    );
};

export default StudyHeader;
