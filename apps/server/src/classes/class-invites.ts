import { randomBytes } from 'node:crypto';
import {
    CLASS_INVITES_MAX,
    type ClassInviteRole,
    type ClassRole,
    INVITE_TOKEN_PATTERN,
} from '@quizaroni/shared-types';
import {
    and,
    count,
    desc,
    eq,
    gt,
    isNull,
    lt,
    lte,
    or,
    sql,
} from 'drizzle-orm';
import type { Db } from '../db';
import {
    classroom,
    classroomInvite,
    classroomMember,
    user,
} from '../db/schema';
import { hashInviteToken } from '../invites/invites';
import { isTeacher } from '../teachers/teachers';
import { canManage, type JoinTarget, memberRole } from './classes';
import { clearLeaderboardEntry } from './leaderboard';

const DAY_MS = 86_400_000;

type Reader = Pick<Db, 'select'>;
type InviteRow = typeof classroomInvite.$inferSelect;

export type ClassInviteStatus = 'active' | 'expired' | 'used_up';

export type ClassInviteView = {
    id: string;
    role: ClassInviteRole;
    uses: number;
    maxUses: number | null;
    status: ClassInviteStatus;
    createdAt: string;
    expiresAt: string | null;
};

export type CreateClassInvite = {
    role: ClassInviteRole;
    expiresInDays: number | null;
    maxUses: number | null;
};

// Only the owner hands out co-teaching, as only the owner changes roles.
export function canInvite(actor: ClassRole, role: ClassInviteRole): boolean {
    if (actor === 'owner') return true;
    if (actor === 'co_teacher') return role === 'student';
    return false;
}

// True when using the invite would change nothing for this member.
export function hasInviteRole(
    current: ClassRole | null,
    role: ClassInviteRole
): boolean {
    if (role === 'student') return current !== null;
    return current === 'owner' || current === 'co_teacher';
}

function statusOf(row: InviteRow, now: Date): ClassInviteStatus {
    if (row.maxUses !== null && row.uses >= row.maxUses) return 'used_up';
    if (row.expiresAt !== null && row.expiresAt <= now) return 'expired';
    return 'active';
}

function toView(row: InviteRow, now: Date): ClassInviteView {
    return {
        id: row.id,
        role: row.role,
        uses: row.uses,
        maxUses: row.maxUses,
        status: statusOf(row, now),
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt?.toISOString() ?? null,
    };
}

function usable(now: Date) {
    return and(
        or(
            isNull(classroomInvite.expiresAt),
            gt(classroomInvite.expiresAt, now)
        ),
        or(
            isNull(classroomInvite.maxUses),
            lt(classroomInvite.uses, classroomInvite.maxUses)
        )
    );
}

// The token is returned once; only its hash is stored. Expired and used-up
// invites are dropped first, so only live ones count towards the limit.
export function createClassInvite(
    db: Db,
    classId: string,
    actorId: string,
    o: CreateClassInvite,
    now = new Date()
):
    | { invite: ClassInviteView; token: string }
    | 'not_member'
    | 'forbidden'
    | 'archived'
    | 'too_many' {
    return db.transaction(
        (tx) => {
            const actor = memberRole(tx, classId, actorId);
            if (actor === null) return 'not_member';
            if (!canManage(actor) || !canInvite(actor, o.role)) {
                return 'forbidden';
            }
            const cls = tx
                .select({ archivedAt: classroom.archivedAt })
                .from(classroom)
                .where(eq(classroom.id, classId))
                .get();
            if (cls?.archivedAt != null) return 'archived';
            tx.delete(classroomInvite)
                .where(
                    and(
                        eq(classroomInvite.classroomId, classId),
                        or(
                            lte(classroomInvite.expiresAt, now),
                            sql`${classroomInvite.uses} >= ${classroomInvite.maxUses}`
                        )
                    )
                )
                .run();
            const live = tx
                .select({ n: count() })
                .from(classroomInvite)
                .where(eq(classroomInvite.classroomId, classId))
                .get()!.n;
            if (live >= CLASS_INVITES_MAX) return 'too_many';
            const token = randomBytes(32).toString('base64url');
            const row = tx
                .insert(classroomInvite)
                .values({
                    id: crypto.randomUUID(),
                    classroomId: classId,
                    tokenHash: hashInviteToken(token),
                    role: o.role,
                    maxUses: o.maxUses,
                    uses: 0,
                    createdBy: actorId,
                    createdAt: now,
                    expiresAt:
                        o.expiresInDays === null
                            ? null
                            : new Date(
                                  now.getTime() + o.expiresInDays * DAY_MS
                              ),
                })
                .returning()
                .get();
            return { invite: toView(row, now), token };
        },
        { behavior: 'immediate' }
    );
}

