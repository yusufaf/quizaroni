import { MenuBook } from '@mui/icons-material';
import { Button, useMediaQuery, useTheme } from '@mui/material';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useDueCountsBySet } from 'shared/hooks/useDueCountsBySet';
import { useEffectiveStreak } from 'shared/hooks/useEffectiveStreak';
import { useLastStudiedBySet } from 'shared/hooks/useLastStudiedBySet';
import { useLibrary } from 'shared/hooks/useLibrary';
import { isCompleteStudyset } from 'state/api/studysetsAPI';
import { useTextbooksEnabled } from 'state/api/textbooksAPI';
import HomeEmptyState from 'views/Home/HomeEmptyState';
import {
    FOR_YOU_CAP,
    FOR_YOU_MAX_TILES,
    composeForYou,
    selectFavorites,
    selectJumpBackIn,
    selectRevisit,
    summarizeDue,
} from './forYou';
import ForYouSection from './ForYouSection';

/**
 * The signed-in half of Explore: For you, or the empty-library prompt. Its
 * own component so a logged-out visitor never runs the library query or the
 * local progress lookups (#139). While searching, For you steps aside but the
 * empty-library prompt stays, like the logged-out banner (#137).
 */
const PersonalSection = ({ searching = false }: { searching?: boolean }) => {
    const { t } = useTranslation();
    const textbooksEnabled = useTextbooksEnabled();
    const theme = useTheme();
    const isXs = useMediaQuery(theme.breakpoints.down('sm'), { noSsr: true });
    const cap = isXs ? FOR_YOU_CAP.xs : FOR_YOU_CAP.default;
    const skeletonCount = Math.min(cap, FOR_YOU_MAX_TILES);

    const { library, status } = useLibrary();
    const { data, refetch } = library;

    // Memoised so the due lookup only reruns when the library changes.
    const librarySets = useMemo(
        () =>
            data === undefined
                ? undefined
                : Array.isArray(data.studysets)
                  ? data.studysets.filter(isCompleteStudyset)
                  : [],
        [data]
    );
    const dueCounts = useDueCountsBySet(librarySets);
    const lastStudied = useLastStudiedBySet();
    const { days, atRisk } = useEffectiveStreak();

    const tiles = useMemo(
        () =>
            composeForYou(
                {
                    due: dueCounts ? summarizeDue(dueCounts) : null,
                    streak: { days, atRisk },
                    jumpBackIn: selectJumpBackIn(librarySets),
                    favorite: selectFavorites(librarySets),
                    revisit: lastStudied
                        ? selectRevisit(librarySets, lastStudied, new Date())
                        : [],
                },
                cap
            ),
        [dueCounts, lastStudied, days, atRisk, librarySets, cap]
    );

    const renderContent = () => {
        if (searching && status !== 'empty') return null;
        if (status === 'loading' || status === 'failed') {
            return (
                <ForYouSection
                    tiles={[]}
                    isLoading={status === 'loading'}
                    isError={status === 'failed'}
                    skeletonCount={skeletonCount}
                    onRetry={() => void refetch()}
                />
            );
        }
        if (status === 'empty') return <HomeEmptyState />;
        // Wait for the due tile, which ranks first, so it doesn't push the
        // other tiles down when it arrives. Also wait for study history, or a
        // revisit tile could show for a set studied recently and then vanish.
        if (dueCounts === undefined || lastStudied === undefined) {
            return (
                <ForYouSection
                    tiles={[]}
                    isLoading
                    isError={false}
                    skeletonCount={skeletonCount}
                    onRetry={() => void refetch()}
                />
            );
        }
        return (
            tiles.length > 0 && (
                <ForYouSection
                    tiles={tiles}
                    isLoading={false}
                    isError={false}
                    skeletonCount={skeletonCount}
                    onRetry={() => void refetch()}
                />
            )
        );
    };

    return (
        <>
            {renderContent()}
            {/* The empty-library prompt has its own link. */}
            {textbooksEnabled && !searching && status !== 'empty' && (
                <Button
                    component={RouterLink}
                    to="/textbooks"
                    startIcon={<MenuBook />}
                    sx={{ mt: 2 }}
                >
                    {t('textbooks.start')}
                </Button>
            )}
        </>
    );
};

export default PersonalSection;
