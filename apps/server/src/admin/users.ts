import { foldForSearch, searchTokens } from '@quizaroni/shared-types';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import {
    SOCIAL_PROVIDER_IDS,
    type SocialProviderId,
} from '../auth/provider-ids';
import type { Db } from '../db';
import {
    account,
    publicProfile,
    studyset,
    user,
    userProfile,
} from '../db/schema';
import { matchesTokens } from '../public/explore';
import { OPEN_TO_ANYONE } from '../studysets/gate';
import { isPlaceholderEmail } from '../users/placeholder-email';

export const USERS_PAGE_SIZE = 20;
export const USERS_QUERY_MAX_CHARS = 200;

export type SignInMethod = 'password' | SocialProviderId;

export type AdminUserView = {
    id: string;
    name: string;
    username: string | null;
    /** Null for the placeholder of a teacher-created account. */
    email: string | null;
    role: string;
    joinedAt: string;
    methods: SignInMethod[];
    studysets: number;
    /**
     * How many of those are public now, on Explore or by a share link;
     * QZ_PUBLISH being off isn't counted.
     */
    listedSets: number;
    bannedAt: string | null;
    /** An admin took down their public profile. */
    profileTakenDown: boolean;
};

export type UserCursor = { createdAt: number; id: string };

export type UserPage = {
    users: AdminUserView[];
    /** How many accounts match, on every page together. */
    total: number;
    nextCursor?: string;
};

const encodeCursor = (at: UserCursor): string => `${at.createdAt}_${at.id}`;

export function parseUserCursor(value: string): UserCursor | undefined {
    const match = /^(\d{1,16})_(.+)$/.exec(value);
    return match ? { createdAt: Number(match[1]), id: match[2]! } : undefined;
}

const publicEmail = (email: string): string | null =>
    isPlaceholderEmail(email) ? null : email;

const isAfter = (row: UserCursor, cursor: UserCursor): boolean =>
    row.createdAt === cursor.createdAt
        ? row.id < cursor.id
        : row.createdAt < cursor.createdAt;

function signInMethods(
    rows: { providerId: string; password: string | null }[]
): SignInMethod[] {
    const has = (id: string) => rows.some((r) => r.providerId === id);
    return [
        ...(rows.some((r) => r.providerId === 'credential' && r.password)
            ? (['password'] as const)
            : []),
        ...SOCIAL_PROVIDER_IDS.filter(has),
    ];
}

// Newest first. Reads every account's name, email and username and matches in
// memory: SQLite's LIKE ignores case for ASCII letters only.
export function listUsers(
    db: Db,
    o: { q?: string; cursor?: UserCursor } = {}
): UserPage {
    return db.transaction((tx) => {
        const tokens = searchTokens(o.q ?? '');
        const matches = tx
            .select({
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role,
                createdAt: user.createdAt,
                bannedAt: user.bannedAt,
                username: userProfile.username,
                profileTakenDown:
                    sql<boolean>`${publicProfile.hiddenAt} is not null`.mapWith(
                        Boolean
                    ),
            })
            .from(user)
            .leftJoin(userProfile, eq(userProfile.userId, user.id))
            .leftJoin(publicProfile, eq(publicProfile.userId, user.id))
            .orderBy(desc(user.createdAt), desc(user.id))
            .all()
            .map((row) => ({
                ...row,
                email: publicEmail(row.email),
                createdAt: row.createdAt.getTime(),
                bannedAt: row.bannedAt?.toISOString() ?? null,
            }))
            .filter(
                (row) =>
                    tokens.length === 0 ||
                    matchesTokens(
                        foldForSearch(
                            `${row.name} ${row.email ?? ''} ${row.username ?? ''}`
                        ),
                        tokens
                    )
            );
        const { cursor } = o;
        const rest = cursor
            ? matches.filter((row) => isAfter(row, cursor))
            : matches;
        const page = rest.slice(0, USERS_PAGE_SIZE);
        const ids = page.map((row) => row.id);
        const setCounts = (publicOnly: boolean) =>
            new Map(
                tx
                    .select({ ownerId: studyset.ownerId, n: count() })
                    .from(studyset)
                    .where(
                        and(
                            inArray(studyset.ownerId, ids),
                            publicOnly ? OPEN_TO_ANYONE : undefined
                        )
                    )
                    .groupBy(studyset.ownerId)
                    .all()
                    .map((row) => [row.ownerId, row.n])
            );
        const studysets = setCounts(false);
        const listedSets = setCounts(true);
        const accounts = Map.groupBy(
            tx
                .select({
                    userId: account.userId,
                    providerId: account.providerId,
                    password: account.password,
                })
                .from(account)
                .where(inArray(account.userId, ids))
                .all(),
            (row) => row.userId
        );
        const last = page.at(-1);
        return {
            users: page.map(({ createdAt, ...row }) => ({
                ...row,
                joinedAt: new Date(createdAt).toISOString(),
                methods: signInMethods(accounts.get(row.id) ?? []),
                studysets: studysets.get(row.id) ?? 0,
                listedSets: listedSets.get(row.id) ?? 0,
            })),
            total: matches.length,
            ...(last &&
                rest.length > page.length && {
                    nextCursor: encodeCursor(last),
                }),
        };
    });
}

export type ManagedUser = Pick<
    AdminUserView,
    'name' | 'username' | 'email' | 'role'
>;

export function findUser(db: Db, id: string): ManagedUser | undefined {
    const row = db
        .select({
            name: user.name,
            email: user.email,
            role: user.role,
            username: userProfile.username,
        })
        .from(user)
        .leftJoin(userProfile, eq(userProfile.userId, user.id))
        .where(eq(user.id, id))
        .get();
    return row && { ...row, email: publicEmail(row.email) };
}
