import { useMemo } from 'react';
import { ButtonBase, Tooltip, Box, Typography } from '@mui/material';
import { LockOutlined } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import PastaShape from 'shared/components/PastaShape/PastaShape';
import { STUDY_MODES } from 'shared/constants';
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
import { STUDY_MODE_TILES } from './studyModeTiles';

type Props = {
    studysetUUID: string;
    // The whole set's cards.
    cards: Card[];
    // The set page's tab: study modes use only those cards (#424).
    cardFilter?: StudyCardFilter;
};

const StudyModesGrid = ({
    studysetUUID,
    cards,
    cardFilter = ALL_CARDS,
}: Props) => {
    const { t } = useTranslation('study');
    const navigate = useNavigate();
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
    const counts = useReviewCounts(
        studysetUUID,
        scopedCards,
        newLimit
    );
    const isDisabled = cards.length === 0;

    const handleModeClick = (modeId: StudyMode) => {
        if (isDisabled) return;
        navigate(studyPath(studysetUUID, modeId, cardFilter));
    };

    return (
        <>
            <StudyModeGrid>
                {Object.values(STUDY_MODES).map((id) => {
                    const { key, shape } = STUDY_MODE_TILES[id];
                    return (
                        <Tooltip
                            key={id}
                            describeChild
                            title={
                                isDisabled
                                    ? t('addCardsToUnlock')
                                    : t(`modes.${key}.description`)
                            }
                            placement="top"
                        >
                            <StudyModePaper
                                component={ButtonBase}
                                disableRipple
                                // Not `disabled`: a locked tile stays
                                // focusable, so its tooltip can say why.
                                aria-disabled={isDisabled || undefined}
                                onClick={() => handleModeClick(id)}
                                elevation={0}
                            >
                                {isDisabled && (
                                    <LockOutlined
                                        sx={{
                                            position: 'absolute',
                                            top: '0.5rem',
                                            right: '0.5rem',
                                            fontSize: '1rem',
                                        }}
                                    />
                                )}
                                <PastaShape name={shape} size="2.75rem" />
                                <Box component="span" sx={{ minWidth: 0 }}>
                                    <StudyModeTitle
                                        component="span"
                                        variant="subtitle1"
                                        sx={{ display: 'block' }}
                                    >
                                        {id === STUDY_MODES.REVIEW
                                            ? typeof counts === 'string'
                                                ? t('review.due')
                                                : t('review.dueCount', {
                                                      count: counts.dueCount,
                                                  })
                                            : t(`modes.${key}.title`)}
                                    </StudyModeTitle>
                                    {id === STUDY_MODES.REVIEW &&
                                        counts !== 'failed' && (
                                        <Typography
                                            component="span"
                                            variant="body2"
                                            color="text.secondary"
                                            sx={{
                                                display: 'block',
                                                // Holds the line while the
                                                // counts load.
                                                visibility:
                                                    counts === 'loading'
                                                        ? 'hidden'
                                                        : undefined,
                                            }}
                                        >
                                            {t('review.newCount', {
                                                count:
                                                    counts === 'loading'
                                                        ? 0
                                                        : counts.newCount,
                                            })}
                                        </Typography>
                                    )}
                                </Box>
                            </StudyModePaper>
                        </Tooltip>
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
