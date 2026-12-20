import { Card } from 'shared/types';
import { validateAndNormalizeCard } from './importUtils';

/**
 * Client-side parser for Anki `.apkg` and `.colpkg` packages: a zip archive
 * containing a SQLite `collection.anki2`/`.anki21`/`.anki21b` database
 * (notes, cards, decks) plus media files. Parsing happens entirely in the browser — no upload — since decks
 * may contain personal study data.
 *
 * `sql.js` and `fzstd` are dynamically imported so their WASM/JS payload
 * only loads when a user actually picks the .apkg import format.
 */

// Stable, locale-independent identifiers for each failure mode, so callers
// (ImportFlow) can map to a translated string instead of showing the
// English `error` message directly.
export type ApkgErrorKey =
    | 'tooLarge'
    | 'archiveUnreadable'
    | 'noCollection'
    | 'decompressFailed'
    | 'invalidCollection'
    | 'noCards';

export type AnkiDeck = { id: number; name: string; cards: Card[] };

export type ApkgParseResult = {
    /** Every deck's cards, in deck order. */
    cards: Card[];
    /** Decks holding at least one valid card, sorted by name. */
    decks: AnkiDeck[];
    error: string | null;
    errorKey: ApkgErrorKey | null;
    mediaSkippedCount: number;
};

/** Shown between the levels of a nested deck name: "Spanish › Verbs". */
export const DECK_NAME_SEPARATOR = ' › ';

// Anki has used three collection-database entry names across export
// generations. Newer entries are zstd-compressed and preferred when present
// because they reflect the most recent export.
const COLLECTION_ENTRY_PRIORITY = [
    'collection.anki21b',
    'collection.anki21',
    'collection.anki2',
];

// Exported so the file-picker/drop-zone can reject an oversized file before
// reading it into memory, rather than only after the fact inside parseApkg.
export const MAX_APKG_BYTES = 100 * 1024 * 1024;

/**
 * Picks the collection database entry to read from an .apkg or .colpkg's
 * file list, preferring the newest schema generation present, so the stub
 * `collection.anki2` a newer export carries is skipped. Returns null if none
 * of the known entry names are found (not a valid Anki package).
 */
export const pickCollectionEntry = (names: string[]): string | null => {
    for (const candidate of COLLECTION_ENTRY_PRIORITY) {
        if (names.includes(candidate)) return candidate;
    }
    return null;
};

/**
 * Splits a stored deck name into its levels. Schema 15 and later separate
 * levels with `\x1f`; older collections use `::`. A name with no level left
 * becomes "Default", as Anki shows it.
 */
export const deckNameParts = (
    raw: string,
    separator: '\x1f' | '::'
): string[] => {
    const parts = raw
        .split(separator)
        .map((part) => part.trim())
        .filter(Boolean);
    return parts.length > 0 ? parts : ['Default'];
};

/** Orders deck names level by level, ignoring case, a parent before its children. */
export const compareDeckNames = (a: string[], b: string[]): number => {
    const shared = Math.min(a.length, b.length);
    for (let i = 0; i < shared; i += 1) {
        const order = (a[i] as string).localeCompare(
            b[i] as string,
            undefined,
            {
                sensitivity: 'base',
            }
        );
        if (order !== 0) return order;
    }
    return a.length - b.length;
};

type Database = import('sql.js').Database;

const readDeckNames = (db: Database): Map<number, string[]> => {
    const names = new Map<number, string[]>();
    const hasDecksTable =
        db.exec(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'decks'"
        ).length > 0;
    if (hasDecksTable) {
        // decks.name is declared COLLATE unicase, a collation sql.js doesn't
        // have: comparing or sorting on it throws, so only select it.
        const rows = db.exec('SELECT id, name FROM decks')[0]?.values ?? [];
        rows.forEach(([id, name]) => {
            names.set(Number(id), deckNameParts(String(name ?? ''), '\x1f'));
        });
        return names;
    }
    const json = db.exec('SELECT decks FROM col')[0]?.values[0]?.[0];
    const decks = JSON.parse(String(json ?? '{}')) as Record<
        string,
        { id?: unknown; name?: unknown }
    >;
    Object.entries(decks).forEach(([key, deck]) => {
        names.set(
            Number(deck?.id ?? key),
            deckNameParts(typeof deck?.name === 'string' ? deck.name : '', '::')
        );
    });
    return names;
};

const NAMED_ENTITIES: Record<string, string> = {
    '&nbsp;': ' ',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
};

/**
 * Converts an Anki note field's HTML into plain text: drops `[sound:…]` /
 * `<img>` media references (reporting that media was present), converts
 * block-level breaks to newlines, strips remaining tags, and decodes the
 * common HTML entities Anki fields use.
 */
export const stripAnkiHtml = (
    field: string
): { text: string; hadMedia: boolean } => {
    let hadMedia = false;
    let text = field;

    if (/\[sound:[^\]]*\]/i.test(text) || /<img\b[^>]*>/i.test(text)) {
        hadMedia = true;
    }

    text = text.replace(/\[sound:[^\]]*\]/gi, '');
    text = text.replace(/<img\b[^>]*>/gi, '');
    text = text.replace(/<br\s*\/?>|<\/?(div|p)\b[^>]*>/gi, '\n');
    text = text.replace(/<[^>]+>/g, '');
    text = text.replace(
        /&nbsp;|&amp;|&lt;|&gt;|&quot;|&#39;|&apos;/gi,
        (match) => NAMED_ENTITIES[match.toLowerCase()] ?? match
    );
    text = text.replace(/&#(\d+);/g, (_match, code) =>
        String.fromCharCode(Number(code))
    );
    text = text.replace(/\n{2,}/g, '\n');

    return { text: text.trim(), hadMedia };
};

