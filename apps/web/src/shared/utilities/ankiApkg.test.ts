// @vitest-environment jsdom
import { describe, it, expect } from 'vite-plus/test';
import { zipSync, type Zippable } from 'fflate';
import {
    mediaEntries,
    mp3Bytes,
    packageOf,
    type PackedFile,
    pngBytes,
    proto,
    svgBytes,
    zstd,
} from '../../testing/ankiPackage';
import {
    compareDeckNames,
    deckNameParts,
    pickCollectionEntry,
    stripAnkiHtml,
    parseApkg,
} from './ankiApkg';
import { renderCloze } from './ankiCloze';

type DeckRow = { id: number; name: string };
type NoteRow = { id: number; flds: string; tags?: string; mid?: number };
type NotetypeRow = {
    id: number;
    cloze?: boolean;
    stockKind?: number;
    fields: string[];
    templates: { qfmt: string; afmt: string }[];
};

type CardRow = { nid: number; did: number; odid?: number; ord?: number };

/**
 * Builds a small Anki collection database. Schema 11 keeps deck names in the
 * `col.decks` JSON with `::` between levels and note types in `col.models`;
 * schema 18 keeps them in `decks`, `notetypes`, `fields` and `templates`
 * tables with `\x1f` between deck levels and names declared
 * `COLLATE unicase`, which sql.js can open but can't sort or filter on.
 */
const buildCollection = async ({
    schema,
    decks,
    notes,
    cards,
    notetypes = [],
    models,
    extraSql,
}: {
    schema: 11 | 18;
    decks: DeckRow[];
    notes: NoteRow[];
    cards: CardRow[];
    notetypes?: NotetypeRow[];
    /** Raw `col.models` text, replacing the JSON built from `notetypes`. */
    models?: string;
    extraSql?: string;
}): Promise<Uint8Array> => {
    const initSqlJs = (await import('sql.js')).default;
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run(
        'CREATE TABLE notes (id INTEGER PRIMARY KEY, guid TEXT, mid INTEGER, mod INTEGER, usn INTEGER, tags TEXT, flds TEXT, sfld TEXT, csum INTEGER, flags INTEGER, data TEXT)'
    );
    db.run(
        'CREATE TABLE cards (id INTEGER PRIMARY KEY, nid INTEGER NOT NULL, did INTEGER NOT NULL, ord INTEGER NOT NULL, mod INTEGER, usn INTEGER, type INTEGER, queue INTEGER, due INTEGER, ivl INTEGER, factor INTEGER, reps INTEGER, lapses INTEGER, left INTEGER, odue INTEGER, odid INTEGER NOT NULL DEFAULT 0, flags INTEGER, data TEXT)'
    );
    db.run(
        "CREATE TABLE col (id INTEGER PRIMARY KEY, decks TEXT NOT NULL, models TEXT NOT NULL DEFAULT '')"
    );
    notes.forEach((note) => {
        db.run('INSERT INTO notes (id, mid, flds, tags) VALUES (?, ?, ?, ?)', [
            note.id,
            note.mid ?? null,
            note.flds,
            note.tags ?? '',
        ]);
    });
    cards.forEach((card) => {
        db.run('INSERT INTO cards (nid, did, ord, odid) VALUES (?, ?, ?, ?)', [
            card.nid,
            card.did,
            card.ord ?? 0,
            card.odid ?? 0,
        ]);
    });
    if (schema === 11) {
        const json = Object.fromEntries(
            decks.map((deck) => [String(deck.id), deck])
        );
        const modelsJson = Object.fromEntries(
            notetypes.map((nt) => [
                String(nt.id),
                {
                    id: nt.id,
                    name: `NT${nt.id}`,
                    type: nt.cloze ? 1 : 0,
                    flds: nt.fields.map((name, ord) => ({ name, ord })),
                    tmpls: nt.templates.map((template, ord) => ({
                        name: `Card ${ord + 1}`,
                        ord,
                        ...template,
                    })),
                    ...(nt.stockKind
                        ? { originalStockKind: nt.stockKind }
                        : {}),
                },
            ])
        );
        db.run('INSERT INTO col (id, decks, models) VALUES (1, ?, ?)', [
            JSON.stringify(json),
            models ?? JSON.stringify(modelsJson),
        ]);
    } else {
        db.run("INSERT INTO col (id, decks) VALUES (1, '')");
        db.run(
            'CREATE TABLE decks (id integer PRIMARY KEY NOT NULL, name text NOT NULL COLLATE nocase, mtime_secs integer NOT NULL, usn integer NOT NULL, common blob NOT NULL, kind blob NOT NULL)'
        );
        db.run('CREATE UNIQUE INDEX idx_decks_name ON decks (name)');
        decks.forEach((deck) => {
            db.run(
                "INSERT INTO decks (id, name, mtime_secs, usn, common, kind) VALUES (?, ?, 0, 0, x'', x'')",
                [deck.id, deck.name]
            );
        });
        // Anki's schema-15 DDL, with nocase for unicase until the rewrite.
        db.run(
            'CREATE TABLE fields (ntid integer NOT NULL, ord integer NOT NULL, name text NOT NULL COLLATE nocase, config blob NOT NULL, PRIMARY KEY (ntid, ord)) without rowid'
        );
        db.run(
            'CREATE UNIQUE INDEX idx_fields_name_ntid ON fields (name, ntid)'
        );
        db.run(
            'CREATE TABLE templates (ntid integer NOT NULL, ord integer NOT NULL, name text NOT NULL COLLATE nocase, mtime_secs integer NOT NULL, usn integer NOT NULL, config blob NOT NULL, PRIMARY KEY (ntid, ord)) without rowid'
        );
        db.run(
            'CREATE UNIQUE INDEX idx_templates_name_ntid ON templates (name, ntid)'
        );
        db.run('CREATE INDEX idx_templates_usn ON templates (usn)');
        db.run(
            'CREATE TABLE notetypes (id integer NOT NULL PRIMARY KEY, name text NOT NULL COLLATE nocase, mtime_secs integer NOT NULL, usn integer NOT NULL, config blob NOT NULL)'
        );
        db.run('CREATE UNIQUE INDEX idx_notetypes_name ON notetypes (name)');
        db.run('CREATE INDEX idx_notetypes_usn ON notetypes (usn)');
        notetypes.forEach((nt) => {
            db.run(
                'INSERT INTO notetypes (id, name, mtime_secs, usn, config) VALUES (?, ?, 0, 0, ?)',
                [
                    nt.id,
                    `NT${nt.id}`,
                    proto([
                        [1, nt.cloze ? 1 : 0],
                        [9, nt.stockKind ?? 0],
                    ]),
                ]
            );
            nt.fields.forEach((name, ord) => {
                db.run(
                    "INSERT INTO fields (ntid, ord, name, config) VALUES (?, ?, ?, x'')",
                    [nt.id, ord, name]
                );
            });
            nt.templates.forEach(({ qfmt, afmt }, ord) => {
                db.run(
                    'INSERT INTO templates (ntid, ord, name, mtime_secs, usn, config) VALUES (?, ?, ?, 0, 0, ?)',
                    [
                        nt.id,
                        ord,
                        `Card ${ord + 1}`,
                        proto([
                            [1, qfmt],
                            [2, afmt],
                        ]),
                    ]
                );
            });
        });
        // sql.js can't create a COLLATE unicase column, so rewrite the
        // declarations the way Anki writes them.
        db.run('PRAGMA writable_schema = ON');
        db.run(
            "UPDATE sqlite_master SET sql = replace(sql, 'COLLATE nocase', 'COLLATE unicase') WHERE name IN ('decks', 'notetypes', 'fields', 'templates')"
        );
        db.run('PRAGMA writable_schema = OFF');
    }
    if (extraSql) db.run(extraSql);
    const bytes = db.export();
    db.close();
    return bytes;
};

