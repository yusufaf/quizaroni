import { useId, useMemo, type ReactNode } from 'react';
import { Skeleton, Tooltip, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { CalendarMonth, Category, StarBorder } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import PastaShape from 'shared/components/PastaShape/PastaShape';
import { STUDY_MODES } from 'shared/constants';
import { useReviewState } from 'shared/hooks/useReviewState';
import { BODY_FONT, DISPLAY_FONT } from 'shared/theme/fonts';
import type { Card, StudyMode } from 'shared/types';
import { localMidnight, relativeDay } from 'shared/utilities/localDay';
import {
    cardFilterKey,
    studyPath,
    type StudyCardFilter,
} from 'shared/utilities/studyCardFilter';
import { resolveStudySettings } from 'shared/utilities/studySettings';
import { isSessionFor, useStudySessionStore } from 'state/stores/studySession';
import { useStudySettingsStore } from 'state/stores/studySettings';
import { fontScale, wide } from '../layout';
import MasteryBreakdown from '../MasteryBreakdown/MasteryBreakdown';
import { STUDY_MODE_TILES } from '../StudyModesGrid/studyModeTiles';
import { studyPanelState, type StudyPanelState } from './studyPanelState';
import {
    ActionButton,
    Hint,
    MasteryCell,
    Mode,
    ModeLabel,
    ModeStrip,
    Panel,
    PanelShape,
    PanelTop,
    StatusCell,
    StatusLayout,
    StatusText,
} from './styles';

type Props = {
    studysetUUID: string;
    // The whole set's cards.
    cards: Card[];
    // The set page's tab: studying uses only those cards (#424).
    cardFilter: StudyCardFilter;
    // Whether the set has tabs for categories of its own.
    hasCategories: boolean;
    // Whether the set itself is still loading.
    isLoading: boolean;
};

const MODES = Object.values(STUDY_MODES).filter(
    (mode) => mode !== STUDY_MODES.REVIEW
);

const useHeadlineSx = () => {
    const theme = useTheme();
    const { i18n } = useTranslation();
    // The display font has no Japanese letters, and every one is full width.
    const japanese = i18n.resolvedLanguage === 'ja';
    const size = (rem: number) =>
        `${+(rem * fontScale(theme) * (japanese ? 0.85 : 1)).toFixed(3)}rem`;
    return {
        fontFamily: japanese ? BODY_FONT : DISPLAY_FONT,
        fontWeight: japanese ? 800 : 400,
        fontSize: size(1.75),
        lineHeight: 1.15,
        overflowWrap: 'break-word',
        [wide(theme)]: { fontSize: size(1.875) },
    } as const;
};

type StatusProps = {
    state: StudyPanelState;
    // Names the panel. Without it this is a hidden copy that only takes up
    // space, so it has no heading.
    titleId?: string;
    action?: ReactNode;
};

const Status = ({ state, titleId, action }: StatusProps) => {
    const { t, i18n } = useTranslation(['study', 'common']);
    const headlineSx = useHeadlineSx();

    const headline = () => {
        switch (state.kind) {
            case 'empty-set':
                return t('panel.noCards');
            case 'empty-tab':
                return state.tab === 'starred'
                    ? t('panel.noImportant')
                    : t('unavailable.noCategory.title');
            case 'failed':
                return t('review.due');
            case 'loading':
                return <Skeleton width="9.5rem" />;
            case 'due':
                return t('review.dueCount', { count: state.due });
            case 'new':
                return t('review.newCount', { count: state.fresh });
            case 'done':
                return t('review.caughtUp');
        }
    };

    const facts = () => {
        if (state.kind === 'loading') return <Skeleton width="6.25rem" />;
        if (state.kind === 'due' && state.fresh > 0) {
            return t('review.newCount', { count: state.fresh });
        }
        return null;
    };

    const hint = () => {
        if (state.kind === 'empty-tab') {
            return state.tab === 'starred' ? (
                <Hint>
                    <StarBorder aria-hidden />
                    {t('panel.noImportantHint')}
                </Hint>
            ) : (
                <Hint>
                    <Category aria-hidden />
                    {t('panel.noCategoryHint')}
                </Hint>
            );
        }
        if (state.kind !== 'done' || !state.next) return null;
        const { at, count } = state.next;
        const now = new Date();
        return (
            <Hint>
                <CalendarMonth aria-hidden />
                {localMidnight(new Date(at)) === localMidnight(now)
                    ? t('panel.nextReviewToday', { count })
                    : t('panel.nextReview', {
                          count,
                          when: relativeDay(at, now, i18n.language),
                      })}
            </Hint>
        );
    };

    const factsLine = facts();
    return (
        <StatusLayout
            hasAction={!!action}
            {...(titleId
                ? { 'data-testid': 'study-status' }
                : { 'aria-hidden': true, style: { visibility: 'hidden' } })}
        >
            <StatusText>
                <Typography
                    id={titleId}
                    variant="subtitle1"
                    component={titleId ? 'h2' : 'p'}
                    color="text.secondary"
                    sx={{ lineHeight: 1.3 }}
                >
                    {t('common:publicView.studyTitle')}
                </Typography>
                <Typography component="p" sx={headlineSx}>
                    {headline()}
                </Typography>
                {factsLine && (
                    <Typography
                        component="p"
                        sx={{
                            mt: '0.125rem',
                            fontWeight: 600,
                            lineHeight: 1.3,
                        }}
                    >
                        {factsLine}
                    </Typography>
                )}
            </StatusText>
            {hint()}
            {action}
        </StatusLayout>
    );
};

/** The top of the set page: what is due, Review, and the other modes. */
const StudyPanel = ({
    studysetUUID,
    cards,
    cardFilter,
    hasCategories,
    isLoading,
}: Props) => {
    const { t } = useTranslation(['study', 'common']);
    const navigate = useNavigate();
    const titleId = useId();

    const review = useReviewState(studysetUUID);
    // Review picks an unfinished session up where it was left (#158).
    const filterKey = cardFilterKey(cardFilter);
    const session = useStudySessionStore(({ activeSession }) =>
        isSessionFor(
            activeSession,
            studysetUUID,
            STUDY_MODES.REVIEW,
            undefined,
            filterKey
        )
            ? activeSession
            : null
    );
    const remembered = useStudySettingsStore(
        (s) => s.byMode[STUDY_MODES.REVIEW]
    );
    const { newCardsPerSession: newLimit } = resolveStudySettings(
        session?.settings ?? remembered
    );
    const state = useMemo(
        () =>
            studyPanelState({
                isSetLoading: isLoading,
                cards,
                cardFilter,
                review,
                session,
                newLimit,
            }),
        // The filter's name: the filter object is new each render.
        [isLoading, cards, filterKey, review, session, newLimit]
    );

    const open = (mode: StudyMode) =>
        navigate(studyPath(studysetUUID, mode, cardFilter));

    const isEmptySet = state.kind === 'empty-set';
    const whyDisabled = isEmptySet
        ? t('addCardsToUnlock')
        : state.kind === 'empty-tab'
          ? t(
                state.tab === 'starred'
                    ? 'panel.noImportantHint'
                    : 'panel.noCategoryHint'
            )
          : undefined;

    const action = () => {
        if (state.kind === 'done' || state.kind === 'empty-tab') return null;
        if (state.kind === 'empty-set') {
            return (
                <ActionButton
                    variant="contained"
                    onClick={() => navigate(`/edit/${studysetUUID}`)}
                >
                    {t('common:viewStudySet.addCards')}
                </ActionButton>
            );
        }
        return (
            <Tooltip describeChild title={t('modes.review.description')}>
                <ActionButton
                    variant="contained"
                    onClick={() => open(STUDY_MODES.REVIEW)}
                >
                    {'session' in state
                        ? t('panel.reviewCount', { count: state.session })
                        : t('panel.review')}
                </ActionButton>
            </Tooltip>
        );
    };

    return (
        <Panel component="section" elevation={0} aria-labelledby={titleId}>
            <PanelTop>
                <PanelShape whole={isEmptySet} aria-hidden>
                    <PastaShape
                        name={isEmptySet ? 'ravioli' : 'fusilli'}
                        strokeWidth={isEmptySet ? undefined : '1.4'}
                    />
                </PanelShape>
                <StatusCell>
                    <Status state={state} titleId={titleId} action={action()} />
                    {/* Selecting a tab with no cards must not move the tabs,
                        in any language. */}
                    {!isEmptySet && (
                        <Status state={{ kind: 'empty-tab', tab: 'starred' }} />
                    )}
                    {!isEmptySet && hasCategories && (
                        <Status
                            state={{ kind: 'empty-tab', tab: 'category' }}
                        />
                    )}
                </StatusCell>
                {/* It reads the same rows as the counts, so it fails with
                    them. The whole set, not the tab's cards (#429). */}
                {!isEmptySet && review !== 'failed' && (
                    <MasteryCell>
                        <MasteryBreakdown
                            studysetUUID={studysetUUID}
                            cards={cards}
                            wholeSetLabel={cardFilter.kind !== 'all'}
                            reserveSpace
                        />
                    </MasteryCell>
                )}
            </PanelTop>
            <ModeStrip>
                {MODES.map((mode) => {
                    const { key, shape } = STUDY_MODE_TILES[mode];
                    return (
                        <Tooltip
                            key={mode}
                            describeChild
                            title={whyDisabled ?? t(`modes.${key}.description`)}
                            placement="top"
                        >
                            <Mode
                                disableRipple
                                // Not `disabled`: it stays focusable, so its
                                // tooltip can say why.
                                aria-disabled={!!whyDisabled || undefined}
                                onClick={() => {
                                    if (!whyDisabled) open(mode);
                                }}
                            >
                                <PastaShape name={shape} />
                                <ModeLabel variant="subtitle1" component="span">
                                    {t(`modes.${key}.title`)}
                                </ModeLabel>
                            </Mode>
                        </Tooltip>
                    );
                })}
            </ModeStrip>
        </Panel>
    );
};

export default StudyPanel;
