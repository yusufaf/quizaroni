import {
    normalizeText,
    truncateText,
} from '@quizaroni/shared-types';
import {
    and,
    asc,
    desc,
    eq,
    inArray,
    isNull,
    or,
    sql,
} from 'drizzle-orm';
import type { Db } from '../db';
import { classroom, classroomStudyset, studyset } from '../db/schema';
import { SUMMARY_DESCRIPTION_CHARS } from '../public/views';
import { isPlainObject } from '../users/metadata';
import { canManage, memberRole } from './classes';

type Reader = Pick<Db, 'select'>;

export type ClassSetSummary = {
    studysetUUID: string;
    title: string;
    description: string;
    termCount: number;
    username: string | null;
    updatedAt: string;
    addedAt: string;
    ownedByViewer: boolean;
};

// A manager shares only sets they own, all or nothing. Membership is read
// again here, so a share that was in flight when the caller was removed
// can't land after their links were dropped.
export function addSetsToClass(
    db: Db,
    classId: string,
    userId: string,
    studysetUUIDs: readonly string[],
    now = new Date()
): 'ok' | 'not_found' | 'archived' | 'forbidden' {
    // drizzle's insert().values([]) throws, and there is nothing to check.
    if (studysetUUIDs.length === 0) return 'ok';
    return db.transaction(
        (tx) => {
            const cls = tx
                .select({ archivedAt: classroom.archivedAt })
                .from(classroom)
                .where(eq(classroom.id, classId))
                .get();
            if (!cls) return 'not_found';
            const role = memberRole(tx, classId, userId);
            if (role === null || !canManage(role)) return 'forbidden';
            if (cls.archivedAt !== null) return 'archived';
            const owned = tx
                .select({ n: sql<number>`count(*)` })
                .from(studyset)
                .where(
                    and(
                        inArray(studyset.studysetUUID, [...studysetUUIDs]),
                        eq(studyset.ownerId, userId)
                    )
                )
                .get();
            if ((owned?.n ?? 0) !== studysetUUIDs.length) return 'not_found';
            tx.insert(classroomStudyset)
                .values(
                    studysetUUIDs.map((studysetUUID) => ({
                        classroomId: classId,
                        studysetUUID,
                        addedBy: userId,
                        addedAt: now,
                    }))
                )
                .onConflictDoNothing()
                .run();
            return 'ok';
        },
        { behavior: 'immediate' }
    );
}

export function removeSetFromClass(
    db: Pick<Db, 'delete'>,
    classId: string,
    studysetUUID: string
): boolean {
    const removed = db
        .delete(classroomStudyset)
        .where(
            and(
                eq(classroomStudyset.classroomId, classId),
                eq(classroomStudyset.studysetUUID, studysetUUID)
            )
        )
        .returning({ studysetUUID: classroomStudyset.studysetUUID })
        .all();
    return removed.length > 0;
}

// A hidden set or an archived class shows only to the set's owner, who can
// still remove it.
export function listClassSets(
    db: Reader,
    classId: string,
    viewerId: string
): ClassSetSummary[] {
    return db
        .select({
            studysetUUID: studyset.studysetUUID,
            title: studyset.title,
            description: studyset.description,
            cards: studyset.cards,
            username: studyset.username,
            ownerId: studyset.ownerId,
            updatedAt: studyset.updatedAt,
            addedAt: classroomStudyset.addedAt,
        })
        .from(classroomStudyset)
        .innerJoin(
            studyset,
            eq(studyset.studysetUUID, classroomStudyset.studysetUUID)
        )
        .innerJoin(classroom, eq(classroom.id, classroomStudyset.classroomId))
        .where(
            and(
                eq(classroomStudyset.classroomId, classId),
                or(
                    eq(studyset.ownerId, viewerId),
                    and(isNull(studyset.hiddenAt), isNull(classroom.archivedAt))
                )
            )
        )
        .orderBy(
            desc(classroomStudyset.addedAt),
            asc(classroomStudyset.studysetUUID)
        )
        .all()
        .map((row) => ({
            studysetUUID: row.studysetUUID,
            title: row.title,
            description: truncateText(
                normalizeText(row.description),
                SUMMARY_DESCRIPTION_CHARS
            ),
            termCount: row.cards.filter(isPlainObject).length,
            username: row.username || null,
            updatedAt: row.updatedAt.toISOString(),
            addedAt: row.addedAt.toISOString(),
            ownedByViewer: row.ownerId === viewerId,
        }));
}
