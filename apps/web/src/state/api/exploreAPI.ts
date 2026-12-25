import {
    infiniteQueryOptions,
    keepPreviousData,
    useInfiniteQuery,
    useQuery,
} from '@tanstack/react-query';
import type { ExploreSort, SubjectId } from '@quizaroni/shared-types';
import { BASE_API_URL, fetchJson } from './apiClient';
import { validate } from 'shared/validation';
import { ExploreFeedResponseSchema } from 'shared/schemas';

export const EXPLORE_PAGE_SIZE = 24;
// Matches the API's 60s cache: refetching sooner would only get the same page.
export const EXPLORE_STALE_TIME_MS = 60_000;

export const exploreFeedUrl = ({
    sort,
    subject,
    q = '',
    cursor,
    limit,
}: {
    sort: ExploreSort;
    subject: SubjectId | null;
    q?: string;
    cursor: string | null;
    limit: number;
}): string => {
    const params = new URLSearchParams({ sort });
    if (subject) params.set('subject', subject);
    if (q) params.set('q', q);
    params.set('limit', String(limit));
    if (cursor) params.set('cursor', cursor);
    return `${BASE_API_URL}/public/explore?${params}`;
};

type ExploreFeedFilters = {
    sort?: ExploreSort;
    subject?: SubjectId | null;
    q?: string;
};

/**
 * Newest public sets for the Community feed, a page per Load more,
 * optionally narrowed to a subject and a search query (#137). Shared by
 * useExploreFeed and Explore's prefetch so both use one cache entry.
 */
export const exploreFeedOptions = ({
    sort = 'newest',
    subject = null,
    q = '',
}: ExploreFeedFilters = {}) =>
    infiniteQueryOptions({
        queryKey: ['explore-feed', { sort, subject, q }],
        queryFn: async ({ pageParam, signal }) =>
            validate({
                schema: ExploreFeedResponseSchema,
                data: await fetchJson(
                    exploreFeedUrl({
                        sort,
                        subject,
                        q,
                        cursor: pageParam,
                        limit: EXPLORE_PAGE_SIZE,
                    }),
                    // A public route: no token, no cookies.
                    { method: 'GET', credentials: 'omit', signal }
                ),
                type: 'response',
                context: 'ExploreFeed',
            }),
        initialPageParam: null as string | null,
        getNextPageParam: (last) => last.nextCursor ?? null,
        staleTime: EXPLORE_STALE_TIME_MS,
    });

// The previous results stay up while a new subject or query loads. Most answers
// arrive in well under 100ms, so a skeleton in between is only a flash (#675).
export const useExploreFeed = (filters: ExploreFeedFilters = {}) =>
    useInfiniteQuery({
        ...exploreFeedOptions(filters),
        placeholderData: keepPreviousData,
    });

export const featuredSetsUrl = (): string =>
    `${BASE_API_URL}/public/explore?featured=1`;

/**
 * The curated Featured row above the Community feed (#141). Not retried:
 * Explore holds the feed until this settles, and a retry that succeeded
 * later would land the row above a painted feed and shift it (#495).
 */
export const useFeaturedSets = ({
    enabled = true,
}: { enabled?: boolean } = {}) =>
    useQuery({
        queryKey: ['explore-featured'],
        enabled,
        retry: false,
        queryFn: async ({ signal }) =>
            validate({
                schema: ExploreFeedResponseSchema,
                data: await fetchJson(featuredSetsUrl(), {
                    method: 'GET',
                    credentials: 'omit',
                    signal,
                }),
                type: 'response',
                context: 'ExploreFeatured',
            }),
        staleTime: EXPLORE_STALE_TIME_MS,
    });
