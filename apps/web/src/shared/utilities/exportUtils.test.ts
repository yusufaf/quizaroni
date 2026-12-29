import { describe, expect, it } from 'vite-plus/test';
import { Card } from 'shared/types';
import { bookCredits } from '../../testing/textbookCredits';
import { buildStudysetCSV, buildStudysetJSON } from './exportUtils';
import { parseCsvCards, processImportedCards } from './importUtils';

const cards: Card[] = [
    {
        term: 'bonjour',
        definition: 'hello',
        cardUUID: 'card-1',
        categories: ['greetings', 'french'],
        files: [],
        notes: [{ text: 'Used before evening', noteUUID: 'note-1' }],
        important: true,
        backgroundColor: '#112233',
        textColor: '#ffffff',
    },
    {
        term: 'merci',
        definition: 'thank you',
        cardUUID: 'card-2',
        categories: [],
        files: [],
        notes: [],
        important: false,
    },
];

const metadata = {
    title: 'French',
    description: 'Basics',
    label: 'language',
    downloadedOn: '12/18/2026 10:00:00 AM',
};

describe('buildStudysetJSON', () => {
    it('keeps the languages through an export and import', () => {
        const languages = { termLanguage: 'es', definitionLanguage: 'en' };
        const json = buildStudysetJSON(cards, {
            includeNotes: false,
            languages,
        });
        expect(processImportedCards(json).languages).toEqual(languages);
    });

    it('round-trips every card field but the IDs through the importer', () => {
        const json = buildStudysetJSON(cards, { includeNotes: true, metadata });
        const { cards: imported, error } = processImportedCards(json);

        expect(error).toBeNull();
        expect(imported).toHaveLength(2);
        imported.forEach((card, index) => {
            const source = cards[index] as Card;
            expect(card).toEqual({
                ...source,
                cardUUID: expect.any(String),
                notes: source.notes.map((note) => ({
                    ...note,
                    noteUUID: expect.any(String),
                })),
            });
            expect(card.cardUUID).not.toBe(source.cardUUID);
            expect(card.notes.map((note) => note.noteUUID)).not.toContain(
                'note-1'
            );
        });
    });

    it('keys cards by position and writes the metadata', () => {
        const file = JSON.parse(
            buildStudysetJSON(cards, { includeNotes: false, metadata })
        );
        expect(Object.keys(file.cards)).toEqual(['Card 1', 'Card 2']);
        expect(file.metadata).toEqual(metadata);
    });

    it('leaves out notes and metadata that were not asked for', () => {
        const file = JSON.parse(
            buildStudysetJSON(cards, { includeNotes: false })
        );
        expect(Object.keys(file)).toEqual(['cards']);
        expect(file.cards['Card 1']).not.toHaveProperty('notes');
    });

    it('leaves images and the source cardUUID out of the file', () => {
        const file = JSON.parse(
            buildStudysetJSON(cards, { includeNotes: true })
        );
        expect(file.cards['Card 1']).not.toHaveProperty('files');
        expect(file.cards['Card 1']).not.toHaveProperty('cardUUID');
    });
});

describe('buildStudysetCSV', () => {
    const awkward: [string, string][] = [
        ['Paris', 'Capital of France, on the Seine'],
        ['foot', '12" to a foot'],
        ['haiku', 'first line\nsecond line\r\nthird line'],
        ['"quoted"', '"all of it", even this'],
        ['-ar', '=1+1'],
        ['semi;colon', 'tab\there'],
    ];
    const awkwardCards = awkward.map(
        ([term, definition], index): Card => ({
            term,
            definition,
            cardUUID: `card-${index}`,
            categories: [],
            files: [],
            notes: [{ text: 'a, "b"\nc', noteUUID: `note-${index}` }],
            important: false,
        })
    );
    const awkwardMetadata = {
        title: 'Odds, "ends"',
        description: 'Two\nlines, here',
        label: 'one, two',
        downloadedOn: '12/18/2026 10:00:00 AM',
    };

    it.each([
        { includeNotes: false, metadata: undefined },
        { includeNotes: true, metadata: undefined },
        { includeNotes: false, metadata: awkwardMetadata },
        { includeNotes: true, metadata: awkwardMetadata },
    ])('comes back unchanged through the importer: %o', (options) => {
        const result = parseCsvCards(buildStudysetCSV(awkwardCards, options));

        expect(result.error).toBeNull();
        expect(result.rowErrors).toEqual([]);
        expect(
            result.cards.map((card) => [card.term, card.definition])
        ).toEqual(awkward);
    });

    it('leaves plain cells unquoted', () => {
        expect(buildStudysetCSV(cards, { includeNotes: false })).toBe(
            'Term, Definition\nbonjour,hello\nmerci,thank you'
        );
    });
});

describe('textbook credits', () => {
    const credits = bookCredits(2);

    it.each([undefined, metadata])(
        'come back through the importers with metadata %o',
        (details) => {
            const options = { includeNotes: true, metadata: details, credits };
            const json = processImportedCards(buildStudysetJSON(cards, options));
            expect(json.credits).toEqual(credits);
            const csv = parseCsvCards(buildStudysetCSV(cards, options));
            expect(csv.credits).toEqual(credits);
            expect(csv.rowErrors).toEqual([]);
            expect(csv.cards.map((card) => card.definition)).toEqual([
                'hello',
                'thank you',
            ]);
        }
    );

    it('are not read from another spreadsheet’s Source column', () => {
        const { cards: imported, credits: read } = parseCsvCards(
            'Term,Definition,Source\na,b,Wikipedia'
        );
        expect(imported).toHaveLength(1);
        expect(read).toBeUndefined();
    });
});