/** One deck ("Default", id 1) holding a card for every note. */
const singleDeck = (notes: Omit<NoteRow, 'id'>[]) =>
    buildCollection({
        schema: 11,
        decks: [{ id: 1, name: 'Default' }],
        notes: notes.map((note, index) => ({ ...note, id: index + 1 })),
        cards: notes.map((_note, index) => ({ nid: index + 1, did: 1 })),
    });

const pkg = (entries: Zippable) => zipSync(entries);

const terms = (cards: { term: string }[]) => cards.map((card) => card.term);

describe('pickCollectionEntry', () => {
    it('prefers collection.anki21b over anki21 over anki2', () => {
        expect(
            pickCollectionEntry([
                'collection.anki2',
                'collection.anki21',
                'collection.anki21b',
                'media',
            ])
        ).toBe('collection.anki21b');
        expect(
            pickCollectionEntry(['collection.anki2', 'collection.anki21'])
        ).toBe('collection.anki21');
        expect(pickCollectionEntry(['collection.anki2', 'media'])).toBe(
            'collection.anki2'
        );
    });

    it('returns null when no known collection entry is present', () => {
        expect(pickCollectionEntry(['media', 'media.json'])).toBeNull();
    });
});

describe('stripAnkiHtml', () => {
    it('strips <img> tags and reports media', () => {
        const { text, hadMedia } = stripAnkiHtml(
            'Front text <img src="pic.jpg"> more'
        );
        expect(text).toBe('Front text  more');
        expect(hadMedia).toBe(true);
    });

    it('strips [sound:...] tokens and reports media', () => {
        const { text, hadMedia } = stripAnkiHtml('Hola [sound:hola.mp3]');
        expect(text).toBe('Hola');
        expect(hadMedia).toBe(true);
    });

    it('converts <br> and block tags to newlines', () => {
        const { text } = stripAnkiHtml(
            'Line one<br>Line two<div>Line three</div>'
        );
        expect(text).toBe('Line one\nLine two\nLine three');
    });

    it('decodes common HTML entities', () => {
        const { text } = stripAnkiHtml('Tom &amp; Jerry &#39;s &lt;show&gt;');
        expect(text).toBe("Tom & Jerry 's <show>");
    });

    it('reports no media for plain text fields', () => {
        const { hadMedia } = stripAnkiHtml('Just plain text');
        expect(hadMedia).toBe(false);
    });

    it.each([
        [
            'list items',
            '<ul><li>Mitochondria</li><li>Nucleus</li></ul>',
            'Mitochondria\nNucleus',
        ],
        [
            'nested list items',
            '<ul>\n  <li>a</li>\n  <li>b<ul><li>c</li></ul></li>\n</ul>',
            'a\nb\nc',
        ],
        [
            'indented list items',
            '<ul>\n  <li>\n    Mitochondria\n  </li>\n  <li>\n    Nucleus\n  </li>\n</ul>',
            'Mitochondria\nNucleus',
        ],
        ['a <br> with attributes', 'a<br class="x">b', 'a\nb'],
        ['a heading', '<h1>T</h1>body', 'T\nbody'],
        ['a heading before indented text', '<h1>T</h1>\n  body', 'T\nbody'],
        ['a line holding only a space', 'a<br>&nbsp;<br>b', 'a\nb'],
        ['indented paragraphs', '<p>x</p>\r\n\r\n    <p>y</p>', 'x\ny'],
    ])('puts each line of %s on its own line', (_name, html, expected) => {
        expect(stripAnkiHtml(html).text).toBe(expected);
    });

    it.each([
        [
            'rows and cells',
            '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>',
            'a | b\nc | d',
        ],
        [
            'an indented table between text',
            'Before\n<table>\n  <tr>\n    <td><p>a</p></td>\n    <td>\n      <div>b</div>\n    </td>\n  </tr>\n</table>\nafter',
            'Before\na | b\nafter',
        ],
        [
            'empty cells before text',
            '<table><tr><td></td><td>b</td></tr><tr><td>a</td><td></td><td>c</td></tr></table>',
            '| b\na | | c',
        ],
        [
            'a blank corner cell',
            '<table><tr><th>&nbsp;</th><th>sg</th><th>pl</th></tr><tr><td></td><td></td><td>x</td></tr></table>',
            '| sg | pl\n| | x',
        ],
        [
            'trailing empty cells and empty rows',
            '<table><tr><td>a</td><td></td></tr><tr><td></td></tr><tr><td>c</td></tr></table>',
            'a\nc',
        ],
        [
            'a single row with a picture first',
            '<table><tr><td><img src="x"></td><td>Cat</td></tr></table>',
            'Cat',
        ],
        [
            'a single row with an empty first cell',
            '<table><tr><td></td><td>a</td><td>b</td></tr></table>',
            'a | b',
        ],
        ['a cut-off row', 'x</td><td>y', 'x | y'],
        ['a cut-off empty cell', '</td><td>y', 'y'],
    ])('separates table cells: %s', (_name, html, expected) => {
        expect(stripAnkiHtml(html).text).toBe(expected);
    });

    it('returns no text for a table that only holds a picture', () => {
        expect(
            stripAnkiHtml(
                '<table><tr><td><img src="x"></td><td>&nbsp;</td></tr></table>'
            )
        ).toEqual({ text: '', hadMedia: true });
    });

    it.each([
        [
            'Code:<pre>if x:\n    y()\n\n    z()</pre>\n  after',
            'Code:\nif x:\n    y()\n    z()\nafter',
        ],
        ['<pre>\n    y()\n  z()</pre>', '    y()\n  z()'],
        ['<pre><code>\tcode</code></pre>', '\tcode'],
        ['<pre>    <code>x</code></pre>', '    x'],
        ['<pre><span>\n    x</span></pre>', '    x'],
        ['<pre>    y()</pre>', '    y()'],
        ['\n  <p>text</p>', 'text'],
        ['<p>a\n  b</p>', 'a\n  b'],
        ['if x:<br>&nbsp;&nbsp;y()', 'if x:\n  y()'],
        ['<pre>if x:<br>    y()</pre>', 'if x:\n    y()'],
        ['<pre>if x:\n    y()', 'if x:\n    y()'],
        [
            '<div>Code:</div>\n<pre>\n    y()\n  z()</pre>',
            'Code:\n    y()\n  z()',
        ],
        [
            '<div>Code:</div><pre><code>\n    y()\n  z()</code></pre>',
            'Code:\n    y()\n  z()',
        ],
        ['def f():\n    return 1', 'def f():\n    return 1'],
        ['def f():\n\treturn 1', 'def f():\n\treturn 1'],
        [
            '<code>def f():\n    <b>return</b> 1</code>',
            'def f():\n    return 1',
        ],
        [
            '<div style="white-space:pre">def f():\n    return 1</div>',
            'def f():\n    return 1',
        ],
    ])('keeps indentation inside text: %j', (html, expected) => {
        expect(stripAnkiHtml(html).text).toBe(expected);
    });

    it('keeps the indentation of a cloze answer cut out of a <pre>', () => {
        const sides = renderCloze(
            'Write it:<pre>{{c1::def f():\n    return 1}}</pre>',
            1
        );
        expect(
            sides?.answers.map((answer) => stripAnkiHtml(answer).text)
        ).toEqual(['def f():\n    return 1']);
    });

    it.each([
        ['&#x27; &mdash; &eacute;', "' — é"],
        ['&#128512; &#x1F600;', '\u{1F600} \u{1F600}'],
        ['&amp;#39;', '&#39;'],
        ['&amp;lt;', '&lt;'],
        ['&lt;div&gt;', '<div>'],
        ['a < b &amp; c', 'a < b & c'],
    ])('decodes entities once: %s', (html, expected) => {
        expect(stripAnkiHtml(html).text).toBe(expected);
    });
});

