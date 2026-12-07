import { describe, expect, it } from 'vite-plus/test';
import type { UUID } from 'shared/types';
import { countMastery } from './masteryCounts';
import type { MasteryLevel } from './srs';

const cards = (...ids: string[]) => ids.map((cardUUID) => ({ cardUUID }));
const levels = (entries: Record<string, MasteryLevel>) =>
    new Map<UUID, MasteryLevel>(Object.entries(entries));
const total = (counts: Record<MasteryLevel, number>) =>
    Object.values(counts).reduce((sum, n) => sum + n, 0);

describe('countMastery', () => {
    it('is all zeros for a set with no cards', () => {
        expect(countMastery([], levels({ a: 'review' }))).toEqual({
            new: 0,
            learning: 0,
            review: 0,
            mastered: 0,
        });
    });

    it('counts cards with no progress as new', () => {
        expect(countMastery(cards('a', 'b'), levels({}))).toEqual({
            new: 2,
            learning: 0,
            review: 0,
            mastered: 0,
        });
    });

    it('counts each card at its level', () => {
        expect(
            countMastery(
                cards('a', 'b', 'c', 'd', 'e'),
                levels({
                    a: 'learning',
                    b: 'review',
                    c: 'review',
                    d: 'mastered',
                })
            )
        ).toEqual({ new: 1, learning: 1, review: 2, mastered: 1 });
    });

    it('ignores progress for cards no longer in the set', () => {
        const set = cards('a', 'b');
        const counts = countMastery(
            set,
            levels({ a: 'mastered', gone: 'mastered', other: 'review' })
        );
        expect(counts).toEqual({ new: 1, learning: 0, review: 0, mastered: 1 });
        expect(total(counts)).toBe(set.length);
    });

    it('counts a card listed twice twice, so the sum still matches the set', () => {
        const set = cards('a', 'a', 'b');
        const counts = countMastery(set, levels({ a: 'review' }));
        expect(counts).toEqual({ new: 1, learning: 0, review: 2, mastered: 0 });
        expect(total(counts)).toBe(set.length);
    });
});
