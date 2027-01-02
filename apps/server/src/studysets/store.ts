import {
    isSubjectId,
    MAX_STUDYSET_BYTES,
    hasLicenseConflict,
    mergeTextbookCredits,
    type SubjectId,
    type PublishError,
    type TextbookCredit,
    type UnpublishedOnSave,
} from '@quizaroni/shared-types';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { type AssignedSet, findAssignedSets } from '../classes/assigned-sets';
import type { Db } from '../db';
import { infoByKey, restoreFileInfo } from '../files/file-info';
import { isCardFileKey, withFileURLs } from '../files/keys';
import { studyset, userProfile } from '../db/schema';
import type { JsonObject } from '../users/metadata';
import { cardsGateError, isLinkShared, isListed } from './gate';
import type { AccountQuota } from './quota';
import {
    collectCardFileKeys,
    DEFAULT_STUDYSET_METADATA,
    disallowedCardFileKeys,
    type FileCopy,
    NEW_STUDYSET_METADATA,
    planCardFileCopies,
    studysetUUIDOfKey,
    EMPTY_WRITE,
    type StudysetFields,
    type StudysetWrite,
} from './updates';

// The Lambda's item shape, so the web's StudysetSchema accepts it unchanged.
export type StudysetView = {
    studysetUUID: string;
    userUUID: string;
    username: string | null;
    title: string;
    description: string;
    favorited: boolean;
    cards: JsonObject[];
    categories: string[];
    labels: string[];
    metadata: JsonObject;
    lastViewed: string;
    createdAt: string;
    updatedAt: string;
    revision?: number;
    subject?: SubjectId;
    publishedAt?: string;
    copiedFrom?: { studysetUUID: string };
    credits?: TextbookCredit[];
    shareToken?: string;
};

export class StudysetTooLargeError extends Error {
    constructor() {
        super('Study set too large');
        this.name = 'StudysetTooLargeError';
    }
}

export type Conn = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>;
export type Row = typeof studyset.$inferSelect;

// The row as stored, with each card file's URL exactly as the client sent it.
function storedView(row: Row): StudysetView {
    return {
        studysetUUID: row.studysetUUID,
        userUUID: row.ownerId,
        username: row.username,
        title: row.title,
        description: row.description,
        favorited: row.favorited,
        cards: row.cards,
        categories: row.categories,
        labels: row.labels,
        // The server owns publiclyViewable: it says whether the set is listed.
        metadata: { ...row.metadata, publiclyViewable: isListed(row) },
        lastViewed: row.lastViewed.toISOString(),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        ...(isSubjectId(row.subject) && { subject: row.subject }),
        ...(row.publishedAt && { publishedAt: row.publishedAt.toISOString() }),
        ...(row.copiedFrom && {
            copiedFrom: { studysetUUID: row.copiedFrom },
        }),
        ...(row.credits && { credits: row.credits }),
    };
}

// While publishing is off (QZ_PUBLISH), a set doesn't read as listed or shared
// by link even to its owner; the row keeps its state.
export function unlistedView(view: StudysetView): StudysetView {
    const { shareToken: _, ...rest } = view;
    return { ...rest, metadata: { ...view.metadata, publiclyViewable: false } };
}

// Card files are always served from the stable, session-checked path, and
// settings an old or imported row never stored come back as their defaults.
export function toView(row: Row): StudysetView {
    const view = storedView(row);
    return {
        ...view,
        cards: withFileURLs(row.cards),
        metadata: { ...DEFAULT_STUDYSET_METADATA, ...view.metadata },
        revision: row.revision,
        ...(row.shareToken !== null &&
            isLinkShared(row) && { shareToken: row.shareToken }),
    };
}

// The id is a global key; ownership is checked on every read and write.
export function ownedRow(
    conn: Conn,
    ownerId: string,
    studysetUUID: string
): Row | undefined {
    return conn
        .select()
        .from(studyset)
        .where(
            and(
                eq(studyset.studysetUUID, studysetUUID),
                eq(studyset.ownerId, ownerId)
            )
        )
        .get();
}