const failure = (error: string, errorKey: ApkgErrorKey): ApkgParseResult => ({
    cards: [],
    decks: [],
    error,
    errorKey,
    mediaSkippedCount: 0,
});

/**
 * Parses an Anki `.apkg` or `.colpkg` file (already read into memory as
 * bytes) into validated Quizaroni cards, grouped by deck. Media embedded in
 * fields is stripped rather than imported; `mediaSkippedCount` reports how
 * many cards were affected so callers can surface that to the user instead
 * of silently dropping it.
 */
export const parseApkg = async (
    bytes: Uint8Array
): Promise<ApkgParseResult> => {
    if (bytes.byteLength > MAX_APKG_BYTES) {
        return failure(
            'This file is too large to be a valid Anki package.',
            'tooLarge'
        );
    }

    let entries: Record<string, Uint8Array>;
    try {
        const { unzipSync } = await import('fflate');
        // Only the collection candidates: a .colpkg can hold thousands of
        // media files that would otherwise all be inflated for nothing.
        entries = unzipSync(bytes, {
            filter: ({ name }) => COLLECTION_ENTRY_PRIORITY.includes(name),
        });
    } catch {
        return failure(
            'Could not read this file as an Anki package.',
            'archiveUnreadable'
        );
    }

    const entryName = pickCollectionEntry(Object.keys(entries));
    if (!entryName) {
        return failure(
            'This does not look like a valid Anki package (no collection database found).',
            'noCollection'
        );
    }

    // entryName was chosen from Object.keys(entries), so the lookup is safe.
    let dbBytes = entries[entryName] as Uint8Array;
    if (entryName.endsWith('21b')) {
        try {
            const { decompress } = await import('fzstd');
            dbBytes = decompress(dbBytes);
        } catch {
            return failure(
                'Could not decompress this Anki package.',
                'decompressFailed'
            );
        }
    }

    let db: Database | null = null;
    try {
        const initSqlJs = (await import('sql.js')).default;
        // eslint-disable-next-line import/no-unresolved -- Vite's `?url` asset import
        const wasmUrl = (await import('sql.js/dist/sql-wasm.wasm?url'))
            .default as string;
        const SQL = await initSqlJs({ locateFile: () => wasmUrl });
        db = new SQL.Database(dbBytes);

        const deckNames = readDeckNames(db);
        // A note with cards in several decks is imported once, in the deck of
        // its lowest-ordinal card: the first row per note in this order.
        const rows =
            db.exec(
                'SELECT n.id, n.flds, n.tags, c.did, c.odid FROM cards c JOIN notes n ON n.id = c.nid ORDER BY n.id, c.ord, c.id'
            )[0]?.values ?? [];

        const deckCards = new Map<number, Card[]>();
        const seenNotes = new Set<number>();
        let mediaSkippedCount = 0;

        rows.forEach((row) => {
            const [noteId, rawFlds, rawTags, did, odid] = row as [
                number,
                string,
                string | null,
                number,
                number | null,
            ];
            if (seenNotes.has(noteId)) return;
            seenNotes.add(noteId);

            const fields = (rawFlds ?? '').split('\x1f');
            const front = stripAnkiHtml(fields[0] ?? '');
            const back = stripAnkiHtml(fields[1] ?? '');
            const categories = (rawTags ?? '')
                .split(/\s+/)
                .map((tag) => tag.trim())
                .filter(Boolean);

            const normalized = validateAndNormalizeCard({
                term: front.text,
                definition: back.text,
                categories,
            });
            if (!normalized) return;

            // A card in a filtered deck keeps its home deck in odid. A deck
            // missing from the list falls back to deck 1, as Anki's Check
            // Database does.
            const homeDeck = Number(odid) || Number(did);
            const deckId = deckNames.has(homeDeck) ? homeDeck : 1;
            const list = deckCards.get(deckId) ?? [];
            list.push(normalized);
            deckCards.set(deckId, list);
            if (front.hadMedia || back.hadMedia) {
                mediaSkippedCount += 1;
            }
        });

        const decks = [...deckCards.entries()]
            .map(([id, cards]) => ({
                id,
                parts: deckNames.get(id) ?? ['Default'],
                cards,
            }))
            .sort((a, b) => compareDeckNames(a.parts, b.parts))
            .map(({ id, parts, cards }) => ({
                id,
                name: parts.join(DECK_NAME_SEPARATOR),
                cards,
            }));
        const cards = decks.flatMap((deck) => deck.cards);

        if (cards.length === 0) {
            return {
                ...failure(
                    'No valid cards found in this Anki package.',
                    'noCards'
                ),
                mediaSkippedCount,
            };
        }
        return { cards, decks, error: null, errorKey: null, mediaSkippedCount };
    } catch {
        return failure(
            'This does not look like a valid Anki collection database.',
            'invalidCollection'
        );
    } finally {
        db?.close();
    }
};
