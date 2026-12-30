import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { session, user } from '../db/schema';
import { hidePublicSets } from '../moderation/moderation';

type Reader = Pick<Db, 'select'>;

export type BanResult =
    | { status: 'banned'; hiddenSets: string[] }
    | { status: 'admin' | 'not_found' };

export function isBanned(db: Reader, userId: string): boolean {
    const row = db
        .select({ bannedAt: user.bannedAt })
        .from(user)
        .where(eq(user.id, userId))
        .get();
    return row != null && row.bannedAt !== null;
}

// One transaction, so a failure can't leave someone banned but signed in, or
// their sets hidden without the ban.
export function banUser(
    db: Db,
    userId: string,
    o: { hideSets: boolean },
    now = new Date()
): BanResult {
    return db.transaction(
        (tx): BanResult => {
            const where = eq(user.id, userId);
            const target = tx.select().from(user).where(where).get();
            if (!target) return { status: 'not_found' };
            if (target.role === 'admin') return { status: 'admin' };
            tx.update(user)
                .set({ bannedAt: target.bannedAt ?? now, updatedAt: now })
                .where(where)
                .run();
            tx.delete(session).where(eq(session.userId, userId)).run();
            return {
                status: 'banned',
                hiddenSets: o.hideSets ? hidePublicSets(tx, userId, now) : [],
            };
        },
        { behavior: 'immediate' }
    );
}

/** True if the user exists, banned before or not. */
export function unbanUser(db: Db, userId: string, now = new Date()): boolean {
    return (
        db
            .update(user)
            .set({ bannedAt: null, updatedAt: now })
            .where(eq(user.id, userId))
            .returning({ id: user.id })
            .all().length > 0
    );
}
