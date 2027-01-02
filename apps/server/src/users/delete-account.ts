import { and, count, countDistinct, eq, inArray, ne } from 'drizzle-orm';
import {
    SOCIAL_PROVIDER_IDS,
    type SocialProviderId,
} from '../auth/provider-ids';
import { deleteOwnedClasses } from '../classes/classes';
import type { Db } from '../db';
import {
    account,
    classroomMember,
    mailOutbox,
    resetEmailLog,
    studyset,
    user,
    verification,
} from '../db/schema';
import type { FileStore } from '../files/store';
import { LISTED } from '../studysets/gate';
import {
    countSetsToHandOver,
    type HandedOverSet,
    handOverAssignedSets,
} from './hand-over';
import { releaseHeldUsernames } from './usernames';

export type DeleteAccountResult =
    | {
          status: 'deleted';
          studysetIds: string[];
          handedOver: HandedOverSet[];
      }
    | { status: 'last_admin' }
    | { status: 'not_found' };

export type DeletionProvider = SocialProviderId;

export type DeletionSummary = {
    hasPassword: boolean;
    providers: DeletionProvider[];
    lastAdmin: boolean;
    // Sets the deletion removes, and how many of those are published.
    studysets: number;
    publishedStudysets: number;
    // Sets that go to a class owner instead.
    handedOverStudysets: number;
};

type Reader = Pick<Db, 'select'>;

const DELETION_PROVIDERS: readonly string[] = SOCIAL_PROVIDER_IDS;

export function passwordHash(db: Reader, userId: string): string | undefined {
    const row = db
        .select({ password: account.password })
        .from(account)
        .where(
            and(
                eq(account.userId, userId),
                eq(account.providerId, 'credential')
            )
        )
        .get();
    return row?.password || undefined;
}

export function hasPassword(db: Reader, userId: string): boolean {
    return passwordHash(db, userId) !== undefined;
}

export function isLastAdmin(db: Reader, userId: string): boolean {
    const self = db
        .select({ role: user.role })
        .from(user)
        .where(eq(user.id, userId))
        .get();
    if (self?.role !== 'admin') return false;
    const other = db
        .select({ id: user.id })
        .from(user)
        .where(and(eq(user.role, 'admin'), ne(user.id, userId)))
        .get();
    return other === undefined;
}

export function accountDeletionSummary(
    db: Reader,
    userId: string
): DeletionSummary {
    const providers = db
        .select({ providerId: account.providerId })
        .from(account)
        .where(eq(account.userId, userId))
        .all()
        .map((row) => row.providerId)
        .filter((id): id is DeletionProvider =>
            DELETION_PROVIDERS.includes(id)
        );
    const total = db
        .select({ n: count() })
        .from(studyset)
        .where(eq(studyset.ownerId, userId))
        .get();
    const listed = db
        .select({ n: count() })
        .from(studyset)
        .where(and(eq(studyset.ownerId, userId), LISTED))
        .get();
    const handedOver = countSetsToHandOver(db, userId);
    return {
        hasPassword: hasPassword(db, userId),
        providers: [...new Set(providers)],
        lastAdmin: isLastAdmin(db, userId),
        studysets: (total?.n ?? 0) - handedOver.studysets,
        publishedStudysets: (listed?.n ?? 0) - handedOver.published,
        handedOverStudysets: handedOver.studysets,
    };
}

// The classes that go with the user, and the students who lose their results.
export function ownedClassCounts(
    db: Reader,
    userId: string
): { classes: number; students: number } {
    const owned = db
        .select({ id: classroomMember.classroomId })
        .from(classroomMember)
        .where(
            and(
                eq(classroomMember.userId, userId),
                eq(classroomMember.role, 'owner')
            )
        )
        .all()
        .map((row) => row.id);
    if (owned.length === 0) return { classes: 0, students: 0 };
    const students = db
        .select({ n: countDistinct(classroomMember.userId) })
        .from(classroomMember)
        .where(
            and(
                inArray(classroomMember.classroomId, owned),
                eq(classroomMember.role, 'student')
            )
        )
        .get();
    return { classes: owned.length, students: students?.n ?? 0 };
}

// BEGIN IMMEDIATE takes the write lock before the last-admin check, so two
// admins deleting themselves at once can't both pass it.
export function deleteAccountData(
    db: Db,
    userId: string,
    now = new Date()
): DeleteAccountResult {
    return db.transaction(
        (tx): DeleteAccountResult => {
            const target = tx
                .select({ email: user.email })
                .from(user)
                .where(eq(user.id, userId))
                .get();
            if (!target) return { status: 'not_found' };
            if (isLastAdmin(tx, userId)) return { status: 'last_admin' };
            tx.delete(mailOutbox)
                .where(eq(mailOutbox.recipient, target.email))
                .run();
            tx.delete(resetEmailLog)
                .where(eq(resetEmailLog.recipient, target.email))
                .run();
            tx.delete(verification).where(eq(verification.value, userId)).run();
            deleteOwnedClasses(tx, userId);
            const handedOver = handOverAssignedSets(tx, userId, now);
            // Read after the hand-over: these sets' files get deleted.
            const studysetIds = tx
                .select({ id: studyset.studysetUUID })
                .from(studyset)
                .where(eq(studyset.ownerId, userId))
                .all()
                .map((row) => row.id);
            releaseHeldUsernames(tx, userId);
            tx.delete(user).where(eq(user.id, userId)).run();
            return { status: 'deleted', studysetIds, handedOver };
        },
        { behavior: 'immediate' }
    );
}

export type AccountRemover = (userId: string) => DeleteAccountResult['status'];

// The whole deletion, files included, whether the user or an admin asked.
export function accountRemover(deps: {
    db: Db;
    files: FileStore;
    onAccountDeleted?: (userId: string) => void;
}): AccountRemover {
    return (userId) => {
        const result = deleteAccountData(deps.db, userId);
        if (result.status !== 'deleted') return result.status;
        deps.files.deleteStudysetFiles(result.studysetIds);
        for (const set of result.handedOver) {
            deps.files.pruneStudysetFiles(set.studysetUUID, set.keepKeys);
        }
        deps.files.deleteAvatars(userId);
        deps.onAccountDeleted?.(userId);
        return result.status;
    };
}