// Measures what's stored, so the cap counts each stored URL as sent.
export const viewBytes = (row: Row) =>
    Buffer.byteLength(JSON.stringify(storedView(row)));

const VIEW_STATE_FIELDS = new Set(['favorited', 'lastViewed']);

// Toggling a favorite or recording a view changes a set by a byte at most.
function isViewStateOnly(write: StudysetWrite): boolean {
    return (
        Object.keys(write.metadata).length === 0 &&
        Object.keys(write.fields).every((key) => VIEW_STATE_FIELDS.has(key))
    );
}

const CONTENT_FIELDS = [
    'title',
    'description',
    'cards',
    'categories',
    'labels',
] as const;

function changesContent(row: Row, fields: StudysetFields): boolean {
    // What a save would store: a type or credit the client dropped isn't a change.
    const next = fields.cards
        ? {
              ...fields,
              cards: restoreFileInfo(fields.cards, infoByKey(row.cards)),
          }
        : fields;
    return CONTENT_FIELDS.some(
        (name) =>
            next[name] !== undefined &&
            JSON.stringify(next[name]) !== JSON.stringify(row[name])
    );
}

// Adding a credit isn't a content change: any two saves' credits combine, so
// one can't conflict with another.
function withAddedCredits(
    stored: TextbookCredit[] | null,
    added: TextbookCredit[] | undefined
): TextbookCredit[] | null {
    return added?.length ? mergeTextbookCredits(stored, added) : stored;
}

// Only a write that grows a set past the cap is refused, so a set already
// over it (say, from an import) can still be viewed, edited and shrunk.
function applyWrite(row: Row, write: StudysetWrite, now: Date): Row {
    const next: Row = {
        ...row,
        ...write.fields,
        credits: withAddedCredits(row.credits, write.fields.credits),
        metadata: { ...row.metadata, ...write.metadata },
        updatedAt: now,
        revision: row.revision + (changesContent(row, write.fields) ? 1 : 0),
    };
    const nextBytes = viewBytes(next);
    if (
        nextBytes > MAX_STUDYSET_BYTES &&
        !isViewStateOnly(write) &&
        nextBytes > viewBytes(row)
    ) {
        throw new StudysetTooLargeError();
    }
    return next;
}

export type WriteResult =
    | {
          status: 'ok';
          studyset: StudysetView;
          fileCopies: FileCopy[];
          /** This set's own files that no card has any more. */
          droppedFiles?: string[];
          unpublished?: UnpublishedOnSave;
          /** The save added licenses that conflict, so the share link is off. */
          linkTurnedOff?: true;
      }
    | { status: 'forbidden' };

// The save was built from an older copy. Nothing was written; the caller gets
// the current set to merge with.
export type ConflictResult = { status: 'conflict'; studyset: StudysetView };

export function ownedRows(conn: Conn, ownerId: string): Row[] {
    return conn
        .select()
        .from(studyset)
        .where(eq(studyset.ownerId, ownerId))
        .orderBy(asc(studyset.createdAt), asc(studyset.studysetUUID))
        .all();
}

type ResolvedCards =
    | { status: 'ok'; cards?: JsonObject[]; copies: FileCopy[] }
    | { status: 'forbidden' };

