import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { classroom } from '../db/schema';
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

type ControlResult = 'ok' | 'not_member' | 'forbidden';

// Swaps the code only: whether it is on, and when it expires, stay as they
// were.
export function regenerateJoinCode(
    db: Db,
    classId: string,
    actorId: string,
    code: () => string = generateJoinCode
): ControlResult {
    return withFreshCode(code, (joinCode) =>
        db.transaction(
            (tx): ControlResult => {
                const role = memberRole(tx, classId, actorId);
                if (role === null) return 'not_member';
                if (!canControlJoining(role)) return 'forbidden';
                const current = tx
                    .select({ joinCode: classroom.joinCode })
                    .from(classroom)
                    .where(eq(classroom.id, classId))
                    .get();
                if (current?.joinCode === joinCode) throw new SameCodeError();
                tx.update(classroom)
                    .set({ joinCode })
                    .where(eq(classroom.id, classId))
                    .run();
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
                .select({ disabledAt: classroom.joinCodeDisabledAt })
                .from(classroom)
                .where(eq(classroom.id, classId))
                .get();
            const changes: Partial<typeof classroom.$inferInsert> = {};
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
