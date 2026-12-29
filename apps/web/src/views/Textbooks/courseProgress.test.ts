import { describe, expect, it } from 'vite-plus/test';
import type { StudyStats } from 'state/local/repositories';
import { bookCredit } from '../../testing/textbookCredits';
import {
    chapterOf,
    chapterProgress,
    type ChapterProgress,
    courseNext,
    isDone,
    relativeDay,
} from './courseProgress';

const terms = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`);
const chapter = (number: number, title: string, words: string[]) => ({
    number,
    title,
    skipped: 0,
    cards: words.map((term) => ({ term, definition: 'x' })),
});
const book = {
    slug: 'pond-life-2e',
    title: 'Pond Life 2e',
    subject: 'science' as const,
    credit: bookCredit('pond-life-2e', 'Pond Life 2e'),
    chapters: [
        chapter(1, 'Ducks', terms('duck', 10)),
        chapter(2, 'Newts', terms('newt', 10)),
        chapter(3, 'Reeds', terms('reed', 10)),
    ],
};

type BookSet = Parameters<typeof chapterOf>[0];
const makeSet = (
    title: string,
    words: string[],
    extra: Record<string, unknown> = {}
) =>
    ({
        studysetUUID: title,
        title,
        cards: words.map((term, i) => ({ cardUUID: `${title}-${i}`, term })),
        credits: [book.credit],
        metadata: {},
        ...extra,
    }) as unknown as BookSet;
const madeFrom = (slug: string, number: number) => ({
    metadata: { textbook: { slug, chapter: number } },
});

describe('chapterOf', () => {
    it.each([
        [
            'what it was made from, whatever it holds now',
            makeSet('My words', [], madeFrom('pond-life-2e', 2)),
            2,
        ],
        [
            'nothing when it was made from another book',
            makeSet(
                'Pond Life 2e, Ch. 1: Ducks',
                terms('duck', 10),
                madeFrom('shop-sums', 1)
            ),
            undefined,
        ],
        [
            'nothing when the chapter is gone from the book',
            makeSet('Old', [], madeFrom('pond-life-2e', 9)),
            undefined,
        ],
        [
            'its exact title',
            makeSet('Pond Life 2e, Ch. 3: Reeds', [], { credits: undefined }),
            3,
        ],
        ['its cards, once renamed', makeSet('Ducks!', terms('duck', 10)), 1],
        [
            'its cards, with half removed and a few added',
            makeSet('Ducks!', [...terms('duck', 5), 'own']),
            1,
        ],
        [
            'nothing with most of the chapter removed',
            makeSet('Some ducks', terms('duck', 4)),
            undefined,
        ],
        [
            'nothing when two chapters were combined',
            makeSet('Both', [...terms('duck', 10), ...terms('newt', 10)]),
            undefined,
        ],
        [
            'nothing without a credit to the book',
            makeSet('Ducks!', terms('duck', 10), { credits: undefined }),
            undefined,
        ],
    ])('goes by %s', (_name, set, expected) => {
        expect(chapterOf(set, book)).toBe(expected);
    });
});

const stats = (over: Partial<StudyStats>): StudyStats => ({
    studied: 0,
    due: 0,
    lastStudied: null,
    nextReview: null,
    ...over,
});

describe('chapterProgress', () => {
    it('uses the set studied last when a chapter has several', () => {
        const older = makeSet('A', terms('duck', 10));
        const newer = makeSet('B', terms('duck', 8));
        const [ducks, newts] = chapterProgress(
            book,
            [older, newer, makeSet('C', terms('duck', 10))],
            new Map([
                ['A', stats({ studied: 9, lastStudied: '2026-01-01' })],
                ['B', stats({ studied: 2, due: 1, lastStudied: '2026-02-01' })],
            ])
        );
        expect(ducks).toMatchObject({ total: 8, studied: 2, due: 1 });
        expect(ducks!.set).toBe(newer);
        expect(newts).toMatchObject({ total: 10, studied: 0 });
        expect(newts!.set).toBeUndefined();
    });

    it('is done only with every card studied, and never when empty', () => {
        const [ducks] = chapterProgress(book, [], new Map());
        expect(isDone({ ...ducks!, studied: 10 })).toBe(true);
        expect(isDone({ ...ducks!, studied: 9 })).toBe(false);
        expect(isDone({ ...ducks!, total: 0 })).toBe(false);
    });
});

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

describe('courseNext', () => {
    const course = (...states: Partial<StudyStats>[]): ChapterProgress[] =>
        states.map((state, i) => ({
            chapter: book.chapters[i]!,
            total: 10,
            ...stats(state),
        }));
    const summary = (chapters: ChapterProgress[]) => {
        const { next, review, nextReview } = courseNext(chapters);
        return {
            next: next?.progress.chapter.number,
            isStart: next?.isStart,
            review: review?.chapter.number,
            nextReview,
        };
    };

    it('starts with the first chapter', () => {
        expect(summary(course({}, {}, {}))).toEqual({
            next: 1,
            isStart: true,
            review: undefined,
            nextReview: undefined,
        });
    });

    it('stays on the chapter studied last while it has new or due cards', () => {
        expect(
            summary(
                course(
                    { studied: 10, due: 4, lastStudied: '2026-01-01' },
                    { studied: 10, due: 1, lastStudied: '2026-01-02' },
                    {}
                )
            )
        ).toMatchObject({ next: 2, isStart: false, review: 1 });
    });

    it('goes on to the next chapter with new cards, then back to earlier ones', () => {
        const done = { studied: 10, lastStudied: '2026-01-02' };
        expect(
            summary(course({ studied: 3, lastStudied: '2026-01-01' }, done, {}))
                .next
        ).toBe(3);
        expect(
            summary(course({ studied: 3, lastStudied: '2026-01-01' }, {}, done))
                .next
        ).toBe(1);
    });

    it('offers the other chapter with the most due', () => {
        expect(
            summary(
                course(
                    { studied: 10, due: 2, lastStudied: '2026-01-01' },
                    { studied: 10, due: 5, lastStudied: '2026-01-02' },
                    { studied: 1, lastStudied: '2026-01-03' }
                )
            )
        ).toMatchObject({ next: 3, review: 2 });
    });

    it('says when the first card comes back once nothing is left', () => {
        const done = (nextReview: string) => ({
            studied: 10,
            lastStudied: '2026-01-01',
            nextReview,
        });
        expect(
            summary(
                course(
                    done('2026-03-03'),
                    done('2026-03-01'),
                    done('2026-03-02')
                )
            )
        ).toEqual({
            next: undefined,
            isStart: undefined,
            review: undefined,
            nextReview: '2026-03-01',
        });
    });
});