// Card file keys the set can't hold as they are must come from the caller's
// own sets (Combine): those are re-keyed under this set, and the copies are
// handed back for the file store (#259) to perform. Types and credits the client dropped
// come back from the sets that hold the files.
function resolveCardFiles(
    tx: Conn,
    ownerId: string,
    studysetUUID: string,
    storedCards: JsonObject[],
    cards: JsonObject[] | undefined
): ResolvedCards {
    if (cards === undefined) return { status: 'ok', copies: [] };
    const infos = infoByKey(storedCards);
    const foreign = disallowedCardFileKeys(cards, studysetUUID, storedCards);
    if (foreign.length === 0) {
        return {
            status: 'ok',
            cards: restoreFileInfo(cards, infos),
            copies: [],
        };
    }
    const addInfos = (rows: { cards: JsonObject[] }[]) => {
        for (const [key, info] of infoByKey(
            rows.flatMap((r) => r.cards)
        )) {
            infos.set(key, info);
        }
    };

    const sourceSets = new Set<string>();
    for (const key of foreign) {
        const source = studysetUUIDOfKey(key);
        if (source === undefined) return { status: 'forbidden' };
        sourceSets.add(source);
    }
    const sources = tx
        .select({ id: studyset.studysetUUID, cards: studyset.cards })
        .from(studyset)
        .where(
            and(
                eq(studyset.ownerId, ownerId),
                inArray(studyset.studysetUUID, [...sourceSets])
            )
        )
        .all();
    addInfos(sources);
    const owned = new Set(sources.map((r) => r.id));
    const unowned = foreign.filter((key) => !owned.has(studysetUUIDOfKey(key)!));
    if (unowned.length > 0) {
        // A key under a set the caller doesn't own is fine only if one of
        // their other sets already holds it (an earlier copy).
        const holders = ownedRows(tx, ownerId).filter(
            (r) => r.studysetUUID !== studysetUUID
        );
        addInfos(holders);
        const held = collectCardFileKeys(holders.flatMap((r) => r.cards)).keys;
        if (unowned.some((key) => !held.has(key))) {
            return { status: 'forbidden' };
        }
    }
    const foreignSet = new Set(foreign);
    // Types and credits go by the original key, so before the files get new ones.
    const planned = planCardFileCopies(
        restoreFileInfo(cards, infos),
        studysetUUID,
        (key) => foreignSet.has(key)
    );
    return { status: 'ok', cards: planned.cards, copies: planned.copies };
}

// Only a write that carries cards gets its cards replaced.
function withCards(
    write: StudysetWrite,
    resolved: { cards?: JsonObject[] }
): StudysetWrite {
    if (write.fields.cards === undefined || resolved.cards === undefined) {
        return write;
    }
    return { ...write, fields: { ...write.fields, cards: resolved.cards } };
}

// Only keys under the set's own id: another set may still use any other.
function droppedFileKeys(row: Row, nextCards: JsonObject[]): string[] {
    const kept = collectCardFileKeys(nextCards).keys;
    return [...collectCardFileKeys(row.cards).keys].filter(
        (key) =>
            isCardFileKey(key) &&
            studysetUUIDOfKey(key) === row.studysetUUID &&
            !kept.has(key)
    );
}

type WriteOptions = {
    quota?: AccountQuota;
    /** No term or definition changes, so the card count isn't checked again. */
    sameCompleteCards?: true;
};

// Shared by update and a repeated create of the caller's own set.
export function writeOwned(
    tx: Conn,
    row: Row,
    write: StudysetWrite,
    now: Date,
    options: WriteOptions = {}
): WriteResult {
    const resolved = resolveCardFiles(
        tx,
        row.ownerId,
        row.studysetUUID,
        row.cards,
        write.fields.cards
    );
    if (resolved.status === 'forbidden') return { status: 'forbidden' };
    options.quota?.assertCopies(tx, row.ownerId, resolved.copies);
    const next = applyWrite(row, withCards(write, resolved), now);
    // A save that leaves a published set's cards or licenses below the gate
    // takes it off the public index; the owner can publish again once it passes.
    // A share link has no minimum number of cards, so only licenses turn it off.
    const licenseConflict =
        !!write.fields.credits?.length && hasLicenseConflict(next.credits);
    const gateErrors: PublishError[] = [];
    if (row.isPublic) {
        const cardsError =
            write.fields.cards !== undefined &&
            !options.sameCompleteCards &&
            cardsGateError(next.cards);
        if (cardsError) gateErrors.push(cardsError);
        if (licenseConflict) gateErrors.push({ code: 'licenseConflict' });
    }
    if (gateErrors.length > 0) {
        next.isPublic = false;
        next.featuredAt = null;
    }
    const linkTurnedOff = licenseConflict && row.shareToken !== null;
    if (linkTurnedOff) next.shareToken = null;
    tx.update(studyset)
        .set({
            isPublic: next.isPublic,
            featuredAt: next.featuredAt,
            shareToken: next.shareToken,
            title: next.title,
            description: next.description,
            favorited: next.favorited,
            cards: next.cards,
            categories: next.categories,
            labels: next.labels,
            credits: next.credits,
            metadata: next.metadata,
            lastViewed: next.lastViewed,
            updatedAt: next.updatedAt,
            revision: next.revision,
        })
        .where(
            and(
                eq(studyset.studysetUUID, row.studysetUUID),
                eq(studyset.ownerId, row.ownerId)
            )
        )
        .run();
    const droppedFiles =
        write.fields.cards === undefined
            ? []
            : droppedFileKeys(row, next.cards);
    return {
        status: 'ok',
        studyset: toView(next),
        fileCopies: resolved.copies,
        ...(droppedFiles.length > 0 && { droppedFiles }),
        ...(gateErrors.length > 0 && { unpublished: { errors: gateErrors } }),
        ...(linkTurnedOff && { linkTurnedOff }),
    };
}

