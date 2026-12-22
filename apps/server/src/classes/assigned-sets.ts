import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db';
import { classroom, classroomAssignment, studyset } from '../db/schema';

export type AssignedSet = {
    studysetUUID: string;
    title: string;
    classes: { id: string; name: string }[];
};

// Which of the owner's sets are assigned, and in which classes. Deleting a set
// deletes its assignments and their results, so these must not be deleted
// (#619). A set removed from the class still counts: its assignments and
// results are kept.
export function findAssignedSets(
    db: Pick<Db, 'selectDistinct'>,
    ownerId: string,
    studysetUUIDs: readonly string[]
): AssignedSet[] {
    if (studysetUUIDs.length === 0) return [];
    const rows = db
        .selectDistinct({
            studysetUUID: studyset.studysetUUID,
            title: studyset.title,
            classId: classroom.id,
            className: classroom.name,
        })
        .from(classroomAssignment)
        .innerJoin(
            studyset,
            eq(studyset.studysetUUID, classroomAssignment.studysetUUID)
        )
        .innerJoin(classroom, eq(classroom.id, classroomAssignment.classroomId))
        .where(
            and(
                eq(studyset.ownerId, ownerId),
                inArray(studyset.studysetUUID, [...studysetUUIDs])
            )
        )
        .orderBy(
            asc(studyset.title),
            asc(studyset.studysetUUID),
            asc(classroom.name),
            asc(classroom.id)
        )
        .all();
    const sets = new Map<string, AssignedSet>();
    for (const { studysetUUID, title, classId, className } of rows) {
        const set = sets.get(studysetUUID) ?? {
            studysetUUID,
            title,
            classes: [],
        };
        set.classes.push({ id: classId, name: className });
        sets.set(studysetUUID, set);
    }
    return [...sets.values()];
}
