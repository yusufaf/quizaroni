import { Box, Skeleton, Typography } from '@mui/material';
import { usePrefetchInfiniteQuery } from '@tanstack/react-query';
import { useAuth } from 'shared/auth/useAuth';
import useBrowserTitle from 'hooks/useBrowserTitle';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { QUERY_PARAMS } from 'shared/constants';
import { exploreFeedOptions, useFeaturedSets } from 'state/api/exploreAPI';
import { HomeContainer, HomePage, HomePaper } from 'views/Home/HomeStyles';
import BrowseTextbooks from './BrowseTextbooks';
import CommunitySection from './CommunitySection';
import { VisuallyHidden } from 'shared/components/VisuallyHidden/VisuallyHidden';
import ExploreSearchField from './ExploreSearchField';
import FeaturedSection from './FeaturedSection';
import LearnLanguage from './LearnLanguage';
import PersonalSection from './PersonalSection';
import { activeQuery } from './searchQuery';
import SignUpBanner from './SignUpBanner';
import { parseSubjectParam } from './subjectFilter';
import { useFeaturedGate } from './useFeaturedGate';

// Holds the Featured and Community slot until Featured settles. The
// skeletons are hidden from assistive tech; the status says what's loading.
const FeedPlaceholder = ({ label }: { label: string }) => (
    <Box sx={{ mt: 5 }}>
        <VisuallyHidden role="status">{label}</VisuallyHidden>
        <Box aria-hidden>
            <Skeleton variant="text" width="40%" height={40} />
            <Skeleton
                variant="rounded"
                height={480}
                sx={{
                    mt: 2,
                    borderRadius: '0.75rem',
                    '@media (prefers-reduced-motion: reduce)': {
                        animation: 'none',
                    },
                }}
            />
        </Box>
    </Box>
);

const Explore = () => {
    const { t } = useTranslation('explore');
    useBrowserTitle(t('title'));
    const { isAuthenticated } = useAuth();
    const [searchParams] = useSearchParams();
    // While searching, the results sit right under the field: For you and
    // Featured step aside (#137).
    const query = activeQuery(searchParams.get(QUERY_PARAMS.EXPLORE_QUERY));
    const searching = query !== '';
    const subject = parseSubjectParam(
        searchParams.get(QUERY_PARAMS.EXPLORE_SUBJECT)
    );
    // Community mounts only once the gate opens, so its first page is
    // fetched here, alongside Featured rather than after it.
    usePrefetchInfiniteQuery(exploreFeedOptions({ subject, q: query }));
    const featuredReady = useFeaturedGate(
        useFeaturedSets({ enabled: !searching }),
        searching
    );

    return (
        <HomePage>
            <HomePaper>
                <HomeContainer>
                    <Box
                        sx={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 2,
                            mb: 3,
                        }}
                    >
                        <Typography
                            component="h1"
                            variant="h4"
                            fontWeight={700}
                        >
                            {t('title')}
                        </Typography>
                        <ExploreSearchField />
                    </Box>
                    {isAuthenticated ? (
                        <PersonalSection searching={searching} />
                    ) : (
                        <>
                            <SignUpBanner />
                            {!searching && <BrowseTextbooks />}
                        </>
                    )}
                    {!searching && <LearnLanguage />}
                    {/* Below the empty-library state and the banner too: a
                        new user can still browse public sets. Featured
                        renders nothing until it has sets. */}
                    {featuredReady ? (
                        <>
                            {!searching && <FeaturedSection />}
                            <Box sx={{ mt: 5 }}>
                                <CommunitySection />
                            </Box>
                        </>
                    ) : (
                        <FeedPlaceholder label={t('community.loading')} />
                    )}
                </HomeContainer>
            </HomePaper>
        </HomePage>
    );
};

export default Explore;