export function listClassInvites(
    db: Reader,
    classId: string,
    now = new Date()
): ClassInviteView[] {
    return db
        .select()
        .from(classroomInvite)
        .where(eq(classroomInvite.classroomId, classId))
        .orderBy(desc(classroomInvite.createdAt), desc(classroomInvite.id))
        .all()
        .map((row) => toView(row, now));
}

export function revokeClassInvite(
    db: Db,
    classId: string,
    actorId: string,
    inviteId: string
): 'ok' | 'not_member' | 'forbidden' | 'no_target' {
    return db.transaction(
        (tx) => {
            const actor = memberRole(tx, classId, actorId);
            if (actor === null) return 'not_member';
            if (!canManage(actor)) return 'forbidden';
            const row = tx
                .select({ role: classroomInvite.role })
                .from(classroomInvite)
                .where(
                    and(
                        eq(classroomInvite.id, inviteId),
                        eq(classroomInvite.classroomId, classId)
                    )
                )
                .get();
            if (!row) return 'no_target';
            if (!canInvite(actor, row.role)) return 'forbidden';
            tx.delete(classroomInvite)
                .where(eq(classroomInvite.id, inviteId))
                .run();
            return 'ok';
        },
        { behavior: 'immediate' }
    );
}

// Leaves co-teacher invites alone: only the owner revokes those.
export function deleteStudentInvites(
    tx: Pick<Db, 'delete'>,
    classId: string
): void {
    tx.delete(classroomInvite)
        .where(
            and(
                eq(classroomInvite.classroomId, classId),
                eq(classroomInvite.role, 'student')
            )
        )
        .run();
}

type InviteTarget = JoinTarget & { inviteId: string; role: ClassInviteRole };

function findUsable(db: Reader, token: string, now: Date): InviteTarget | null {
    if (!INVITE_TOKEN_PATTERN.test(token)) return null;
    const row = db
        .select({
            inviteId: classroomInvite.id,
            role: classroomInvite.role,
            id: classroom.id,
            name: classroom.name,
            teacherName: user.name,
        })
        .from(classroomInvite)
        .innerJoin(classroom, eq(classroom.id, classroomInvite.classroomId))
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
                eq(classroomInvite.tokenHash, hashInviteToken(token)),
                usable(now),
                isNull(classroom.archivedAt)
            )
        )
        .get();
    return row ?? null;
}

// Invite links work whether or not the class's join code is on, but never in
// an archived class.
export function findInviteTarget(
    db: Reader,
    token: string,
    now = new Date()
): (JoinTarget & { role: ClassInviteRole }) | null {
    const found = findUsable(db, token, now);
    if (!found) return null;
    const { inviteId: _, ...target } = found;
    return target;
}

// A use counts a person added or promoted, never a member who already has
// the invite's role. The use is taken in the same transaction as the
// membership write, so two people can't both take the last one.
export function joinByInvite(
    db: Db,
    token: string,
    userId: string,
    now = new Date()
):
    | { classId: string; name: string; alreadyMember: boolean }
    | 'not_found'
    | 'not_teacher' {
    return db.transaction(
        (tx) => {
            const invite = findUsable(tx, token, now);
            if (!invite) return 'not_found';
            const current = memberRole(tx, invite.id, userId);
            const result = { classId: invite.id, name: invite.name };
            if (hasInviteRole(current, invite.role)) {
                return { ...result, alreadyMember: true };
            }
            if (invite.role === 'co_teacher' && !isTeacher(tx, userId)) {
                return 'not_teacher';
            }
            if (current === null) {
                tx.insert(classroomMember)
                    .values({
                        classroomId: invite.id,
                        userId,
                        role: invite.role,
                        joinedAt: now,
                    })
                    .run();
            } else {
                clearLeaderboardEntry(tx, invite.id, userId);
                tx.update(classroomMember)
                    .set({ role: invite.role })
                    .where(
                        and(
                            eq(classroomMember.classroomId, invite.id),
                            eq(classroomMember.userId, userId)
                        )
                    )
                    .run();
            }
            tx.update(classroomInvite)
                .set({ uses: sql`${classroomInvite.uses} + 1` })
                .where(eq(classroomInvite.id, invite.inviteId))
                .run();
            return { ...result, alreadyMember: false };
        },
        { behavior: 'immediate' }
    );
}
