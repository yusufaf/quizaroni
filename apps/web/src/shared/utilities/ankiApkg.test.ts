import { describe, it, expect } from 'vite-plus/test';
import { zipSync, type Zippable } from 'fflate';
import * as zlib from 'node:zlib';
import {
    compareDeckNames,
    deckNameParts,
    pickCollectionEntry,
    stripAnkiHtml,
    parseApkg,
} from './ankiApkg';

// @types/node 20 doesn't declare zstdCompressSync; Node 22.15+ has it.
const zstd = (bytes: Uint8Array): Uint8Array =>
    new Uint8Array(
        (
            zlib as unknown as {
                zstdCompressSync(b: Uint8Array): Uint8Array;
            }
        ).zstdCompressSync(bytes)
    );

type DeckRow = { id: number; name: string };
type NoteRow = { id: number; flds: string; tags?: string };
type CardRow = { nid: number; did: number; odid?: number; ord?: number };

/**
 * Builds a small Anki collection database. Schema 11 keeps deck names in the
 * `col.decks` JSON with `::` between levels; schema 18 keeps them in a
 * `decks` table with `\x1f` between levels and `name` declared
 * `COLLATE unicase`, which sql.js can open but can't sort or filter on.
 */
const buildCollection = async ({
    schema,
    decks,
    notes,
    cards,
}: {
    schema: 11 | 18;
    decks: DeckRow[];
    notes: NoteRow[];
    cards: CardRow[];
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
    db.run('CREATE TABLE col (id INTEGER PRIMARY KEY, decks TEXT NOT NULL)');
    notes.forEach((note) => {
        db.run('INSERT INTO notes (id, flds, tags) VALUES (?, ?, ?)', [
            note.id,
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
        db.run('INSERT INTO col (id, decks) VALUES (1, ?)', [
            JSON.stringify(json),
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
        // sql.js can't create a COLLATE unicase column, so rewrite the
        // declaration the way Anki writes it.
        db.run('PRAGMA writable_schema = ON');
        db.run(
            "UPDATE sqlite_master SET sql = replace(sql, 'COLLATE nocase', 'COLLATE unicase') WHERE name = 'decks'"
        );
        db.run('PRAGMA writable_schema = OFF');
    }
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

        const { cards, decks, error, mediaSkippedCount } =
            await parseApkg(zipped);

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
        expect(mediaSkippedCount).toBe(0);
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

        const { cards, mediaSkippedCount } = await parseApkg(zipped);

        expect(cards[0]).toMatchObject({ term: 'Hola', definition: 'Hello' });
        expect(mediaSkippedCount).toBe(1);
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

        const { cards, decks } = await parseApkg(
            pkg({ 'collection.anki2': dbBytes })
        );

        expect(terms(cards)).toEqual(['front', 'other']);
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
