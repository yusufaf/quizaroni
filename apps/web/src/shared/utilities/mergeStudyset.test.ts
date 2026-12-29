import { describe, expect, it } from 'vite-plus/test';
import type { Card, Note, Studyset, Updates } from 'shared/types';
import { mergeStudysetSave } from './mergeStudyset';

const card = (cardUUID: string, changes: Partial<Card> = {}): Card => ({
    cardUUID,
    term: `term ${cardUUID}`,
    definition: `definition ${cardUUID}`,
    categories: [],
    files: [],
    important: false,
    notes: [],
    ...changes,
});
const cards = (...ids: string[]) => ids.map((id) => card(id));
const set = (changes: Partial<Studyset> = {}) =>
    ({
        studysetUUID: 'set',
        title: 'Title',
        description: 'Description',
        cards: cards('a', 'b'),
        categories: [],
        labels: [],
        ...changes,
    }) as Studyset;
const file = (key: string) => ({ key, name: key }) as Card['files'][number];
const note = (noteUUID: string, text = noteUUID): Note => ({ noteUUID, text });

const ADDED = Array.from({ length: 10 }, (_, i) => `new${i}`);

type Input = {
    base?: Partial<Studyset>;
    mine: Updates;
    theirs?: Partial<Studyset>;
    prefer?: 'mine' | 'theirs';
};
const merge = ({ base, mine, theirs, prefer }: Input) =>
    mergeStudysetSave({
        base: set(base),
        updates: mine,
        current: set({ ...base, ...theirs }),
        prefer,
    });
const ids = (result: ReturnType<typeof merge>) =>
    (result.updates.cards as Card[]).map((c) => c.cardUUID);
const cardIn = (result: ReturnType<typeof merge>, id: string) =>
    (result.updates.cards as Card[]).find((c) => c.cardUUID === id);

describe('mergeStudysetSave: languages', () => {
    const metadata = (termLanguage: string) =>
        ({ termLanguage }) as Studyset['metadata'];
    const languageOf = (result: ReturnType<typeof merge>) =>
        result.updates.metadata.termLanguage;

    it('keeps a language only one side changed', () => {
        const base = { metadata: metadata('es') };
        const mine = { metadata: { termLanguage: 'fr' }, title: 'Mine' };
        const theirs = { title: 'Theirs' };
        for (const prefer of ['mine', 'theirs'] as const) {
            const result = merge({ base, mine, theirs, prefer });
            expect(languageOf(result)).toBe('fr');
        }
    });

    it('takes the preferred one when both changed it', () => {
        const mine = { metadata: { termLanguage: 'fr' } };
        const theirs = { metadata: metadata('de') };
        expect(languageOf(merge({ mine, theirs }))).toBe('fr');
        const result = merge({ mine, theirs, prefer: 'theirs' });
        expect(languageOf(result)).toBe('de');
    });

    it('keeps their languages with their version of the cards', () => {
        const result = merge({
            base: { metadata: metadata('es') },
            mine: {
                metadata: { termLanguage: 'en' },
                cards: [card('a', { term: 'mine' }), card('b')],
            },
            theirs: { cards: [card('a', { term: 'theirs' }), card('b')] },
            prefer: 'theirs',
        });
        expect(languageOf(result)).toBe('es');
    });
});

