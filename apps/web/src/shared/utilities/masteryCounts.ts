import type { Card, UUID } from 'shared/types';
import { MASTERY_LEVELS, type MasteryLevel } from './srs';

export type MasteryCounts = Record<MasteryLevel, number>;

// Counts walk the set's current cards, not the progress rows: a card with no
// row is new, and rows for deleted cards are never read (#161), so the
// counts always add up to cards.length.
export function countMastery(
    cards: readonly Pick<Card, 'cardUUID'>[],
    levels: ReadonlyMap<UUID, MasteryLevel>
): MasteryCounts {
    const counts = Object.fromEntries(
        MASTERY_LEVELS.map((level) => [level, 0])
    ) as MasteryCounts;
    for (const { cardUUID } of cards) {
        counts[levels.get(cardUUID) ?? 'new'] += 1;
    }
    return counts;
}
