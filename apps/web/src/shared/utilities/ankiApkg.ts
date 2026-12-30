import type { Card, CardProgress } from 'shared/types';
import { clozeNumbers, joinClozeAnswers, renderCloze } from './ankiCloze';
import {
    cardLabel,
    decodeEntities,
    type ImportMedia,
    type MediaFile,
    type MediaProblem,
    mediaRefs,
    openMedia,
    refLabel,
    type SkippedReason,
} from './ankiMedia';
import {
    type AnkiNotetype,
    cardFields,
    clozeFields,
    conditionalOnlyFields,
    readNotetypes,
    relaxUnicase,
} from './ankiNotetypes';
import { ankiCardKey, readAnkiProgress } from './ankiSchedule';
import { normalizeCard } from './importUtils';

/**
 * Client-side parser for Anki `.apkg` and `.colpkg` packages: a zip archive
 * containing a SQLite `collection.anki2`/`.anki21`/`.anki21b` database
 * (notes, cards, decks) plus media files. Parsing happens entirely in the browser — no upload — since decks
 * may contain personal study data.
 *
 * Each note is mapped through its note type: the term and definition are
 * the fields its card template shows on the front and back, any other field
 * becomes a card note, a cloze note becomes one card per cloze number, and
 * Image Occlusion notes are skipped.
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

/** The Anki note and card template (`ord`) an imported card came from. */
export type AnkiCardRef = { noteId: number; ord: number };

export type ApkgParseResult = {
    /** Every deck's cards, in deck order. */
    cards: Card[];
    /** Decks holding at least one valid card, sorted by name. */
    decks: AnkiDeck[];
    error: string | null;
    errorKey: ApkgErrorKey | null;
    /** The cards' images and audio, and the files that can't be imported. */
    media: ImportMedia;
    /**
     * Each card's Anki note and template, keyed by `cardUUID`, which match it
     * to its Anki review schedule.
     */
    cardRefs: Map<string, AnkiCardRef>;
    /** Each reviewed card's schedule, keyed by `cardUUID`. */
    progress: Map<string, CardProgress>;
    /** Cards the `reversedCards` option adds (or added). */
    reverseCardCount: number;
    /** Image Occlusion notes left out. */
    imageOcclusionSkipped: number;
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

// Stand in for tags until whitespace is tidied. Unicode noncharacters, so they
// can't clash with a field's own text.
const LINE = '\uFDD0';
const ROW = '\uFDD1';
const CELL = '\uFDD2';
const PRE = '\uFDD3';

/** What a run of whitespace and tag markers becomes. */
const tidyGap = (gap: string, offset: number, whole: string): string => {
    if (offset + gap.length === whole.length) return '';
    if (gap === ' ' && offset > 0) return gap;
    const start = offset === 0;
    const row = gap.lastIndexOf(ROW);
    const cells = gap.slice(row + 1).split(CELL).length - 1;
    if (cells > 0) {
        // Empty cells keep their separator, so later text stays in its column.
        return start || row >= 0
            ? (start ? '' : '\n') + `${CELL} `.repeat(cells - 1)
            : `${` ${CELL}`.repeat(cells)} `;
    }
    const pre = gap.lastIndexOf(PRE);
    const lastTag = Math.max(row, gap.lastIndexOf(LINE), pre);
    // Ignore the opening newline, even with inline tags between it and
    // <pre>. The following spaces and tabs belong to the first line.
    if (pre >= 0 && pre === lastTag) {
        return (start ? '' : '\n') + gap.slice(pre + 1).replace(/^\s*\n/, '');
    }
    if (start) return '';
    if (lastTag < 0) return gap.replace(/\n\s*\n/, '\n');
    // A newline next to a tag, and the indentation after it, only lay out the
    // HTML source. Other spaces are the author's.
    return '\n' + gap.slice(lastTag + 1).replace(/^\s*\n[ \t]*/, '');
};

/**
 * Converts an Anki note field's HTML into plain text: drops `[sound:…]` /
 * `<img>` media references (reporting that media was present), puts blocks,
 * list items and table rows on their own lines, joins a row's cells with
 * ` | `, strips the remaining tags, and decodes every HTML entity once.
 */
export const stripAnkiHtml = (
    field: string
): { text: string; hadMedia: boolean } => {
    const hadMedia =
        /\[sound:[^\]]*\]/i.test(field) || /<img\b[^>]*>/i.test(field);

    const stripped = field
        .replace(/\[sound:[^\]]*\]/gi, '')
        .replace(/<\/?(?:table|tr)\b[^>]*>/gi, ROW)
        .replace(/<t[dh]\b[^>]*>/gi, CELL)
        .replace(/<pre\b[^>]*>/gi, PRE)
        .replace(
            /<\/?(?:br|hr|div|p|ul|ol|li|dl|dt|dd|h[1-6]|blockquote|pre|caption)\b[^>]*>/gi,
            LINE
        )
        .replace(/<[^>]+>/g, '');

    const text = decodeEntities(stripped)
        .replace(/[\s\uFDD0-\uFDD3]+/g, tidyGap)
        // With a single line there are no columns to line up.
        .replace(/^(?=.*$)\uFDD2[\uFDD2 ]*/, '')
        .replaceAll(CELL, '|')
        .replace(/\u00a0/g, ' ');

    return { text, hadMedia };
};