describe('mergeStudysetSave: cards', () => {
    it('keeps a star and the cards added elsewhere', () => {
        const result = merge({
            mine: { cards: [card('a', { important: true }), card('b')] },
            theirs: { cards: cards('a', 'b', ...ADDED) },
        });
        expect(ids(result)).toEqual(['a', 'b', ...ADDED]);
        expect(cardIn(result, 'a')?.important).toBe(true);
        expect(result.conflicts).toEqual([]);
    });

    it('keeps cards added on both sides', () => {
        const result = merge({
            mine: { cards: cards('a', 'mine', 'b') },
            theirs: { cards: cards('a', 'b', 'theirs') },
        });
        expect(ids(result)).toEqual(['a', 'mine', 'b', 'theirs']);
        expect(result.conflicts).toEqual([]);
    });

    it.each([
        ['untouched', {}],
        ['starred', { important: true }],
        ['put in a category', { categories: ['X'] }],
    ])('a deleted card that was only %s stays deleted', (_name, changes) => {
        const kept = [card('a', changes), card('b')];
        for (const result of [
            merge({ mine: { cards: cards('b') }, theirs: { cards: kept } }),
            merge({ mine: { cards: kept }, theirs: { cards: cards('b') } }),
        ]) {
            expect(ids(result)).toEqual(['b']);
            expect(result.conflicts).toEqual([]);
        }
    });

    it.each([
        ['text', { term: 'edited' }],
        ['colour', { backgroundColor: 'red' }],
        ['file', { files: [file('k')] }],
        ['note', { notes: [note('n')] }],
    ])('asks about a card deleted here whose %s changed there', (_n, change) => {
        const edited = card('a', change);
        const input = {
            mine: { cards: cards('b') },
            theirs: { cards: [edited, card('b')] },
        };
        const mine = merge(input);
        expect(mine.conflicts).toEqual([
            { kind: 'card', cardUUID: 'a', mine: null, theirs: edited },
        ]);
        expect(ids(mine)).toEqual(['b']);
        expect(ids(merge({ ...input, prefer: 'theirs' }))).toEqual(['a', 'b']);
    });

    it('asks about a card edited here and deleted there', () => {
        const edited = card('a', { term: 'edited' });
        const input = {
            mine: { cards: [edited, card('b')] },
            theirs: { cards: cards('b') },
        };
        const mine = merge(input);
        expect(mine.conflicts).toEqual([
            { kind: 'card', cardUUID: 'a', mine: edited, theirs: null },
        ]);
        expect(ids(mine)).toEqual(['a', 'b']);
        expect(ids(merge({ ...input, prefer: 'theirs' }))).toEqual(['b']);
    });

    it('merges different fields of one card', () => {
        const result = merge({
            mine: { cards: [card('a', { term: 'mine' }), card('b')] },
            theirs: {
                cards: [
                    card('a', { definition: 'theirs', textColor: 'red' }),
                    card('b'),
                ],
            },
        });
        expect(cardIn(result, 'a')).toEqual(
            card('a', { term: 'mine', definition: 'theirs', textColor: 'red' })
        );
        expect(result.conflicts).toEqual([]);
    });

    it('asks when both sides changed the same text', () => {
        const mine = card('a', { term: 'mine', important: true });
        const theirs = card('a', { term: 'theirs', notes: [note('n')] });
        const input = {
            mine: { cards: [mine, card('b')] },
            theirs: { cards: [theirs, card('b')] },
        };
        expect(merge(input).conflicts).toEqual([
            { kind: 'card', cardUUID: 'a', mine, theirs },
        ]);
        // The rest of the card merges either way.
        for (const prefer of ['mine', 'theirs'] as const) {
            expect(cardIn(merge({ ...input, prefer }), 'a')).toEqual(
                card('a', {
                    term: prefer,
                    important: true,
                    notes: [note('n')],
                })
            );
        }
    });

    it('takes a whole side for a swap here and a definition edit there', () => {
        const base = { cards: [card('a', { term: 'T', definition: 'D' })] };
        const input = {
            base,
            mine: { cards: [card('a', { term: 'D', definition: 'T' })] },
            theirs: { cards: [card('a', { term: 'T', definition: 'D2' })] },
        };
        expect(merge(input).conflicts).toHaveLength(1);
        expect(cardIn(merge(input), 'a')).toMatchObject({
            term: 'D',
            definition: 'T',
        });
        expect(
            cardIn(merge({ ...input, prefer: 'theirs' }), 'a')
        ).toMatchObject({ term: 'T', definition: 'D2' });
    });

    describe('a swap here', () => {
        const on = (key: string, association: 'term' | 'definition') => ({
            ...file(key),
            association,
        });
        const base = {
            cards: [card('a', { files: [on('pic', 'term')] })],
        };
        const swapped = card('a', {
            term: 'definition a',
            definition: 'term a',
            files: [on('pic', 'definition')],
        });
        const sides = (result: ReturnType<typeof merge>) =>
            cardIn(result, 'a')?.files.map((f) => [f.key, f.association]);

        it('moves a picture added elsewhere though a text was edited since', () => {
            const result = merge({
                base: { cards: [card('a')] },
                mine: {
                    cards: [{ ...swapped, definition: 'fixed', files: [] }],
                },
                theirs: { cards: [card('a', { files: [on('new', 'term')] })] },
            });
            expect(sides(result)).toEqual([['new', 'definition']]);
        });

        it('keeps its pictures though one was added after it', () => {
            const later = on('later', 'term');
            const result = merge({
                base: {
                    cards: [card('a', { files: [on('pic', 'term'), later] })],
                },
                mine: {
                    cards: [
                        { ...swapped, files: [on('pic', 'definition'), later] },
                    ],
                },
                theirs: {
                    cards: [
                        card('a', { files: [on('pic', 'term'), later] }),
                        card('b'),
                    ],
                },
            });
            expect(sides(result)).toEqual([
                ['pic', 'definition'],
                ['later', 'term'],
            ]);
        });

        it.each([
            ['mine', 'definition'],
            ['theirs', 'term'],
        ] as const)(
            'keeps pictures with their text on a card with no base: %s',
            (prefer, side) => {
                const result = merge({
                    base: { cards: [] },
                    mine: { cards: [swapped] },
                    theirs: base,
                    prefer,
                });
                expect(sides(result)).toEqual([['pic', side]]);
            }
        );

        it('moves a picture added to the same card elsewhere', () => {
            const result = merge({
                base,
                mine: { cards: [swapped] },
                theirs: {
                    cards: [
                        card('a', {
                            files: [on('pic', 'term'), on('new', 'term')],
                        }),
                    ],
                },
            });
            expect(result.conflicts).toEqual([]);
            expect(cardIn(result, 'a')?.term).toBe('definition a');
            expect(sides(result)).toEqual([
                ['pic', 'definition'],
                ['new', 'definition'],
            ]);
        });

        it.each([
            ['mine', 'definition a', 'definition'],
            ['theirs', 'edited', 'term'],
        ] as const)(
            'keeps pictures with the text of the side picked: %s',
            (prefer, term, side) => {
                const result = merge({
                    base,
                    mine: { cards: [swapped] },
                    theirs: {
                        cards: [
                            card('a', {
                                term: 'edited',
                                files: [on('pic', 'term')],
                            }),
                        ],
                    },
                    prefer,
                });
                expect(cardIn(result, 'a')?.term).toBe(term);
                expect(sides(result)).toEqual([['pic', side]]);
            }
        );
    });

    it('sees no overlap in the same edit on both sides', () => {
        const edited = [card('a', { term: 'same' }), card('b'), card('c')];
        const result = merge({
            mine: { cards: edited },
            theirs: { cards: edited },
        });
        expect(result).toEqual({ updates: { cards: edited }, conflicts: [] });
    });

    it('treats a reset colour and no colour as the same', () => {
        const result = merge({
            base: { cards: [card('a', { textColor: 'red' })] },
            mine: { cards: [card('a', { textColor: '' })] },
            theirs: { cards: [card('a')] },
        });
        expect(result.conflicts).toEqual([]);
        expect(cardIn(result, 'a')?.textColor ?? '').toBe('');
    });

    it('keeps one copy of a new card both sides hold, and asks if it differs', () => {
        const input = {
            mine: { cards: [...cards('a', 'b'), card('n', { term: 'mine' })] },
            theirs: {
                cards: [...cards('a', 'b'), card('n', { term: 'theirs' })],
            },
        };
        const result = merge(input);
        expect(ids(result)).toEqual(['a', 'b', 'n']);
        expect(result.conflicts).toMatchObject([
            { kind: 'card', cardUUID: 'n' },
        ]);
        expect(
            cardIn(merge({ ...input, prefer: 'theirs' }), 'n')?.term
        ).toBe('theirs');
    });

    it('merges files and notes one by one, whatever their key order', () => {
        const base = {
            cards: [
                card('a', {
                    files: [file('gone'), file('kept')],
                    notes: [note('n1'), note('n2')],
                }),
            ],
        };
        const result = merge({
            base,
            mine: {
                cards: [
                    card('a', {
                        files: [file('kept'), file('mine')],
                        notes: [note('n1'), note('n2')],
                    }),
                ],
            },
            theirs: {
                cards: [
                    card('a', {
                        files: [
                            file('gone'),
                            { name: 'kept', key: 'kept' } as Card['files'][0],
                            file('theirs'),
                        ],
                        notes: [note('n1', 'edited there'), note('n2')],
                    }),
                ],
            },
        });
        const merged = cardIn(result, 'a');
        expect(merged?.files.map((f) => f.key)).toEqual([
            'kept',
            'theirs',
            'mine',
        ]);
        expect(merged?.notes.map((n) => n.text)).toEqual([
            'edited there',
            'n2',
        ]);
        expect(result.conflicts).toEqual([]);
    });
});

