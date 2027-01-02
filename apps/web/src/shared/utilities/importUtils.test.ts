import { describe, it, expect } from 'vite-plus/test';
import {
    resolveSeparator,
    parseDelimitedCards,
    parseAnkiExport,
    parseCsvCards,
    parseMarkdownCards,
    processImport,
    processImportedCards,
    validateAndNormalizeCard,
} from './importUtils';

describe('resolveSeparator', () => {
    it('maps named tokens to characters', () => {
        expect(resolveSeparator('tab')).toBe('\t');
        expect(resolveSeparator('Tab')).toBe('\t');
        expect(resolveSeparator('comma')).toBe(',');
        expect(resolveSeparator('newline')).toBe('\n');
        expect(resolveSeparator('blankline')).toBe('\n\n');
    });

    it('unescapes literal escape sequences', () => {
        expect(resolveSeparator('\\t')).toBe('\t');
        expect(resolveSeparator('\\n')).toBe('\n');
    });

    it('passes through custom literal separators', () => {
        expect(resolveSeparator(' - ')).toBe(' - ');
        expect(resolveSeparator('::')).toBe('::');
    });
});

describe('parseDelimitedCards (Quizlet)', () => {
    it('parses the default tab / newline export', () => {
        const text =
            'Mitochondria\tThe powerhouse of the cell\nDNA\tGenetic material';
        const { cards, error } = parseDelimitedCards(text, 'tab', 'newline');

        expect(error).toBeNull();
        expect(cards).toHaveLength(2);
        expect(cards[0]?.term).toBe('Mitochondria');
        expect(cards[0]?.definition).toBe('The powerhouse of the cell');
        expect(cards[1]?.term).toBe('DNA');
        // normalized cards get generated identifiers and defaulted fields
        expect(cards[0]?.cardUUID).toBeTruthy();
        expect(cards[0]?.categories).toEqual([]);
        expect(cards[0]?.important).toBe(false);
    });

    it('supports custom field and row separators', () => {
        const text = 'Biblioteca - Library; Casa - House';
        const { cards, error } = parseDelimitedCards(text, ' - ', ';');

        expect(error).toBeNull();
        expect(cards).toHaveLength(2);
        expect(cards[0]).toMatchObject({
            term: 'Biblioteca',
            definition: 'Library',
        });
        expect(cards[1]).toMatchObject({ term: 'Casa', definition: 'House' });
    });

    it('splits only on the first field separator so definitions may contain it', () => {
        const text = 'Ratio a : b comparison';
        const { cards } = parseDelimitedCards(text, 'space', 'newline');

        expect(cards[0]?.term).toBe('Ratio');
        expect(cards[0]?.definition).toBe('a : b comparison');
    });

    it('skips blank rows and rows missing a separator', () => {
        const text = 'Term1\tDef1\n\nOnlyTermNoTab\nTerm2\tDef2';
        const { cards, error } = parseDelimitedCards(text, 'tab', 'newline');

        expect(error).toBeNull();
        expect(cards.map((c) => c.term)).toEqual(['Term1', 'Term2']);
    });

    it('normalizes CRLF line endings', () => {
        const text = 'A\t1\r\nB\t2';
        const { cards } = parseDelimitedCards(text, 'tab', 'newline');
        expect(cards.map((c) => c.term)).toEqual(['A', 'B']);
    });

    it('errors when no row contains the separator', () => {
        const { cards, error } = parseDelimitedCards(
            'just some prose without tabs',
            'tab',
            'newline'
        );
        expect(cards).toHaveLength(0);
        expect(error).toMatch(/separator/i);
    });

    it('reports rows missing a separator with their source row number', () => {
        const text = 'Term1\tDef1\n\nOnlyTermNoTab\nTerm2\tDef2';
        const { rowErrors } = parseDelimitedCards(text, 'tab', 'newline');

        expect(rowErrors).toEqual([
            { row: 3, text: 'OnlyTermNoTab', reason: 'noSeparator' },
        ]);
    });

    it('reports a missing term or definition', () => {
        const { cards, rowErrors } = parseDelimitedCards(
            ',Image-only term\nLonely,\nOK,fine',
            'comma',
            'newline'
        );

        expect(cards.map((c) => c.term)).toEqual(['OK']);
        expect(rowErrors?.map((e) => e.reason)).toEqual([
            'missingTerm',
            'missingDefinition',
        ]);
        expect(rowErrors?.map((e) => e.row)).toEqual([1, 2]);
    });

    it('still imports rows with a leading tab', () => {
        const { cards, rowErrors } = parseDelimitedCards(
            '\tTerm\tDef',
            'tab',
            'newline'
        );

        expect(cards[0]).toMatchObject({ term: 'Term', definition: 'Def' });
        expect(rowErrors).toEqual([]);
    });

    it('numbers rows by segment for a custom row separator', () => {
        const { rowErrors } = parseDelimitedCards(
            'A - 1; bad; C - 3',
            ' - ',
            ';'
        );

        expect(rowErrors).toEqual([
            { row: 2, text: 'bad', reason: 'noSeparator' },
        ]);
    });

    it('still returns row errors when no card is valid', () => {
        const { cards, error, rowErrors } = parseDelimitedCards(
            'no tabs here\nnor here',
            'tab',
            'newline'
        );

        expect(cards).toHaveLength(0);
        expect(error).not.toBeNull();
        expect(rowErrors?.length).toBeGreaterThan(0);
    });
});

