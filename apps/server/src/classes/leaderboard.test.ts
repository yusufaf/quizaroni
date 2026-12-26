import { describe, expect, test } from 'bun:test';
import { mondayOf } from '@quizaroni/shared-types';
import { isCurrentMonday, rankBoard, type Score } from './leaderboard';

const scores = (...values: number[]): Score[] =>
    values.map((value, i) => ({
        userId: `u${i}`,
        name: `Student ${String(i).padStart(2, '0')}`,
        value,
    }));
const places = (s: Score[], viewer = '') =>
    rankBoard(s, viewer).top.map((r) => [r.place, r.value]);

describe('rankBoard', () => {
    test('names at most half the class, and at most five', () => {
        expect(places(scores(3))).toEqual([[1, 3]]);
        expect(places(scores(3, 2))).toEqual([[1, 3]]);
        expect(places(scores(5, 4, 3, 2, 1))).toHaveLength(3);
        expect(
            places(scores(12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1))
        ).toHaveLength(5);
    });

    test('equal scores share a place, and the next one is skipped', () => {
        expect(places(scores(4, 5, 4, 3, 2, 1, 1, 1))).toEqual([
            [1, 5],
            [2, 4],
            [2, 4],
            [4, 3],
        ]);
    });

    test('a tied group that does not fit is counted, not named', () => {
        const board = rankBoard(scores(5, 4, 4, 4), 'u1');
        expect(board.top.map((r) => r.name)).toEqual(['Student 00']);
        expect(board.tied).toEqual({ place: 2, count: 3, value: 4 });
        expect(board.you).toEqual({ place: 2, value: 4, listed: false });
    });

    test('everyone tied names nobody', () => {
        const board = rankBoard(scores(1, 1, 1), 'u0');
        expect(board.top).toEqual([]);
        expect(board.tied).toEqual({ place: 1, count: 3, value: 1 });
    });

    test('tells the viewer their own place, listed or not', () => {
        const s = scores(5, 4, 3, 2);
        expect(rankBoard(s, 'u0').you).toEqual({
            place: 1,
            value: 5,
            listed: true,
        });
        expect(rankBoard(s, 'u0').top[0]?.isYou).toBe(true);
        expect(rankBoard(s, 'u3').you).toEqual({
            place: 4,
            value: 2,
            listed: false,
        });
    });

    test('leaves out students without a score', () => {
        expect(rankBoard(scores(2, 0, 0), 'u1')).toEqual({
            participants: 1,
            top: [{ place: 1, name: 'Student 00', value: 2, isYou: false }],
            tied: null,
            you: null,
        });
        expect(rankBoard([], 'u1').top).toEqual([]);
    });
});

describe('weeks', () => {
    test('start on Monday', () => {
        expect(mondayOf('2026-12-21')).toBe('2026-12-21');
        expect(mondayOf('2026-12-27')).toBe('2026-12-21');
        expect(mondayOf('2027-01-01')).toBe('2026-12-28');
    });

    test('accept the Monday of any time zone’s today, and no other', () => {
        // Sunday noon UTC is already Monday at UTC+14.
        const sunday = new Date('2026-12-27T12:00:00Z');
        expect(isCurrentMonday('2026-12-28', sunday)).toBe(true);
        expect(isCurrentMonday('2026-12-21', sunday)).toBe(true);
        // Monday 06:00 UTC is still Sunday at UTC-12.
        const monday = new Date('2026-12-28T06:00:00Z');
        expect(isCurrentMonday('2026-12-21', monday)).toBe(true);
        expect(isCurrentMonday('2026-12-28', monday)).toBe(true);
        const wednesday = new Date('2026-12-30T12:00:00Z');
        expect(isCurrentMonday('2026-12-21', wednesday)).toBe(false);
        expect(isCurrentMonday('2027-01-04', wednesday)).toBe(false);
        expect(isCurrentMonday('2026-12-29', wednesday)).toBe(false);
    });
});
