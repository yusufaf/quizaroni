import { describe, expect, it } from 'vite-plus/test';
import {
    assignmentStudyPath,
    formatStudyTime,
    isOverdue,
    readAssignmentParam,
} from './assignments';

const ID = '11111111-1111-4111-8111-111111111111';
const SET = '22222222-2222-4222-8222-222222222222';

describe('formatStudyTime', () => {
    it('shows minutes, then hours and minutes', () => {
        expect([0, 59, 60, 3599, 3660].map(formatStudyTime)).toEqual([
            '<1m',
            '<1m',
            '1m',
            '59m',
            '1h 1m',
        ]);
    });
});

describe('assignmentStudyPath', () => {
    it('opens flashcards tagged with the assignment', () => {
        expect(assignmentStudyPath({ id: ID, studysetUUID: SET })).toBe(
            `/study/${SET}/flashcards?assignment=${ID}`
        );
    });
});

describe('readAssignmentParam', () => {
    it('reads a UUID', () => {
        expect(
            readAssignmentParam(new URLSearchParams(`assignment=${ID}`))
        ).toBe(ID);
    });

    it.each(['', 'assignment=', 'assignment=junk', 'other=1'])(
        'ignores %p',
        (search) => {
            expect(
                readAssignmentParam(new URLSearchParams(search))
            ).toBeUndefined();
        }
    );
});

describe('isOverdue', () => {
    const now = Date.parse('2026-12-04T12:00:00.000Z');

    it('is true only for a due date in the past', () => {
        expect(isOverdue('2026-12-04T11:59:00.000Z', now)).toBe(true);
        expect(isOverdue('2026-12-04T12:01:00.000Z', now)).toBe(false);
        expect(isOverdue(null, now)).toBe(false);
    });
});
