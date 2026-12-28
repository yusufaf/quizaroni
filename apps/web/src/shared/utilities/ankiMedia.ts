import {
    type CardFileMetadata,
    MAX_CARD_FILE_BYTES,
    SNIFF_BYTES,
    type SniffedType,
    sniffContentType,
} from '@quizaroni/shared-types';
import type { Unzipped, UnzipFileInfo } from 'fflate';
import { protoNumber, protoString, readProto } from './ankiNotetypes';
import { jsonBytes } from './importSets';

/**
 * Images and audio in Anki packages. Fields refer to files by name
 * (`<img src>`, `[sound:…]`), the package's `media` entry lists the names,
 * and each file is a zip entry named after its place in that list. Older
 * packages list them as JSON; current ones as a zstd-compressed protobuf,
 * with every file zstd-compressed too.
 */

/** Why a file can't be imported. */
export type MediaProblem =
    | 'missing'
    | 'notInPackage'
    | 'unsupported'
    | 'empty'
    | 'tooLarge'
    | 'unreadable';

export type MediaFile = {
    name: string;
    contentType: SniffedType;
    size: number;
    /** Takes the file out of the package; throws if it's damaged. */
    read: () => Promise<File>;
};

export type CardMedia = { side: 'term' | 'definition'; file: MediaFile };

export type SkippedReason = MediaProblem | 'notImported';

/** One card's files that won't be imported. */
export type SkippedMedia = {
    /** Null when the card was left out, having nothing else on a side. */
    cardUUID: string | null;
    label: string;
    files: { name: string; reason: SkippedReason }[];
};

export type ImportMedia = {
    /** The files to add to each card, keyed by `cardUUID`. */
    files: Map<string, CardMedia[]>;
    skipped: SkippedMedia[];
};

type ListedFile = { entry: string; size?: number };

const LABEL_LENGTH = 80;
const BATCH_BYTES = 16 * 1024 * 1024;
const CHUNK_BYTES = 64 * 1024;
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];

const MEDIA_REF =
    /<img\b[^>]*?(?<![\w-])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))|\[sound:([^\]]*)\]/gi;

export const decodeEntities = (text: string): string =>
    text.includes('&')
        ? (new DOMParser().parseFromString(
              text.replace(/</g, '&lt;'),
              'text/html'
          ).body.textContent ?? '')
        : text;

/** The files a field's HTML shows or plays, in order, each once. */
export const mediaRefs = (html: string): string[] => {
    const refs = new Set<string>();
    for (const match of html.matchAll(MEDIA_REF)) {
        const raw = match[1] ?? match[2] ?? match[3] ?? match[4] ?? '';
        const ref = decodeEntities(raw).trim().normalize('NFC');
        if (ref) refs.add(ref);
    }
    return [...refs];
};

