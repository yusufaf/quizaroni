import type { UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';

export type FeaturedQueryState = Pick<
    UseQueryResult,
    'isSuccess' | 'isError' | 'failureCount'
>;

/**
 * Whether Explore may render Featured and Community yet. Until the Featured
 * query settles, one placeholder holds their place, so Featured can't land
 * above a painted feed and push it down (layout shift).
 *
 * Opens when Featured loads, on its first failed attempt (not after the
 * retries), or when the page is searching (Featured is skipped then). Once
 * open it never closes, so clearing a search can't unmount the feed.
 */
export const useFeaturedGate = (
    featured: FeaturedQueryState,
    searching: boolean
): boolean => {
    const ready =
        searching ||
        featured.isSuccess ||
        featured.isError ||
        featured.failureCount > 0;
    // State, not a ref: setting state during render is React's supported
    // way to derive from changing props, and it re-renders before commit.
    // `|| ready` opens on this render rather than the next.
    const [latched, setLatched] = useState(ready);
    if (ready && !latched) setLatched(true);
    return latched || ready;
};