const failure = (error: string, errorKey: ApkgErrorKey): ApkgParseResult => ({
    cards: [],
    decks: [],
    error,
    errorKey,
    media: { files: new Map(), skipped: [] },
    cardRefs: new Map(),
    progress: new Map(),
    reverseCardCount: 0,
    imageOcclusionSkipped: 0,
});

type NoteRows = {
    noteId: number;
    mid: number | null;
    flds: string;
    tags: string | null;
    cards: { ord: number; deckId: number }[];
};

type NoteCard = {
    deckId: number;
    ord: number;
    term: string;
    definition: string;
    notes: number[];
    /** The files each side refers to. */
    termMedia: string[];
    definitionMedia: string[];
    /** A card beyond the note's first, made only with `reversedCards`. */
    extra: boolean;
};

type NotetypeLayout = {
    notetype: AnkiNotetype | undefined;
    cloze: number[];
    hidden: Set<number>;
    cards: Map<number, { front: number[]; back: number[] }>;
};

const fieldRefs = (fields: string[], ords: number[]): string[] => [
    ...new Set(ords.flatMap((ord) => mediaRefs(fields[ord] ?? ''))),
];

const firstText = (fields: string[], ords: number[]) =>
    ords.find((ord) => stripAnkiHtml(fields[ord] ?? '').text !== '');

/**
 * The cards a note makes, before validation: for a cloze note one per cloze
 * number, else one per card row whose template is known (only the first
 * when it isn't). Field ords in `notes` are the fields left for card notes.
 * A file in a field the front doesn't show goes to the definition, even if
 * the field becomes a card note, so the front never gives the answer away.
 */
const noteCards = (note: NoteRows, layout: NotetypeLayout): NoteCard[] => {
    const fields = note.flds.split('\x1f');
    const { notetype } = layout;
    const firstRow = note.cards[0] as { ord: number; deckId: number };
    const rest = (used: number[]) =>
        fields
            .map((_field, ord) => ord)
            .filter((ord) => !used.includes(ord) && !layout.hidden.has(ord));

    if (notetype?.cloze) {
        const numbers = [
            ...new Set(
                layout.cloze.flatMap((ord) => clozeNumbers(fields[ord] ?? ''))
            ),
        ].sort((a, b) => a - b);
        const others = rest(layout.cloze);
        const withoutCloze = layout.cloze.filter(
            (ord) => clozeNumbers(fields[ord] ?? '').length === 0
        );
        const { front } = cardFields(
            notetype,
            Math.min(...notetype.templates.keys())
        );
        const otherFront = others.filter((ord) => front.includes(ord));
        const otherBack = others.filter((ord) => !front.includes(ord));
        return numbers.map((n) => {
            const rendered = layout.cloze
                .map((ord) => renderCloze(fields[ord] ?? '', n))
                .filter((side) => side !== null);
            return {
                deckId: (
                    note.cards.find((card) => card.ord === n - 1) ?? firstRow
                ).deckId,
                ord: n - 1,
                term: rendered
                    .map((side) => stripAnkiHtml(side.question).text)
                    .join('\n'),
                definition: joinClozeAnswers(
                    rendered
                        .flatMap((side) => side.answers)
                        .map((answer) => stripAnkiHtml(answer).text)
                        .filter(Boolean)
                ),
                notes: others,
                termMedia: [
                    ...new Set([
                        ...rendered.flatMap((side) => mediaRefs(side.question)),
                        ...fieldRefs(fields, otherFront),
                    ]),
                ],
                definitionMedia: [
                    ...new Set([
                        ...rendered.flatMap((side) =>
                            side.answers.flatMap(mediaRefs)
                        ),
                        ...fieldRefs(fields, [...otherBack, ...withoutCloze]),
                    ]),
                ],
                extra: false,
            };
        });
    }

    const rows = notetype?.templates.size
        ? note.cards.filter(
              (card, i) => i === 0 || notetype.templates.has(card.ord)
          )
        : [firstRow];
    return rows.map((row, i) => {
        let sides = layout.cards.get(row.ord);
        if (!sides) {
            sides = notetype
                ? cardFields(notetype, row.ord)
                : { front: [0], back: [1] };
            layout.cards.set(row.ord, sides);
        }
        const term = firstText(fields, sides.front);
        const definition = firstText(fields, sides.back);
        const used = [term, definition].filter((ord) => ord !== undefined);
        return {
            deckId: row.deckId,
            ord: row.ord,
            term: stripAnkiHtml(fields[term ?? -1] ?? '').text,
            definition: stripAnkiHtml(fields[definition ?? -1] ?? '').text,
            notes: rest(used),
            termMedia: fieldRefs(
                fields,
                sides.front.filter((ord) => !layout.hidden.has(ord))
            ),
            definitionMedia: fieldRefs(fields, rest(sides.front)),
            extra: i > 0,
        };
    });
};