describe('mergeStudysetSave: order', () => {
    it('keeps a reorder here and the cards added elsewhere', () => {
        const result = merge({
            mine: { cards: cards('b', 'a') },
            theirs: { cards: cards('a', 'b', ...ADDED) },
        });
        expect(ids(result)).toEqual(['b', ...ADDED, 'a']);
        expect(result.conflicts).toEqual([]);
    });

    it('takes a reorder made elsewhere', () => {
        const result = merge({
            mine: { cards: [card('a', { important: true }), card('b')] },
            theirs: { cards: cards('b', 'a') },
        });
        expect(ids(result)).toEqual(['b', 'a']);
        expect(result.conflicts).toEqual([]);
    });

    it('asks when both sides moved cards to different orders', () => {
        const input = {
            base: { cards: cards('a', 'b', 'c') },
            mine: { cards: cards('c', 'mine', 'a', 'b') },
            theirs: { cards: cards('b', 'a', 'c', 'theirs') },
        };
        const mine = merge(input);
        expect(mine.conflicts).toEqual([{ kind: 'order' }]);
        expect(ids(mine)).toEqual(['c', 'theirs', 'mine', 'a', 'b']);
        const theirs = merge({ ...input, prefer: 'theirs' });
        expect(theirs.conflicts).toEqual([{ kind: 'order' }]);
        expect(ids(theirs)).toEqual(['b', 'a', 'c', 'mine', 'theirs']);
    });

    it.each([
        ['the same reorder', cards('b', 'a', 'c')],
        ['cards only added and deleted', cards('new', 'a', 'c')],
        ['nothing', cards('a', 'b', 'c')],
    ])('does not ask for a reorder here against %s there', (_n, theirs) => {
        const result = merge({
            base: { cards: cards('a', 'b', 'c') },
            mine: { cards: cards('b', 'a', 'c') },
            theirs: { cards: theirs },
        });
        expect(result.conflicts).toEqual([]);
    });

    it('keeps appended cards last when the last card was deleted there', () => {
        const result = merge({
            base: { cards: cards('a', 'b', 'c') },
            mine: { cards: cards('a', 'b', 'c', 'n1', 'n2') },
            theirs: { cards: cards('a', 'b') },
        });
        expect(ids(result)).toEqual(['a', 'b', 'n1', 'n2']);
    });

    it('keeps the place of a card whose first save got no response', () => {
        const result = merge({
            mine: { cards: cards('n', 'a', 'b') },
            theirs: { cards: cards('a', 'b', 'n') },
        });
        expect(ids(result)).toEqual(['n', 'a', 'b']);
        expect(result.conflicts).toEqual([]);
    });
});