export function listStudysets(db: Db, ownerId: string): StudysetView[] {
    return ownedRows(db, ownerId).map(toView);
}

export function getStudyset(
    db: Db,
    ownerId: string,
    studysetUUID: string
): StudysetView | null {
    const row = ownedRow(db, ownerId, studysetUUID);
    return row ? toView(row) : null;
}

// With a client id (the SyncEngine's offline create), a repeat of the
// caller's own id applies the write as an update, so a retried create is
// idempotent. Once the set was edited, a repeat would undo that edit, so it's
// a conflict. Another owner's id is refused.
export function createStudyset(
    db: Db,
    ownerId: string,
    input: { studysetUUID?: string; write?: StudysetWrite } = {},
    now = new Date(),
    quota?: AccountQuota
): WriteResult | ConflictResult {
    const write = input.write ?? EMPTY_WRITE;
    const id = input.studysetUUID ?? crypto.randomUUID();
    return db.transaction(
        (tx): WriteResult | ConflictResult => {
            const existing = tx
                .select()
                .from(studyset)
                .where(eq(studyset.studysetUUID, id))
                .get();
            if (existing) {
                if (existing.ownerId !== ownerId) return { status: 'forbidden' };
                if (
                    existing.revision !== 0 &&
                    changesContent(existing, write.fields)
                ) {
                    return { status: 'conflict', studyset: toView(existing) };
                }
                return writeOwned(tx, existing, write, now, { quota });
            }
            quota?.assertSets(tx, ownerId, 1);
            const username =
                tx
                    .select({ username: userProfile.username })
                    .from(userProfile)
                    .where(eq(userProfile.userId, ownerId))
                    .get()?.username ?? null;
            const base: Row = {
                studysetUUID: id,
                ownerId,
                username,
                title: 'Untitled Studyset',
                description: '',
                favorited: false,
                cards: [],
                categories: [],
                labels: [],
                metadata: structuredClone(NEW_STUDYSET_METADATA),
                lastViewed: now,
                createdAt: now,
                updatedAt: now,
                subject: null,
                isPublic: false,
                publishedAt: null,
                featuredAt: null,
                hiddenAt: null,
                shareToken: null,
                saveCount: 0,
                revision: 0,
                copiedFrom: null,
                credits: null,
            };
            const resolved = resolveCardFiles(
                tx,
                ownerId,
                id,
                [],
                write.fields.cards
            );
            if (resolved.status === 'forbidden') return { status: 'forbidden' };
            quota?.assertCopies(tx, ownerId, resolved.copies);
            const row = {
                ...applyWrite(base, withCards(write, resolved), now),
                revision: 0,
            };
            tx.insert(studyset).values(row).run();
            return {
                status: 'ok',
                studyset: toView(row),
                fileCopies: resolved.copies,
            };
        },
        { behavior: 'immediate' }
    );
}

