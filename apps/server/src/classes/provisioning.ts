import { randomInt } from 'node:crypto';
import {
    type BulkStudentInput,
    type BulkStudentRowError,
    type CreatedStudent,
    JOIN_CODE_ALPHABET,
    normalizeBulkStudentRows,
    USERNAME_MAX_LENGTH,
    validateBulkStudentRows,
} from '@quizaroni/shared-types';
import { eq, sql } from 'drizzle-orm';
import { hashPassword } from '../auth/auth';
import type { Db } from '../db';
import { isUniqueViolation } from '../db/errors';
import {
    account,
    classroom,
    classroomMember,
    provisionedAccount,
    user,
    userProfile,
} from '../db/schema';
import { isTeacher } from '../teachers/teachers';
import { DEFAULT_USER_METADATA, type JsonObject } from '../users/metadata';
import { canManage, memberRole } from './classes';

type Reader = Pick<Db, 'select'>;

// Reserved (RFC 2606): mail to it can never be delivered.
export const PLACEHOLDER_EMAIL_DOMAIN = 'student.quizaroni.invalid';

export const placeholderEmail = (userId: string): string =>
    `${userId}@${PLACEHOLDER_EMAIL_DOMAIN}`;

export const isPlaceholderEmail = (email: string): boolean =>
    email.endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`);

const PASSWORD_GROUPS = 3;
const PASSWORD_GROUP_LENGTH = 4;
// argon2id takes 64 MiB per hash, so a small host hashes two at a time.
const HASH_CONCURRENCY = 2;
// Leaves room for a numeric suffix within USERNAME_MAX_LENGTH.
const USERNAME_BASE_MAX = 28;
const FALLBACK_USERNAME = 'student';

// The join-code alphabet has no 0/O or 1/I/L to misread on paper; 12
// characters carry about 59 bits.
export function generateTempPassword(
    pick: (n: number) => number = (n) => randomInt(n)
): string {
    const groups: string[] = [];
    for (let g = 0; g < PASSWORD_GROUPS; g++) {
        let group = '';
        for (let i = 0; i < PASSWORD_GROUP_LENGTH; i++) {
            group += JOIN_CODE_ALPHABET[pick(JOIN_CODE_ALPHABET.length)];
        }
        groups.push(group);
    }
    return groups.join('-');
}

const cut = (s: string): string =>
    s.slice(0, USERNAME_BASE_MAX).replace(/_+$/, '');

// A readable username from a display name: accents dropped, everything else
// that isn't a letter or digit becomes `_`. Names with no Latin letters or
// digits fall back to `student`.
export function usernameBase(name: string): string {
    let base = name
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
    if (!base) return FALLBACK_USERNAME;
    base = cut(base);
    if (!/^[a-z_]/.test(base)) base = cut(`${FALLBACK_USERNAME}_${base}`);
    return base.length < 3 ? FALLBACK_USERNAME : base;
}

export function pickUsername(
    base: string,
    isTaken: (username: string) => boolean
): string {
    if (!isTaken(base)) return base;
    for (let n = 2; ; n++) {
        const suffix = String(n);
        const candidate =
            base.slice(0, USERNAME_MAX_LENGTH - suffix.length) + suffix;
        if (!isTaken(candidate)) return candidate;
    }
}

function usernameTaken(db: Reader, username: string): boolean {
    return (
        db
            .select({ userId: userProfile.userId })
            .from(userProfile)
            .where(sql`${userProfile.username} = ${username} COLLATE NOCASE`)
            .get() !== undefined
    );
}

function takenErrors(
    db: Reader,
    rows: BulkStudentInput[]
): BulkStudentRowError[] {
    const errors: BulkStudentRowError[] = [];
    rows.forEach((row, index) => {
        if (row.username && usernameTaken(db, row.username)) {
            errors.push({ row: index, field: 'username', reason: 'taken' });
        }
    });
    return errors;
}

type Denied = 'not_member' | 'forbidden' | 'archived';

function authorize(
    db: Reader,
    classId: string,
    actorId: string
): Denied | null {
    const role = memberRole(db, classId, actorId);
    if (role === null) return 'not_member';
    if (!canManage(role) || !isTeacher(db, actorId)) return 'forbidden';
    const cls = db
        .select({ archivedAt: classroom.archivedAt })
        .from(classroom)
        .where(eq(classroom.id, classId))
        .get();
    return cls?.archivedAt != null ? 'archived' : null;
}

async function hashAll(
    passwords: string[],
    hash: (password: string) => Promise<string>
): Promise<string[]> {
    const hashes: string[] = [];
    for (let i = 0; i < passwords.length; i += HASH_CONCURRENCY) {
        const batch = passwords.slice(i, i + HASH_CONCURRENCY);
        hashes.push(...(await Promise.all(batch.map(hash))));
    }
    return hashes;
}

export type ProvisionResult =
    | { status: 'created'; students: CreatedStudent[] }
    | { status: 'invalid'; errors: BulkStudentRowError[] }
    | Denied
    | 'conflict';

/**
 * Creates one account per row and adds it to the class as a student, all or
 * nothing. Each account has a placeholder email, a username and a temporary
 * password the student must change on first sign-in. The plaintext passwords
 * are returned once and never stored.
 */
export async function createStudentAccounts(
    db: Db,
    classId: string,
    actorId: string,
    input: BulkStudentInput[],
    deps: {
        hash?: (password: string) => Promise<string>;
        password?: () => string;
        now?: Date;
    } = {}
): Promise<ProvisionResult> {
    const denied = authorize(db, classId, actorId);
    if (denied) return denied;
    const rows = normalizeBulkStudentRows(input);
    const errors = [...validateBulkStudentRows(rows), ...takenErrors(db, rows)];
    if (errors.length > 0) return { status: 'invalid', errors };

    const passwords = rows.map(() => (deps.password ?? generateTempPassword)());
    // Hashed before the transaction, which would otherwise hold the write
    // lock for seconds.
    const hashes = await hashAll(passwords, deps.hash ?? hashPassword);
    const now = deps.now ?? new Date();

    try {
        return db.transaction(
            (tx): ProvisionResult => {
                const deniedNow = authorize(tx, classId, actorId);
                if (deniedNow) return deniedNow;
                // Another teacher may have taken a name since the check.
                const taken = takenErrors(tx, rows);
                if (taken.length > 0)
                    return { status: 'invalid', errors: taken };
                // Supplied usernames are reserved first, so a generated one
                // never takes a name a later row asks for.
                const used = new Set(
                    rows.flatMap((r) =>
                        r.username ? [r.username.toLowerCase()] : []
                    )
                );
                const students = rows.map((row, i): CreatedStudent => {
                    const id = crypto.randomUUID();
                    let username = row.username;
                    if (!username) {
                        username = pickUsername(
                            usernameBase(row.name),
                            (u) =>
                                used.has(u.toLowerCase()) ||
                                usernameTaken(tx, u)
                        );
                        used.add(username.toLowerCase());
                    }
                    tx.insert(user)
                        .values({
                            id,
                            name: row.name,
                            email: placeholderEmail(id),
                            emailVerified: false,
                            role: 'user',
                            mustChangePassword: true,
                            createdAt: now,
                            updatedAt: now,
                        })
                        .run();
                    tx.insert(account)
                        .values({
                            id: crypto.randomUUID(),
                            accountId: id,
                            providerId: 'credential',
                            userId: id,
                            password: hashes[i],
                            createdAt: now,
                            updatedAt: now,
                        })
                        .run();
                    tx.insert(userProfile)
                        .values({
                            userId: id,
                            username,
                            metadata: structuredClone(
                                DEFAULT_USER_METADATA
                            ) as JsonObject,
                            labels: [],
                            updatedAt: now,
                        })
                        .run();
                    tx.insert(classroomMember)
                        .values({
                            classroomId: classId,
                            userId: id,
                            role: 'student',
                            joinedAt: now,
                        })
                        .run();
                    tx.insert(provisionedAccount)
                        .values({
                            userId: id,
                            classroomId: classId,
                            createdBy: actorId,
                            createdAt: now,
                        })
                        .run();
                    return {
                        userId: id,
                        name: row.name,
                        username,
                        password: passwords[i]!,
                    };
                });
                return { status: 'created', students };
            },
            { behavior: 'immediate' }
        );
    } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        const taken = takenErrors(db, rows);
        return taken.length > 0
            ? { status: 'invalid', errors: taken }
            : 'conflict';
    }
}
