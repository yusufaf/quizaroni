import { describe, expect, test } from 'bun:test';
import { DAY_MS, HOUR_MS, nextAttempt, WEEK_MS } from './retry';

const NOW = new Date('2026-11-01T10:00:00.000Z');
const delay = (...args: [Parameters<typeof nextAttempt>[0], number]) => {
    const next = nextAttempt(...args, NOW);
    return next && next.getTime() - NOW.getTime();
};

describe('nextAttempt', () => {
    test('runs again a week after a success', () => {
        expect(delay('ok', 0)).toBe(WEEK_MS);
    });

    test('waits for the user when Google access is gone', () => {
        expect(delay('reconnect', 1)).toBeNull();
    });

    test('tries daily while Drive is full or the file is too large', () => {
        expect(delay('drive_full', 1)).toBe(DAY_MS);
        expect(delay('too_large', 9)).toBe(DAY_MS);
    });

    test.each([
        [1, 1],
        [2, 2],
        [3, 4],
        [5, 16],
        [6, 24],
        [5000, 24],
    ])('after failure %i waits %i hours', (failures, hours) => {
        expect(delay('failed', failures)).toBe(hours * HOUR_MS);
    });
});