// `baseRevision` is the revision the write was built from. Clients from before
// revisions send none and aren't checked.
export function updateStudyset(
    db: Db,
    ownerId: string,
    studysetUUID: string,
    write: StudysetWrite,
    now = new Date(),
    baseRevision?: number,
    quota?: AccountQuota
): WriteResult | ConflictResult | { status: 'not_found' } {
    return db.transaction(
        (tx): WriteResult | ConflictResult | { status: 'not_found' } => {
            const row = ownedRow(tx, ownerId, studysetUUID);
            if (!row) return { status: 'not_found' };
            if (
                baseRevision !== undefined &&
                baseRevision !== row.revision &&
                changesContent(row, write.fields)
            ) {
                return { status: 'conflict', studyset: toView(row) };
            }
            return writeOwned(tx, row, write, now, { quota });
        },
        { behavior: 'immediate' }
    );
}

// An unknown id counts as deleted, so a SyncEngine retry after a lost
// response doesn't wedge its queue.
export type AssignedResult = { status: 'assigned'; studysets: AssignedSet[] };

export function deleteStudyset(
    db: Db,
    ownerId: string,
    studysetUUID: string
): 'deleted' | 'absent' | 'not_owner' | AssignedResult {
    return db.transaction(
        (tx) => {
            const found = tx
                .select({ ownerId: studyset.ownerId })
                .from(studyset)
                .where(eq(studyset.studysetUUID, studysetUUID))
                .get();
            if (!found) return 'absent';
            if (found.ownerId !== ownerId) return 'not_owner';
            const studysets = findAssignedSets(tx, ownerId, [studysetUUID]);
            if (studysets.length > 0) return { status: 'assigned', studysets };
            tx.delete(studyset)
                .where(
                    and(
                        eq(studyset.studysetUUID, studysetUUID),
                        eq(studyset.ownerId, ownerId)
                    )
                )
                .run();
            return 'deleted';
        },
        { behavior: 'immediate' }
    );
}

// Ids the caller doesn't own are skipped, not refused. One assigned set
// refuses the whole delete, so a partial one can't pass for a full one.
export function deleteStudysets(
    db: Db,
    ownerId: string,
    studysetUUIDs: string[]
): { status: 'deleted'; ids: string[] } | AssignedResult {
    if (studysetUUIDs.length === 0) return { status: 'deleted', ids: [] };
    return db.transaction(
        (tx) => {
            const studysets = findAssignedSets(tx, ownerId, studysetUUIDs);
            if (studysets.length > 0) return { status: 'assigned', studysets };
            const deleted = tx
                .delete(studyset)
                .where(
                    and(
                        eq(studyset.ownerId, ownerId),
                        inArray(studyset.studysetUUID, studysetUUIDs)
                    )
                )
                .returning({ id: studyset.studysetUUID })
                .all();
            return { status: 'deleted', ids: deleted.map((r) => r.id) };
        },
        { behavior: 'immediate' }
    );
}

// Adds an uploaded file to the card it was uploaded for (Lambda parity), so
// the file is kept even if the editor never saves.
export function attachCardFile(
    db: Db,
    ownerId: string,
    studysetUUID: string,
    cardUUID: string,
    file: JsonObject,
    now = new Date()
): 'attached' | 'no_card' | 'not_found' {
    return db.transaction(
        (tx) => {
            const row = ownedRow(tx, ownerId, studysetUUID);
            if (!row) return 'not_found' as const;
            if (!row.cards.some((card) => card.cardUUID === cardUUID)) {
                return 'no_card' as const;
            }
            const cards = row.cards.map((card) =>
                card.cardUUID === cardUUID
                    ? {
                          ...card,
                          files: [
                              ...(Array.isArray(card.files) ? card.files : []),
                              file,
                          ],
                      }
                    : card
            );
            const result = writeOwned(
                tx,
                row,
                { fields: { cards }, metadata: {} },
                now,
                { sameCompleteCards: true }
            );
            return result.status === 'ok'
                ? ('attached' as const)
                : ('not_found' as const);
        },
        { behavior: 'immediate' }
    );
}

// Renames the author on every set the user owns, null for Anonymous; updatedAt
// stays as it was.
export function restampAuthor(
    tx: Pick<Db, 'update'>,
    ownerId: string,
    username: string | null
): number {
    return tx
        .update(studyset)
        .set({ username })
        .where(eq(studyset.ownerId, ownerId))
        .returning({ id: studyset.studysetUUID })
        .all().length;
}