describe('parseAnkiExport', () => {
    it('parses a plain tab-separated export with no header', () => {
        const text = 'Hola\tHello\nAdios\tGoodbye';
        const { cards, error } = parseAnkiExport(text);

        expect(error).toBeNull();
        expect(cards.map((c) => c.term)).toEqual(['Hola', 'Adios']);
        expect(cards[1]?.definition).toBe('Goodbye');
    });

    it('strips # header lines and honors #separator directive', () => {
        const text = [
            '#separator:comma',
            '#html:false',
            '#columns:Front,Back',
            'Front1,Back1',
            'Front2,Back2',
        ].join('\n');
        const { cards, error } = parseAnkiExport(text);

        expect(error).toBeNull();
        expect(cards).toHaveLength(2);
        expect(cards[0]).toMatchObject({ term: 'Front1', definition: 'Back1' });
    });

    it('leaves out the tags column', () => {
        const { cards, rowErrors } = parseAnkiExport(
            '#separator:tab\n#html:false\n#tags column:3\nQ\tA\tone two\nR\tB\t'
        );
        expect(rowErrors).toEqual([]);
        expect(cards.map((c) => [c.term, c.definition])).toEqual([
            ['Q', 'A'],
            ['R', 'B'],
        ]);
    });

    it('leaves out the tags of a row with quotes', () => {
        const { cards } = parseAnkiExport(
            '#separator:tab\n#tags column:3\nQ\t<b class="x">A</b>\tone\nR\t"x\ty"\ttwo'
        );
        expect(cards.map((c) => c.definition)).toEqual([
            '<b class="x">A</b>',
            // A separator inside quotes: nothing is dropped.
            '"x\ty"\ttwo',
        ]);
    });

    it('defaults to tab separator when no directive is present', () => {
        const text = '#html:true\nQ\tA';
        const { cards } = parseAnkiExport(text);
        expect(cards[0]).toMatchObject({ term: 'Q', definition: 'A' });
    });

    it('keeps source line numbers in row errors after header lines', () => {
        const { rowErrors } = parseAnkiExport(
            '#separator:tab\n#html:false\nQ\tA\nbroken'
        );
        expect(rowErrors?.[0]?.row).toBe(4);
    });
});

