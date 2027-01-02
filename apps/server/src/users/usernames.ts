import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { heldUsername, publicProfile, userProfile } from '../db/schema';
import { isAdminUser } from '../teachers/teachers';

type Reader = Pick<Db, 'select'>;
type Writer = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>;

// Names that look like they speak for the server. Only the exact name.
export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
    'admin',
    'administrator',
    'moderator',
    'support',
    'help',
    'staff',
    'official',
    'system',
    'quizaroni',
    'anonymous',
    'deleted',
]);

const HELD_PER_ACCOUNT = 3;

const isReserved = (name: string) => RESERVED_USERNAMES.has(name.toLowerCase());

const heldRow = (db: Reader, name: string) =>
    db
        .select()
        .from(heldUsername)
        .where(sql`${heldUsername.name} = ${name} COLLATE NOCASE`)
        .get();

/** For an account that doesn't exist yet, so nothing can be its own name. */
export function usernameTaken(db: Reader, username: string): boolean {
    const inUse = db
        .select({ userId: userProfile.userId })
        .from(userProfile)
        .where(sql`${userProfile.username} = ${username} COLLATE NOCASE`)
        .get();
    return (
        inUse !== undefined ||
        isReserved(username) ||
        heldRow(db, username) !== undefined
    );
}

// Call it in the transaction that writes the name, before the write. False
// means the name isn't free; whether an account uses it is left to the unique
// index. Every refusal must read as "taken", so nobody learns which rule hit.
export function claimUsername(
    tx: Writer,
    o: { userId: string; current: string | null; next: string; now: Date }
): boolean {
    const { userId, current, next, now } = o;
    if (current?.toLowerCase() === next.toLowerCase()) return true;
    const held = heldRow(tx, next);
    if (held) {
        if (held.blocked || held.userId !== userId) return false;
        tx.delete(heldUsername).where(eq(heldUsername.id, held.id)).run();
    } else if (isReserved(next) && !isAdminUser(tx, userId)) {
        return false;
    }
    if (current !== null) holdUsername(tx, userId, current, now);
    return true;
}

// Only once the profile has been public: until then nobody had its address.
function holdUsername(tx: Writer, userId: string, name: string, now: Date) {
    const profile = tx
        .select({ firstEnabledAt: publicProfile.firstEnabledAt })
        .from(publicProfile)
        .where(eq(publicProfile.userId, userId))
        .get();
    if (!profile?.firstEnabledAt) return;
    // A name an admin blocked while it was in use already has its row.
    tx.insert(heldUsername)
        .values({ name, userId, createdAt: now })
        .onConflictDoNothing()
        .run();
    freeOldest(tx, userId);
}

function freeOldest(tx: Writer, userId: string) {
    const extra = tx
        .select({ id: heldUsername.id })
        .from(heldUsername)
        .where(heldBy(userId))
        .orderBy(desc(heldUsername.createdAt), desc(heldUsername.id))
        .all()
        .slice(HELD_PER_ACCOUNT)
        .map((row) => row.id);
    if (extra.length > 0) {
        tx.delete(heldUsername).where(inArray(heldUsername.id, extra)).run();
    }
}

const heldBy = (userId: string) =>
    and(eq(heldUsername.userId, userId), eq(heldUsername.blocked, false));

const sameName = (a: string, b: string | null) =>
    a.toLowerCase() === b?.toLowerCase();

// Closes the account's current name to everyone, and those of `names` it still
// holds. It can go on using the current one, but not come back to it. With
// `forGood`, allowing the profile again doesn't lift it.
export function blockUsernames(
    tx: Writer,
    o: {
        userId: string;
        current: string | null;
        names: readonly string[];
        forGood: boolean;
        now: Date;
    }
): void {
    const { userId, current, now } = o;
    const block = { blocked: true, userId: o.forGood ? null : userId };
    const rows = tx
        .select({ id: heldUsername.id, name: heldUsername.name })
        .from(heldUsername)
        .where(eq(heldUsername.userId, userId))
        .all();
    const ids = rows
        .filter((row) =>
            [...o.names, current].some((name) => sameName(row.name, name))
        )
        .map((row) => row.id);
    tx.update(heldUsername)
        .set(block)
        .where(inArray(heldUsername.id, ids))
        .run();
    if (current !== null && !rows.some((row) => sameName(row.name, current))) {
        tx.insert(heldUsername)
            .values({ name: current, createdAt: now, ...block })
            .run();
    }
}

/** Undoes a takedown's blocks: old names are held again, the current one is just in use. */
export function unblockUsernames(
    tx: Writer,
    userId: string,
    current: string | null
): void {
    const rows = tx
        .update(heldUsername)
        .set({ blocked: false })
        .where(
            and(eq(heldUsername.userId, userId), eq(heldUsername.blocked, true))
        )
        .returning({ id: heldUsername.id, name: heldUsername.name })
        .all();
    const inUse = rows.find((row) => sameName(row.name, current));
    if (inUse) {
        tx.delete(heldUsername).where(eq(heldUsername.id, inUse.id)).run();
    }
    freeOldest(tx, userId);
}

/** When the account goes, its held names are free; blocked ones stay. */
export function releaseHeldUsernames(
    tx: Pick<Db, 'delete'>,
    userId: string
): void {
    tx.delete(heldUsername).where(heldBy(userId)).run();
}