describe('deckNameParts', () => {
    it('splits on the separator and trims each level', () => {
        expect(deckNameParts('Spanish:: Verbs ', '::')).toEqual([
            'Spanish',
            'Verbs',
        ]);
        expect(deckNameParts('Spanish\x1fVerbs', '\x1f')).toEqual([
            'Spanish',
            'Verbs',
        ]);
    });

    it('falls back to Default when nothing is left', () => {
        expect(deckNameParts('', '::')).toEqual(['Default']);
        expect(deckNameParts('::', '::')).toEqual(['Default']);
        expect(deckNameParts(' \x1f ', '\x1f')).toEqual(['Default']);
    });
});

describe('compareDeckNames', () => {
    it('sorts level by level, ignoring case, with a parent first', () => {
        const names = [['Spanish Grammar'], ['Spanish', 'Verbs'], ['spanish']];
        expect(names.sort(compareDeckNames)).toEqual([
            ['spanish'],
            ['Spanish', 'Verbs'],
            ['Spanish Grammar'],
        ]);
    });
});

describe('parseApkg', () => {
    it('parses a legacy collection.anki2 package into cards', async () => {
        const dbBytes = await singleDeck([
            {
                flds: 'Mitochondria\x1fThe powerhouse of the cell',
                tags: ' bio cell ',
            },
            { flds: 'DNA\x1fGenetic material', tags: '' },
        ]);
        const zipped = pkg({ 'collection.anki2': dbBytes });

        const { cards, decks, error, media } = await parseApkg(zipped);

        expect(error).toBeNull();
        expect(cards).toHaveLength(2);
        expect(cards[0]).toMatchObject({
            term: 'Mitochondria',
            definition: 'The powerhouse of the cell',
        });
        expect(cards[0]?.categories).toEqual(['bio', 'cell']);
        expect(cards[1]).toMatchObject({
            term: 'DNA',
            definition: 'Genetic material',
        });
        expect(decks).toHaveLength(1);
        expect(decks[0]?.name).toBe('Default');
        expect(decks[0]?.cards).toEqual(cards);
        expect(media.skipped).toEqual([]);
    });

    it('keeps the first indent on both sides after validation', async () => {
        const db = await singleDeck([
            { flds: '<pre>\n    y()\n  z()</pre>\x1f<pre>\tanswer</pre>' },
            { flds: 'blank\x1f<pre>   </pre>' },
        ]);
        const { cards } = await parseApkg(pkg({ 'collection.anki2': db }));
        expect(cards).toHaveLength(1);
        expect(cards[0]).toMatchObject({
            term: '    y()\n  z()',
            definition: '\tanswer',
        });
    });

    it('skips notes with an empty back field', async () => {
        const dbBytes = await singleDeck([
            { flds: 'OnlyFront\x1f' },
            { flds: 'Term\x1fDefinition' },
        ]);
        const zipped = pkg({ 'collection.anki2': dbBytes });

        const { cards, error } = await parseApkg(zipped);

        expect(error).toBeNull();
        expect(cards).toHaveLength(1);
        expect(cards[0]?.term).toBe('Term');
    });

    it('strips media and counts affected cards', async () => {
        const dbBytes = await singleDeck([
            { flds: 'Hola [sound:hola.mp3]\x1fHello' },
            { flds: 'Term\x1fDefinition' },
        ]);
        const zipped = pkg({ 'collection.anki2': dbBytes });

        const { cards, media } = await parseApkg(zipped);

        expect(cards[0]).toMatchObject({ term: 'Hola', definition: 'Hello' });
        expect(media.files.size).toBe(0);
        expect(media.skipped).toEqual([
            {
                cardUUID: cards[0]?.cardUUID,
                label: 'Hola',
                files: [{ name: 'hola.mp3', reason: 'notImported' }],
            },
        ]);
    });

    it('errors when the archive has no recognizable collection entry', async () => {
        const zipped = pkg({ 'media.json': new Uint8Array([1, 2, 3]) });

        const { cards, decks, error, errorKey } = await parseApkg(zipped);

        expect(cards).toHaveLength(0);
        expect(decks).toHaveLength(0);
        expect(error).toMatch(/not a valid Anki package|Anki package/i);
        expect(errorKey).toBe('noCollection');
    });

    it('reports a stable errorKey (not just an English message) for each failure mode, so callers can localize', async () => {
        const tooLarge = await parseApkg(new Uint8Array(101 * 1024 * 1024));
        expect(tooLarge.errorKey).toBe('tooLarge');

        const unreadable = await parseApkg(new Uint8Array([9, 9, 9]));
        expect(unreadable.errorKey).toBe('archiveUnreadable');

        const emptyCollection = pkg({
            'collection.anki2': new Uint8Array([1, 2, 3]),
        });
        const invalid = await parseApkg(emptyCollection);
        expect(invalid.errorKey).toBe('invalidCollection');

        const noCards = await parseApkg(
            pkg({ 'collection.anki2': await singleDeck([{ flds: 'x\x1f' }]) })
        );
        expect(noCards.errorKey).toBe('noCards');
    });

    it('reports no errorKey on success', async () => {
        const dbBytes = await singleDeck([{ flds: 'Term\x1fDefinition' }]);
        const zipped = pkg({ 'collection.anki2': dbBytes });

        const { errorKey } = await parseApkg(zipped);
        expect(errorKey).toBeNull();
    });

    it('decompresses a modern zstd collection.anki21b package', async () => {
        const dbBytes = await buildCollection({
            schema: 18,
            decks: [{ id: 1, name: 'Default' }],
            notes: [{ id: 1, flds: 'Term\x1fDefinition' }],
            cards: [{ nid: 1, did: 1 }],
        });
        const zipped = pkg({
            'collection.anki21b': [zstd(dbBytes), { level: 0 }],
        });

        const { cards, error } = await parseApkg(zipped);

        expect(error).toBeNull();
        expect(terms(cards)).toEqual(['Term']);
    });

    it('reports decompressFailed when collection.anki21b is not zstd', async () => {
        const dbBytes = await singleDeck([{ flds: 'Term\x1fDefinition' }]);
        const { errorKey } = await parseApkg(
            pkg({ 'collection.anki21b': dbBytes })
        );
        expect(errorKey).toBe('decompressFailed');
    });
});

