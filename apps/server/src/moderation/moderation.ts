import { and, count, eq, isNotNull } from 'drizzle-orm';
import type { Db } from '../db';
import { studyset } from '../db/schema';
import { deleteReports } from '../reports/reports';
import { isListed, LISTED, OPEN_TO_ANYONE } from '../studysets/gate';
import type { Row } from '../studysets/store';

// Instance-level moderation for the CLI and the admin page: not scoped to an
// owner, and every write is an immediate transaction so the two processes
// can't interleave.
export type ModerationResult =
    | { status: 'not_found' }
    | { status: 'not_listed'; row: Row }
    | { status: 'changed' | 'unchanged'; row: Row };

type Changes = Partial<
    Pick<
        Row,
        'featuredAt' | 'hiddenAt' | 'isPublic' | 'shareToken' | 'updatedAt'
    >
>;

function moderate(
    db: Db,
    id: string,
    decide: (row: Row) => Changes | 'unchanged' | 'not_listed',
    o: { closesReports?: boolean } = {}
): ModerationResult {
    return db.transaction(
        (tx): ModerationResult => {
            const where = eq(studyset.studysetUUID, id);
            const row = tx.select().from(studyset).where(where).get();
            if (!row) return { status: 'not_found' };
            // Even when the set is already down, so it leaves the reports queue.
            if (o.closesReports) deleteReports(tx, id);
            const decision = decide(row);
            if (decision === 'unchanged' || decision === 'not_listed') {
                return { status: decision, row };
            }
            tx.update(studyset).set(decision).where(where).run();
            return { status: 'changed', row: { ...row, ...decision } };
        },
        { behavior: 'immediate' }
    );
}

// Re-featuring moves a set to the front, as the old DynamoDB script did.
export function featureSet(
    db: Db,
    id: string,
    now = new Date()
): ModerationResult {
    return moderate(db, id, (row) =>
        isListed(row) ? { featuredAt: now } : 'not_listed'
    );
}

export function unfeatureSet(db: Db, id: string): ModerationResult {
    return moderate(db, id, (row) =>
        row.featuredAt === null ? 'unchanged' : { featuredAt: null }
    );
}

// A takedown: off Explore, its share link turned off, and the owner can neither
// publish it nor make a new link while hiddenAt is set.
export function hideSet(
    db: Db,
    id: string,
    now = new Date()
): ModerationResult {
    return moderate(
        db,
        id,
        (row) =>
            row.hiddenAt !== null &&
            !row.isPublic &&
            row.featuredAt === null &&
            row.shareToken === null
                ? 'unchanged'
                : {
                      hiddenAt: row.hiddenAt ?? now,
                      isPublic: false,
                      featuredAt: null,
                      shareToken: null,
                      updatedAt: now,
                  },
        { closesReports: true }
    );
}

// hideSet for every set of the owner's that anyone can open now, on Explore or
// by its share link. Their other sets, and the
// reports on those, stay as they are. Returns the ids: nothing else tells
// these sets apart from ones hidden earlier. Call it inside a transaction.
export function hidePublicSets(
    tx: Pick<Db, 'update' | 'delete'>,
    ownerId: string,
    now: Date
): string[] {
    const hidden = tx
        .update(studyset)
        .set({
            hiddenAt: now,
            isPublic: false,
            featuredAt: null,
            shareToken: null,
            updatedAt: now,
        })
        .where(and(eq(studyset.ownerId, ownerId), OPEN_TO_ANYONE))
        .returning({ id: studyset.studysetUUID })
        .all();
    for (const { id } of hidden) deleteReports(tx, id);
    return hidden.map(({ id }) => id);
}

export function hideOwnerSets(
    db: Db,
    ownerId: string,
    now = new Date()
): string[] {
    return db.transaction((tx) => hidePublicSets(tx, ownerId, now), {
        behavior: 'immediate',
    });
}

// Undoing it takes the ids, and no page lists them.
export function logHiddenSets(ids: string[]): void {
    if (ids.length === 0) return;
    console.log(
        `Hid ${ids.length} public set(s) by one owner from the admin page. Undo each with quizaroni hide --clear <id>: ${ids.join(', ')}`
    );
}

// Leaves the set private; its owner decides whether to publish or share it again.
export function unhideSet(
    db: Db,
    id: string,
    now = new Date()
): ModerationResult {
    return moderate(db, id, (row) =>
        row.hiddenAt === null
            ? 'unchanged'
            : { hiddenAt: null, updatedAt: now }
    );
}

// Makes the set private: off Explore, and its share link turned off. An owner's
// unpublish keeps the link, and can't close the set's reports as this does.
export function unpublishSet(
    db: Db,
    id: string,
    now = new Date()
): ModerationResult {
    return moderate(
        db,
        id,
        (row) =>
            !row.isPublic &&
            row.featuredAt === null &&
            row.shareToken === null
                ? 'unchanged'
                : {
                      isPublic: false,
                      featuredAt: null,
                      shareToken: null,
                      updatedAt: now,
                  },
        { closesReports: true }
    );
}

export function featuredCount(db: Db): number {
    return (
        db
            .select({ n: count() })
            .from(studyset)
            .where(and(LISTED, isNotNull(studyset.featuredAt)))
            .get()?.n ?? 0
    );
}
