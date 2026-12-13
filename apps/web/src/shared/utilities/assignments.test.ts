import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_ASSIGNMENT_SETTINGS } from '@quizaroni/shared-types';
import {
    assignmentOverrides,
    assignmentStudyPath,
    attemptsLeft,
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

    it('opens the first allowed mode, or the one asked for', () => {
        const a = {
            id: ID,
            studysetUUID: SET,
            settings: {
                ...DEFAULT_ASSIGNMENT_SETTINGS,
                modes: ['matching' as const, 'type-write' as const],
            },
        };
        expect(assignmentStudyPath(a)).toBe(
            `/study/${SET}/matching?assignment=${ID}`
        );
        expect(assignmentStudyPath(a, 'type-write')).toBe(
            `/study/${SET}/type-write?assignment=${ID}`
        );
    });
});

describe('assignmentOverrides', () => {
    it('forces only what the teacher set', () => {
        expect(assignmentOverrides(DEFAULT_ASSIGNMENT_SETTINGS)).toEqual({});
        expect(
            assignmentOverrides({
                ...DEFAULT_ASSIGNMENT_SETTINGS,
                shuffle: true,
                timePerCard: 45,
            })
        ).toEqual({ shuffleCards: true, timedMode: true, timePerCard: 45 });
    });
});

describe('attemptsLeft', () => {
    it('is null with no limit and never below zero', () => {
        expect(attemptsLeft(null, 7)).toBeNull();
        expect(attemptsLeft(3, 1)).toBe(2);
        expect(attemptsLeft(2, 5)).toBe(0);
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