/** A ref as shown to the user: never a whole URL or base64 string. */
export const refLabel = (ref: string): string => {
    let label = ref;
    if (/^data:/i.test(ref)) {
        label = /^data:([^;,]*)/i.exec(ref)?.[1] || 'data:';
    } else if (/^(?:https?:)?\/\//i.test(ref)) {
        const [host = '', ...path] = ref
            .replace(/^(?:https?:)?\/\//i, '')
            .replace(/[?#].*$/, '')
            .split('/')
            .filter(Boolean);
        label = path.at(-1) ?? host;
    }
    return label.slice(0, LABEL_LENGTH);
};

/** What to call a card in a list of files: its text, else a file's name. */
export const cardLabel = (
    { term, definition }: { term: string; definition: string },
    fileName = ''
): string =>
    (term.trim() || definition.trim())
        .replace(/\s+/g, ' ')
        .slice(0, LABEL_LENGTH) || fileName;

const isZstd = (bytes: Uint8Array) =>
    ZSTD_MAGIC.every((byte, i) => bytes[i] === byte);

/** The files a package lists, by name. Empty if the list can't be read. */
export const readMediaList = async (
    raw: Uint8Array
): Promise<Map<string, ListedFile>> => {
    const list = new Map<string, ListedFile>();
    const add = (name: unknown, file: ListedFile) => {
        if (typeof name !== 'string' || name === '') return;
        const key = name.normalize('NFC');
        if (!list.has(key)) list.set(key, file);
    };
    try {
        if (isZstd(raw)) {
            const { decompress } = await import('fzstd');
            const entries = readProto(decompress(raw)).get(1) ?? [];
            entries.forEach((entry, index) => {
                if (!(entry instanceof Uint8Array)) return;
                const fields = readProto(entry);
                const legacyName = fields.get(255)?.[0];
                add(protoString(fields, 1), {
                    entry: String(legacyName ?? index),
                    // Protobuf leaves a zero out, so zero means unknown.
                    size: protoNumber(fields, 2) || undefined,
                });
            });
        } else {
            const names = JSON.parse(new TextDecoder().decode(raw)) as Record<
                string,
                unknown
            >;
            Object.entries(names ?? {}).forEach(([entry, name]) =>
                add(name, { entry })
            );
        }
    } catch {
        return new Map();
    }
    return list;
};

/** Decompresses until `enough` bytes are out, or to the end of the file. */
const inflateZstd = async (
    bytes: Uint8Array,
    enough = Infinity
): Promise<Uint8Array> => {
    const { Decompress } = await import('fzstd');
    const parts: Uint8Array[] = [];
    let total = 0;
    const stream = new Decompress((part) => {
        parts.push(part);
        total += part.length;
    });
    for (let at = 0; at < bytes.length && total < enough; at += CHUNK_BYTES) {
        const end = at + CHUNK_BYTES;
        stream.push(bytes.subarray(at, end), end >= bytes.length);
        // The size in the list is only a claim.
        if (total > MAX_CARD_FILE_BYTES && enough === Infinity) {
            throw new Error('File too large');
        }
    }
    const out = new Uint8Array(total);
    let offset = 0;
    parts.forEach((part) => {
        out.set(part, offset);
        offset += part.length;
    });
    return out;
};

const isOutsidePackage = (ref: string) => /^(?:https?:|\/\/|data:)/i.test(ref);

const findListed = (list: Map<string, ListedFile>, ref: string) => {
    const listed = list.get(ref);
    if (listed) return { name: ref, listed };
    try {
        const name = decodeURIComponent(ref).normalize('NFC');
        const decoded = list.get(name);
        return decoded && { name, listed: decoded };
    } catch {
        return undefined;
    }
};

const batchesOf = <T extends { packed: number }>(files: T[]): T[][] => {
    const batches: T[][] = [];
    let size = Infinity;
    files.forEach((file) => {
        if (size + file.packed > BATCH_BYTES) {
            batches.push([]);
            size = 0;
        }
        (batches.at(-1) as T[]).push(file);
        size += file.packed;
    });
    return batches;
};

/**
 * Finds the named files in a package and checks each one by its content, as
 * the server will. Nothing extracted is kept: `read` takes a file out again
 * when it's needed.
 */
export const openMedia = async (
    bytes: Uint8Array,
    names: Set<string>
): Promise<Map<string, MediaFile | MediaProblem>> => {
    const found = new Map<string, MediaFile | MediaProblem>();
    if (names.size === 0) return found;

    const { unzipSync } = await import('fflate');
    const infos = new Map<string, UnzipFileInfo>();
    let rawList: Uint8Array | undefined;
    try {
        rawList = unzipSync(bytes, {
            filter: (info) => {
                infos.set(info.name, info);
                return info.name === 'media';
            },
        }).media;
    } catch {
        // Every file then counts as missing.
    }
    const list = rawList ? await readMediaList(rawList) : new Map();
    const compressed = rawList !== undefined && isZstd(rawList);

    const extract = (entries: Set<string>): Unzipped =>
        unzipSync(bytes, { filter: ({ name }) => entries.has(name) });

    const readEntry = async (entry: string): Promise<Uint8Array> => {
        const packed = extract(new Set([entry]))[entry];
        if (!packed) throw new Error('Missing entry');
        const data = compressed ? await inflateZstd(packed) : packed;
        if (data.length === 0 || data.length > MAX_CARD_FILE_BYTES) {
            throw new Error('Empty or too large');
        }
        return data;
    };

    type Opened = { name: string; entry: string; size: number; packed: number };
    // Two refs can name one file, such as "a b.png" and "a%20b.png".
    const refsOf = new Map<string, string[]>();
    const toCheck: Opened[] = [];
    names.forEach((ref) => {
        if (isOutsidePackage(ref)) {
            found.set(ref, 'notInPackage');
            return;
        }
        const match = findListed(list, ref);
        const info = match && infos.get(match.listed.entry);
        if (!match || !info) {
            found.set(ref, 'missing');
            return;
        }
        const { entry } = match.listed;
        const size = compressed
            ? (match.listed.size ?? info.originalSize)
            : info.originalSize;
        if (size === 0) {
            found.set(ref, 'empty');
        } else if (size > MAX_CARD_FILE_BYTES) {
            found.set(ref, 'tooLarge');
        } else if (refsOf.has(entry)) {
            refsOf.get(entry)?.push(ref);
        } else {
            refsOf.set(entry, [ref]);
            toCheck.push({
                name: match.name,
                entry,
                size,
                packed: info.originalSize,
            });
        }
    });

    const check = async (
        { name, entry, size }: Opened,
        packed: Uint8Array | undefined
    ): Promise<MediaFile | MediaProblem> => {
        if (!packed) return 'unreadable';
        try {
            const head = compressed
                ? await inflateZstd(packed, SNIFF_BYTES)
                : packed;
            if (head.length === 0) return 'empty';
            const contentType = sniffContentType(head.subarray(0, SNIFF_BYTES));
            if (!contentType) return 'unsupported';
            return {
                name,
                contentType,
                size,
                read: async () =>
                    new File([(await readEntry(entry)) as BlobPart], name, {
                        type: contentType,
                    }),
            };
        } catch {
            return 'unreadable';
        }
    };

    const extractOne = (entry: string): Unzipped => {
        try {
            return extract(new Set([entry]));
        } catch {
            return {};
        }
    };

    for (const batch of batchesOf(toCheck)) {
        let entries: Unzipped | null = null;
        try {
            entries = extract(new Set(batch.map(({ entry }) => entry)));
        } catch {
            // One damaged entry fails the whole call, so go one by one.
        }
        for (const file of batch) {
            const { entry } = file;
            const packed = (entries ?? extractOne(entry))[entry];
            const result = await check(file, packed);
            refsOf.get(entry)?.forEach((ref) => found.set(ref, result));
        }
    }
    return found;
};

/** What a card's files will add to the stored size of its set. */
export const cardMediaBytes = (media: CardMedia[]): number =>
    media.reduce((total, { side, file }) => {
        const key = 'x'.repeat(73); // two UUIDs and a slash
        const stored: CardFileMetadata = {
            key,
            name: file.name.slice(0, 255),
            signedURL: `/api/files/${key}`,
            size: file.size,
            uploadedAt: '2026-01-01T00:00:00.000Z',
            contentType: file.contentType,
            association: side,
        };
        return total + jsonBytes(stored) + 1; // the comma
    }, 0);
