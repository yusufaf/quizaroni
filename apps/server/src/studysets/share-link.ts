import { randomBytes } from 'node:crypto';
import {
    hasLicenseConflict,
    isShareToken,
    type PublishError,
} from '@quizaroni/shared-types';
import { and, eq, type SQL } from 'drizzle-orm';
import type { Db } from '../db';
import { studyset } from '../db/schema';
import { LINK_SHARED, LISTED } from './gate';
import { ownedRow, type Row, type StudysetView, toView } from './store';
import { isStudysetUUID } from './updates';

// What a /view address opens for anyone: a share link's token opens the set it
// belongs to, and a set's own id opens it only while it's on Explore. So the id
// never opens a set that is shared only by link.
export function openedBy(ref: unknown): SQL | undefined {
    if (isShareToken(ref)) return and(eq(studyset.shareToken, ref), LINK_SHARED);
    if (isStudysetUUID(ref)) return and(eq(studyset.studysetUUID, ref), LISTED);
    return undefined;
}

// Callers check QZ_PUBLISH first: while it's off, nothing opens for anyone.
export function sharedRow(
    db: Pick<Db, 'select'>,
    ref: unknown
): Row | undefined {
    const where = openedBy(ref);
    return where && db.select().from(studyset).where(where).get();
}

const newShareToken = () => randomBytes(16).toString('hex');

export type ShareResult =
    | { status: 'ok'; studyset: StudysetView }
    | { status: 'not_found' }
    | { status: 'refused'; errors: PublishError[] };

function setShareToken(
    tx: Pick<Db, 'update'>,
    row: Row,
    shareToken: string | null
): { status: 'ok'; studyset: StudysetView } {
    // Not an edit, so updatedAt and revision stay as they were.
    tx.update(studyset)
        .set({ shareToken })
        .where(eq(studyset.studysetUUID, row.studysetUUID))
        .run();
    return { status: 'ok', studyset: toView({ ...row, shareToken }) };
}

// Unlike Explore, a link needs no subject and no minimum number of cards. A
// repeat keeps the link that's already out.
export function shareStudyset(
    db: Db,
    ownerId: string,
    studysetUUID: string
): ShareResult {
    return db.transaction(
        (tx): ShareResult => {
            const row = ownedRow(tx, ownerId, studysetUUID);
            if (!row) return { status: 'not_found' };
            if (row.hiddenAt !== null) {
                return { status: 'refused', errors: [{ code: 'hidden' }] };
            }
            if (hasLicenseConflict(row.credits)) {
                return {
                    status: 'refused',
                    errors: [{ code: 'licenseConflict' }],
                };
            }
            return setShareToken(tx, row, row.shareToken ?? newShareToken());
        },
        { behavior: 'immediate' }
    );
}

// Forgets the token, so the old link never works again. Allowed while hidden,
// so an owner can always take a set down.
export function unshareStudyset(
    db: Db,
    ownerId: string,
    studysetUUID: string
): Exclude<ShareResult, { status: 'refused' }> {
    return db.transaction(
        (tx) => {
            const row = ownedRow(tx, ownerId, studysetUUID);
            if (!row) return { status: 'not_found' as const };
            return setShareToken(tx, row, null);
        },
        { behavior: 'immediate' }
    );
}
