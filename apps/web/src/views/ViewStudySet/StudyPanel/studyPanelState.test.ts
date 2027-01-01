import { describe, expect, it } from 'vite-plus/test';
import type { ReviewState } from 'shared/hooks/useReviewState';
import type { Card, StudySessionState } from 'shared/types';
import { studyPanelState } from './studyPanelState';

const card = (cardUUID: string, extra: Partial<Card> = {}): Card => ({
    cardUUID,
    term: cardUUID,
    definition: cardUUID,
    categories: [],
    files: [],
    important: false,
    notes: [],
    ...extra,
});
const CARDS = [
    card('a', { important: true }),
    card('b', { categories: ['Verbs'] }),
    card('c'),
    card('d'),
];

const review = (
    due: string[],
    studied: string[],
    upcoming: [string, string][] = []
): ReviewState => ({
    due: new Set(due),
    studied: new Set(studied),
    upcoming: new Map(upcoming),
});

const state = (input: Partial<Parameters<typeof studyPanelState>[0]>) =>
    studyPanelState({
        isSetLoading: false,
        cards: CARDS,
        cardFilter: { kind: 'all' },
        review: review([], []),
        session: null,
        newLimit: 20,
        ...input,
    });

const ALL_STUDIED = ['a', 'b', 'c', 'd'];

describe('studyPanelState', () => {
    it('counts due and new cards', () => {
        expect(state({ review: review(['a'], ['a', 'b']) })).toEqual({
            kind: 'due',
            due: 1,
            fresh: 2,
            session: 3,
        });
    });

    it('says new when nothing is due', () => {
        expect(state({ review: review([], ['a']) })).toEqual({
            kind: 'new',
            fresh: 3,
            session: 3,
        });
    });

    it('counts every new card, but caps the session at the limit', () => {
        expect(state({ review: review(['a'], ['a']), newLimit: 2 })).toEqual({
            kind: 'due',
            due: 1,
            fresh: 3,
            session: 3,
        });
    });

    it('is done with the earliest day cards come back', () => {
        const soon = new Date(2026, 9, 2, 9).toISOString();
        const sameDay = new Date(2026, 9, 2, 20).toISOString();
        const later = new Date(2026, 9, 5, 9).toISOString();
        expect(
            state({
                review: review([], ALL_STUDIED, [
                    ['a', later],
                    ['b', sameDay],
                    ['c', soon],
                ]),
            })
        ).toMatchObject({ kind: 'done', next: { count: 2 } });
    });

    it('is done with no next day when nothing is scheduled', () => {
        expect(state({ review: review([], ALL_STUDIED) })).toEqual({
            kind: 'done',
            next: null,
        });
    });

    it('counts only the cards of the tab', () => {
        const all = review(['a', 'b', 'c'], ALL_STUDIED);
        expect(
            state({ cardFilter: { kind: 'starred' }, review: all })
        ).toMatchObject({ due: 1, session: 1 });
        expect(
            state({
                cardFilter: { kind: 'category', category: 'Verbs' },
                review: all,
            })
        ).toMatchObject({ due: 1, session: 1 });
    });

    it('tells an empty tab from an empty set', () => {
        expect(
            state({ cards: [card('x')], cardFilter: { kind: 'starred' } })
        ).toEqual({ kind: 'empty-tab', tab: 'starred' });
        expect(
            state({ cardFilter: { kind: 'category', category: 'None' } })
        ).toEqual({ kind: 'empty-tab', tab: 'category' });
        expect(state({ cards: [], cardFilter: { kind: 'starred' } })).toEqual({
            kind: 'empty-set',
        });
    });

    it('only calls a set empty once it has loaded', () => {
        expect(state({ isSetLoading: true, cards: [] })).toEqual({
            kind: 'loading',
        });
    });

    it('passes on counts that are loading or failed, unless there are no cards', () => {
        for (const review of ['loading', 'failed'] as const) {
            expect(state({ review })).toEqual({ kind: review });
            expect(state({ review, cards: [] }).kind).toBe('empty-set');
        }
    });

    it('offers what is left of an open session', () => {
        const session = {
            cards: CARDS.slice(0, 3),
            answers: [{ cardUUID: 'a', quality: 3 }],
        } as unknown as StudySessionState;
        const result = state({
            review: review(['b', 'c'], ALL_STUDIED),
            session,
        });
        expect(result).toMatchObject({ kind: 'due', due: 2, session: 2 });
    });
});
