import { randomUUID } from 'node:crypto';
import {
    ASSIGNMENT_MAX_ATTEMPTS_LIMIT,
    type AssignmentStudySettings,
    DEFAULT_ASSIGNMENT_SETTINGS,
    resolveAssignmentSettings,
} from '@quizaroni/shared-types';
import {
    and,
    asc,
    desc,
    eq,
    exists,
    gte,
    inArray,
    isNotNull,
    isNull,
    notExists,
    or,
    type SQL,
    sql,
} from 'drizzle-orm';
import type { Db } from '../db';
import {
    classroom,
    classroomAssignment,
    classroomMember,
    classroomStudyset,
    studyAttempt,
    studyset,
    studySession,
} from '../db/schema';
import { getAssignmentDefaults } from '../settings';
import { canManage, memberRole } from './classes';

export const ASSIGNMENTS_PER_CLASS_MAX = 500;
// How long an overdue assignment stays on a student's Due list.
export const DUE_LIST_OVERDUE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

type Reader = Pick<Db, 'select'>;

export type ClassAssignmentView = {
    id: string;
    classId: string;
    className: string;
    studysetUUID: string;
    setTitle: string;
    title: string;
    dueAt: string | null;
    createdAt: string;
    createdByViewer: boolean;
    completedByViewer: boolean;
    settings: AssignmentStudySettings;
    // The viewer's sessions on it: their attempts so far.
    attemptsByViewer: number;
    // False when the set isn't shared with the class any more or is hidden,
    // or the class is archived. Only managers are shown those.
    visibleToStudents: boolean;
};

type AssignmentRow = {
    id: string;
    classId: string;
    className: string;
    studysetUUID: string;
    setTitle: string;
    title: string;
    dueAt: Date | null;
    createdAt: Date;
    createdBy: string | null;
    completedByViewer: boolean;
    settings: unknown;
    attemptsByViewer: number;
    visibleToStudents: boolean;
};

function toView(row: AssignmentRow, viewerId: string): ClassAssignmentView {
    return {
        id: row.id,
        classId: row.classId,
        className: row.className,
        studysetUUID: row.studysetUUID,
        setTitle: row.setTitle,
        title: row.title,
        dueAt: row.dueAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        createdByViewer: row.createdBy === viewerId,
        completedByViewer: row.completedByViewer,
        settings: resolveAssignmentSettings(
            DEFAULT_ASSIGNMENT_SETTINGS,
            row.settings
        ),
        attemptsByViewer: row.attemptsByViewer,
        visibleToStudents: row.visibleToStudents,
    };
}

export function createAssignment(
    db: Db,
    classId: string,
    userId: string,
    input: {
        studysetUUID: string;
        title: string;
        dueAt: Date | null;
        settings?: Partial<AssignmentStudySettings>;
    },
    now = new Date()
):
    | ClassAssignmentView
    | 'not_member'
    | 'forbidden'
    | 'archived'
    | 'not_shared'
    | 'too_many' {
    return db.transaction(
        (tx) => {
            const cls = tx
                .select({
                    name: classroom.name,
                    archivedAt: classroom.archivedAt,
                })
                .from(classroom)
                .where(eq(classroom.id, classId))
                .get();
            if (!cls) return 'not_member';
            const role = memberRole(tx, classId, userId);
            if (role === null) return 'not_member';
            if (!canManage(role)) return 'forbidden';
            if (cls.archivedAt !== null) return 'archived';
            // A hidden set reaches no student, so assigning it is refused too.
            const set = tx
                .select({ title: studyset.title })
                .from(classroomStudyset)
                .innerJoin(
                    studyset,
                    eq(studyset.studysetUUID, classroomStudyset.studysetUUID)
                )
                .where(
                    and(
                        eq(classroomStudyset.classroomId, classId),
                        eq(classroomStudyset.studysetUUID, input.studysetUUID),
                        isNull(studyset.hiddenAt)
                    )
                )
                .get();
            if (!set) return 'not_shared';
            const count = tx
                .select({ n: sql<number>`count(*)` })
                .from(classroomAssignment)
                .where(eq(classroomAssignment.classroomId, classId))
                .get();
            if ((count?.n ?? 0) >= ASSIGNMENTS_PER_CLASS_MAX) return 'too_many';
            const row = {
                id: randomUUID(),
                classroomId: classId,
                studysetUUID: input.studysetUUID,
                title: input.title.trim(),
                dueAt: input.dueAt,
                createdBy: userId,
                createdAt: now,
                // Instance defaults fill what the teacher left out, frozen
                // now so changing the defaults later moves no assignment.
                settings: resolveAssignmentSettings(
                    getAssignmentDefaults(tx),
                    input.settings
                ),
            };
            tx.insert(classroomAssignment).values(row).run();
            return toView(
                {
                    ...row,
                    classId,
                    className: cls.name,
                    setTitle: set.title,
                    completedByViewer: false,
                    attemptsByViewer: 0,
                    visibleToStudents: true,
                },
                userId
            );
        },
        { behavior: 'immediate' }
    );
}