describe('mergeStudysetSave: set fields', () => {
    it('merges fields only one side changed and leaves out the others', () => {
        const result = merge({
            mine: { title: 'Mine', description: 'Description' },
            theirs: { description: 'Theirs', cards: cards('a') },
        });
        expect(result).toEqual({
            updates: { title: 'Mine', description: 'Theirs' },
            conflicts: [],
        });
    });

    it('asks when both sides changed the title', () => {
        const input = { mine: { title: 'Mine' }, theirs: { title: 'Theirs' } };
        expect(merge(input)).toEqual({
            updates: { title: 'Mine' },
            conflicts: [
                { kind: 'field', field: 'title', mine: 'Mine', theirs: 'Theirs' },
            ],
        });
        expect(merge({ ...input, prefer: 'theirs' }).updates.title).toBe(
            'Theirs'
        );
    });

    it('merges labels and categories name by name', () => {
        const names = { labels: ['a', 'b'], categories: ['a', 'b'] };
        const result = merge({
            base: names,
            mine: { labels: ['b', 'mine'], categories: ['b', 'mine'] },
            theirs: {
                labels: ['a', 'b', 'theirs'],
                categories: ['a', 'b', 'theirs'],
            },
        });
        expect(result.updates).toEqual({
            labels: ['b', 'theirs', 'mine'],
            categories: ['b', 'theirs', 'mine'],
        });
    });

    it('keeps an old category name while cards added there use it', () => {
        const result = merge({
            base: {
                categories: ['Old'],
                cards: [card('a', { categories: ['Old'] })],
            },
            mine: {
                categories: ['New'],
                cards: [card('a', { categories: ['New'] })],
            },
            theirs: {
                cards: [
                    card('a', { categories: ['Old'] }),
                    card('b', { categories: ['Old'] }),
                ],
            },
        });
        expect(result.updates.categories).toEqual(['New', 'Old']);
    });

    it('lists a category deleted there that a card here now uses', () => {
        const result = merge({
            base: { categories: ['X', 'Y'] },
            mine: { cards: [card('a', { categories: ['X'] }), card('b')] },
            theirs: { categories: ['Y'] },
        });
        expect(result.updates.categories).toEqual(['Y', 'X']);
    });

    it('checks the current cards when only categories are saved', () => {
        const result = merge({
            base: { categories: ['X'] },
            mine: { categories: [] },
            theirs: {
                categories: ['X'],
                cards: [card('a', { categories: ['X'] })],
            },
        });
        expect(result.updates).toEqual({ categories: ['X'] });
    });

    // Saving in an editor whose set never loaded.
    it('asks, and deletes nothing, without a base to compare with', () => {
        const current = set({ title: 'Stored' });
        const result = mergeStudysetSave({
            base: {} as Studyset,
            updates: { title: 'Typed', cards: cards('blank') },
            current,
        });
        expect(result.conflicts).toEqual([
            { kind: 'field', field: 'title', mine: 'Typed', theirs: 'Stored' },
        ]);
        expect(ids(result)).toEqual(['blank', 'a', 'b']);
    });

    it('passes a save without content through', () => {
        const updates = { lastViewed: 'now', metadata: { cardCountVisible: true } };
        const result = merge({
            base: { categories: ['X'] },
            mine: updates,
            theirs: {
                categories: [],
                cards: [card('a', { categories: ['X'] })],
            },
        });
        expect(result).toEqual({ updates, conflicts: [] });
    });
});

