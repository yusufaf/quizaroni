import { useEffect, useMemo, useState } from 'react';
import type { Card, UUID } from 'shared/types';
import {
    countMastery,
    type MasteryCounts,
} from 'shared/utilities/masteryCounts';
import type { MasteryLevel } from 'shared/utilities/srs';
import { cardProgressRepository } from 'state/local/repositories';
import { useCardProgressVersion } from './useCardProgressVersion';
import { usePageReturns } from './usePageReturns';

// levels is null when the read failed and nothing was loaded before.
type Loaded = {
    studysetUUID: string;
    levels: Map<UUID, MasteryLevel> | null;
};

// The set page's mastery breakdown (#429). Reads on mount, so coming back
// from a study session (its own route) shows the new progress.
export function useMasteryCounts(
    studysetUUID: string,
    cards: Card[]
): MasteryCounts | 'loading' | 'failed' {
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    // Reload after a grade or a reset (#430).
    const version = useCardProgressVersion();
    // Progress made in another tab doesn't change the version here.
    const returns = usePageReturns();

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const levels =
                    await cardProgressRepository.getMasteryForStudyset(
                        studysetUUID
                    );
                if (!cancelled) setLoaded({ studysetUUID, levels });
            } catch (error) {
                if (!cancelled) {
                    console.error('Could not load the mastery counts', error);
                    setLoaded((current) =>
                        current?.studysetUUID === studysetUUID
                            ? current
                            : { studysetUUID, levels: null }
                    );
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [studysetUUID, version, returns]);

    return useMemo(() => {
        // Levels loaded for another set are stale.
        if (loaded?.studysetUUID !== studysetUUID) return 'loading';
        if (!loaded.levels) return 'failed';
        return countMastery(cards, loaded.levels);
    }, [loaded, studysetUUID, cards]);
}
