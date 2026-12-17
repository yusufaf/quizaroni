import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import {
    classroom,
    classroomMember,
    classroomStudyset,
    studyset,
} from '../db/schema';
import { isListed } from './gate';

type Reader = Pick<Db, 'select'>;

// Why a caller may read a set. 'class' wins over 'listed', so a listed set
// shared with a class still reads as a class set to that class's members.
export type ReadAccess = 'owner' | 'class' | 'listed';

// Which server settings the read rule follows: classrooms (QZ_CLASSES) and
// publishing to Explore (QZ_PUBLISH).
export type ReadRules = { classes: boolean; publish: boolean };

// The one read rule: the owner; a member of a class that shares the set and
// isn't archived (only while QZ_CLASSES is on); or anyone, for a listed set
// while publishing is on (QZ_PUBLISH).
// A hidden set stays readable by its owner alone. Writes stay owner-only
// through ownedRow. Callers that must not serve public sets, like the class
// read route, check the reason.
export function readAccess(
    db: Reader,
    userId: string | undefined,
    studysetUUID: string,
    o: ReadRules
): ReadAccess | null {
    const row = db
        .select({
            ownerId: studyset.ownerId,
            isPublic: studyset.isPublic,
            hiddenAt: studyset.hiddenAt,
            publishedAt: studyset.publishedAt,
        })
        .from(studyset)
        .where(eq(studyset.studysetUUID, studysetUUID))
        .get();
    if (!row) return null;
    if (userId !== undefined && row.ownerId === userId) return 'owner';
    if (row.hiddenAt !== null) return null;
    if (userId !== undefined && o.classes) {
        const viaClass = db
            .select({ one: classroomStudyset.classroomId })
            .from(classroomStudyset)
            .innerJoin(
                classroom,
                and(
                    eq(classroom.id, classroomStudyset.classroomId),
                    isNull(classroom.archivedAt)
                )
            )
            .innerJoin(
                classroomMember,
                and(
                    eq(
                        classroomMember.classroomId,
                        classroomStudyset.classroomId
                    ),
                    eq(classroomMember.userId, userId)
                )
            )
            .where(eq(classroomStudyset.studysetUUID, studysetUUID))
            .limit(1)
            .get();
        if (viaClass) return 'class';
    }
    return o.publish && isListed(row) ? 'listed' : null;
}

export function canReadStudyset(
    db: Reader,
    userId: string | undefined,
    studysetUUID: string,
    o: ReadRules
): boolean {
    return readAccess(db, userId, studysetUUID, o) !== null;
}