const spanish = {
    notes: [
        { id: 1, flds: 'hablar\x1fto speak' },
        { id: 2, flds: 'perro\x1fdog' },
        { id: 3, flds: 'comer\x1fto eat' },
    ],
    cards: [
        { nid: 1, did: 10 },
        { nid: 2, did: 20 },
        { nid: 3, did: 10 },
    ],
};

describe('parseApkg decks', () => {
    it.each([
        {
            schema: 11 as const,
            decks: [
                { id: 1, name: 'Default' },
                { id: 10, name: 'Spanish::Verbs' },
                { id: 20, name: 'Spanish::Nouns' },
            ],
        },
        {
            schema: 18 as const,
            decks: [
                { id: 1, name: 'Default' },
                { id: 10, name: 'Spanish\x1fVerbs' },
                { id: 20, name: 'Spanish\x1fNouns' },
            ],
        },
    ])(
        'gives one deck per Anki deck, sorted, with readable nested names (schema $schema)',
        async ({ schema, decks }) => {
            const dbBytes = await buildCollection({
                schema,
                decks,
                ...spanish,
            });

            const result = await parseApkg(
                pkg({ 'collection.anki2': dbBytes })
            );

            expect(result.error).toBeNull();
            expect(
                result.decks.map((deck) => [deck.name, terms(deck.cards)])
            ).toEqual([
                ['Spanish › Nouns', ['perro']],
                ['Spanish › Verbs', ['hablar', 'comer']],
            ]);
            expect(result.cards).toEqual(
                result.decks.flatMap((deck) => deck.cards)
            );
        }
    );

    it('puts a card in a filtered deck into its home deck', async () => {
        const dbBytes = await buildCollection({
            schema: 18,
            decks: [
                { id: 1, name: 'Default' },
                { id: 10, name: 'Spanish' },
                { id: 99, name: 'Filtered Deck 1' },
            ],
            notes: [
                { id: 1, flds: 'hablar\x1fto speak' },
                { id: 2, flds: 'comer\x1fto eat' },
            ],
            cards: [
                { nid: 1, did: 99, odid: 10 },
                { nid: 2, did: 10 },
            ],
        });

        const { decks } = await parseApkg(pkg({ 'collection.anki2': dbBytes }));

        expect(decks.map((deck) => [deck.name, terms(deck.cards)])).toEqual([
            ['Spanish', ['hablar', 'comer']],
        ]);
    });

    it('imports a note with cards in two decks once, in the deck of its first card', async () => {
        const dbBytes = await buildCollection({
            schema: 11,
            decks: [
                { id: 10, name: 'A' },
                { id: 20, name: 'B' },
            ],
            notes: [
                { id: 1, flds: 'front\x1fback' },
                { id: 2, flds: 'other\x1fthing' },
            ],
            cards: [
                { nid: 1, did: 20, ord: 1 },
                { nid: 1, did: 10, ord: 0 },
                { nid: 2, did: 20 },
            ],
        });

        const { cards, decks, reverseCardCount } = await parseApkg(
            pkg({ 'collection.anki2': dbBytes })
        );

        expect(terms(cards)).toEqual(['front', 'other']);
        expect(reverseCardCount).toBe(0);
        expect(decks.map((deck) => [deck.name, terms(deck.cards)])).toEqual([
            ['A', ['front']],
            ['B', ['other']],
        ]);
    });

    it('puts a card whose deck is missing into deck 1', async () => {
        const withDeckOne = await buildCollection({
            schema: 11,
            decks: [
                { id: 1, name: 'My Deck' },
                { id: 10, name: 'Other' },
            ],
            notes: [
                { id: 1, flds: 'lost\x1fcard' },
                { id: 2, flds: 'kept\x1fcard' },
            ],
            cards: [
                { nid: 1, did: 404 },
                { nid: 2, did: 10 },
            ],
        });
        const withoutDeckOne = await buildCollection({
            schema: 18,
            decks: [{ id: 10, name: 'Other' }],
            notes: [{ id: 1, flds: 'lost\x1fcard' }],
            cards: [{ nid: 1, did: 404 }],
        });

        const first = await parseApkg(pkg({ 'collection.anki2': withDeckOne }));
        const second = await parseApkg(
            pkg({ 'collection.anki2': withoutDeckOne })
        );

        expect(
            first.decks.map((deck) => [deck.name, terms(deck.cards)])
        ).toEqual([
            ['My Deck', ['lost']],
            ['Other', ['kept']],
        ]);
        expect(
            second.decks.map((deck) => [deck.name, terms(deck.cards)])
        ).toEqual([['Default', ['lost']]]);
    });

    it('names a deck with an empty name Default', async () => {
        const dbBytes = await buildCollection({
            schema: 11,
            decks: [{ id: 10, name: '::' }],
            notes: [{ id: 1, flds: 'a\x1fb' }],
            cards: [{ nid: 1, did: 10 }],
        });

        const { decks } = await parseApkg(pkg({ 'collection.anki2': dbBytes }));

        expect(decks.map((deck) => deck.name)).toEqual(['Default']);
    });

    it('sorts decks level by level, ignoring case', async () => {
        const dbBytes = await buildCollection({
            schema: 11,
            decks: [
                { id: 10, name: 'Spanish Grammar' },
                { id: 20, name: 'Spanish::Verbs' },
                { id: 30, name: 'spanish' },
            ],
            notes: [
                { id: 1, flds: 'a\x1fa' },
                { id: 2, flds: 'b\x1fb' },
                { id: 3, flds: 'c\x1fc' },
            ],
            cards: [
                { nid: 1, did: 10 },
                { nid: 2, did: 20 },
                { nid: 3, did: 30 },
            ],
        });

        const { decks } = await parseApkg(pkg({ 'collection.anki2': dbBytes }));

        expect(decks.map((deck) => deck.name)).toEqual([
            'spanish',
            'Spanish › Verbs',
            'Spanish Grammar',
        ]);
    });
});

/** The note every .colpkg carries in collection.anki2 for Anki 2.1.49 and older. */
const stubCollection = () =>
    singleDeck([
        {
            flds: 'Please update to the latest Anki version, then import the .colpkg/.apkg file again.\x1fx',
        },
    ]);

const twoDecks = (schema: 11 | 18) => {
    const separator = schema === 18 ? '\x1f' : '::';
    return buildCollection({
        schema,
        decks: [
            { id: 1, name: 'Default' },
            { id: 10, name: `Spanish${separator}Verbs` },
            { id: 20, name: `Spanish${separator}Nouns` },
        ],
        ...spanish,
    });
};

/**
 * Rewrites one entry's compression method in both its local header and its
 * central-directory record.
 */
const setCompressionMethod = (
    zip: Uint8Array,
    entry: string,
    method: number
) => {
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const headers = [
        { signature: 0x04034b50, method: 8, nameLength: 26, name: 30 },
        { signature: 0x02014b50, method: 10, nameLength: 28, name: 46 },
    ];
    for (let i = 0; i + 4 <= zip.length; i += 1) {
        const header = headers.find(
            (h) => h.signature === view.getUint32(i, true)
        );
        if (!header) continue;
        const length = view.getUint16(i + header.nameLength, true);
        const name = new TextDecoder().decode(
            zip.subarray(i + header.name, i + header.name + length)
        );
        if (name === entry) view.setUint16(i + header.method, method, true);
    }
};

