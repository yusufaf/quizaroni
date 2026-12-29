import { LANGUAGE_SIDES } from '@quizaroni/shared-types';
import type { Card, Studyset, Updates, UUID } from 'shared/types';
import { isSwapOf, swapFileSides } from './cardSides';

type Side = 'mine' | 'theirs';

export type StudysetConflict =
    // null: deleted on that side
    | {
          kind: 'card';
          cardUUID: UUID;
          mine: Card | null;
          theirs: Card | null;
      }
    | {
          kind: 'field';
          field: 'title' | 'description';
          mine: string;
          theirs: string;
      }
    // both sides moved cards, to different orders
    | { kind: 'order' };

// Key order doesn't count: a file added in the editor and the same file read
// back from the server list their keys differently.
const canonical = (value: unknown) =>
    JSON.stringify(value, (_key, v: unknown) =>
        v !== null && typeof v === 'object' && !Array.isArray(v)
            ? Object.fromEntries(
                  Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))
              )
            : v
    );

export const same = (a: unknown, b: unknown) =>
    a === b || canonical(a) === canonical(b);

// The side whose value stands, or null when both changed it differently.
const winner = (base: unknown, mine: unknown, theirs: unknown): Side | null => {
    if (same(mine, theirs) || same(mine, base)) return 'theirs';
    return same(theirs, base) ? 'mine' : null;
};

const mergeNames = (
    base: string[] = [],
    mine: string[] = [],
    theirs: string[] = []
): string[] => {
    const side = winner(base, mine, theirs);
    if (side) return side === 'mine' ? mine : theirs;
    const kept = theirs.filter((x) => mine.includes(x) || !base.includes(x));
    const added = mine.filter((x) => !base.includes(x) && !kept.includes(x));
    return [...kept, ...added];
};

const mergeItems = <T>(
    idOf: (item: T) => string,
    base: T[] = [],
    mine: T[] = [],
    theirs: T[] = []
): T[] => {
    const side = winner(base, mine, theirs);
    if (side) return side === 'mine' ? mine : theirs;
    const byId = (items: T[]) => new Map(items.map((i) => [idOf(i), i]));
    const inBase = byId(base);
    const inMine = byId(mine);
    const inTheirs = byId(theirs);
    const kept = theirs
        .filter((i) => inMine.has(idOf(i)) || !inBase.has(idOf(i)))
        .map((item) => {
            const own = inMine.get(idOf(item));
            return own && winner(inBase.get(idOf(item)), own, item) === 'mine'
                ? own
                : item;
        });
    const added = mine.filter(
        (i) => !inBase.has(idOf(i)) && !inTheirs.has(idOf(i))
    );
    return [...kept, ...added];
};

const FACE_FIELDS = [
    'term',
    'definition',
    'backgroundColor',
    'textColor',
] as const;

// Resetting a colour stores '', and a card that never had one stores nothing.
const face = (card: Card) => FACE_FIELDS.map((field) => card[field] ?? '');

const withFaceOf = (card: Card, source: Card): Card => ({
    ...card,
    term: source.term,
    definition: source.definition,
    backgroundColor: source.backgroundColor,
    textColor: source.textColor,
});

// A star or a category isn't worth bringing a deleted card back for.
const editedSince = (base: Card, card: Card) =>
    !same(
        [face(base), base.files ?? [], base.notes ?? []],
        [face(card), card.files ?? [], card.notes ?? []]
    );

