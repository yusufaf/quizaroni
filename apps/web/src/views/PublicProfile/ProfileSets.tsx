import { useEffect, useId, useMemo, useRef } from 'react';
import {
    Alert,
    Box,
    Button,
    Skeleton,
    type Theme,
    Typography,
    useMediaQuery,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { VisuallyHidden } from 'shared/components/VisuallyHidden/VisuallyHidden';
import { PlainList } from 'shared/styles/AppStyles';
import { useProfileSets } from 'state/api/publicProfileAPI';
import { dedupeFeedItems } from 'views/Explore/communityFeed';
import { TileArticle } from 'views/Explore/ExploreStyles';
import SetCardContent from './SetCardContent';

type Props = {
    username: string;
    /** How many there are, without the trophy case. */
    count: number;
    hasTrophies: boolean;
    canSave: boolean;
};

// With this few sets and no trophy case, the cards show all the terms they got.
const FEW = 4;

const gridSx = {
    display: 'grid',
    gap: { xs: '0.625rem', sm: '1rem' },
    gridTemplateColumns: 'repeat(auto-fill, minmax(min(21rem, 100%), 1fr))',
};

const ProfileSets = ({ username, count, hasTrophies, canSave }: Props) => {
    const { t } = useTranslation(['publicProfile', 'explore']);
    const headingId = useId();
    const headingRef = useRef<HTMLHeadingElement>(null);
    const listRef = useRef<HTMLUListElement>(null);
    // Index of the first set a Load more is expected to add.
    const pendingFocusRef = useRef<number | null>(null);
    const isPhone = useMediaQuery((theme: Theme) =>
        theme.breakpoints.down('sm')
    );
    const {
        data,
        isError,
        refetch,
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage,
        isFetchNextPageError,
    } = useProfileSets(username);
    const items = useMemo(() => dedupeFeedItems(data?.pages), [data]);
    const shown = items.length;
    const total = Math.max(data?.pages.at(-1)?.total ?? 0, shown);

    // As on Explore: focus goes to the first new set once the page lands.
    useEffect(() => {
        const index = pendingFocusRef.current;
        if (index === null || isFetchingNextPage) return;
        pendingFocusRef.current = null;
        const added =
            listRef.current?.children[index]?.querySelector<HTMLElement>('a');
        if (added) added.focus();
        else if (!hasNextPage && !isFetchNextPageError) {
            headingRef.current?.focus();
        }
    }, [shown, isFetchingNextPage, hasNextPage, isFetchNextPageError]);

    const onLoadMore = () => {
        if (isFetchingNextPage) return;
        pendingFocusRef.current = shown;
        void fetchNextPage();
    };

    const fewTerms = isPhone ? 0 : 3;
    const previews = !hasTrophies && count < FEW ? 5 : fewTerms;
    const showing =
        total > shown
            ? t('explore:community.showingOf', { shown, total })
            : t('explore:community.showing', { shown });
    const loadFailed = (
        <Alert
            severity="error"
            role="alert"
            action={
                <Button
                    color="inherit"
                    size="small"
                    onClick={() =>
                        data === undefined ? void refetch() : onLoadMore()
                    }
                >
                    {t('explore:community.retry')}
                </Button>
            }
        >
            {t('page.setsError')}
        </Alert>
    );

    const body = () => {
        if (data === undefined) {
            return isError ? (
                loadFailed
            ) : (
                <PlainList role="list" aria-busy="true" sx={gridSx}>
                    {Array.from({ length: Math.min(count, 3) }, (_, i) => (
                        <li key={i} aria-hidden="true">
                            <Skeleton
                                variant="rectangular"
                                height={isPhone ? 100 : 200}
                                sx={{ borderRadius: '0.75rem' }}
                            />
                        </li>
                    ))}
                </PlainList>
            );
        }
        if (shown === 0) {
            return (
                <Typography sx={{ overflowWrap: 'anywhere' }}>
                    {t('page.noSets', { username })}
                </Typography>
            );
        }
        return (
            <>
                <PlainList role="list" ref={listRef} sx={gridSx}>
                    {items.map((item) => (
                        <Box
                            component="li"
                            key={item.studysetUUID}
                            sx={{ minWidth: 0 }}
                        >
                            <TileArticle interactive>
                                <SetCardContent
                                    item={item}
                                    previews={previews}
                                    canSave={canSave}
                                />
                            </TileArticle>
                        </Box>
                    ))}
                </PlainList>
                {isFetchNextPageError
                    ? loadFailed
                    : hasNextPage && (
                          <Box
                              sx={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  gap: 2,
                              }}
                          >
                              {/* aria-disabled, not disabled: disabling the
                                  focused button would drop focus to the body
                                  mid-load. */}
                              <Button
                                  variant="contained"
                                  onClick={onLoadMore}
                                  aria-disabled={isFetchingNextPage}
                              >
                                  {t('explore:community.loadMore')}
                              </Button>
                              {/* The status region already announces this. */}
                              <Typography
                                  color="text.secondary"
                                  aria-hidden="true"
                              >
                                  {showing}
                              </Typography>
                          </Box>
                      )}
                <VisuallyHidden role="status">
                    {(data.pages.length ?? 1) > 1 ? showing : ''}
                </VisuallyHidden>
            </>
        );
    };

    return (
        <Box
            component="section"
            aria-labelledby={headingId}
            sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
        >
            <Typography
                component="h2"
                variant="h5"
                id={headingId}
                ref={headingRef}
                tabIndex={-1}
                sx={{ fontWeight: 700, '&:focus': { outline: 'none' } }}
            >
                {t(hasTrophies ? 'page.more' : 'facts.publicSets')}
            </Typography>
            {body()}
        </Box>
    );
};

export default ProfileSets;