describe('parseCsvCards', () => {
    it('parses quoted commas and embedded newlines', () => {
        const { cards, error } = parseCsvCards(
            'Paris,"Capital of France, on the Seine"\n"Line\nbreak",two'
        );

        expect(error).toBeNull();
        expect(cards[0]?.definition).toBe('Capital of France, on the Seine');
        expect(cards[1]?.term).toBe('Line\nbreak');
    });

    it('skips a Term, Definition header row', () => {
        const { cards } = parseCsvCards('Term, Definition\nA,1');
        expect(cards).toHaveLength(1);
        expect(cards[0]).toMatchObject({ term: 'A', definition: '1' });
    });

    it('maps columns by header name (app export with metadata)', () => {
        const { cards } = parseCsvCards(
            'Title, Description, Label, Downloaded on, Term, Definition\nT,D,L,2024,Hola,Hello\n#,#,#,#,Adios,Goodbye'
        );
        expect(cards.map((c) => c.term)).toEqual(['Hola', 'Adios']);
        expect(cards[0]?.definition).toBe('Hello');
    });

    it('reads semicolon CSV', () => {
        const { cards } = parseCsvCards('a;b\nc;d');
        expect(cards).toHaveLength(2);
        expect(cards[1]).toMatchObject({ term: 'c', definition: 'd' });
    });

    it('reports single-column and empty-cell rows', () => {
        const { cards, rowErrors } = parseCsvCards(
            'A,1\nlonely\n,orphan\nterm,'
        );

        expect(cards).toHaveLength(1);
        expect(rowErrors?.map((e) => e.reason)).toEqual([
            'noSeparator',
            'missingTerm',
            'missingDefinition',
        ]);
        expect(rowErrors?.map((e) => e.row)).toEqual([2, 3, 4]);
    });

    it('errors when no row has two columns', () => {
        const { cards, error } = parseCsvCards('just text');
        expect(cards).toHaveLength(0);
        expect(error).toMatch(/column/);
    });

    it('flags rows with more cells than the header (unquoted commas)', () => {
        const simple = parseCsvCards('Term, Definition\nA,b, c\nB,2');
        expect(simple.cards.map((c) => c.term)).toEqual(['B']);
        expect(simple.rowErrors).toEqual([
            { row: 2, reason: 'extraColumns', text: 'A, b, c' },
        ]);

        const exported = parseCsvCards(
            'Title, Description, Label, Downloaded on, Term, Definition\nT,Ch 3, vocab,L,2024,Hola,Hello\n#,#,#,#,Adios,Goodbye'
        );
        expect(exported.cards.map((c) => c.term)).toEqual(['Adios']);
        expect(exported.rowErrors?.map((e) => [e.row, e.reason])).toEqual([
            [2, 'extraColumns'],
        ]);
    });

    it('treats a first row naming only one column as data', () => {
        const { cards } = parseCsvCards(
            'Definition,The meaning of a word\nNoun,a person or thing'
        );
        expect(cards.map((c) => c.term)).toEqual(['Definition', 'Noun']);
    });

    it('keeps two-column rows after a one-cell first row', () => {
        const { cards, rowErrors } = parseCsvCards('My vocab\nA,1\nB,2');
        expect(cards.map((c) => c.term)).toEqual(['A', 'B']);
        expect(rowErrors).toEqual([
            { row: 1, reason: 'noSeparator', text: 'My vocab' },
        ]);
    });

    it('keeps quoting when the first field follows leading whitespace', () => {
        const { cards, rowErrors } = parseCsvCards(
            '\n  "Paris, France",Capital'
        );
        expect(cards[0]).toMatchObject({
            term: 'Paris, France',
            definition: 'Capital',
        });
        expect(rowErrors).toEqual([]);
    });

    it('strips a BOM and non-breaking spaces before a quoted first field', () => {
        const { cards } = parseCsvCards(
            '\uFEFF\u00A0 "Term","Definition"\n"a, b",c'
        );
        expect(cards).toHaveLength(1);
        expect(cards[0]).toMatchObject({ term: 'a, b', definition: 'c' });
    });

    it('keeps a leading empty cell in tab-delimited CSV', () => {
        const { rowErrors } = parseCsvCards('\tCapital\nA\tB');
        expect(rowErrors).toEqual([
            { row: 1, reason: 'missingTerm', text: ', Capital' },
        ]);

        const withBom = parseCsvCards('\uFEFF\tCapital\nA\tB');
        expect(withBom.rowErrors?.map((e) => e.reason)).toEqual([
            'missingTerm',
        ]);
        expect(withBom.cards.map((c) => c.term)).toEqual(['A']);
    });

    it('reads the app export with a Notes column', () => {
        const { cards } = parseCsvCards('Term, Definition, Notes\nA,1,\nB,2,n');
        expect(cards).toHaveLength(2);
    });
});

