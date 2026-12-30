import { describe, expect, it } from 'vite-plus/test';
import { MAX_STUDYSET_BYTES } from '@quizaroni/shared-types';
import type { Card } from 'shared/types';
import { cardMediaBytes } from './ankiMedia';
import { cardMedia } from '../../testing/ankiPackage';
import {
    jsonBytes,
    mergeDeckGroups,
    planDeckSets,
    planSets,
    setCategories,
    splitCards,
    withMedia,
    withProgress,
} from './importSets';
import { newProgress } from './srs';

const card = (term: string, rest: Partial<Card> = {}): Card => ({
    term,
    definition: 'd',
    cardUUID: '00000000-0000-4000-8000-000000000000',
    categories: [],
    files: [],
    notes: [],
    important: false,
    ...rest,
});

// A card whose JSON, with its comma, is exactly `bytes` long.
const sized = (bytes: number, categories: string[] = []): Card => {
    const base = jsonBytes(card('', { categories })) + 1;
    return card('x'.repeat(bytes - base), { categories });
};

const bytesOf = (cards: Card[]) =>
    cards.reduce((sum, c) => sum + jsonBytes(c) + 1, 0);
const partTitle = (part: number, total: number) => `T (${part} of ${total})`;

describe('withProgress', () => {
    it('takes only the schedules of its own cards', () => {
        const progress = new Map(['a', 'c'].map((id) => [id, newProgress(id)]));
        const cards = ['a', 'b'].map((id) => card(id, { cardUUID: id }));
        const set = { title: 'T', cards, categories: [] };
        expect(withProgress(set, progress)).toEqual({
            ...set,
            progress: [progress.get('a')],
        });
    });
});

describe('splitCards', () => {
    it('keeps every card once and in order, each part within the budget', () => {
        const cards = Array.from({ length: 100 }, (_, i) => sized(200 + i));
        const { parts, tooLarge } = splitCards(cards, 5_000);

        expect(parts.length).toBeGreaterThan(1);
        expect(parts.flat()).toEqual(cards);
        expect(tooLarge).toEqual([]);
        for (const part of parts) {
            expect(bytesOf(part)).toBeLessThanOrEqual(5_000);
        }
    });

    it('evens out the parts instead of leaving a few cards over', () => {
        const cards = Array.from({ length: 21 }, () => sized(500));
        // Ten fit, so packing greedily would leave one alone.
        const { parts } = splitCards(cards, 5_000);
        expect(parts.map((part) => part.length)).toEqual([7, 7, 7]);
    });

    it('evens out around one very large card', () => {
        const cards = [
            sized(300_000),
            ...Array.from({ length: 505 }, () => sized(200)),
        ];
        const { parts } = splitCards(cards, 400_000);
        expect(parts.map(bytesOf)).toEqual([300_000, 101_000]);
    });

    it('counts categories once per part, without adding a part', () => {
        const category = 'c'.repeat(997); // 1,000 with quotes and comma
        const cards = Array.from({ length: 8 }, () => {
            const base = sized(2_000, [category]);
            return base;
        });
        // 4 cards and the shared category are exactly 9,000.
        const { parts } = splitCards(cards, 9_000);
        expect(parts.map((part) => part.length)).toEqual([4, 4]);
        expect(splitCards(cards, 8_999).parts).toHaveLength(3);
    });

    it('measures text in UTF-8 bytes, not characters', () => {
        const cards = [card('日本語'.repeat(400)), card('🎉'.repeat(900))];
        expect(splitCards(cards, 3_900).parts).toHaveLength(2);
        expect(splitCards(cards, bytesOf(cards)).parts).toHaveLength(1);
    });

    it('sets aside a card that is over the budget on its own', () => {
        const small = [sized(200), sized(200)];
        const giant = sized(6_000);
        const { parts, tooLarge } = splitCards(
            [small[0]!, giant, small[1]!],
            5_000
        );
        expect(parts).toEqual([small]);
        expect(tooLarge).toEqual([giant]);
    });
});

