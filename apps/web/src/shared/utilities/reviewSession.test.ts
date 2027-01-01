import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_STUDY_SETTINGS } from 'shared/constants';
import type { Card, StudySessionState } from 'shared/types';
import { useTimeZone } from '../../testing/useTimeZone';
import { nextReviewDay, reviewCardsLeft } from './reviewSession';

const card = (cardUUID: string): Card => ({
    cardUUID,
    term: cardUUID,
    definition: `${cardUUID} def`,
    categories: [],
    files: [],
    important: false,
    notes: [],
});
const ids = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);

const session = (
    cardUUIDs: string[],
    answered: string[],
    overrides: Partial<StudySessionState> = {}
): StudySessionState => ({
    sessionId: 'session-1',
    studysetUUID: 'set-1',
    mode: 'review',
    cards: cardUUIDs.map(card),
    newCardUUIDs: cardUUIDs.filter((id) => id.startsWith('new')),
    currentCardIndex: 0,
    answers: answered.map((cardUUID) => ({
        cardUUID,
        correct: true,
        timeSpent: 1,
        hintsUsed: 0,
    })),
    score: 0,
    streak: 0,
    maxStreak: 0,
    startTime: '2026-12-05T00:00:00.000Z',
    settings: DEFAULT_STUDY_SETTINGS,
    ...overrides,
});

describe('reviewCardsLeft', () => {
    const left = (
        due: string[],
        fresh: string[],
        {
            limit = 20,
            open = null as StudySessionState | null,
            alsoStudied = [] as string[],
        } = {}
    ) => {
        const cards = [...due, ...alsoStudied, ...fresh].map(card);
        return reviewCardsLeft(
            open,
            cards,
            cards,
            { due: new Set(due), studied: new Set([...due, ...alsoStudied]) },
            limit
        );
    };

    it.each([
        [3, 2, 20, 5],
        [45, 755, 20, 40],
        [0, 800, 20, 20],
        [0, 800, 60, 60],
        [39, 20, 20, 40],
    ])(
        'a fresh session: %i due and %i new with a limit of %i is %i cards',
        (due, fresh, limit, expected) => {
            expect(left(ids('due', due), ids('new', fresh), { limit })).toBe(
                expected
            );
        }
    );

    it('counts what is left of an unfinished session', () => {
        const open = session(
            ['due1', 'due2', 'due3', 'new1', 'new2'],
            ['due1', 'new1']
        );
        expect(
            left(['due2', 'due3'], ['new2', 'new3'], {
                open,
                alsoStudied: ['due1', 'new1'],
            })
        ).toBe(3);
    });

    it('counts a fresh session once a new card was studied elsewhere', () => {
        const open = session(['due1', 'new1', 'new2'], ['due1']);
        expect(
            left(['due2'], ['new2', 'new3', 'new4'], {
                open,
                alsoStudied: ['due1', 'new1'],
            })
        ).toBe(4);
    });

    it('counts a fresh session after a finished one', () => {
        const open = session(['due1'], ['due1']);
        expect(
            left(['due2', 'due3'], [], { open, alsoStudied: ['due1'] })
        ).toBe(2);
    });

    it('counts the unanswered cards of a retry, due or not', () => {
        const open = session(['a', 'b', 'c'], ['a'], {
            retryCardUUIDs: ['a', 'b', 'c'],
        });
        expect(
            left(['due1'], [], { open, alsoStudied: ['a', 'b', 'c'] })
        ).toBe(2);
    });

    it('counts a fresh session when a card was deleted from the set', () => {
        const open = session(['due1', 'gone'], []);
        expect(left(['due1'], [], { open })).toBe(1);
    });
});

describe('nextReviewDay', () => {
    useTimeZone('America/Los_Angeles');
    const CARDS = ['a', 'b', 'c'].map(card);
    const next = (upcoming: Record<string, string>) =>
        nextReviewDay(CARDS, new Map(Object.entries(upcoming)));

    it('counts the cards of the first local day', () => {
        expect(
            next({
                // Both on June 4 in Los Angeles; the last one is on June 5.
                a: '2026-06-05T06:00:00.000Z',
                b: '2026-06-04T16:00:00.000Z',
                c: '2026-06-05T08:00:00.000Z',
            })
        ).toEqual({ at: '2026-06-04T16:00:00.000Z', count: 2 });
    });

    it('leaves out cards not in the list and dates it cannot read', () => {
        expect(
            next({
                gone: '2026-06-04T16:00:00.000Z',
                a: 'soon',
                b: '2026-06-09T16:00:00.000Z',
            })
        ).toEqual({ at: '2026-06-09T16:00:00.000Z', count: 1 });
    });

    it('is null when no card has a date', () => {
        expect(next({})).toBeNull();
        expect(next({ a: 'soon' })).toBeNull();
    });
});
