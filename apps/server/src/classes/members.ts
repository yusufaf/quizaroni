import type { ClassRole } from '@quizaroni/shared-types';
import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db';
import { classroomMember, classroomStudyset, studyset } from '../db/schema';
import { isTeacher } from '../teachers/teachers';
import { memberRole } from './classes';
import { clearLeaderboardEntry } from './leaderboard';

export type ManagedRole = Exclude<ClassRole, 'owner'>;

type Tx = Pick<Db, 'select' | 'update' | 'delete'>;

// The owner removes anyone but themselves; a co-teacher removes students.
export function canRemove(actor: ClassRole, target: ClassRole): boolean {
    if (actor === 'owner') return target !== 'owner';
    if (actor === 'co_teacher') return target === 'student';
    return false;
}

// A member who stops managing the class takes the sets they own out of it,
// or their sets would stay shared with a class they can't manage.
function dropOwnedSetLinks(tx: Tx, classId: string, userId: string): void {
    tx.delete(classroomStudyset)
        .where(
            and(
                eq(classroomStudyset.classroomId, classId),
                inArray(
                    classroomStudyset.studysetUUID,
                    tx
                        .select({ id: studyset.studysetUUID })
                        .from(studyset)
                        .where(eq(studyset.ownerId, userId))
                )
            )
        )
        .run();
}

function deleteMember(tx: Tx, classId: string, userId: string): void {
    tx.delete(classroomMember)
        .where(
            and(
                eq(classroomMember.classroomId, classId),
                eq(classroomMember.userId, userId)
            )
        )
        .run();
}

function updateRole(
    tx: Tx,
    classId: string,
    userId: string,
    role: ClassRole
): void {
    clearLeaderboardEntry(tx, classId, userId);
    tx.update(classroomMember)
        .set({ role })
        .where(
            and(
                eq(classroomMember.classroomId, classId),
                eq(classroomMember.userId, userId)
            )
        )
        .run();
}

// Checks run in one order everywhere: the actor's membership, then what
// their role may ever do (so a role that never allows the action always
// gets 'forbidden'), then self, then the target.
export function removeMember(
    db: Db,
    classId: string,
    actorId: string,
    targetId: string
): 'removed' | 'not_member' | 'forbidden' | 'no_target' | 'self' {
    return db.transaction(
        (tx) => {
            const actor = memberRole(tx, classId, actorId);
            if (actor === null) return 'not_member';
            if (actor === 'student') return 'forbidden';
            if (actorId === targetId) return 'self';
            const target = memberRole(tx, classId, targetId);
            if (target === null) return 'no_target';
            if (!canRemove(actor, target)) return 'forbidden';
            dropOwnedSetLinks(tx, classId, targetId);
            deleteMember(tx, classId, targetId);
            return 'removed';
        },
        { behavior: 'immediate' }
    );
}

export function leaveClass(
    db: Db,
    classId: string,
    userId: string
): 'left' | 'not_member' | 'owner' {
    return db.transaction(
        (tx) => {
            const role = memberRole(tx, classId, userId);
            if (role === null) return 'not_member';
            if (role === 'owner') return 'owner';
            dropOwnedSetLinks(tx, classId, userId);
            deleteMember(tx, classId, userId);
            return 'left';
        },
        { behavior: 'immediate' }
    );
}

// Only an approved teacher may manage a class, so only one may be promoted.
export function setMemberRole(
    db: Db,
    classId: string,
    actorId: string,
    targetId: string,
    role: ManagedRole
): 'ok' | 'not_member' | 'forbidden' | 'no_target' | 'self' | 'not_teacher' {
    return db.transaction(
        (tx) => {
            const actor = memberRole(tx, classId, actorId);
            if (actor === null) return 'not_member';
            if (actor !== 'owner') return 'forbidden';
            if (actorId === targetId) return 'self';
            const current = memberRole(tx, classId, targetId);
            if (current === null) return 'no_target';
            if (current === role) return 'ok';
            if (role === 'co_teacher' && !isTeacher(tx, targetId)) {
                return 'not_teacher';
            }
            if (role === 'student') dropOwnedSetLinks(tx, classId, targetId);
            updateRole(tx, classId, targetId, role);
            return 'ok';
        },
        { behavior: 'immediate' }
    );
}

// The old owner stays on as a co-teacher, and every shared set stays.
export function transferOwnership(
    db: Db,
    classId: string,
    actorId: string,
    targetId: string
):
    | 'ok'
    | 'not_member'
    | 'forbidden'
    | 'no_target'
    | 'self'
    | 'not_co_teacher'
    | 'not_teacher' {
    return db.transaction(
        (tx) => {
            const actor = memberRole(tx, classId, actorId);
            if (actor === null) return 'not_member';
            if (actor !== 'owner') return 'forbidden';
            if (actorId === targetId) return 'self';
            const target = memberRole(tx, classId, targetId);
            if (target === null) return 'no_target';
            if (target !== 'co_teacher') return 'not_co_teacher';
            if (!isTeacher(tx, targetId)) return 'not_teacher';
            // Demote first: the partial unique index allows one owner per class.
            updateRole(tx, classId, actorId, 'co_teacher');
            updateRole(tx, classId, targetId, 'owner');
            return 'ok';
        },
        { behavior: 'immediate' }
    );
}