// A finished session of the user on the assignment row in scope: completed
// and with at least one answer, so skipping to the end doesn't count.
function finishedByUser(db: Reader, userId: string) {
    return db
        .select({ one: sql`1` })
        .from(studySession)
        .where(
            and(
                eq(studySession.assignmentId, classroomAssignment.id),
                eq(studySession.userId, userId),
                isNotNull(studySession.completedAt),
                exists(
                    db
                        .select({ one: sql`1` })
                        .from(studyAttempt)
                        .where(eq(studyAttempt.sessionId, studySession.id))
                )
            )
        );
}

const stillShared = isNotNull(classroomStudyset.studysetUUID);
const shownToStudents = and(
    stillShared,
    isNull(studyset.hiddenAt),
    isNull(classroom.archivedAt)
);

// Includes assignments whose set isn't shared with the class any more: each
// caller decides whether its viewer may see them.
function selectAssignments(
    db: Reader,
    viewerId: string,
    where: SQL | undefined
) {
    return db
        .select({
            id: classroomAssignment.id,
            classId: classroomAssignment.classroomId,
            className: classroom.name,
            studysetUUID: classroomAssignment.studysetUUID,
            setTitle: studyset.title,
            title: classroomAssignment.title,
            dueAt: classroomAssignment.dueAt,
            createdAt: classroomAssignment.createdAt,
            createdBy: classroomAssignment.createdBy,
            completedByViewer: sql<boolean>`${exists(
                finishedByUser(db, viewerId)
            )}`.mapWith(Boolean),
            settings: classroomAssignment.settings,
            attemptsByViewer:
                sql<number>`(select count(*) from ${studySession} where ${studySession.assignmentId} = ${classroomAssignment.id} and ${studySession.userId} = ${viewerId})`.mapWith(
                    Number
                ),
            visibleToStudents: sql<boolean>`${shownToStudents}`.mapWith(
                Boolean
            ),
        })
        .from(classroomAssignment)
        .innerJoin(classroom, eq(classroom.id, classroomAssignment.classroomId))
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
        .innerJoin(
            studyset,
            eq(studyset.studysetUUID, classroomAssignment.studysetUUID)
        )
        .where(where)
        .orderBy(
            sql`${classroomAssignment.dueAt} is null`,
            asc(classroomAssignment.dueAt),
            desc(classroomAssignment.createdAt),
            asc(classroomAssignment.id)
        )
        .all();
}

// Managers get every assignment of the class: one that students can't see
// still keeps its set from being deleted (#619). Students get those they can
// open, or whose set is their own. The caller checks membership.
export function listClassAssignments(
    db: Reader,
    classId: string,
    viewerId: string
): ClassAssignmentView[] {
    const role = memberRole(db, classId, viewerId);
    return selectAssignments(
        db,
        viewerId,
        and(
            eq(classroomAssignment.classroomId, classId),
            role !== null && canManage(role)
                ? undefined
                : or(
                      and(stillShared, eq(studyset.ownerId, viewerId)),
                      shownToStudents
                  )
        )
    ).map((row) => toView(row, viewerId));
}

