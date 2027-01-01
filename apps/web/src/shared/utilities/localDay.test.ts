import { describe, expect, it } from 'vite-plus/test';
import { relativeDay } from './localDay';

describe('relativeDay', () => {
    it.each([
        [new Date(2026, 0, 1, 23, 30), 'today'],
        [new Date(2026, 0, 2, 0, 5), 'tomorrow'],
        [new Date(2026, 0, 6, 1, 0), 'in 5 days'],
        [new Date(2025, 11, 31), 'today'],
    ])('goes by calendar days: %s', (date, expected) => {
        const now = new Date(2026, 0, 1, 22, 0);
        expect(relativeDay(date.toISOString(), now, 'en')).toBe(expected);
    });
});