describe('parseApkg .colpkg', () => {
    it('reads a collection package from current Anki and skips the stub', async () => {
        const zipped = pkg({
            'collection.anki21b': [zstd(await twoDecks(18)), { level: 0 }],
            'collection.anki2': await stubCollection(),
            media: [zstd(new TextEncoder().encode('')), { level: 0 }],
            '0': new Uint8Array([7, 7, 7, 7]),
        });

        const { cards, decks, error } = await parseApkg(zipped);

        expect(error).toBeNull();
        expect(decks.map((deck) => deck.name)).toEqual([
            'Spanish › Nouns',
            'Spanish › Verbs',
        ]);
        expect(terms(cards)).not.toContain('Please update');
        expect(cards).toHaveLength(3);
    });

    it('reads a collection package exported for older Anki versions', async () => {
        const zipped = pkg({
            'collection.anki21': await twoDecks(11),
            'collection.anki2': await stubCollection(),
            media: new TextEncoder().encode('{}'),
        });

        const { decks, error } = await parseApkg(zipped);

        expect(error).toBeNull();
        expect(decks.map((deck) => deck.name)).toEqual([
            'Spanish › Nouns',
            'Spanish › Verbs',
        ]);
    });

    it('reads a collection package from Anki 2.0', async () => {
        const zipped = pkg({
            'collection.anki2': await twoDecks(11),
            media: new TextEncoder().encode('{"0":"a.jpg"}'),
        });

        const { cards, error } = await parseApkg(zipped);

        expect(error).toBeNull();
        expect(terms(cards)).toEqual(['perro', 'hablar', 'comer']);
    });

    it('never inflates entries other than the collection', async () => {
        // fflate throws on an unknown compression method, but only for the
        // entries it extracts.
        const zipped = pkg({
            'collection.anki2': await twoDecks(11),
            '0': new Uint8Array([1, 2, 3]),
        });
        setCompressionMethod(zipped, '0', 99);

        const { error } = await parseApkg(zipped);

        expect(error).toBeNull();
    });
});

const ANSWER = '{{FrontSide}}\n\n<hr id=answer>\n\n';
const BASIC: NotetypeRow = {
    id: 100,
    stockKind: 1,
    fields: ['Front', 'Back'],
    templates: [{ qfmt: '{{Front}}', afmt: `${ANSWER}{{Back}}` }],
};
const BASIC_REVERSED: NotetypeRow = {
    id: 101,
    stockKind: 2,
    fields: ['Front', 'Back'],
    templates: [
        { qfmt: '{{Front}}', afmt: `${ANSWER}{{Back}}` },
        { qfmt: '{{Back}}', afmt: `${ANSWER}{{Front}}` },
    ],
};
const OPTIONAL_REVERSED: NotetypeRow = {
    id: 102,
    stockKind: 3,
    fields: ['Front', 'Back', 'Add Reverse'],
    templates: [
        { qfmt: '{{Front}}', afmt: `${ANSWER}{{Back}}` },
        {
            qfmt: '{{#Add Reverse}}{{Back}}{{/Add Reverse}}',
            afmt: `${ANSWER}{{Front}}`,
        },
    ],
};
const TYPING: NotetypeRow = {
    id: 103,
    stockKind: 4,
    fields: ['Front', 'Back'],
    templates: [
        {
            qfmt: '{{Front}}\n\n{{type:Back}}',
            afmt: '{{Front}}\n\n<hr id=answer>\n\n{{type:Back}}',
        },
    ],
};
const CLOZE: NotetypeRow = {
    id: 104,
    cloze: true,
    stockKind: 5,
    fields: ['Text', 'Back Extra'],
    templates: [
        { qfmt: '{{cloze:Text}}', afmt: '{{cloze:Text}}<br>\n{{Back Extra}}' },
    ],
};
const TWO_CLOZES: NotetypeRow = {
    id: 110,
    cloze: true,
    fields: ['Text', 'Extra'],
    templates: [
        {
            qfmt: '{{cloze:Text}}{{cloze:Extra}}',
            afmt: '{{cloze:Text}}{{cloze:Extra}}',
        },
    ],
};
const IMAGE_OCCLUSION: NotetypeRow = {
    id: 105,
    cloze: true,
    stockKind: 6,
    fields: ['Occlusion', 'Image', 'Header', 'Back Extra', 'Comments'],
    templates: [
        {
            qfmt: '{{#Header}}<div>{{Header}}</div>{{/Header}}<div style="display: none">{{cloze:Occlusion}}</div>',
            afmt: '{{#Header}}<div>{{Header}}</div>{{/Header}}<div style="display: none">{{cloze:Occlusion}}</div>{{Back Extra}}',
        },
    ],
};
const VOCAB: NotetypeRow = {
    id: 106,
    fields: ['Meaning', 'Expression', 'Reading', 'Extra'],
    templates: [
        {
            qfmt: '{{Expression}}',
            afmt: '{{FrontSide}}<hr id=answer>{{Reading}}<br>{{Meaning}}',
        },
    ],
};
const AUDIO_VOCAB: NotetypeRow = {
    id: 107,
    fields: ['Word', 'Meaning', 'Audio'],
    templates: [
        {
            qfmt: '{{Word}}{{Audio}}',
            afmt: '{{FrontSide}}<hr id=answer>{{Meaning}}',
        },
    ],
};
const ALL_NOTETYPES = [
    TWO_CLOZES,
    BASIC,
    BASIC_REVERSED,
    OPTIONAL_REVERSED,
    TYPING,
    CLOZE,
    IMAGE_OCCLUSION,
    VOCAB,
    AUDIO_VOCAB,
];

const IO_FIELDS =
    '{{c1::image-occlusion:rect:left=.1:top=.1:width=.2:height=.2}}\x1fimg.png\x1f\x1f\x1f';

/** A collection in deck "Default" (id 1) with every stock note type above. */
const withNotetypes = (
    schema: 11 | 18,
    notes: NoteRow[],
    cards: CardRow[],
    extra: { decks?: DeckRow[]; extraSql?: string; models?: string } = {}
) =>
    buildCollection({
        schema,
        decks: extra.decks ?? [{ id: 1, name: 'Default' }],
        notes,
        cards,
        notetypes: ALL_NOTETYPES,
        extraSql: extra.extraSql,
        models: extra.models,
    }).then((dbBytes) => pkg({ 'collection.anki2': dbBytes }));

const noteTexts = (card: { notes?: { text: string }[] }) =>
    (card.notes ?? []).map((note) => note.text);