// One assignment of the class for its managers, whatever the set's
// visibility. The caller checks the role.
export function getAssignmentView(
    db: Reader,
    classId: string,
    assignmentId: string,
    viewerId: string
): ClassAssignmentView | null {
    const row = selectAssignments(
        db,
        viewerId,
        and(
            eq(classroomAssignment.classroomId, classId),
            eq(classroomAssignment.id, assignmentId)
        )
    )[0];
    return row ? toView(row, viewerId) : null;
}

// One assignment for any member of its class, with the visibility rule
// listClassAssignments has for students, plus the viewer's session ids so the device can
// count attempts without counting one twice. Capped: past the cap the viewer
// is at or over any allowed maxAttempts either way.
export function getAssignmentForMember(
    db: Reader,
    assignmentId: string,
    viewerId: string
): { assignment: ClassAssignmentView; attemptSessionIds: string[] } | null {
    const row = selectAssignments(
        db,
        viewerId,
        and(
            eq(classroomAssignment.id, assignmentId),
            inArray(
                classroomAssignment.classroomId,
                db
                    .select({ id: classroomMember.classroomId })
                    .from(classroomMember)
                    .where(eq(classroomMember.userId, viewerId))
            ),
            or(
                and(stillShared, eq(studyset.ownerId, viewerId)),
                shownToStudents
            )
        )
    )[0];
    if (!row) return null;
    const attemptSessionIds = db
        .select({ id: studySession.id })
        .from(studySession)
        .where(
            and(
                eq(studySession.assignmentId, assignmentId),
                eq(studySession.userId, viewerId)
            )
        )
        .orderBy(desc(studySession.startedAt), asc(studySession.id))
        .limit(ASSIGNMENT_MAX_ATTEMPTS_LIMIT)
        .all()
        .map((r) => r.id);
    return { assignment: toView(row, viewerId), attemptSessionIds };
}

// The Due list: assignments in classes where the user is a student, without
// due date, upcoming, or overdue by at most DUE_LIST_OVERDUE_DAYS, that the
// user hasn't finished.
export function listDueAssignments(
    db: Reader,
    userId: string,
    now = new Date()
): ClassAssignmentView[] {
    const oldest = new Date(now.getTime() - DUE_LIST_OVERDUE_DAYS * DAY_MS);
    return selectAssignments(
        db,
        userId,
        and(
            notExists(finishedByUser(db, userId)),
            inArray(
                classroomAssignment.classroomId,
                db
                    .select({ id: classroomMember.classroomId })
                    .from(classroomMember)
                    .where(
                        and(
                            eq(classroomMember.userId, userId),
                            eq(classroomMember.role, 'student')
                        )
                    )
            ),
            shownToStudents,
            or(
                isNull(classroomAssignment.dueAt),
                gte(classroomAssignment.dueAt, oldest)
            )
        )
    ).map((row) => toView(row, userId));
}

// The owner deletes any assignment; a co-teacher only the ones they created,
// like removing a shared set.
export function deleteAssignment(
    db: Db,
    classId: string,
    actorId: string,
    assignmentId: string
): 'deleted' | 'not_member' | 'forbidden' | 'no_target' {
    return db.transaction(
        (tx) => {
            const role = memberRole(tx, classId, actorId);
            if (role === null) return 'not_member';
            if (!canManage(role)) return 'forbidden';
            const row = tx
                .select({ createdBy: classroomAssignment.createdBy })
                .from(classroomAssignment)
                .where(
                    and(
                        eq(classroomAssignment.id, assignmentId),
                        eq(classroomAssignment.classroomId, classId)
                    )
                )
                .get();
            if (!row) return 'no_target';
            if (role !== 'owner' && row.createdBy !== actorId) {
                return 'forbidden';
            }
            tx.delete(classroomAssignment)
                .where(eq(classroomAssignment.id, assignmentId))
                .run();
            return 'deleted';
        },
        { behavior: 'immediate' }
    );
}
