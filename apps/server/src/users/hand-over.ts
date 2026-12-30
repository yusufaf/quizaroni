import { and, asc, count, eq, exists, ne, notExists, sql } from 'drizzle-orm';
import type { Db } from '../db';
import {
    classroomAssignment,
    classroomMember,
    classroomStudyset,
    studyset,
    userProfile,
} from '../db/schema';
import { publicFileKeys } from '../public/views';
import { toClassView } from '../studysets/class-view';
import { LISTED } from '../studysets/gate';

type Reader = Pick<Db, 'select'>;

export type HandedOverSet = {
    studysetUUID: string;
    // The card files the new owner gets; the set's other files are private.
    keepKeys: Set<string>;
};

// The user's sets that a class owned by someone else has assigned, whether or
// not it still shares them.
const assignedElsewhere = (db: Reader, userId: string) =>
    and(
        eq(studyset.ownerId, userId),
        exists(
            db
                .select({ one: sql`1` })
                .from(classroomAssignment)
                .innerJoin(
                    classroomMember,
                    and(
                        eq(
                            classroomMember.classroomId,
                            classroomAssignment.classroomId
                        ),
                        eq(classroomMember.role, 'owner'),
                        ne(classroomMember.userId, userId)
                    )
                )
                .where(
                    eq(classroomAssignment.studysetUUID, studyset.studysetUUID)
                )
        )
    );

export function countSetsToHandOver(
    db: Reader,
    userId: string
): { studysets: number; published: number } {
    const mine = assignedElsewhere(db, userId);
    const countOf = (where: typeof mine) =>
        db.select({ n: count() }).from(studyset).where(where).get()?.n ?? 0;
    return { studysets: countOf(mine), published: countOf(and(mine, LISTED)) };
}

// Deleting these sets with the account would delete other people's assignments
// and their students' results (#619), so a class owner gets them instead. Call
// it once the user's own classes are gone. The new owner gets what a class
// member could already see, unpublished and with its share link off; notes and the like stay private.
// Classes that only share the set lose it, as with any deleted account.
export function handOverAssignedSets(
    tx: Pick<Db, 'select' | 'update' | 'delete'>,
    userId: string,
    now: Date
): HandedOverSet[] {
    const sets = tx
        .select()
        .from(studyset)
        .where(assignedElsewhere(tx, userId))
        .all();
    return sets.map((row) => {
        // A class that still shares the set, then the oldest assignment.
        const next = tx
            .select({
                ownerId: classroomMember.userId,
                username: userProfile.username,
            })
            .from(classroomAssignment)
            .innerJoin(
                classroomMember,
                and(
                    eq(
                        classroomMember.classroomId,
                        classroomAssignment.classroomId
                    ),
                    eq(classroomMember.role, 'owner'),
                    ne(classroomMember.userId, userId)
                )
            )
            .leftJoin(
                classroomStudyset,
                and(
                    eq(
                        classroomStudyset.classroomId,
                        classroomAssignment.classroomId
                    ),
                    eq(
                        classroomStudyset.studysetUUID,
                        classroomAssignment.studysetUUID
                    )
                )
            )
            .leftJoin(
                userProfile,
                eq(userProfile.userId, classroomMember.userId)
            )
            .where(eq(classroomAssignment.studysetUUID, row.studysetUUID))
            .orderBy(
                sql`${classroomStudyset.studysetUUID} is null`,
                asc(classroomAssignment.createdAt),
                asc(classroomAssignment.id)
            )
            .get()!;
        const { cards, metadata, labels, favorited } = toClassView(row, {
            publish: false,
        });
        tx.update(studyset)
            .set({
                ownerId: next.ownerId,
                username: next.username,
                cards,
                metadata,
                labels,
                favorited,
                isPublic: false,
                publishedAt: null,
                featuredAt: null,
                shareToken: null,
                subject: null,
                saveCount: 0,
                copiedFrom: null,
                revision: row.revision + 1,
                updatedAt: now,
                lastViewed: now,
            })
            .where(eq(studyset.studysetUUID, row.studysetUUID))
            .run();
        tx.delete(classroomStudyset)
            .where(
                and(
                    eq(classroomStudyset.studysetUUID, row.studysetUUID),
                    notExists(
                        tx
                            .select({ one: sql`1` })
                            .from(classroomAssignment)
                            .where(
                                and(
                                    eq(
                                        classroomAssignment.classroomId,
                                        classroomStudyset.classroomId
                                    ),
                                    eq(
                                        classroomAssignment.studysetUUID,
                                        classroomStudyset.studysetUUID
                                    )
                                )
                            )
                    )
                )
            )
            .run();
        return {
            studysetUUID: row.studysetUUID,
            keepKeys: publicFileKeys({ studysetUUID: row.studysetUUID, cards }),
        };
    });
}