it('never loses or doubles a card in random merges', () => {
    let seed = 610;
    const random = (n: number) => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return Math.floor((seed / 2147483648) * n);
    };
    const edit = (from: Card[], side: string) => {
        const next = from.filter(() => random(5) > 0);
        for (let i = random(3); i > 0; i--) {
            next.splice(random(next.length + 1), 0, card(`${side}${i}`));
        }
        if (random(2)) next.sort(() => random(3) - 1);
        return next.map((c) => (random(4) ? c : { ...c, term: side }));
    };
    for (let round = 0; round < 500; round++) {
        const base = cards('a', 'b', 'c', 'd', 'e');
        const mine = edit(base, 'mine');
        const theirs = edit(base, 'theirs');
        const result = merge({
            base: { cards: base },
            mine: { cards: mine },
            theirs: { cards: theirs },
            prefer: random(2) ? 'mine' : 'theirs',
        });
        const merged = ids(result);
        expect(new Set(merged).size).toBe(merged.length);
        const known = new Set(base.map((c) => c.cardUUID));
        for (const c of [...mine, ...theirs]) {
            const heldByBoth =
                mine.some((m) => m.cardUUID === c.cardUUID) &&
                theirs.some((t) => t.cardUUID === c.cardUUID);
            if (heldByBoth || !known.has(c.cardUUID)) {
                expect(merged).toContain(c.cardUUID);
            }
        }
    }
});
