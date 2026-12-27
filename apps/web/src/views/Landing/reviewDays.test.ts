import { expect, it } from 'vite-plus/test';
import { type Grade, newProgress, projectInterval } from 'shared/utilities/srs';
import { FIRST_REVIEW_DAYS } from './reviewDays';

it.each(Object.entries(FIRST_REVIEW_DAYS))(
    'a new card rated %s comes back after %i days, as the scheduler says',
    (grade, days) => {
        const card = newProgress('00000000-0000-4000-8000-000000000000');
        expect(projectInterval(card, grade as Grade)).toBe(days);
    }
);