describe('setCategories', () => {
    it('lists each category once, without blanks or the built-in tabs', () => {
        expect(
            setCategories([
                card('a', { categories: ['Bio', 'All', ' '] }),
                card('b', { categories: ['Important', 'Bio', 'bio', ''] }),
            ])
        ).toEqual(['Bio', 'bio']);
    });
});

describe('planSets', () => {
    it('makes one set with the title as it is', () => {
        const cards = [card('a'), card('b')];
        expect(planSets('T', cards, partTitle)).toEqual({
            sets: [{ title: 'T', cards, categories: [] }],
            tooLarge: [],
        });
    });

    it('numbers the parts of a deck over the limit, each with its own categories', () => {
        const cards = Array.from({ length: 600 }, (_, i) =>
            sized(1_000, [i < 300 ? 'first' : 'second'])
        );
        const { sets } = planSets('T', cards, partTitle);
        expect(sets.map((set) => set.title)).toEqual([
            'T (1 of 2)',
            'T (2 of 2)',
        ]);
        expect(sets.map((set) => set.categories)).toEqual([
            ['first'],
            ['second'],
        ]);
        for (const set of sets) {
            expect(jsonBytes(set)).toBeLessThan(MAX_STUDYSET_BYTES);
        }
    });

    it('keeps the stored categories in order, with the unused ones', () => {
        const { sets } = planSets(
            'T',
            [card('a', { categories: ['Bio', 'New'] })],
            partTitle,
            { categories: ['Unused', 'Bio'] }
        );
        expect(sets[0]?.categories).toEqual(['Unused', 'Bio', 'New']);
    });

    it('gives every numbered part what the set keeps, within the limit', () => {
        const details = {
            labels: ['School'],
            description: 'x'.repeat(100_000),
            favorited: true,
        };
        const cards = Array.from({ length: 380 }, () => sized(1_000));
        expect(planSets('T', cards, partTitle).sets).toHaveLength(1);

        const { sets } = planSets('T', cards, partTitle, {
            categories: ['Unused'],
            details,
        });
        expect(sets).toHaveLength(2);
        for (const set of sets) {
            expect(set.details).toEqual(details);
            expect(set.categories).toEqual(['Unused']);
            expect(jsonBytes(set)).toBeLessThan(MAX_STUDYSET_BYTES);
        }
    });

    it('has room for no card when the details fill the whole set', () => {
        const cards = [card('a'), card('b')];
        expect(
            planSets('T', cards, partTitle, {
                details: {
                    labels: [],
                    description: 'x'.repeat(MAX_STUDYSET_BYTES),
                },
            })
        ).toEqual({ sets: [], tooLarge: cards });
    });

    it('plans nothing when there are no cards', () => {
        expect(planSets('T', [], partTitle)).toEqual({
            sets: [],
            tooLarge: [],
        });
    });
});

describe('planDeckSets', () => {
    it('plans each deck under its own title, numbering a deck over the limit', () => {
        const small = card('a');
        const big = Array.from({ length: 600 }, () => sized(1_000));
        const huge = sized(MAX_STUDYSET_BYTES);
        const { sets, tooLarge } = planDeckSets(
            [
                { title: 'A', cards: [small, huge] },
                { title: 'B', cards: big },
            ],
            (title, part, total) => `${title} (${part} of ${total})`
        );
        expect(sets.map((set) => set.title)).toEqual([
            'A',
            'B (1 of 2)',
            'B (2 of 2)',
        ]);
        expect(sets[0]?.cards).toEqual([small]);
        expect(tooLarge).toEqual([huge]);
        expect(sets[0]).not.toHaveProperty('source');
        expect(sets[0]).not.toHaveProperty('details');
    });

    it('carries what a restored set keeps to each of its parts', () => {
        const details = { labels: ['School'] };
        const { sets } = planDeckSets(
            [
                {
                    title: 'A',
                    cards: Array.from({ length: 600 }, () => sized(1_000)),
                    categories: ['Bio'],
                    details,
                    source: 3,
                },
            ],
            (title, part, total) => `${title} (${part} of ${total})`
        );
        expect(sets).toHaveLength(2);
        for (const set of sets) {
            expect(set).toMatchObject({
                categories: ['Bio'],
                details,
                source: 3,
            });
        }
    });
});