describe('parseMarkdownCards', () => {
    it('round-trips the app\'s own "## Card N" export shape', () => {
        const text = [
            '## Card 1',
            '',
            '**Term:** Mitochondria',
            '',
            '**Definition:** The powerhouse of the cell',
            '',
            '## Card 2',
            '',
            '**Term:** DNA',
            '',
            '**Definition:** Genetic material',
            '',
        ].join('\n');
        const { cards, error } = parseMarkdownCards(text);

        expect(error).toBeNull();
        expect(cards).toHaveLength(2);
        expect(cards[0]).toMatchObject({
            term: 'Mitochondria',
            definition: 'The powerhouse of the cell',
        });
        expect(cards[1]).toMatchObject({
            term: 'DNA',
            definition: 'Genetic material',
        });
    });

    it('preserves embedded newlines in Term/Definition, matching what DownloadSetModal writes for multiline cards', () => {
        // DownloadSetModal writes `**Definition:** ${definition}` verbatim,
        // so a definition containing "\n" produces a continuation line with
        // no "**Definition:**" prefix, e.g. multiline NewCardInput text.
        const text = [
            '## Card 1',
            '',
            '**Term:** Line one term',
            'Line two term',
            '',
            '**Definition:** Line one def',
            'Line two def',
            '',
        ].join('\n');
        const { cards, error } = parseMarkdownCards(text);

        expect(error).toBeNull();
        expect(cards).toHaveLength(1);
        expect(cards[0]).toMatchObject({
            term: 'Line one term\nLine two term',
            definition: 'Line one def\nLine two def',
        });
    });

    it('parses **Notes:** bullets under a Card block into card.notes', () => {
        const text = [
            '## Card 1',
            '',
            '**Term:** Mitochondria',
            '',
            '**Definition:** The powerhouse of the cell',
            '',
            '**Notes:**',
            '- Found in eukaryotic cells',
            '- Has its own DNA',
            '',
        ].join('\n');
        const { cards, error } = parseMarkdownCards(text);

        expect(error).toBeNull();
        expect(cards[0]?.notes.map((n) => n.text)).toEqual([
            'Found in eukaryotic cells',
            'Has its own DNA',
        ]);
        expect(cards[0]?.notes.every((n) => n.noteUUID)).toBe(true);
    });

    it.each([
        [
            'keeps later lines without an indent, as older downloads have',
            ['- one', 'two', '- three'],
            ['one\ntwo', 'three'],
        ],
        ['starts a note at a bare bullet', ['- one', '-', '  two'], ['one', 'two']],
        ['ignores text before the first bullet', ['stray', '- one'], ['one']],
    ])('%s', (_, noteLines, expected) => {
        const { cards } = parseMarkdownCards(
            [
                '## Card 1',
                '**Term:** a',
                '**Definition:** b',
                '**Notes:**',
                ...noteLines,
            ].join('\n')
        );
        expect(cards[0]?.notes.map((n) => n.text)).toEqual(expected);
    });

    it('skips the metadata header block (title/description/label/downloaded on)', () => {
        const text = [
            '# My Set',
            '',
            '## Description',
            'Some description',
            '',
            '## Label',
            'biology',
            '',
            '## Downloaded on',
            '1/1/2026',
            '',
            '## Card 1',
            '',
            '**Term:** A',
            '',
            '**Definition:** B',
            '',
        ].join('\n');
        const { cards, error } = parseMarkdownCards(text);

        expect(error).toBeNull();
        expect(cards).toHaveLength(1);
        expect(cards[0]).toMatchObject({ term: 'A', definition: 'B' });
    });

    it('parses "Term:: Definition" lines', () => {
        const text =
            'Mitochondria:: Powerhouse of the cell\nDNA:: Genetic material';
        const { cards, error } = parseMarkdownCards(text);

        expect(error).toBeNull();
        expect(cards).toHaveLength(2);
        expect(cards[0]).toMatchObject({
            term: 'Mitochondria',
            definition: 'Powerhouse of the cell',
        });
    });

    it('parses "- Term:: Definition" bulleted lines', () => {
        const text =
            '- Mitochondria:: Powerhouse of the cell\n* DNA:: Genetic material';
        const { cards, error } = parseMarkdownCards(text);

        expect(error).toBeNull();
        expect(cards.map((c) => c.term)).toEqual(['Mitochondria', 'DNA']);
    });

    it('ignores blank lines and heading lines in the line-shape convention', () => {
        const text =
            '# Heading\n\nMitochondria:: Powerhouse of the cell\n\n## Sub';
        const { cards, error } = parseMarkdownCards(text);

        expect(error).toBeNull();
        expect(cards).toHaveLength(1);
    });

    it('errors with a helpful message when no cards are found', () => {
        const { cards, error } = parseMarkdownCards(
            'just some prose\nwith no markers'
        );
        expect(cards).toHaveLength(0);
        expect(error).toMatch(/no.*cards/i);
    });
});