describe('parseApkg note types', () => {
    it.each([11, 18] as const)(
        'makes one card per cloze number (schema %i)',
        async (schema) => {
            const result = await parseApkg(
                await withNotetypes(
                    schema,
                    [
                        {
                            id: 1,
                            mid: CLOZE.id,
                            flds: '{{c1::Paris}} is the capital of {{c2::France}}\x1fExtra info',
                        },
                    ],
                    [
                        { nid: 1, did: 1, ord: 0 },
                        { nid: 1, did: 1, ord: 1 },
                    ]
                )
            );

            expect(result.error).toBeNull();
            expect(
                result.cards.map((card) => [
                    card.term,
                    card.definition,
                    noteTexts(card),
                    result.cardRefs.get(card.cardUUID),
                ])
            ).toEqual([
                [
                    '[...] is the capital of France',
                    'Paris',
                    ['Back Extra: Extra info'],
                    { noteId: 1, ord: 0 },
                ],
                [
                    'Paris is the capital of [...]',
                    'France',
                    ['Back Extra: Extra info'],
                    { noteId: 1, ord: 1 },
                ],
            ]);
        }
    );

    it('keeps cloze indentation only inside pre', async () => {
        const { cards } = await parseApkg(
            await withNotetypes(
                11,
                [
                    {
                        id: 1,
                        mid: CLOZE.id,
                        flds: '<pre>{{c1::\n    y()\n  z()}}</pre>{{c1::\n  text}}\x1f',
                    },
                ],
                [{ nid: 1, did: 1 }]
            )
        );
        expect(cards[0]?.definition).toBe('    y()\n  z(), text');
    });

    it.each([
        ['<pre>x ={{c1:: 1}}</pre>', '1'],
        ['<pre>f({{c1::a}},{{c1:: b}})</pre>', 'a, b'],
        ['<pre>{{c2::x}}{{c1:: y}}</pre>', 'y'],
        ['<pre>{{c1::    y()}}</pre>', '    y()'],
        ['<pre><code>{{c1::    y()}}</code></pre>', '    y()'],
        ['<pre>if x:\n{{c1::    y()}}</pre>', '    y()'],
        ['<pre>if x:<br>{{c1::    y()}}</pre>', '    y()'],
        ['<pre>if x:{{c1::\n    y()}}</pre>', '    y()'],
    ])(
        'keeps only the indentation of a cloze answer in %j',
        async (field, answer) => {
            const { cards } = await parseApkg(
                await withNotetypes(
                    11,
                    [{ id: 1, mid: CLOZE.id, flds: `${field}\x1f` }],
                    [{ nid: 1, did: 1 }]
                )
            );
            expect(cards[0]?.definition).toBe(answer);
        }
    );

    it('strips a multi-line cloze answer and shows its hint', async () => {
        const { cards } = await parseApkg(
            await withNotetypes(
                11,
                [
                    {
                        id: 1,
                        mid: CLOZE.id,
                        flds: '{{c1::one<br>two::hint}} and {{c1::three}}\x1f',
                    },
                ],
                [{ nid: 1, did: 1 }]
            )
        );

        expect(cards.map((card) => [card.term, card.definition])).toEqual([
            ['[hint] and [...]', 'one\ntwo, three'],
        ]);
    });

    it("puts each cloze card in its card's deck", async () => {
        const result = await parseApkg(
            await withNotetypes(
                11,
                [
                    {
                        id: 1,
                        mid: CLOZE.id,
                        flds: '{{c1::a}} {{c2::b}} {{c3::c}}\x1f',
                    },
                ],
                [
                    { nid: 1, did: 10, ord: 0 },
                    { nid: 1, did: 20, ord: 1 },
                ],
                {
                    decks: [
                        { id: 10, name: 'A' },
                        { id: 20, name: 'B' },
                    ],
                }
            )
        );

        expect(
            result.decks.map((deck) => [
                deck.name,
                deck.cards.map((card) => result.cardRefs.get(card.cardUUID)),
            ])
        ).toEqual([
            [
                'A',
                [
                    { noteId: 1, ord: 0 },
                    { noteId: 1, ord: 2 },
                ],
            ],
            ['B', [{ noteId: 1, ord: 1 }]],
        ]);
    });

    it.each([11, 18] as const)(
        'makes one card for a Basic (and reversed card) note unless asked (schema %i)',
        async (schema) => {
            const bytes = await withNotetypes(
                schema,
                [{ id: 1, mid: BASIC_REVERSED.id, flds: 'front\x1fback' }],
                [
                    { nid: 1, did: 1, ord: 0 },
                    { nid: 1, did: 1, ord: 1 },
                ]
            );

            const plain = await parseApkg(bytes);
            expect(
                plain.cards.map((card) => [card.term, card.definition])
            ).toEqual([['front', 'back']]);
            expect(plain.reverseCardCount).toBe(1);

            const reversed = await parseApkg(bytes, { reversedCards: true });
            expect(
                reversed.cards.map((card) => [
                    card.term,
                    card.definition,
                    reversed.cardRefs.get(card.cardUUID),
                ])
            ).toEqual([
                ['front', 'back', { noteId: 1, ord: 0 }],
                ['back', 'front', { noteId: 1, ord: 1 }],
            ]);
            expect(reversed.reverseCardCount).toBe(1);
        }
    );

    // Creation date plus 200 days, at Anki's 4:00 rollover.
    const DUE = new Date(2026, 0, 201, 4).toISOString();
    /** Gives the card at `nid` and `ord` a review schedule. */
    const reviewed = (nid: number, ord: number, ivl: number) =>
        `UPDATE cards SET type = 2, queue = 2, due = 200, ivl = ${ivl}, factor = 2500, reps = 3, lapses = 1, odue = 0, data = '' WHERE nid = ${nid} AND ord = ${ord};`;
    const withSchedule = (...updates: string[]) => ({
        extraSql: `ALTER TABLE col ADD COLUMN crt INTEGER; UPDATE col SET crt = ${
            new Date(2026, 0, 1, 12).getTime() / 1000
        }; UPDATE cards SET type = 0, queue = 0, due = 1, ivl = 0; ${updates.join(' ')}`,
    });
    const schedules = (result: Awaited<ReturnType<typeof parseApkg>>) =>
        result.cards.map((card) => [
            card.definition,
            result.progress.get(card.cardUUID)?.scheduledDays,
        ]);

    it.each([11, 18] as const)(
        'matches a schedule to its card and leaves new cards out (schema %i)',
        async (schema) => {
            const result = await parseApkg(
                await withNotetypes(
                    schema,
                    [
                        { id: 1, mid: BASIC.id, flds: 'a\x1fold' },
                        { id: 2, mid: BASIC.id, flds: 'b\x1fnew' },
                    ],
                    [
                        { nid: 1, did: 1 },
                        { nid: 2, did: 1 },
                    ],
                    withSchedule(reviewed(1, 0, 30))
                )
            );
            const cardUUID = result.cards[0]!.cardUUID;
            expect([...result.progress]).toEqual([
                [
                    cardUUID,
                    expect.objectContaining({
                        cardUUID,
                        nextReview: DUE,
                        state: 'Review',
                        stability: 30,
                        lapses: 1,
                    }),
                ],
            ]);
        }
    );

    it('gives each card of a reversed note its own schedule', async () => {
        const bytes = await withNotetypes(
            11,
            [{ id: 1, mid: BASIC_REVERSED.id, flds: 'front\x1fback' }],
            [
                { nid: 1, did: 1, ord: 0 },
                { nid: 1, did: 1, ord: 1 },
            ],
            withSchedule(reviewed(1, 0, 30), reviewed(1, 1, 7))
        );
        expect(schedules(await parseApkg(bytes))).toEqual([['back', 30]]);
        expect(
            schedules(await parseApkg(bytes, { reversedCards: true }))
        ).toEqual([
            ['back', 30],
            ['front', 7],
        ]);
    });

    it('gives each cloze card its own schedule', async () => {
        const result = await parseApkg(
            await withNotetypes(
                11,
                [{ id: 1, mid: CLOZE.id, flds: '{{c1::a}} {{c2::b}}\x1f' }],
                [
                    { nid: 1, did: 1, ord: 0 },
                    { nid: 1, did: 1, ord: 1 },
                ],
                withSchedule(reviewed(1, 1, 7))
            )
        );
        expect(schedules(result)).toEqual([
            ['a', undefined],
            ['b', 7],
        ]);
    });

    it('has no schedules for a package exported without them', async () => {
        const result = await parseApkg(
            await withNotetypes(
                11,
                [{ id: 1, mid: BASIC.id, flds: 'a\x1fb' }],
                [{ nid: 1, did: 1 }],
                withSchedule()
            )
        );
        expect(result.cards).toHaveLength(1);
        expect(result.progress.size).toBe(0);
    });

    it('keeps the Add Reverse flag out of the notes', async () => {
        const result = await parseApkg(
            await withNotetypes(
                11,
                [
                    {
                        id: 1,
                        mid: OPTIONAL_REVERSED.id,
                        flds: 'one\x1funo\x1f',
                    },
                    {
                        id: 2,
                        mid: OPTIONAL_REVERSED.id,
                        flds: 'two\x1fdos\x1fy',
                    },
                ],
                [
                    { nid: 1, did: 1, ord: 0 },
                    { nid: 2, did: 1, ord: 0 },
                    { nid: 2, did: 1, ord: 1 },
                ]
            )
        );

        expect(
            result.cards.map((card) => [card.term, noteTexts(card)])
        ).toEqual([
            ['one', []],
            ['two', []],
        ]);
        expect(result.reverseCardCount).toBe(1);
    });

    it.each([11, 18] as const)(
        'maps a custom note type through its template (schema %i)',
        async (schema) => {
            const { cards } = await parseApkg(
                await withNotetypes(
                    schema,
                    [
                        {
                            id: 1,
                            mid: VOCAB.id,
                            flds: 'cat\x1f猫\x1fねこ\x1fcommon',
                        },
                        {
                            id: 2,
                            mid: VOCAB.id,
                            flds: 'dog\x1f犬\x1f\x1fpet',
                        },
                    ],
                    [
                        { nid: 1, did: 1 },
                        { nid: 2, did: 1 },
                    ]
                )
            );

            expect(
                cards.map((card) => [
                    card.term,
                    card.definition,
                    noteTexts(card),
                ])
            ).toEqual([
                ['猫', 'ねこ', ['Meaning: cat', 'Extra: common']],
                ['犬', 'dog', ['Extra: pet']],
            ]);
        }
    );

    it("imports a note's first valid card even when Anki's first card is empty", async () => {
        const twoWay: NotetypeRow = {
            id: 108,
            fields: ['A', 'B', 'C'],
            templates: [
                { qfmt: '{{A}}', afmt: `${ANSWER}{{B}}` },
                { qfmt: '{{B}}', afmt: `${ANSWER}{{C}}` },
            ],
        };
        const result = await parseApkg(
            await buildCollection({
                schema: 11,
                decks: [{ id: 1, name: 'Default' }],
                notes: [{ id: 1, mid: twoWay.id, flds: '\x1fx\x1fy' }],
                cards: [
                    { nid: 1, did: 1, ord: 0 },
                    { nid: 1, did: 1, ord: 1 },
                ],
                notetypes: [twoWay],
            }).then((dbBytes) => pkg({ 'collection.anki2': dbBytes }))
        );

        expect(
            result.cards.map((card) => [
                card.term,
                card.definition,
                result.cardRefs.get(card.cardUUID),
            ])
        ).toEqual([['x', 'y', { noteId: 1, ord: 1 }]]);
        expect(result.reverseCardCount).toBe(0);
    });

    it('maps Basic (type in the answer)', async () => {
        const { cards } = await parseApkg(
            await withNotetypes(
                11,
                [{ id: 1, mid: TYPING.id, flds: 'hola\x1fhello' }],
                [{ nid: 1, did: 1 }]
            )
        );

        expect(cards.map((card) => [card.term, card.definition])).toEqual([
            ['hola', 'hello'],
        ]);
    });

    it.each([11, 18] as const)(
        'skips and counts Image Occlusion notes (schema %i)',
        async (schema) => {
            const mixed = await parseApkg(
                await withNotetypes(
                    schema,
                    [
                        { id: 1, mid: IMAGE_OCCLUSION.id, flds: IO_FIELDS },
                        { id: 2, mid: IMAGE_OCCLUSION.id, flds: IO_FIELDS },
                        { id: 3, mid: BASIC.id, flds: 'front\x1fback' },
                    ],
                    [
                        { nid: 1, did: 1 },
                        { nid: 2, did: 1 },
                        { nid: 3, did: 1 },
                    ]
                )
            );
            expect(terms(mixed.cards)).toEqual(['front']);
            expect(mixed.imageOcclusionSkipped).toBe(2);

            const onlyOcclusion = await parseApkg(
                await withNotetypes(
                    schema,
                    [
                        { id: 1, mid: IMAGE_OCCLUSION.id, flds: IO_FIELDS },
                        { id: 2, mid: IMAGE_OCCLUSION.id, flds: IO_FIELDS },
                    ],
                    [
                        { nid: 1, did: 1 },
                        { nid: 2, did: 1 },
                    ]
                )
            );
            expect(onlyOcclusion.errorKey).toBe('noCards');
            expect(onlyOcclusion.imageOcclusionSkipped).toBe(2);
        }
    );

    it('still skips Image Occlusion when templates cannot be read', async () => {
        const result = await parseApkg(
            await withNotetypes(
                18,
                [
                    { id: 1, mid: IMAGE_OCCLUSION.id, flds: IO_FIELDS },
                    { id: 2, mid: BASIC_REVERSED.id, flds: 'front\x1fback' },
                ],
                [
                    { nid: 1, did: 1 },
                    { nid: 2, did: 1, ord: 0 },
                    { nid: 2, did: 1, ord: 1 },
                ],
                { extraSql: 'DROP TABLE templates' }
            )
        );

        expect(result.imageOcclusionSkipped).toBe(1);
        expect(
            result.cards.map((card) => [card.term, card.definition])
        ).toEqual([['front', 'back']]);
        expect(result.reverseCardCount).toBe(0);
    });

    it('reads an unknown note type by position, extra fields into notes', async () => {
        const bytes = await withNotetypes(
            11,
            [
                { id: 1, flds: 'a\x1fb\x1fc\x1f\x1fd' },
                { id: 2, mid: 999, flds: 'e\x1ff' },
            ],
            [
                { nid: 1, did: 1, ord: 0 },
                { nid: 1, did: 1, ord: 1 },
                { nid: 2, did: 1 },
            ]
        );

        for (const options of [{}, { reversedCards: true }]) {
            const result = await parseApkg(bytes, options);
            expect(
                result.cards.map((card) => [
                    card.term,
                    card.definition,
                    noteTexts(card),
                ])
            ).toEqual([
                ['a', 'b', ['c', 'd']],
                ['e', 'f', []],
            ]);
            expect(result.reverseCardCount).toBe(0);
        }
    });

    it('reads by position when col.models is not valid JSON', async () => {
        const result = await parseApkg(
            await withNotetypes(
                11,
                [{ id: 1, mid: BASIC.id, flds: 'front\x1fback' }],
                [{ nid: 1, did: 1 }],
                { models: '{not json' }
            )
        );

        expect(result.error).toBeNull();
        expect(terms(result.cards)).toEqual(['front']);
    });

    it('counts media in note-only and media-only fields', async () => {
        const result = await parseApkg(
            await withNotetypes(
                11,
                [
                    {
                        id: 1,
                        mid: CLOZE.id,
                        flds: '{{c1::x}}\x1f<img src="x.png">more',
                    },
                    {
                        id: 2,
                        mid: AUDIO_VOCAB.id,
                        flds: 'gato\x1fcat\x1f[sound:x.mp3]',
                    },
                ],
                [
                    { nid: 1, did: 1 },
                    { nid: 2, did: 1 },
                ]
            )
        );

        expect(
            result.cards.map((card) => [card.term, noteTexts(card)])
        ).toEqual([
            ['[...]', ['Back Extra: more']],
            ['gato', []],
        ]);
        expect(result.media.skipped).toHaveLength(2);
    });
});