// Without a base both sides hold the same new card, which happens when an
// earlier save landed but its response was lost.
function mergeCard(
    base: Card | undefined,
    mine: Card,
    theirs: Card,
    prefer: Side
): { card: Card; clash: boolean } {
    const side = (ofBase: unknown, ofMine: unknown, ofTheirs: unknown) =>
        base || same(ofMine, ofTheirs)
            ? winner(ofBase, ofMine, ofTheirs)
            : null;

    const baseFace = base && face(base);
    const [mineFace, theirFace] = [face(mine), face(theirs)];
    const sides = FACE_FIELDS.map((_field, i) =>
        side(baseFace?.[i], mineFace[i], theirFace[i])
    );
    const clash = sides.includes(null);

    // Files are compared on the sides they had in the base, then follow the
    // text that is kept, so a swap on one side can't part them from it. A
    // card with no base is compared with the other side's copy.
    const swapped = {
        mine: isSwapOf(base ?? theirs, mine),
        theirs: !!base && isSwapOf(base, theirs),
    };
    const filesOf = (card: Card, isSwapped: boolean) =>
        isSwapped ? swapFileSides(card.files ?? []) : card.files;
    const files = mergeItems(
        (f) => f.key,
        base?.files,
        filesOf(mine, swapped.mine),
        filesOf(theirs, swapped.theirs)
    );
    const keepSwap = clash ? swapped[prefer] : swapped.mine || swapped.theirs;

    const rest: Card = {
        ...theirs,
        important:
            side(base?.important, mine.important, theirs.important) === 'theirs'
                ? theirs.important
                : mine.important,
        categories: mergeNames(
            base?.categories,
            mine.categories,
            theirs.categories
        ),
        files: keepSwap ? swapFileSides(files) : files,
        notes: mergeItems(
            (n) => n.noteUUID,
            base?.notes,
            mine.notes,
            theirs.notes
        ),
    };
    // One overlap takes the whole face from one side: mixing a swap here with
    // a fixed definition there would build a card neither side wrote.
    if (clash) {
        return { card: withFaceOf(rest, prefer === 'mine' ? mine : theirs), clash };
    }
    const from = (i: number) => (sides[i] === 'mine' ? mine : theirs);
    return {
        card: {
            ...rest,
            term: from(0).term,
            definition: from(1).definition,
            backgroundColor: from(2).backgroundColor,
            textColor: from(3).textColor,
        },
        clash,
    };
}

// Which side's order to start from; null when both moved cards differently.
function orderFrom(base: UUID[], mine: UUID[], theirs: UUID[]): Side | null {
    const only = (ids: UUID[], ...others: UUID[][]) => {
        const sets = others.map((o) => new Set(o));
        return ids.filter((id) => sets.every((s) => s.has(id)));
    };
    const mineShared = only(mine, base, theirs);
    const theirsShared = only(theirs, base, mine);
    const side = winner(only(base, mine, theirs), mineShared, theirsShared);
    if (side !== 'theirs' || !same(mineShared, theirsShared)) return side;
    // Neither moved an old card, so a difference is in a card that an earlier
    // save of mine added and I moved since.
    return same(only(mine, theirs), only(theirs, mine)) ? 'theirs' : 'mine';
}

function mergeOrder(
    start: UUID[],
    other: UUID[],
    kept: ReadonlyMap<UUID, Card>
): Card[] {
    const ids = start.filter((id) => kept.has(id));
    const placed = new Set(ids);
    // Each card only the other side has goes after the nearest card before it.
    let before: UUID | undefined;
    for (const id of other) {
        if (!kept.has(id)) continue;
        if (!placed.has(id)) {
            ids.splice(before === undefined ? 0 : ids.indexOf(before) + 1, 0, id);
            placed.add(id);
        }
        before = id;
    }
    return ids.map((id) => kept.get(id)!);
}

