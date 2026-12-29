import { useState, useEffect } from 'react';
import type { Studyset } from 'shared/types';
import { cardProgressRepository } from 'state/local/repositories';
import { useCardProgressVersion } from './useCardProgressVersion';
import { usePageReturns } from './usePageReturns';

// Cards due per set across the given library, or undefined until the first
// lookup finishes. A failed lookup counts as nothing due, so callers waiting
// on it never get stuck.
export function useDueCountsBySet(
    studysets: readonly Studyset[] | undefined
): ReadonlyMap<string, number> | undefined {
    const [counts, setCounts] = useState<ReadonlyMap<string, number>>();
    // Reload after a grade, a reset or a pull from the server (#289).
    const version = useCardProgressVersion();
    const returns = usePageReturns();

    useEffect(() => {
        if (studysets === undefined) return;
        let cancelled = false;
        void cardProgressRepository
            .getDueCountsBySet(studysets, new Date())
            .catch((error: unknown) => {
                console.error('Failed to count due cards:', error);
                return new Map<string, number>();
            })
            .then((result) => {
                if (!cancelled) setCounts(result);
            });
        return () => {
            cancelled = true;
        };
    }, [studysets, version, returns]);

    return counts;
}