describe('processImport (format dispatch)', () => {
    it('routes json to the JSON parser', () => {
        const json = JSON.stringify([{ term: 'T', definition: 'D' }]);
        const { cards, error } = processImport(json, 'json');
        expect(error).toBeNull();
        expect(cards[0]).toMatchObject({ term: 'T', definition: 'D' });
    });

    it('routes quizlet with default separators', () => {
        const { cards } = processImport('T\tD', 'quizlet');
        expect(cards[0]).toMatchObject({ term: 'T', definition: 'D' });
    });

    it('routes quizlet with provided separator options', () => {
        const { cards } = processImport('T=D', 'quizlet', {
            fieldSeparator: '=',
            rowSeparator: 'newline',
        });
        expect(cards[0]).toMatchObject({ term: 'T', definition: 'D' });
    });

    it('routes quizlet with the csv separator to the CSV parser', () => {
        const { cards } = processImport('a,"b, c"', 'quizlet', {
            fieldSeparator: 'csv',
            rowSeparator: 'newline',
        });
        expect(cards[0]).toMatchObject({ term: 'a', definition: 'b, c' });
    });

    it('returns an error, not a throw, for CSV with only empty cells', () => {
        const result = processImport(',,,', 'quizlet', {
            fieldSeparator: 'csv',
            rowSeparator: 'newline',
        });
        expect(result.cards).toEqual([]);
        expect(result.error).toMatch(/column/);
        expect(result.rowErrors).toEqual([]);
    });

    it('routes anki to the Anki parser', () => {
        const { cards } = processImport('#separator:tab\nT\tD', 'anki');
        expect(cards[0]).toMatchObject({ term: 'T', definition: 'D' });
    });

    it('routes markdown to the Markdown parser', () => {
        const { cards } = processImport('T:: D', 'markdown');
        expect(cards[0]).toMatchObject({ term: 'T', definition: 'D' });
    });
});

describe('processImportedCards (JSON) remains intact', () => {
    it('parses a single object and an array', () => {
        expect(
            processImportedCards('{"term":"A","definition":"B"}').cards
        ).toHaveLength(1);
        expect(
            processImportedCards(
                '[{"term":"A","definition":"B"},{"term":"C","definition":"D"}]'
            ).cards
        ).toHaveLength(2);
    });

    it.each([
        [
            'keyed cards, as in a downloaded set',
            '{"cards":{"Card 1":{"term":"A","definition":"B"},"Card 2":{"term":"C","definition":"D"}},"metadata":{"title":"t"}}',
        ],
        [
            'a list of cards',
            '{"cards":[{"term":"A","definition":"B"},{"term":"C","definition":"D"}]}',
        ],
    ])('parses a cards wrapper holding %s', (_shape, json) => {
        const { cards, error } = processImportedCards(json);
        expect(error).toBeNull();
        expect(cards.map((card) => [card.term, card.definition])).toEqual([
            ['A', 'B'],
            ['C', 'D'],
        ]);
    });

    it.each(['{"cards":{}}', '{"cards":[]}'])(
        'reports no cards for an empty wrapper: %s',
        (json) => {
            const { cards, error } = processImportedCards(json);
            expect(cards).toEqual([]);
            expect(error).toBe('No cards found to import');
        }
    );

    it('gives a card a new cardUUID in place of the one in the file', () => {
        const card = validateAndNormalizeCard({
            term: 'A',
            definition: 'B',
            cardUUID: 'source-uuid',
        });
        expect(card?.cardUUID).toBeTruthy();
        expect(card?.cardUUID).not.toBe('source-uuid');
    });

    it('keeps only notes with text and gives each a new noteUUID', () => {
        const card = validateAndNormalizeCard({
            term: 'A',
            definition: 'B',
            notes: [
                { text: 'first', noteUUID: 'source-note' },
                { text: '', noteUUID: 'source-note' },
                { noteUUID: 'no-text' },
                { text: 5 },
                'plain string',
                null,
            ],
        });
        expect(card?.notes.map((note) => note.text)).toEqual(['first', '']);
        const ids = card?.notes.map((note) => note.noteUUID) ?? [];
        expect(ids.every(Boolean)).toBe(true);
        expect(new Set([...ids, 'source-note']).size).toBe(3);
    });

    it.each([
        ['an array', (cards: unknown[]) => cards],
        ['a cards wrapper', (cards: unknown[]) => ({ cards })],
    ])('gives cards sharing a cardUUID distinct ones in %s', (_shape, wrap) => {
        const source = { term: 'A', definition: 'B', cardUUID: 'source-uuid' };
        const { cards } = processImportedCards(
            JSON.stringify(wrap([source, { ...source, term: 'C' }]))
        );
        const ids = cards.map((card) => card.cardUUID);
        expect(ids).toHaveLength(2);
        expect(new Set([...ids, 'source-uuid']).size).toBe(3);
    });

    it('reports invalid JSON', () => {
        const { cards, error } = processImportedCards('{not json');
        expect(cards).toHaveLength(0);
        expect(error).toMatch(/Invalid JSON/i);
    });
});
