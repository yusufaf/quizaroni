import { randomInt } from 'node:crypto';
import {
    type ClassRole,
    JOIN_CODE_ALPHABET,
    JOIN_CODE_LENGTH,
} from '@quizaroni/shared-types';
import { and, asc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { isUniqueViolation } from '../db/errors';
import { classroom, classroomMember, user, userProfile } from '../db/schema';
import { isPlaceholderEmail } from '../users/placeholder-email';

const CREATE_ATTEMPTS = 5;

type Reader = Pick<Db, 'select'>;

export type ClassSummary = {
    id: string;
    name: string;
    role: ClassRole;
    memberCount: number;
};

// The code and its settings only reach the class's teachers.
export type ClassDetail = ClassSummary & {
    joinCode: string | null;
    joinCodeEnabled: boolean | null;
    joinCodeExpiresAt: string | null;
};

// `email` and `username` are present only in a teacher's view of the class;
// an account a teacher created has no email to show.
export type ClassMemberView = {
    userId: string;
    name: string;
    role: ClassRole;
    joinedAt: string;
    email?: string;
    username?: string | null;
};

export type JoinTarget = {
    id: string;
    name: string;
    teacherName: string | null;
};

// randomInt has no modulo bias.
export function generateJoinCode(
    pick: (n: number) => number = (n) => randomInt(n)
): string {
    let code = '';
    for (let i = 0; i < JOIN_CODE_LENGTH; i++) {
        code += JOIN_CODE_ALPHABET[pick(JOIN_CODE_ALPHABET.length)];
    }
    return code;
}

export function canManage(role: ClassRole): boolean {
    return role === 'owner' || role === 'co_teacher';
}

// Co-teachers can remove students, so they control joining too: keeping a
// removed student out takes a new code plus revoking any student invite link
// they hold, since invite links don't depend on the code.
export function canControlJoining(role: ClassRole): boolean {
    return canManage(role);
}

// Thrown by an attempt whose new code equals the current one: SQLite raises
// no unique violation when a row keeps its own value.
export class SameCodeError extends Error {}

// A taken code fails the unique index; try another, a few times.
export function withFreshCode<T>(
    code: () => string,
    attempt: (joinCode: string) => T
): T {
    for (let n = 1; ; n++) {
        try {
            return attempt(code());
        } catch (err) {
            const taken =
                isUniqueViolation(err) || err instanceof SameCodeError;
            if (!taken || n >= CREATE_ATTEMPTS) throw err;
        }
    }
}

const memberCount = sql<number>`(select count(*) from ${classroomMember} where ${classroomMember.classroomId} = ${classroom.id})`;

// Teachers first, then by name.
const roleOrder = sql`case ${classroomMember.role} when 'owner' then 0 when 'co_teacher' then 1 else 2 end`;

export function createClass(
    db: Db,
    ownerId: string,
    name: string,
    now = new Date(),
    code: () => string = generateJoinCode
): ClassDetail {
    return withFreshCode<ClassDetail>(code, (joinCode) => {
        const id = crypto.randomUUID();
        db.transaction(
            (tx) => {
                tx.insert(classroom)
                    .values({ id, name, joinCode, createdAt: now })
                    .run();
                tx.insert(classroomMember)
                    .values({
                        classroomId: id,
                        userId: ownerId,
                        role: 'owner',
                        joinedAt: now,
                    })
                    .run();
            },
            { behavior: 'immediate' }
        );
        return {
            id,
            name,
            role: 'owner',
            memberCount: 1,
            joinCode,
            joinCodeEnabled: true,
            joinCodeExpiresAt: null,
        };
    });
}

export function listClassesFor(db: Reader, userId: string): ClassSummary[] {
    return db
        .select({
            id: classroom.id,
            name: classroom.name,
            role: classroomMember.role,
            memberCount,
        })
        .from(classroomMember)
        .innerJoin(classroom, eq(classroom.id, classroomMember.classroomId))
        .where(eq(classroomMember.userId, userId))
        .orderBy(sql`${classroom.name} collate nocase`, asc(classroom.id))
        .all();
}

export function getClassFor(
    db: Reader,
    classId: string,
    userId: string
): ClassDetail | null {
    const row = db
        .select({
            id: classroom.id,
            name: classroom.name,
            joinCode: classroom.joinCode,
            joinCodeExpiresAt: classroom.joinCodeExpiresAt,
            joinCodeDisabledAt: classroom.joinCodeDisabledAt,
            role: classroomMember.role,
            memberCount,
        })
        .from(classroomMember)
        .innerJoin(classroom, eq(classroom.id, classroomMember.classroomId))
        .where(
            and(
                eq(classroomMember.classroomId, classId),
                eq(classroomMember.userId, userId)
            )
        )
        .get();
    if (!row) return null;
    const { joinCodeExpiresAt, joinCodeDisabledAt, ...rest } = row;
    if (!canManage(row.role)) {
        return {
            ...rest,
            joinCode: null,
            joinCodeEnabled: null,
            joinCodeExpiresAt: null,
        };
    }
    return {
        ...rest,
        joinCodeEnabled: joinCodeDisabledAt === null,
        joinCodeExpiresAt: joinCodeExpiresAt?.toISOString() ?? null,
    };
}

// The email gate lives here, so no route can forget to strip it: a student's
// view never selects user.email at all.
export function listMembers(
    db: Reader,
    classId: string,
    viewerRole: ClassRole
): ClassMemberView[] {
    const base = {
        userId: classroomMember.userId,
        name: user.name,
        role: classroomMember.role,
        joinedAt: classroomMember.joinedAt,
    };
    const order = [
        roleOrder,
        sql`${user.name} collate nocase`,
        asc(user.id),
    ] as const;
    if (canManage(viewerRole)) {
        return db
            .select({
                ...base,
                email: user.email,
                username: userProfile.username,
            })
            .from(classroomMember)
            .innerJoin(user, eq(user.id, classroomMember.userId))
            .leftJoin(userProfile, eq(userProfile.userId, user.id))
            .where(eq(classroomMember.classroomId, classId))
            .orderBy(...order)
            .all()
            .map(({ email, ...m }) => ({
                ...m,
                ...(isPlaceholderEmail(email) ? {} : { email }),
                joinedAt: m.joinedAt.toISOString(),
            }));
    }
    const rows = db
        .select(base)
        .from(classroomMember)
        .innerJoin(user, eq(user.id, classroomMember.userId))
        .where(eq(classroomMember.classroomId, classId))
        .orderBy(...order)
        .all();
    return rows.map(({ userId, name, role, joinedAt }) => ({
        userId,
        name,
        role,
        joinedAt: joinedAt.toISOString(),
    }));
}

// A code that is off, expired or on an archived class finds nothing, exactly
// like a wrong one.
export function findClassByCode(
    db: Reader,
    code: string,
    now = new Date()
): JoinTarget | null {
    const row = db
        .select({
            id: classroom.id,
            name: classroom.name,
            teacherName: user.name,
        })
        .from(classroom)
        .leftJoin(
            classroomMember,
            and(
                eq(classroomMember.classroomId, classroom.id),
                eq(classroomMember.role, 'owner')
            )
        )
        .leftJoin(user, eq(user.id, classroomMember.userId))
        .where(
            and(
                eq(classroom.joinCode, code),
                isNull(classroom.joinCodeDisabledAt),
                isNull(classroom.archivedAt),
                or(
                    isNull(classroom.joinCodeExpiresAt),
                    gt(classroom.joinCodeExpiresAt, now)
                )
            )
        )
        .get();
    return row ?? null;
}

export function memberRole(
    db: Reader,
    classId: string,
    userId: string
): ClassRole | null {
    const row = db
        .select({ role: classroomMember.role })
        .from(classroomMember)
        .where(
            and(
                eq(classroomMember.classroomId, classId),
                eq(classroomMember.userId, userId)
            )
        )
        .get();
    return row?.role ?? null;
}

// Joins as a student; an existing member keeps their role.
export function joinClass(
    db: Db,
    classId: string,
    userId: string,
    now = new Date()
): 'joined' | 'already_member' {
    const inserted = db
        .insert(classroomMember)
        .values({
            classroomId: classId,
            userId,
            role: 'student',
            joinedAt: now,
        })
        .onConflictDoNothing()
        .returning({ userId: classroomMember.userId })
        .all();
    return inserted.length > 0 ? 'joined' : 'already_member';
}

export function renameClass(
    db: Db,
    classId: string,
    actorId: string,
    name: string
): 'ok' | 'not_member' | 'forbidden' {
    return db.transaction(
        (tx) => {
            const actor = memberRole(tx, classId, actorId);
            if (actor === null) return 'not_member';
            if (actor !== 'owner') return 'forbidden';
            tx.update(classroom)
                .set({ name })
                .where(eq(classroom.id, classId))
                .run();
            return 'ok';
        },
        { behavior: 'immediate' }
    );
}

// Members, invites, set links, assignments and their uploaded results
// cascade; the study sets themselves stay with their owners.
export function deleteClass(
    db: Db,
    classId: string,
    actorId: string
): 'deleted' | 'not_member' | 'forbidden' {
    return db.transaction(
        (tx) => {
            const actor = memberRole(tx, classId, actorId);
            if (actor === null) return 'not_member';
            if (actor !== 'owner') return 'forbidden';
            tx.delete(classroom).where(eq(classroom.id, classId)).run();
            return 'deleted';
        },
        { behavior: 'immediate' }
    );
}

// A class without its teacher can't be managed, so it goes with them;
// members cascade.
export function deleteOwnedClasses(
    tx: Pick<Db, 'select' | 'delete'>,
    userId: string
): void {
    const owned = tx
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
    if (owned.length > 0) {
        tx.delete(classroom).where(inArray(classroom.id, owned)).run();
    }
}
