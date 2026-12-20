import { describe, expect, it } from 'vite-plus/test';
import type { Studyset } from 'shared/types';
import { getLibraryStatus, hasCompleteStudysets } from './libraryStatus';

const set = {
    studysetUUID: 'a',
    title: 'Set a',
    description: '',
    cards: [],
} as unknown as Studyset;

const stub = {
    lastViewed: '2026-10-02T12:00:00.000Z',
    updatedAt: '2026-10-02T12:00:00.000Z',
    updatedBy: 'owner',
};

describe('hasCompleteStudysets', () => {
    it('is true when one valid set sits among stubs', () => {
        expect(hasCompleteStudysets([stub, set, null])).toBe(true);
    });

    it('is false for empty lists, stubs only, or no data', () => {
        expect(hasCompleteStudysets([])).toBe(false);
        expect(hasCompleteStudysets([stub, null])).toBe(false);
        expect(hasCompleteStudysets(undefined)).toBe(false);
    });
});

describe('getLibraryStatus', () => {
    const idle = { isError: false, isFetching: false, isPaused: false };
    const empty = { ...idle, data: { studysets: [] } };
    const none = { ...idle, data: undefined };

    it.each([
        ['loading', 'first load', { ...none, isFetching: true }, false],
        ['loading', 'first load paused', { ...none, isPaused: true }, false],
        ['failed', 'first load failed', { ...none, isError: true }, false],
        ['empty', 'no sets', empty, false],
        [
            'empty',
            'no sets, background refetch',
            { ...empty, isFetching: true },
            false,
        ],
        [
            'empty',
            'no sets, refetch paused offline',
            { ...empty, isPaused: true },
            false,
        ],
        [
            'empty',
            'no sets, background refetch failed',
            { ...empty, isError: true },
            false,
        ],
        [
            'loading',
            'out-of-date empty list, refetching',
            { ...empty, isFetching: true },
            true,
        ],
        [
            'loading',
            'out-of-date empty list, paused offline',
            { ...empty, isPaused: true },
            true,
        ],
        [
            'failed',
            'out-of-date empty list, refetch failed',
            { ...empty, isError: true },
            true,
        ],
        [
            'ready',
            'sets, refetching',
            { ...idle, data: { studysets: [set] }, isFetching: true },
            true,
        ],
        [
            'ready',
            'sets, refetch failed',
            { ...idle, data: { studysets: [set] }, isError: true },
            true,
        ],
    ] as const)('is %s for %s', (status, _name, query, isInvalidated) => {
        expect(getLibraryStatus({ ...query } as never, isInvalidated)).toBe(
            status
        );
    });
});
