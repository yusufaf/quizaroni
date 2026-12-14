import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { classroom } from '../db/schema';
import { deleteStudentInvites } from './class-invites';
import {
    canControlJoining,
    generateJoinCode,
    memberRole,
    SameCodeError,
    withFreshCode,
} from './classes';

const DAY_MS = 86_400_000;

export type JoinSettings = {
    enabled?: boolean;
    expiresInDays?: number | null;
};

export type ControlResult = 'ok' | 'not_member' | 'forbidden' | 'archived';

type ClassChanges = Partial<typeof classroom.$inferInsert>;

// On an archived class a change may only narrow who can join.
function widensJoining(
    current: { disabledAt: Date | null; expiresAt: Date | null },
    changes: ClassChanges
): boolean {
    if (changes.joinCodeDisabledAt === null && current.disabledAt !== null) {
        return true;
    }
    if (!('joinCodeExpiresAt' in changes) || current.expiresAt === null) {
        return false;
    }
    const next = changes.joinCodeExpiresAt;
    return next == null || next > current.expiresAt;
}

export type RegenerateOptions = { revokeStudentInvites?: boolean };

// Swaps the code only: whether it is on, and when it expires, stay as they
// were. With revokeStudentInvites it also deletes the class's student invite
// links in the same transaction, so a removed student is shut out in one step.
export function regenerateJoinCode(
    db: Db,
    classId: string,
    actorId: string,
    code: () => string = generateJoinCode,
    o: RegenerateOptions = {}
): ControlResult {
    return withFreshCode(code, (joinCode) =>
        db.transaction(
            (tx): ControlResult => {
                const role = memberRole(tx, classId, actorId);
                if (role === null) return 'not_member';
                if (!canControlJoining(role)) return 'forbidden';
                const current = tx
                    .select({
                        joinCode: classroom.joinCode,
                        archivedAt: classroom.archivedAt,
                    })
                    .from(classroom)
                    .where(eq(classroom.id, classId))
                    .get();
                if (current?.archivedAt != null) return 'archived';
                if (current?.joinCode === joinCode) throw new SameCodeError();
                tx.update(classroom)
                    .set({ joinCode })
                    .where(eq(classroom.id, classId))
                    .run();
                if (o.revokeStudentInvites) deleteStudentInvites(tx, classId);
                return 'ok';
            },
            { behavior: 'immediate' }
        )
    );
}

// Omitted fields stay as they are; expiresInDays null clears the expiry.
export function setJoinSettings(
    db: Db,
    classId: string,
    actorId: string,
    settings: JoinSettings,
    now = new Date()
): ControlResult {
    return db.transaction(
        (tx) => {
            const role = memberRole(tx, classId, actorId);
            if (role === null) return 'not_member';
            if (!canControlJoining(role)) return 'forbidden';
            const current = tx
                .select({
                    disabledAt: classroom.joinCodeDisabledAt,
                    expiresAt: classroom.joinCodeExpiresAt,
                    archivedAt: classroom.archivedAt,
                })
                .from(classroom)
                .where(eq(classroom.id, classId))
                .get();
            const changes: ClassChanges = {};
            if (settings.enabled === true) changes.joinCodeDisabledAt = null;
            if (settings.enabled === false && !current?.disabledAt) {
                changes.joinCodeDisabledAt = now;
            }
            if (settings.expiresInDays === null) {
                changes.joinCodeExpiresAt = null;
            } else if (settings.expiresInDays !== undefined) {
                changes.joinCodeExpiresAt = new Date(
                    now.getTime() + settings.expiresInDays * DAY_MS
                );
            }
            if (
                current?.archivedAt != null &&
                widensJoining(current, changes)
            ) {
                return 'archived';
            }
            if (Object.keys(changes).length > 0) {
                tx.update(classroom)
                    .set(changes)
                    .where(eq(classroom.id, classId))
                    .run();
            }
            return 'ok';
        },
        { behavior: 'immediate' }
    );
}
