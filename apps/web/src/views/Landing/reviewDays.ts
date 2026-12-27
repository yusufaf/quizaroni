import type { Grade } from 'shared/utilities/srs';

/**
 * Days until a new card comes back after its first rating. Copied out so the
 * landing page doesn't load the scheduler; reviewDays.test.ts compares them.
 */
export const FIRST_REVIEW_DAYS: Record<Grade, number> = {
    again: 1,
    hard: 2,
    good: 3,
    easy: 8,
};