describe('mergeDeckGroups', () => {
    it('keeps one copy of a card repeated in a later deck', () => {
        const first = card('Hola', { definition: 'hello' });
        const repeat = card('hola', { definition: 'Hello ' });
        const other = card('perro', { definition: 'dog' });
        expect(
            mergeDeckGroups([
                { title: 'A', cards: [first] },
                { title: 'B', cards: [repeat, other] },
            ])
        ).toEqual([first, other]);
    });

    it('keeps a repeat within one deck', () => {
        const a = card('x', { definition: 'y' });
        const b = card('x', { definition: 'y' });
        expect(mergeDeckGroups([{ title: 'A', cards: [a, b] }])).toEqual([
            a,
            b,
        ]);
    });

    it('keeps a card that only shares its term with another deck', () => {
        const a = card('banco', { definition: 'bank' });
        const b = card('banco', { definition: 'bench' });
        expect(
            mergeDeckGroups([
                { title: 'A', cards: [a] },
                { title: 'B', cards: [b] },
            ])
        ).toEqual([a, b]);
    });

    it('tells cards with the same text apart by their pictures', () => {
        const [a, b, c] = ['a', 'b', 'c'].map((cardUUID) =>
            card('Name it', { cardUUID })
        ) as [Card, Card, Card];
        const files = new Map([
            ['a', cardMedia('term', 'cat.png')],
            ['b', cardMedia('term', 'dog.png')],
            ['c', cardMedia('term', 'cat.png')],
        ]);
        expect(
            mergeDeckGroups(
                [
                    { title: 'A', cards: [a] },
                    { title: 'B', cards: [b, c] },
                ],
                files
            )
        ).toEqual([a, b]);
    });
});

describe('sets with media', () => {
    // 2,000 cards of about 150 bytes: one set as text, more with files.
    const cards = Array.from({ length: 2000 }, (_, i) =>
        card(`${i}`, { cardUUID: `card-${i}` })
    );
    const files = new Map(
        cards.map((c) => [c.cardUUID, cardMedia('term', `${c.term}.png`)])
    );
    const plan = (extra?: (c: Card) => number) =>
        planSets('Deck', cards, partTitle, {}, extra).sets;

    it('leaves room for the files when it splits a deck', () => {
        expect(plan()).toHaveLength(1);
        const extra = (c: Card) => cardMediaBytes(files.get(c.cardUUID) ?? []);
        const sets = plan(extra);
        expect(sets.length).toBeGreaterThan(1);
        sets.forEach((set) =>
            expect(
                bytesOf(set.cards) +
                    set.cards.reduce((sum, c) => sum + extra(c), 0)
            ).toBeLessThan(MAX_STUDYSET_BYTES)
        );
        expect(sets.flatMap((set) => set.cards)).toEqual(cards);
    });

    it("gives each set only its own cards' files", () => {
        const [a, b] = [
            card('Cat', { cardUUID: 'a' }),
            card('', { cardUUID: 'b', definition: '' }),
        ];
        const skipped = ['a', 'b', null].map((cardUUID) => ({
            cardUUID,
            label: '',
            files: [],
        }));
        const media = {
            files: new Map([
                ['a', cardMedia('term', 'a.png', 'a2.png')],
                ['b', cardMedia('definition', 'b.png')],
            ]),
            skipped,
        };
        const planned = [a!, b!].map((c) =>
            withMedia({ title: 'T', cards: [c], categories: [] }, media)
        );
        expect(
            planned.map((set) =>
                set.media!.map(({ cardUUID, label, side, file }) => [
                    cardUUID,
                    label,
                    side,
                    file.name,
                ])
            )
        ).toEqual([
            [
                ['a', 'Cat', 'term', 'a.png'],
                ['a', 'Cat', 'term', 'a2.png'],
            ],
            [['b', 'b.png', 'definition', 'b.png']],
        ]);
        expect(planned.map((set) => set.skippedMedia)).toEqual([
            [skipped[0]],
            [skipped[1]],
        ]);
    });
});
