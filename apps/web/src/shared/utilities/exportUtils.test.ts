import { describe, expect, it } from 'vite-plus/test';
import { Card } from 'shared/types';
import { bookCredits } from '../../testing/textbookCredits';
import {
    buildStudysetAnki,
    buildStudysetCSV,
    buildStudysetJSON,
} from './exportUtils';
import {
    parseAnkiExport,
    parseCsvCards,
    processImportedCards,
} from './importUtils';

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

describe('buildStudysetAnki', () => {
    const HEADERS = '#separator:tab\n#html:false\n#tags column:3\n';
    const cardWith = (fields: Partial<Card>): Card => ({
        ...(cards[1] as Card),
        ...fields,
    });
    const rowsOf = (fields: Partial<Card>, includeNotes = false) => {
        const file = buildStudysetAnki([cardWith(fields)], { includeNotes });
        expect(file.startsWith(HEADERS)).toBe(true);
        return file.slice(HEADERS.length);
    };

    it('starts with the headers and has a row for each card only', () => {
        expect(buildStudysetAnki(cards, { includeNotes: false })).toBe(
            `${HEADERS}bonjour\thello\tgreetings french\nmerci\tthank you\t`
        );
    });

    it.each([
        ['a tab', 'a\tb', '"a\tb"'],
        ['a quote', '12" ruler', '"12"" ruler"'],
        ['a line break', 'a\nb', '"a\nb"'],
        ['a Windows line break', 'a\r\nb', '"a\nb"'],
        ['an old Mac line break', 'a\rb', '"a\nb"'],
        ['a # at the start', '#include', '"#include"'],
        ['a # further in', 'C#', 'C#'],
        ['a comma', 'a, b', 'a, b'],
        ['nothing', '', ''],
    ])('writes a term with %s', (_, term, expected) => {
        expect(rowsOf({ term })).toBe(`${expected}\tthank you\t`);
    });

    it('makes one tag of each category', () => {
        expect(rowsOf({ categories: [' cell  biology ', '  ', 'exam'] })).toBe(
            'merci\tthank you\tcell_biology exam'
        );
        expect(rowsOf({ categories: ['5" disk'] })).toBe(
            'merci\tthank you\t"5""_disk"'
        );
    });

    it('puts notes under the definition when asked, without empty ones', () => {
        const note = (text: string) => ({ text, noteUUID: 'note' }) as const;
        const notes = [note('one'), note(' '), note('two')] as Card['notes'];
        expect(rowsOf({ notes }, true)).toBe(
            'merci\t"thank you\n\none\ntwo"\t'
        );
        expect(rowsOf({ notes })).toBe('merci\tthank you\t');
        expect(rowsOf({ notes: [note(' ')] as Card['notes'] }, true)).toBe(
            'merci\tthank you\t'
        );
    });

    it('keeps the set’s details in comments Anki has no setting for', () => {
        const file = buildStudysetAnki([cards[1] as Card], {
            includeNotes: false,
            metadata: {
                ...metadata,
                title: 'Deck: X',
                description: 'one\r\nTags: two',
            },
        });
        expect(file.slice(HEADERS.length).split('\n')).toEqual([
            '# Title: Deck: X',
            '# Description: one Tags: two',
            '# Label: language',
            '# Downloaded on: 12/18/2026 10:00:00 AM',
            'merci\tthank you\t',
        ]);
    });

    it('comes back through the importer without the tags', () => {
        const { cards: imported, rowErrors } = parseAnkiExport(
            buildStudysetAnki(cards, {
                includeNotes: false,
                metadata,
                credits: bookCredits(2),
            })
        );
        expect(rowErrors).toEqual([]);
        expect(imported.map((card) => [card.term, card.definition])).toEqual([
            ['bonjour', 'hello'],
            ['merci', 'thank you'],
        ]);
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
