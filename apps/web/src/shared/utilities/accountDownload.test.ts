import { describe, expect, it } from 'vite-plus/test';
import { readAccountDownload } from './accountDownload';

const CARD_ID = '00000000-0000-4000-8000-000000000000';

const card = (rest: Record<string, unknown> = {}) => ({
    term: 'DNA',
    definition: 'acid',
    cardUUID: CARD_ID,
    categories: ['Cells'],
    files: [],
    notes: [],
    important: true,
    ...rest,
});
const file = (association: string) => ({
    association,
    key: `someone/${association}.png`,
    name: 'a.png',
    signedURL: '/api/files/someone/a.png',
    size: 1,
});
const metadata = {
    backgroundColorVisible: true,
    cardIndexVisible: true,
    customLabelTerminology: '',
    customTerminology: '',
    labelTerminology: 'Label',
    notesDrawerInitial: 'closed',
    notesDrawerPosition: 'right',
    printConfig: {
        layout: 'grid',
        includeNotes: false,
        includeFiles: true,
        includeCategories: true,
        showColors: true,
        importantOnly: false,
    },
    publiclyViewable: true,
    terminology: 'Word',
    textColorVisible: false,
    viewSetLayout: 'grid',
};
const studyset = (rest: Record<string, unknown> = {}) => ({
    studysetUUID: CARD_ID,
    title: ' Biology ',
    description: 'Unit 1',
    favorited: true,
    cards: [card()],
    categories: ['Unused', 'Cells'],
    labels: ['School'],
    metadata,
    ...rest,
});
const download = (rest: Record<string, unknown> = {}) =>
    JSON.stringify({
        format: 'quizaroni-user-data',
        version: 1,
        user: { email: 'a@example.com' },
        ...rest,
    });
const read = (...studysets: unknown[]) =>
    readAccountDownload(download({ studysets }))!;

describe('readAccountDownload', () => {
    it.each([
        ['a list of cards', JSON.stringify([card()])],
        ['a set download', JSON.stringify({ cards: [card()] })],
        ['invalid JSON', '{"format":"quizaroni-user-data"'],
        [
            'a card that mentions the format',
            JSON.stringify([card({ term: 'quizaroni-user-data' })]),
        ],
        ['text that is only the format', '"quizaroni-user-data"'],
        ['nothing', ''],
    ])('is null for %s', (_name, text) => {
        expect(readAccountDownload(text)).toBeNull();
    });

    it('tells a download without sets from one with none', () => {
        expect(readAccountDownload(download())).toEqual({
            sets: null,
            emptySets: 0,
        });
        expect(read()).toEqual({ sets: [], emptySets: 0 });
    });

    it('keeps what the set had, except that it was published', () => {
        const { publiclyViewable: _, ...kept } = metadata;
        const { sets } = read(studyset());
        expect(sets).toHaveLength(1);
        expect(sets![0]).toMatchObject({
            title: 'Biology',
            categories: ['Unused', 'Cells'],
            fileCounts: [0],
        });
        expect(sets![0]!.details).toEqual({
            labels: ['School'],
            description: 'Unit 1',
            favorited: true,
            metadata: kept,
        });
        expect(sets![0]!.cards[0]).toMatchObject({
            term: 'DNA',
            definition: 'acid',
            categories: ['Cells'],
            important: true,
        });
    });

    it('keeps textbook credits, without any that are not real ones', () => {
        const credit = {
            provider: 'openstax',
            title: 'Biology 2e',
            license: 'CC BY-NC-SA 4.0',
            licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
            url: 'https://openstax.org/books/biology-2e/pages/1-introduction',
        };
        const { sets } = read({
            ...studyset(),
            credits: [credit, { ...credit, url: 'https://example.com/' }],
        });
        expect(sets![0]!.details.credits).toEqual([credit]);
    });

    it('restores a setting saved as null as its default, and keeps unknown ones (#197)', () => {
        const { sets } = read(
            studyset({
                metadata: {
                    ...metadata,
                    cardCountVisible: null,
                    notesDrawerPosition: null,
                    viewSetLayout: null,
                    fromNewerVersion: 'kept',
                },
            })
        );
        const restored = JSON.parse(JSON.stringify(sets![0]!.details.metadata));
        expect(restored).toMatchObject({
            cardCountVisible: true,
            notesDrawerPosition: 'right',
            fromNewerVersion: 'kept',
        });
        expect(restored).not.toHaveProperty('viewSetLayout');
        expect(restored).not.toHaveProperty('publiclyViewable');
    });

    it('gives cards fresh IDs and counts the files it drops', () => {
        const { sets } = read(
            studyset({
                cards: [
                    card({ files: [file('term'), file('definition')] }),
                    card({ files: [file('term')] }),
                    card(),
                ],
            })
        );
        const { cards, fileCounts } = sets![0]!;
        expect(fileCounts).toEqual([2, 1, 0]);
        expect(cards.map((c) => c.files)).toEqual([[], [], []]);
        expect(new Set(cards.map((c) => c.cardUUID)).size).toBe(3);
        expect(cards.map((c) => c.cardUUID)).not.toContain(CARD_ID);
    });

    it('keeps cards with an empty side', () => {
        const { sets } = read(
            studyset({
                cards: [
                    card({ definition: '' }),
                    card({ term: '', definition: '', files: [file('term')] }),
                ],
            })
        );
        expect(sets![0]!.cards.map((c) => [c.term, c.definition])).toEqual([
            ['DNA', ''],
            ['', ''],
        ]);
    });

    it('counts the sets without cards instead of listing them', () => {
        const { sets, emptySets } = read(studyset({ cards: [] }), studyset());
        expect(sets).toHaveLength(1);
        expect(emptySets).toBe(1);
    });

    it('copes with values of the wrong type', () => {
        const { sets, emptySets } = read(
            null,
            'set',
            [],
            studyset({ cards: 'none' }),
            studyset({ cards: [null, 'card', [card()]] }),
            {
                title: 7,
                description: 7,
                favorited: 'yes',
                categories: ['Cells', 7],
                labels: 'School',
                metadata: { terminology: 7 },
                cards: [{ term: 7, files: 'none', notes: null }],
            }
        );
        expect(emptySets).toBe(2);
        expect(sets).toEqual([
            {
                title: '',
                categories: ['Cells'],
                details: { labels: [] },
                fileCounts: [0],
                cards: [
                    expect.objectContaining({
                        term: '',
                        definition: '',
                        files: [],
                        notes: [],
                    }),
                ],
            },
        ]);
    });
});