function mergeCards(
    base: Card[],
    mine: Card[],
    theirs: Card[],
    prefer: Side
): { cards: Card[]; conflicts: StudysetConflict[] } {
    const conflicts: StudysetConflict[] = [];
    const byId = (cards: Card[]) => new Map(cards.map((c) => [c.cardUUID, c]));
    const inBase = byId(base);
    const inMine = byId(mine);
    const inTheirs = byId(theirs);
    const kept = new Map<UUID, Card>();

    for (const cardUUID of new Set([...inMine.keys(), ...inTheirs.keys()])) {
        const old = inBase.get(cardUUID);
        const own = inMine.get(cardUUID);
        const other = inTheirs.get(cardUUID);
        if (own && other) {
            const { card, clash } = mergeCard(old, own, other, prefer);
            kept.set(cardUUID, card);
            if (clash) {
                conflicts.push({
                    kind: 'card',
                    cardUUID,
                    mine: own,
                    theirs: other,
                });
            }
            continue;
        }
        const card = (own ?? other)!;
        if (!old) {
            kept.set(cardUUID, card);
        } else if (editedSince(old, card)) {
            conflicts.push({
                kind: 'card',
                cardUUID,
                mine: own ?? null,
                theirs: other ?? null,
            });
            if (prefer === (own ? 'mine' : 'theirs')) kept.set(cardUUID, card);
        }
    }

    const ids = (cards: Card[]) => cards.map((c) => c.cardUUID);
    const side = orderFrom(ids(base), ids(mine), ids(theirs));
    if (!side) conflicts.push({ kind: 'order' });
    const cards =
        (side ?? prefer) === 'mine'
            ? mergeOrder(ids(mine), ids(theirs), kept)
            : mergeOrder(ids(theirs), ids(mine), kept);
    return { cards, conflicts };
}

/**
 * Applies a save made from an old copy of a set to the set as it is now.
 * `base` is that old copy, `updates` the save and `current` the set. Changes to
 * different things are all kept. Where both sides changed the same thing,
 * `prefer` decides and the overlap is listed in `conflicts`.
 */
export function mergeStudysetSave({
    // Empty when an editor saves before its set has loaded.
    base,
    updates,
    current,
    prefer = 'mine',
}: {
    base: Studyset;
    updates: Updates;
    current: Studyset;
    prefer?: Side;
}): { updates: Updates; conflicts: StudysetConflict[] } {
    const merged: Updates = { ...updates };
    const conflicts: StudysetConflict[] = [];

    for (const field of ['title', 'description'] as const) {
        const mine: string | undefined = updates[field];
        if (mine === undefined) continue;
        const theirs = current[field];
        const side = winner(base[field], mine, theirs);
        if (!side) conflicts.push({ kind: 'field', field, mine, theirs });
        merged[field] = (side ?? prefer) === 'mine' ? mine : theirs;
    }
    for (const field of ['labels', 'categories'] as const) {
        if (updates[field] === undefined) continue;
        merged[field] = mergeNames(base[field], updates[field], current[field]);
    }
    if (updates.cards !== undefined) {
        const result = mergeCards(
            base.cards ?? [],
            updates.cards,
            current.cards,
            prefer
        );
        merged.cards = result.cards;
        conflicts.push(...result.conflicts);
    }
    if (updates.metadata !== undefined) {
        const metadata = { ...updates.metadata };
        // Swapping the sides changes cards and languages together, so their
        // version of the cards comes with their languages.
        const theirCards =
            prefer === 'theirs' && conflicts.some((c) => c.kind === 'card');
        for (const side of LANGUAGE_SIDES) {
            if (metadata[side] === undefined) continue;
            const theirs = current.metadata?.[side] ?? '';
            const from = winner(
                base.metadata?.[side] ?? '',
                metadata[side],
                theirs
            );
            if (theirCards || (from ?? prefer) === 'theirs') {
                metadata[side] = theirs;
            }
        }
        merged.metadata = metadata;
    }

    if (updates.cards !== undefined || updates.categories !== undefined) {
        // A category taken off the list on one side while the other side put a
        // card in it: without it listed, no tab would show that card.
        const cards: Card[] = merged.cards ?? current.cards;
        const listed: string[] = merged.categories ?? current.categories;
        const stillUsed = (base.categories ?? []).filter(
            (category) =>
                !listed.includes(category) &&
                cards.some((card) => card.categories?.includes(category))
        );
        if (stillUsed.length > 0) merged.categories = [...listed, ...stillUsed];
    }
    return { updates: merged, conflicts };
}
