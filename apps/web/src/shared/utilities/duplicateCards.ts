import { Card } from 'shared/types';
import type { ImportMedia } from './ankiMedia';
import { stringSimilarity } from './stringSimilarity';

export type DuplicateKind = 'exact' | 'sameTerm' | 'reversed' | 'similar';

export type DuplicateMatch = {
    kind: DuplicateKind;
    source: 'existing' | 'batch';
    matchIndex: number;
    // Only strict-key matches against what the import already treated as a
    // duplicate (or a byte-identical card) are unticked; everything else is a
    // chip the user decides on.
    autoDeselect: boolean;
};

export type EditorDuplicate = { matchUUID: string; kind: DuplicateKind };

type MatchableCard = Pick<Card, 'term' | 'definition'> & {
    files?: Card['files'];
    // Images and audio an import will add. They count as part of their side,
    // since in one Anki package the same name is the same file.
    mediaNames?: { term: string[]; definition: string[] };
};

export const SIMILAR_TERM_THRESHOLD = 0.75;
// A shared definition held by dozens of cards ("verb", "noun") says nothing
// about duplication, and comparing every pair in it is quadratic.
export const MAX_BUCKET_SIZE = 50;

// The import's historical key plus NFC, so canonically identical text matches
// while anything visibly different (accents, punctuation, x² vs x2) does not.
export const strictKey = (value: string): string =>
    value.trim().toLowerCase().normalize('NFC');

// Only marks on alphabetic scripts are decoration that users drop when
// retyping; on kana or Devanagari a combining mark changes the letter.
const FOLDABLE_MARKS =
    /([\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])\p{M}+/gu;

