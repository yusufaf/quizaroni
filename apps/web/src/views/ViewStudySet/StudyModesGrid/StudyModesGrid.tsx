import { useMemo, useState } from 'react';
import { ButtonBase, Grow, Tooltip, Box, Typography } from '@mui/material';
import {
    ViewCarousel,
    Quiz,
    Extension,
    Keyboard,
    Schedule,
    LockOutlined,
} from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { STUDY_MODES, STUDY_MODE_CONFIG } from 'shared/constants';
import { useReviewCounts } from 'shared/hooks/useReviewCounts';
import {
    ALL_CARDS,
    applyCardFilter,
    cardFilterKey,
    studyPath,
    type StudyCardFilter,
} from 'shared/utilities/studyCardFilter';
import { resolveStudySettings } from 'shared/utilities/studySettings';
import { useStudySettingsStore } from 'state/stores/studySettings';
import type { Card, StudyMode } from 'shared/types';
import MasteryBreakdown from '../MasteryBreakdown/MasteryBreakdown';
import { StudyModeGrid, StudyModePaper, StudyModeTitle } from '../styles';

const ICON_MAP = {
    ViewCarousel,
    Quiz,
    Extension,
    Keyboard,
    Schedule,
};

type Props = {
    studysetUUID: string;
    // The whole set's cards.
    cards: Card[];
    // The set page's tab: study modes use only those cards (#424).
    cardFilter?: StudyCardFilter;
};

// Map mode IDs to translation keys
const MODE_TRANSLATION_KEYS: Record<
    (typeof STUDY_MODES)[keyof typeof STUDY_MODES],
    'flashcards' | 'multipleChoice' | 'matching' | 'typeWrite' | 'review'
> = {
    flashcards: 'flashcards',
    'multiple-choice': 'multipleChoice',
    matching: 'matching',
    'type-write': 'typeWrite',
    review: 'review',
};

const StudyModesGrid = ({
    studysetUUID,
    cards,
    cardFilter = ALL_CARDS,
}: Props) => {
    const { t } = useTranslation('study');
    const navigate = useNavigate();
    const [hoveredMode, setHoveredMode] = useState<string | null>(null);
    // The Review tile counts what Review would study from this tab (#428).
    // Keyed on the filter's name: the filter object is new each render.
    const filterKey = cardFilterKey(cardFilter);
    const scopedCards = useMemo(
        () => applyCardFilter(cards, cardFilter),
        [cards, filterKey]
    );
    const newLimit = useStudySettingsStore(
        (s) =>
            resolveStudySettings(s.byMode[STUDY_MODES.REVIEW])
                .newCardsPerSession
    );
    const { dueCount, newCount } = useReviewCounts(
        studysetUUID,
        scopedCards,
        newLimit
    );
    const isDisabled = cards.length === 0;

    const handleModeClick = (modeId: StudyMode) => {
        if (isDisabled) return;
        navigate(studyPath(studysetUUID, modeId, cardFilter));
    };

    const modes = Object.values(STUDY_MODES).map((id) => ({
        ...STUDY_MODE_CONFIG[id],
        id,
    }));

    return (
        <>
            <StudyModeGrid>
                {modes.map((mode, index) => {
                    const IconComponent =
                        ICON_MAP[mode.icon as keyof typeof ICON_MAP];
                    const isHovered = hoveredMode === mode.id;
                    const translationKey = MODE_TRANSLATION_KEYS[mode.id];

                    return (
                        <Grow in key={mode.id} timeout={300 + index * 100}>
                            <Tooltip
                                describeChild
                                title={
                                    isDisabled
                                        ? t('addCardsToUnlock')
                                        : t(
                                              `modes.${translationKey}.description`
                                          )
                                }
                                placement="top"
                            >
                                <StudyModePaper
                                    component={ButtonBase}
                                    disableRipple
                                    // Not `disabled`: a locked tile stays
                                    // focusable, so its tooltip can say why.
                                    aria-disabled={isDisabled || undefined}
                                    onClick={() => handleModeClick(mode.id)}
                                    onMouseEnter={() => setHoveredMode(mode.id)}
                                    onMouseLeave={() => setHoveredMode(null)}
                                    elevation={isHovered && !isDisabled ? 8 : 2}
                                    sx={{
                                        cursor: isDisabled
                                            ? 'not-allowed'
                                            : 'pointer',
                                        transition: 'all 0.3s ease',
                                        borderLeft: isDisabled
                                            ? '0.25rem dashed'
                                            : `0.25rem solid ${mode.color}`,
                                        borderLeftColor: isDisabled
                                            ? 'divider'
                                            : undefined,
                                        filter: isDisabled
                                            ? 'grayscale(1)'
                                            : 'none',
                                        opacity: isDisabled ? 0.55 : 1,
                                        '&:hover': {
                                            backgroundColor: isDisabled
                                                ? undefined
                                                : 'action.hover',
                                            transform: isDisabled
                                                ? 'none'
                                                : undefined,
                                        },
                                    }}
                                >
                                    {isDisabled && (
                                        <Box
                                            component="span"
                                            sx={{
                                                position: 'absolute',
                                                top: '0.5rem',
                                                right: '0.5rem',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                width: '1.5rem',
                                                height: '1.5rem',
                                                borderRadius: '50%',
                                                backgroundColor:
                                                    'background.default',
                                                color: 'text.secondary',
                                            }}
                                        >
                                            <LockOutlined
                                                sx={{ fontSize: '1rem' }}
                                            />
                                        </Box>
                                    )}
                                    <Box
                                        component={motion.span}
                                        // framer-motion makes a `whileTap`
                                        // element a Tab stop unless this is
                                        // set; null renders no attribute.
                                        tabIndex={null as unknown as undefined}
                                        whileHover={{
                                            scale: isDisabled ? 1 : 1.05,
                                        }}
                                        whileTap={{
                                            scale: isDisabled ? 1 : 0.98,
                                        }}
                                        sx={{
                                            display: 'flex',
                                            flexDirection: 'column',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            width: '100%',
                                            gap: '0.25rem',
                                        }}
                                    >
                                        <IconComponent
                                            sx={{
                                                fontSize: '2.5rem',
                                                color:
                                                    isHovered && !isDisabled
                                                        ? mode.color
                                                        : 'text.primary',
                                                transition: 'color 0.3s ease',
                                            }}
                                        />
                                        <StudyModeTitle
                                            component="span"
                                            variant="subtitle1"
                                        >
                                            {mode.id === 'review'
                                                ? t('review.dueCount', {
                                                      count: dueCount,
                                                  })
                                                : t(
                                                      `modes.${translationKey}.title`
                                                  )}
                                        </StudyModeTitle>
                                        {mode.id === 'review' && (
                                            <Typography
                                                component="span"
                                                variant="body2"
                                                color="text.secondary"
                                            >
                                                {t('review.newCount', {
                                                    count: newCount,
                                                })}
                                            </Typography>
                                        )}
                                    </Box>
                                </StudyModePaper>
                            </Tooltip>
                        </Grow>
                    );
                })}
            </StudyModeGrid>
            {cardFilter.kind !== 'all' && (
                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mt: '0.75rem', textAlign: 'center' }}
                >
                    {cardFilter.kind === 'starred'
                        ? t('scope.starred')
                        : t('scope.category', {
                              category: cardFilter.category,
                          })}
                </Typography>
            )}
            {/* The whole set, not the tab's cards (#429). */}
            {cards.length > 0 && (
                <MasteryBreakdown studysetUUID={studysetUUID} cards={cards} />
            )}
        </>
    );
};

export default StudyModesGrid;