describe.each([
    [11, 'legacy'],
    [18, 'current'],
] as const)('parseApkg media (schema %i, %s list)', (schema, format) => {
    const FILES: PackedFile[] = [
        ['cat.png', pngBytes()],
        ['dog.png', pngBytes(80)],
        ['cat.mp3', mp3Bytes()],
        ['map.svg', svgBytes()],
    ];
    const parse = async (
        mid: number,
        flds: string,
        {
            ords = [0],
            ...options
        }: { ords?: number[]; reversedCards?: boolean } = {}
    ) => {
        const db = await buildCollection({
            schema,
            decks: [{ id: 1, name: 'Default' }],
            notes: [{ id: 1, mid, flds }],
            cards: ords.map((ord) => ({ nid: 1, did: 1, ord })),
            notetypes: ALL_NOTETYPES,
        });
        return parseApkg(
            packageOf({
                ...(schema === 18
                    ? { 'collection.anki21b': zstd(db) }
                    : { 'collection.anki2': db }),
                ...mediaEntries(FILES, format),
            }),
            { includeMedia: true, ...options }
        );
    };
    type Result = Awaited<ReturnType<typeof parse>>;
    const summary = ({ cards, media }: Result) =>
        cards.map((card) => [
            card.term,
            card.definition,
            (media.files.get(card.cardUUID) ?? []).map(
                ({ side, file }) => `${side}: ${file.name}`
            ),
        ]);

    it.each([
        [
            'an image on the front and a sound on the back',
            BASIC.id,
            'Katze<img src="cat.png">\x1fcat[sound:cat.mp3]',
            [['Katze', 'cat', ['term: cat.png', 'definition: cat.mp3']]],
        ],
        [
            'an image-only front',
            BASIC.id,
            '<img src="cat.png">\x1fcat',
            [['', 'cat', ['term: cat.png']]],
        ],
        [
            'an image-only back',
            BASIC.id,
            'cat\x1f<img src="cat.png">',
            [['cat', '', ['definition: cat.png']]],
        ],
        [
            'an audio-only front',
            BASIC.id,
            '[sound:cat.mp3]\x1fcat',
            [['', 'cat', ['term: cat.mp3']]],
        ],
        [
            'audio its template plays on the front',
            AUDIO_VOCAB.id,
            'gato\x1fcat\x1f[sound:cat.mp3]',
            [['gato', 'cat', ['term: cat.mp3']]],
        ],
        [
            'an image in a field that becomes a card note',
            VOCAB.id,
            'cat\x1f猫\x1fねこ\x1f<img src="cat.png">',
            [['猫', 'ねこ', ['definition: cat.png']]],
        ],
        [
            'an image in the extra field of a cloze note',
            CLOZE.id,
            'A {{c1::cat}}\x1f<img src="cat.png">',
            [['A [...]', 'cat', ['definition: cat.png']]],
        ],
        [
            'images inside and outside a cloze deletion',
            CLOZE.id,
            '<img src="dog.png">or {{c1::this <img src="cat.png">}}\x1f',
            [['or [...]', 'this', ['term: dog.png', 'definition: cat.png']]],
        ],
        [
            'an image in a cloze field without a deletion',
            TWO_CLOZES.id,
            'A {{c1::cat}}\x1f<img src="cat.png">',
            [['A [...]', 'cat', ['definition: cat.png']]],
        ],
        [
            'a file only in a field the card never shows',
            OPTIONAL_REVERSED.id,
            'a\x1fb\x1f<img src="cat.png">',
            [['a', 'b', []]],
        ],
    ])('places %s', async (_name, mid, flds, expected) => {
        const result = await parse(mid, flds);
        expect(result.error).toBeNull();
        expect(summary(result)).toEqual(expected);
        expect(result.media.skipped).toEqual([]);
    });

    it('swaps the sides of a reversed card', async () => {
        const result = await parse(
            BASIC_REVERSED.id,
            '<img src="cat.png">\x1fcat',
            { ords: [0, 1], reversedCards: true }
        );
        expect(summary(result)).toEqual([
            ['', 'cat', ['term: cat.png']],
            ['cat', '', ['definition: cat.png']],
        ]);
    });

    it('keeps a card that loses a file and says which', async () => {
        const result = await parse(
            BASIC.id,
            'Map <img src="map.svg"><img src="none.png">\x1fcat[sound:cat.mp3]'
        );
        expect(summary(result)).toEqual([
            ['Map', 'cat', ['definition: cat.mp3']],
        ]);
        expect(result.media.skipped).toEqual([
            {
                cardUUID: result.cards[0]?.cardUUID,
                label: 'Map',
                files: [
                    { name: 'map.svg', reason: 'unsupported' },
                    { name: 'none.png', reason: 'missing' },
                ],
            },
        ]);
    });

    it('lists a card left out because its only image is unusable', async () => {
        const result = await parse(BASIC.id, '<img src="map.svg">\x1fFrance');
        expect(result.errorKey).toBe('noCards');
        expect(result.media.skipped).toEqual([
            {
                cardUUID: null,
                label: 'France',
                files: [{ name: 'map.svg', reason: 'unsupported' }],
            },
        ]);
    });

    it('lists a reversible note once unless reversed cards are on', async () => {
        const flds = '<img src="map.svg">\x1fFrance';
        const once = await parse(BASIC_REVERSED.id, flds, { ords: [0, 1] });
        expect(once.media.skipped).toHaveLength(1);
        const twice = await parse(BASIC_REVERSED.id, flds, {
            ords: [0, 1],
            reversedCards: true,
        });
        expect(twice.media.skipped).toHaveLength(2);
    });

    it('does not list a card that is empty anyway', async () => {
        const result = await parse(BASIC.id, '<img src="map.svg">text\x1f');
        expect(result.errorKey).toBe('noCards');
        expect(result.media.skipped).toEqual([]);
    });
});

describe('parseApkg without media', () => {
    it('names the cards an image-only side drops', async () => {
        const result = await parseApkg(
            await withNotetypes(
                11,
                [{ id: 1, mid: BASIC.id, flds: '<img src="a.png">\x1fcat' }],
                [{ nid: 1, did: 1 }]
            )
        );
        expect(result.errorKey).toBe('noCards');
        expect(result.media.skipped).toEqual([
            {
                cardUUID: null,
                label: 'cat',
                files: [{ name: 'a.png', reason: 'notImported' }],
            },
        ]);
    });
});