/**
 * Parses an Anki `.apkg` or `.colpkg` file (already read into memory as
 * bytes) into validated Quizaroni cards, grouped by deck. With `includeMedia`,
 * `media.files` holds the images and audio of each card; without it they are
 * left out. Either way `media.skipped` names the cards that lose files, so
 * callers can tell the user instead of dropping them silently. A note's cards beyond its first (such as the
 * back-to-front card of Basic (and reversed card)) are counted in
 * `reverseCardCount` and only imported with `reversedCards`.
 */
export const parseApkg = async (
    bytes: Uint8Array,
    {
        reversedCards = false,
        includeMedia = false,
    }: { reversedCards?: boolean; includeMedia?: boolean } = {}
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

        try {
            relaxUnicase(db);
        } catch {
            // Note types then map by field position.
        }
        const deckNames = readDeckNames(db);
        const notetypes = readNotetypes(db);
        const rows =
            db.exec(
                'SELECT n.id, n.mid, n.flds, n.tags, c.ord, c.did, c.odid FROM cards c JOIN notes n ON n.id = c.nid ORDER BY n.id, c.ord, c.id'
            )[0]?.values ?? [];

        const notes: NoteRows[] = [];
        rows.forEach((row) => {
            const [noteId, mid, flds, tags, ord, did, odid] = row as [
                number,
                number | null,
                string | null,
                string | null,
                number,
                number,
                number | null,
            ];
            // A card in a filtered deck keeps its home deck in odid. A deck
            // missing from the list falls back to deck 1, as Anki's Check
            // Database does.
            const homeDeck = Number(odid) || Number(did);
            const deckId = deckNames.has(homeDeck) ? homeDeck : 1;
            const last = notes.at(-1);
            if (last?.noteId === noteId) {
                last.cards.push({ ord: Number(ord), deckId });
                return;
            }
            notes.push({
                noteId,
                mid: mid === null ? null : Number(mid),
                flds: flds ?? '',
                tags,
                cards: [{ ord: Number(ord), deckId }],
            });
        });

        const deckCards = new Map<number, Card[]>();
        const cardRefs = new Map<string, AnkiCardRef>();
        const layouts = new Map<number | null, NotetypeLayout>();
        const media: ImportMedia = { files: new Map(), skipped: [] };
        let reverseCardCount = 0;
        let imageOcclusionSkipped = 0;

        const layoutOf = (note: NoteRows): NotetypeLayout => {
            const notetype =
                note.mid === null ? undefined : notetypes.get(note.mid);
            const key = notetype ? note.mid : null;
            let layout = layouts.get(key);
            if (!layout) {
                layout = {
                    notetype,
                    cloze: notetype?.cloze ? clozeFields(notetype) : [],
                    hidden: notetype
                        ? conditionalOnlyFields(notetype)
                        : new Set(),
                    cards: new Map(),
                };
                layouts.set(key, layout);
            }
            return layout;
        };

        let opened = new Map<string, MediaFile | MediaProblem>();
        if (includeMedia) {
            const refs = new Set<string>();
            notes.forEach((note) => {
                const { notetype, hidden } = layoutOf(note);
                if (notetype?.imageOcclusion) return;
                note.flds.split('\x1f').forEach((field, ord) => {
                    if (hidden.has(ord)) return;
                    mediaRefs(field).forEach((ref) => refs.add(ref));
                });
            });
            opened = await openMedia(bytes, refs);
        }
        /** Splits a side's refs into its files and those left out. */
        const sideMedia = (refs: string[]) => {
            const files = new Set<MediaFile>();
            const skipped = new Map<string, SkippedReason>();
            refs.forEach((ref) => {
                const result = includeMedia
                    ? (opened.get(ref) ?? 'missing')
                    : 'notImported';
                if (typeof result === 'string') skipped.set(ref, result);
                else files.add(result);
            });
            return { files: [...files], skipped };
        };

        notes.forEach((note) => {
            const layout = layoutOf(note);
            const { notetype } = layout;
            if (notetype?.imageOcclusion) {
                imageOcclusionSkipped += 1;
                return;
            }
            const fields = note.flds.split('\x1f');
            const names = notetype?.fieldNames ?? [];
            const categories = (note.tags ?? '')
                .split(/\s+/)
                .map((tag) => tag.trim())
                .filter(Boolean);

            let keptCard = false;
            let listedDropped = false;
            noteCards(note, layout).forEach((entry) => {
                const term = sideMedia(entry.termMedia);
                const definition = sideMedia(entry.definitionMedia);
                const skipped = new Map([
                    ...term.skipped,
                    ...definition.skipped,
                ]);
                const listSkipped = (cardUUID: string | null) => {
                    if (skipped.size === 0) return;
                    const files = [...skipped].map(([ref, reason]) => ({
                        name: refLabel(ref),
                        reason,
                    }));
                    media.skipped.push({
                        cardUUID,
                        label: cardLabel(entry, files[0]?.name),
                        files,
                    });
                };
                // HTML conversion already removed padding. Trimming the sides
                // again would strip indentation from a leading code block.
                const lacksTerm = !entry.term.trim() && !term.files.length;
                const lacksDefinition =
                    !entry.definition.trim() && !definition.files.length;
                if (lacksTerm || lacksDefinition) {
                    const lostToMedia =
                        (lacksTerm && term.skipped.size > 0) ||
                        (lacksDefinition && definition.skipped.size > 0);
                    // Without reversed cards, a note is one card to the user.
                    const listed =
                        entry.extra &&
                        !reversedCards &&
                        (keptCard || listedDropped);
                    if (lostToMedia && !listed) {
                        listSkipped(null);
                        listedDropped = true;
                    }
                    return;
                }
                const normalized = normalizeCard(
                    {
                        categories,
                        notes: entry.notes
                            .map((ord) => ({
                                name: names[ord],
                                text: stripAnkiHtml(fields[ord] ?? '').text,
                            }))
                            .filter(({ text }) => text !== '')
                            .map(({ name, text }) => ({
                                text: name ? `${name}: ${text}` : text,
                            })),
                    },
                    entry.term,
                    entry.definition
                );
                // The first card that imports is the note's own, even when
                // Anki's first card had an empty side.
                if (entry.extra && keptCard) {
                    reverseCardCount += 1;
                    if (!reversedCards) return;
                }
                keptCard = true;
                const list = deckCards.get(entry.deckId) ?? [];
                list.push(normalized);
                deckCards.set(entry.deckId, list);
                cardRefs.set(normalized.cardUUID, {
                    noteId: note.noteId,
                    ord: entry.ord,
                });
                listSkipped(normalized.cardUUID);
                const files = [
                    ...term.files.map((file) => ({
                        side: 'term' as const,
                        file,
                    })),
                    ...definition.files.map((file) => ({
                        side: 'definition' as const,
                        file,
                    })),
                ];
                if (files.length > 0) {
                    media.files.set(normalized.cardUUID, files);
                }
            });
        });

        const ankiProgress = readAnkiProgress(db, new Date());
        const progress = new Map<string, CardProgress>();
        cardRefs.forEach(({ noteId, ord }, cardUUID) => {
            const row = ankiProgress.get(ankiCardKey(noteId, ord));
            if (row) progress.set(cardUUID, { ...row, cardUUID });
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
                media,
                imageOcclusionSkipped,
            };
        }
        return {
            cards,
            decks,
            error: null,
            errorKey: null,
            media,
            cardRefs,
            progress,
            reverseCardCount,
            imageOcclusionSkipped,
        };
    } catch {
        return failure(
            'This does not look like a valid Anki collection database.',
            'invalidCollection'
        );
    } finally {
        db?.close();
    }
};