export const looseKey = (value: string): string =>
    strictKey(value)
        .normalize('NFKC')
        .toLowerCase()
        .normalize('NFD')
        .replace(FOLDABLE_MARKS, '$1')
        .normalize('NFC')
        .replace(/ß/g, 'ss')
        // self-esteem = self esteem, but -5, C#, f'(x) and 50% keep the mark
        // that makes them a different card.
        .replace(/(\p{L})-(?=\p{L})/gu, '$1 ')
        .replace(/[^\P{P}#%'′-]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

type Keys = {
    strictTerm: string;
    strictDefinition: string;
    looseTerm: string;
    looseDefinition: string;
    hasFiles: boolean;
    hasMediaNames: boolean;
};

// Cards are replaced, never mutated, when edited, so object identity is a
// safe cache key and typing in one card only re-derives that card's keys.
const keyCache = new WeakMap<MatchableCard, Keys>();

const sideKey = (text: string, names: string[] = []) =>
    [strictKey(text), ...names].join('\u0001');

const keysOf = (card: MatchableCard): Keys => {
    const cached = keyCache.get(card);
    if (cached) return cached;
    const keys: Keys = {
        strictTerm: sideKey(card.term, card.mediaNames?.term),
        strictDefinition: sideKey(card.definition, card.mediaNames?.definition),
        looseTerm: looseKey(card.term),
        looseDefinition: looseKey(card.definition),
        hasFiles: (card.files?.length ?? 0) > 0,
        hasMediaNames: card.mediaNames !== undefined,
    };
    keyCache.set(card, keys);
    return keys;
};

const pairKey = (a: string, b: string) => `${a}\u0000${b}`;

// Spanish/German/English inflections (niño/niña, gato/gatos, Lehrer/Lehrerin)
// differ only in a short ending with nothing in common, while typos
// (colour/color, Mitochondria/Mitochondira) keep the same final letter or
// swap the same letters (mitochondrai/mitochondria). A dropped last letter
// (photosynthesi) looks exactly like a plural and is not flagged.
const sameLetters = (a: string, b: string) =>
    [...a].sort().join('') === [...b].sort().join('');

export const isInflectionPair = (a: string, b: string): boolean => {
    if (a === b) return false;
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
        prefix++;
    }
    const tailA = a.slice(prefix);
    const tailB = b.slice(prefix);
    if (tailA.length > 3 || tailB.length > 3) return false;
    if (tailA === '' || tailB === '') return true;
    return tailA.at(-1) !== tailB.at(-1) && !sameLetters(tailA, tailB);
};

const isSimilarTerm = (a: Keys, b: Keys): boolean =>
    stringSimilarity(a.looseTerm, b.looseTerm) >= SIMILAR_TERM_THRESHOLD &&
    !isInflectionPair(a.looseTerm, b.looseTerm);

const canMatchExactly = (keys: Keys) =>
    keys.strictTerm !== '' && keys.strictDefinition !== '';

const canMatchLoosely = (keys: Keys) =>
    !keys.hasFiles &&
    !keys.hasMediaNames &&
    keys.looseTerm !== '' &&
    keys.looseDefinition !== '';

/** Cards as the import's duplicate check sees them, with their media. */
export const matchableCards = (
    cards: readonly Card[],
    files: ImportMedia['files'] = new Map()
): MatchableCard[] =>
    cards.map((card) => {
        const media = files.get(card.cardUUID);
        if (!media) return card;
        const namesOn = (wanted: 'term' | 'definition') =>
            media
                .filter(({ side }) => side === wanted)
                .map(({ file }) => file.name);
        return {
            ...card,
            mediaNames: {
                term: namesOn('term'),
                definition: namesOn('definition'),
            },
        };
    });

class CardIndex {
    private exact = new Map<string, number>();
    private terms = new Map<string, number>();
    private reversed = new Map<string, number>();
    private looseDefinitions = new Map<string, number[]>();

    constructor(private readonly keys: Keys[] = []) {}

    add(index: number, keys: Keys, { includeFilesForTerm = false } = {}) {
        this.keys[index] = keys;
        if (keys.strictTerm !== '' && (includeFilesForTerm || !keys.hasFiles)) {
            if (!this.terms.has(keys.strictTerm)) {
                this.terms.set(keys.strictTerm, index);
            }
        }
        if (!canMatchExactly(keys)) return;
        const exactKey = pairKey(keys.strictTerm, keys.strictDefinition);
        if (includeFilesForTerm || !keys.hasFiles) {
            if (!this.exact.has(exactKey)) this.exact.set(exactKey, index);
        }
        if (keys.hasFiles) return;
        const reversedKey = pairKey(keys.strictDefinition, keys.strictTerm);
        if (!this.reversed.has(reversedKey)) {
            this.reversed.set(reversedKey, index);
        }
        if (canMatchLoosely(keys)) {
            const bucket = this.looseDefinitions.get(keys.looseDefinition);
            if (!bucket) {
                this.looseDefinitions.set(keys.looseDefinition, [index]);
            } else if (bucket.length <= MAX_BUCKET_SIZE) {
                bucket.push(index);
            }
        }
    }

    findExact(keys: Keys): number | undefined {
        if (!canMatchExactly(keys)) return undefined;
        return this.exact.get(pairKey(keys.strictTerm, keys.strictDefinition));
    }

    findSameTerm(keys: Keys): number | undefined {
        if (keys.strictTerm === '') return undefined;
        return this.terms.get(keys.strictTerm);
    }

    findReversed(keys: Keys): number | undefined {
        if (keys.hasFiles || !canMatchExactly(keys)) return undefined;
        // A card whose term equals its definition is its own reverse.
        if (keys.strictTerm === keys.strictDefinition) return undefined;
        return this.reversed.get(
            pairKey(keys.strictTerm, keys.strictDefinition)
        );
    }

    findSimilar(keys: Keys): number | undefined {
        if (!canMatchLoosely(keys)) return undefined;
        const bucket = this.looseDefinitions.get(keys.looseDefinition);
        if (!bucket || bucket.length > MAX_BUCKET_SIZE) return undefined;
        return bucket.find((index) => {
            const other = this.keys[index];
            return other !== undefined && isSimilarTerm(keys, other);
        });
    }
}

/**
 * For each candidate, the strongest duplicate among the existing cards and the
 * candidates before it, or null. Precedence: anything auto-deselected first,
 * then exact > sameTerm > reversed > similar, existing before batch on a tie.
 */
export const findImportDuplicates = (
    candidates: readonly MatchableCard[],
    existing: readonly MatchableCard[]
): (DuplicateMatch | null)[] => {
    const existingIndex = new CardIndex();
    existing.forEach((card, index) =>
        // Today's import unticks a same-term row even when the existing card
        // has an image; keep that for the two auto-deselecting kinds.
        existingIndex.add(index, keysOf(card), { includeFilesForTerm: true })
    );
    const batchIndex = new CardIndex();

    return candidates.map((card, index) => {
        const keys = keysOf(card);
        const match = (
            kind: DuplicateKind,
            source: DuplicateMatch['source'],
            matchIndex: number | undefined,
            autoDeselect: boolean
        ): DuplicateMatch | null =>
            matchIndex === undefined
                ? null
                : { kind, source, matchIndex, autoDeselect };

        const batchSafe = keys.hasFiles ? undefined : batchIndex;
        const result =
            match('exact', 'existing', existingIndex.findExact(keys), true) ??
            match(
                'sameTerm',
                'existing',
                existingIndex.findSameTerm(keys),
                true
            ) ??
            match('exact', 'batch', batchSafe?.findExact(keys), true) ??
            match('sameTerm', 'batch', batchSafe?.findSameTerm(keys), false) ??
            match(
                'reversed',
                'existing',
                existingIndex.findReversed(keys),
                false
            ) ??
            match('reversed', 'batch', batchSafe?.findReversed(keys), false) ??
            match(
                'similar',
                'existing',
                existingIndex.findSimilar(keys),
                false
            ) ??
            match('similar', 'batch', batchSafe?.findSimilar(keys), false);

        batchIndex.add(index, keys);
        return result;
    });
};

const KIND_RANK: Record<DuplicateKind, number> = {
    exact: 0,
    sameTerm: 1,
    reversed: 2,
    similar: 3,
};

/**
 * Duplicate hints for the set editor, keyed by cardUUID. Symmetric: both cards
 * of a pair get a hint, so the card being typed in shows one even when its
 * twin is far down the list. Cards with images are skipped (same prompt,
 * different picture is not a duplicate).
 */
export const findEditorDuplicates = (
    cards: readonly (MatchableCard & Pick<Card, 'cardUUID'>)[]
): Map<string, EditorDuplicate> => {
    const index = new CardIndex();
    const result = new Map<string, EditorDuplicate>();

    const offer = (uuid: string, matchUUID: string, kind: DuplicateKind) => {
        const current = result.get(uuid);
        if (!current || KIND_RANK[kind] < KIND_RANK[current.kind]) {
            result.set(uuid, { matchUUID, kind });
        }
    };

    cards.forEach((card, position) => {
        const keys = keysOf(card);
        if (keys.hasFiles) return;
        const found: [DuplicateKind, number | undefined][] = [
            ['exact', index.findExact(keys)],
            ['sameTerm', index.findSameTerm(keys)],
            ['reversed', index.findReversed(keys)],
            ['similar', index.findSimilar(keys)],
        ];
        const best = found.find(([, matchIndex]) => matchIndex !== undefined);
        if (best) {
            const [kind, matchIndex] = best;
            const twin = cards[matchIndex as number];
            if (twin && twin.cardUUID !== card.cardUUID) {
                offer(card.cardUUID, twin.cardUUID, kind);
                offer(twin.cardUUID, card.cardUUID, kind);
            }
        }
        index.add(position, keys);
    });

    return result;
};
