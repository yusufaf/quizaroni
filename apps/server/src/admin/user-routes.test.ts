import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { eq, sql } from 'drizzle-orm';
import { RECENT_SIGN_IN_SECONDS } from '../auth/auth';
import {
    account,
    classroom,
    classroomMember,
    session,
    studyset,
    user,
    userProfile,
} from '../db/schema';
import { assignInNewClass, userIdOf } from '../testing/classes';
import {
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    apiGet,
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signIn,
    signUp,
} from '../testing/route-harness';
import { createSet, okJson } from '../testing/studysets';
import { placeholderEmail } from '../users/placeholder-email';
import { DELETE_USER_LIMIT } from './user-routes';
import { type UserPage, USERS_PAGE_SIZE } from './users';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

async function setup() {
    h = await createRouteHarness({ classes: true });
    const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
    return { h, admin, adminId: userIdOf(h, ADMIN_EMAIL) };
}

function addUser(
    h: RouteHarness,
    id: string,
    o: { name?: string; email?: string; username?: string; at?: Date } = {}
) {
    const at = o.at ?? new Date('2026-01-01T00:00:00.000Z');
    h.db
        .insert(user)
        .values({
            id,
            name: o.name ?? id,
            email: o.email ?? `${id}@example.com`,
            createdAt: at,
            updatedAt: at,
        })
        .run();
    if (o.username) {
        h.db
            .insert(userProfile)
            .values({
                userId: id,
                username: o.username,
                metadata: {},
                labels: [],
                updatedAt: at,
            })
            .run();
    }
}

const list = (h: RouteHarness, admin: string, query = '') =>
    okJson<UserPage>(apiGet(h, `/api/admin/users${query}`, { cookie: admin }));

const search = async (h: RouteHarness, admin: string, q: string) =>
    (await list(h, admin, `?q=${encodeURIComponent(q)}`)).users
        .map((u) => u.id)
        .sort();

const remove = (
    h: RouteHarness,
    cookie: string | undefined,
    id: string,
    body: unknown = { password: ADMIN_PASSWORD }
) => apiRequest(h, `/api/admin/users/${id}/delete`, { cookie, body });

const ban = (
    h: RouteHarness,
    cookie: string | undefined,
    id: string,
    body: unknown = { hideSets: false }
) => apiRequest(h, `/api/admin/users/${id}/ban`, { cookie, body });

const unban = (h: RouteHarness, cookie: string | undefined, id: string) =>
    apiRequest(h, `/api/admin/users/${id}/unban`, { cookie });

const bannedAt = (h: RouteHarness, id: string) =>
    h.db.select().from(user).where(eq(user.id, id)).get()?.bannedAt ?? null;

const exists = (h: RouteHarness, id: string) =>
    h.db.select().from(user).where(eq(user.id, id)).get() !== undefined;

const dropAdminPassword = (h: RouteHarness, adminId: string) =>
    h.db
        .update(account)
        .set({ providerId: 'google', password: null })
        .where(eq(account.userId, adminId))
        .run();

test('the user routes need an admin session', async () => {
    const { h } = await setup();
    const { cookie, email } = await signUp(h);
    const id = userIdOf(h, email);
    const calls = (as?: string) => [
        apiGet(h, '/api/admin/users', { cookie: as }),
        apiGet(h, `/api/admin/users/${id}/deletion`, { cookie: as }),
        remove(h, as, id),
        ban(h, as, id),
        unban(h, as, id),
    ];
    for (const res of await Promise.all(calls())) expect(res.status).toBe(401);
    for (const res of await Promise.all(calls(cookie))) {
        expect(res.status).toBe(403);
    }
    expect(exists(h, id)).toBe(true);
    expect(bannedAt(h, id)).toBeNull();
});

describe('listing users', () => {
    test('shows only the listed fields, with set counts and sign-in methods', async () => {
        const { h, admin, adminId } = await setup();
        const { cookie, email } = await signUp(h);
        const id = userIdOf(h, email);
        const a = await createSet(h, cookie);
        const b = await createSet(h, cookie);
        await createSet(h, cookie);
        const set = (
            id: string,
            change: Partial<typeof studyset.$inferInsert>
        ) =>
            h.db
                .update(studyset)
                .set(change)
                .where(eq(studyset.studysetUUID, id))
                .run();
        set(a.studysetUUID, { isPublic: true, publishedAt: new Date() });
        // Shared by link: anyone can open it, so it counts too.
        set(b.studysetUUID, { shareToken: 'ab'.repeat(16) });
        h.db
            .insert(account)
            .values({
                id: 'gh',
                accountId: 'gh',
                providerId: 'github',
                userId: id,
                createdAt: new Date(),
                updatedAt: new Date(),
            })
            .run();
        const page = await list(h, admin);
        expect(page.total).toBe(2);
        expect(page.nextCursor).toBeUndefined();
        expect(page.users.find((u) => u.id === id)).toEqual({
            id,
            name: 'Ada',
            username: null,
            email,
            role: 'user',
            joinedAt: expect.any(String),
            methods: ['password', 'github'],
            studysets: 3,
            listedSets: 2,
            bannedAt: null,
        });
        expect(page.users.find((u) => u.id === adminId)).toMatchObject({
            role: 'admin',
            studysets: 0,
        });
    });

    test('pages through accounts that joined at the same moment', async () => {
        const { h, admin, adminId } = await setup();
        const ids = Array.from(
            { length: USERS_PAGE_SIZE * 2 + 3 },
            (_, i) => `u${i}`
        );
        for (const id of ids) addUser(h, id);
        const seen: string[] = [];
        let cursor: string | undefined;
        let pages = 0;
        do {
            const page = await list(
                h,
                admin,
                cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
            );
            expect(page.total).toBe(ids.length + 1);
            seen.push(...page.users.map((u) => u.id));
            cursor = page.nextCursor;
            pages++;
        } while (cursor && pages < 10);
        expect(pages).toBe(3);
        expect(seen[0]).toBe(adminId);
        expect([...seen].sort()).toEqual([adminId, ...ids].sort());
    });

    test('searches name, email and username, ignoring case and accents', async () => {
        const { h, admin } = await setup();
        addUser(h, 'u1', { name: 'Zoë Ångström', email: 'z@one.test' });
        addUser(h, 'u2', { name: 'Kim', email: 'zoe.k@two.test' });
        addUser(h, 'u3', { name: 'Lee', username: 'ZOE_fan' });
        addUser(h, 'u4', { name: 'Max', email: 'max@two.test' });
        expect(await search(h, admin, 'zoe')).toEqual(['u1', 'u2', 'u3']);
        expect(await search(h, admin, 'ANGSTROM')).toEqual(['u1']);
        expect(await search(h, admin, 'max@two.test')).toEqual(['u4']);
        expect(await search(h, admin, 'zoe%fan')).toEqual(['u3']);
        expect(await search(h, admin, 'nobody')).toEqual([]);
    });

    test('a placeholder email is neither shown nor searchable', async () => {
        const { h, admin } = await setup();
        addUser(h, 'pupil', { name: 'Sam', email: placeholderEmail('pupil') });
        expect(await search(h, admin, 'invalid')).toEqual([]);
        const page = await list(h, admin, '?q=sam');
        expect(page.users).toMatchObject([{ id: 'pupil', email: null }]);
    });

    test('refuses a broken cursor or an overlong search', async () => {
        const { h, admin } = await setup();
        for (const query of ['?cursor=nope', `?q=${'a'.repeat(201)}`]) {
            const res = await apiGet(h, `/api/admin/users${query}`, {
                cookie: admin,
            });
            expect(res.status).toBe(400);
        }
    });
});

describe('deleting a user', () => {
    test('the details count what goes, classes included', async () => {
        const { h, admin } = await setup();
        const { cookie, email } = await signUp(h);
        const id = userIdOf(h, email);
        const set = await createSet(h, cookie);
        assignInNewClass(h.db, {
            classId: 'k1',
            ownerId: id,
            studysetUUID: set.studysetUUID,
        });
        assignInNewClass(h.db, {
            classId: 'k2',
            ownerId: id,
            studysetUUID: set.studysetUUID,
        });
        // One student in both classes is one person.
        addUser(h, 'pupil');
        h.db
            .insert(classroomMember)
            .values(
                ['k1', 'k2'].map((classroomId) => ({
                    classroomId,
                    userId: 'pupil',
                    role: 'student' as const,
                    joinedAt: new Date(),
                }))
            )
            .run();
        const info = await okJson(
            apiGet(h, `/api/admin/users/${id}/deletion`, { cookie: admin })
        );
        expect(info).toEqual({
            name: 'Ada',
            username: null,
            email,
            studysets: 1,
            publishedStudysets: 0,
            handedOverStudysets: 0,
            ownedClasses: 2,
            classStudents: 1,
            reauth: 'password',
            recentSignInSecondsLeft: 0,
            providers: [],
        });
    });

    test('removes the account, its files, sessions and classes, and logs ids only', async () => {
        const { h, admin, adminId } = await setup();
        const { cookie, email, password } = await signUp(h);
        const id = userIdOf(h, email);
        const set = await createSet(h, cookie);
        assignInNewClass(h.db, {
            classId: 'k1',
            ownerId: id,
            studysetUUID: set.studysetUUID,
        });
        const key = `${set.studysetUUID}/${crypto.randomUUID()}`;
        const temp = `${h.dataDir}/file.tmp`;
        await Bun.write(temp, 'x');
        h.files.place(temp, key);
        const cancelled = spyOn(h.driveBackups, 'cancel');
        const log = spyOn(console, 'log').mockImplementation(() => {});
        try {
            const res = await remove(h, admin, id);
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual({ status: 'deleted' });
            expect(log.mock.calls).toEqual([
                [`Admin ${adminId} deleted account ${id}.`],
            ]);
        } finally {
            log.mockRestore();
        }
        expect(cancelled).toHaveBeenCalledWith(id);
        expect(exists(h, id)).toBe(false);
        expect(await Bun.file(h.files.pathOf(key)!).exists()).toBe(false);
        expect(h.db.select().from(classroom).all()).toEqual([]);
        expect(
            (await apiGet(h, '/api/users/account-deletion', { cookie })).status
        ).toBe(401);
        const again = await apiRequest(h, '/api/auth/sign-in/email', {
            body: { email, password },
        });
        expect(again.status).toBe(401);
    });

    test('hands over a set that another class has assigned', async () => {
        const { h, admin } = await setup();
        const { cookie, email } = await signUp(h);
        const id = userIdOf(h, email);
        const owner = userIdOf(h, (await signUp(h)).email);
        const set = await createSet(h, cookie);
        assignInNewClass(h.db, {
            classId: 'k1',
            ownerId: owner,
            coTeacherId: id,
            studysetUUID: set.studysetUUID,
        });
        expect((await remove(h, admin, id)).status).toBe(200);
        expect(h.db.select().from(studyset).all()).toMatchObject([
            { studysetUUID: set.studysetUUID, ownerId: owner },
        ]);
    });

    test('needs the right password, even just after signing in', async () => {
        const { h, admin } = await setup();
        addUser(h, 'u1');
        for (const body of [
            {},
            { password: '' },
            { password: 'wrong-one-1' },
        ]) {
            const res = await remove(h, admin, 'u1', body);
            expect(res.status).toBe(403);
            expect(await res.json()).toMatchObject({
                code: 'INVALID_PASSWORD',
            });
        }
        expect(exists(h, 'u1')).toBe(true);
    });

    test('an admin without a password needs a recent sign-in', async () => {
        const { h, admin, adminId } = await setup();
        addUser(h, 'u1');
        addUser(h, 'u2');
        dropAdminPassword(h, adminId);
        const info = await okJson<{
            reauth: string;
            recentSignInSecondsLeft: number;
            providers: string[];
        }>(apiGet(h, '/api/admin/users/u1/deletion', { cookie: admin }));
        expect(info.reauth).toBe('recent-sign-in');
        expect(info.recentSignInSecondsLeft).toBeGreaterThan(0);
        expect(info.providers).toEqual(['google']);
        expect((await remove(h, admin, 'u1', {})).status).toBe(200);

        h.db
            .update(session)
            .set({
                createdAt: new Date(
                    Date.now() - (RECENT_SIGN_IN_SECONDS + 5) * 1000
                ),
            })
            .run();
        const stale = await remove(h, admin, 'u2', {});
        expect(stale.status).toBe(403);
        expect(await stale.json()).toMatchObject({ code: 'SESSION_EXPIRED' });
        expect(exists(h, 'u2')).toBe(true);
    });

    test('refuses admin accounts and unknown users', async () => {
        const { h, admin, adminId } = await setup();
        addUser(h, 'boss');
        h.db
            .update(user)
            .set({ role: 'admin' })
            .where(eq(user.id, 'boss'))
            .run();
        for (const id of [adminId, 'boss']) {
            for (const res of [
                await remove(h, admin, id),
                await apiGet(h, `/api/admin/users/${id}/deletion`, {
                    cookie: admin,
                }),
            ]) {
                expect(res.status).toBe(403);
                expect(await res.json()).toMatchObject({
                    code: 'ADMIN_ACCOUNT',
                });
            }
            expect(exists(h, id)).toBe(true);
        }
        expect((await remove(h, admin, 'nobody')).status).toBe(404);
    });

    test('limits wrong passwords but not deletions', async () => {
        const { h, admin } = await setup();
        for (let i = 0; i <= DELETE_USER_LIMIT.max; i++) {
            addUser(h, `u${i}`);
            expect((await remove(h, admin, `u${i}`)).status).toBe(200);
        }
        addUser(h, 'last');
        for (let i = 0; i < DELETE_USER_LIMIT.max; i++) {
            const res = await remove(h, admin, 'last', { password: 'nope' });
            expect(res.status).toBe(403);
        }
        const limited = await remove(h, admin, 'last');
        expect(limited.status).toBe(429);
        expect(limited.headers.get('Retry-After')).not.toBeNull();
        expect(exists(h, 'last')).toBe(true);
        // Checks a password on every request, which is slow on a busy machine.
    }, 30_000);
});

describe('banning a user', () => {
    const signInAs = (h: RouteHarness, email: string, password: string) =>
        apiRequest(h, '/api/auth/sign-in/email', { body: { email, password } });

    async function withUser() {
        const { h, admin, adminId } = await setup();
        const account = await signUp(h);
        return {
            h,
            admin,
            adminId,
            ...account,
            id: userIdOf(h, account.email),
        };
    }

    const publish = (h: RouteHarness, id: string) =>
        h.db
            .update(studyset)
            .set({ isPublic: true, publishedAt: new Date() })
            .where(eq(studyset.ownerId, id))
            .run();

    test('ends every session at once and refuses new ones until the unban', async () => {
        const { h, admin, adminId, cookie, email, password, id } =
            await withUser();
        const other = await signIn(h, email, password);
        const log = spyOn(console, 'log').mockImplementation(() => {});
        try {
            const res = await ban(h, admin, id);
            expect(await res.json()).toEqual({ status: 'banned', hidden: 0 });
            for (const as of [cookie, other]) {
                const res = await apiGet(h, '/api/users/account-deletion', {
                    cookie: as,
                });
                expect(res.status).toBe(401);
            }
            const refused = await signInAs(h, email, password);
            expect(refused.status).toBe(403);
            expect(await refused.json()).toMatchObject({
                code: 'ACCOUNT_BANNED',
            });
            expect(refused.headers.getSetCookie().join()).not.toContain(
                'session_token'
            );
            // Only someone with the password learns about the ban.
            expect((await signInAs(h, email, 'wrong-one-1')).status).toBe(401);
            expect((await list(h, admin, '?q=ada')).users).toMatchObject([
                { id, bannedAt: expect.any(String) },
            ]);

            expect((await unban(h, admin, id)).status).toBe(200);
            expect((await signInAs(h, email, password)).status).toBe(200);
            expect(log.mock.calls).toEqual([
                [`Admin ${adminId} banned account ${id}.`],
                [`Admin ${adminId} unbanned account ${id}.`],
            ]);
        } finally {
            log.mockRestore();
        }
    });

    test('a ban that lands while someone signs in still wins', async () => {
        const { h, email, password, id } = await withUser();
        h.db.delete(session).where(eq(session.userId, id)).run();
        // Bans them between Better Auth's two session hooks.
        h.db.run(sql`
            create trigger ban_mid_sign_in after insert on session begin
                update user set banned_at = 1 where id = new.user_id;
            end`);
        const res = await signInAs(h, email, password);
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ code: 'ACCOUNT_BANNED' });
        expect(res.headers.getSetCookie().join()).not.toContain(
            'session_token'
        );
        expect(
            h.db.select().from(session).where(eq(session.userId, id)).all()
        ).toEqual([]);
    });

    test('a password reset does not get around it', async () => {
        const { h, admin, email, id } = await withUser();
        await ban(h, admin, id);
        await apiRequest(h, '/api/auth/request-password-reset', {
            body: { email, redirectTo: '/reset-password' },
        });
        await h.mailer.flush();
        const link = h.mailer.listOutbox().find((m) => m.to === email)!.link;
        const reset = await apiRequest(h, '/api/auth/reset-password', {
            body: {
                newPassword: 'brand-new-pass-1',
                token: new URL(link).searchParams.get('token'),
            },
        });
        expect(reset.status).toBe(200);
        expect((await signInAs(h, email, 'brand-new-pass-1')).status).toBe(403);
    });

    test('hides public sets only when asked, and the unban leaves them hidden', async () => {
        const { h, admin, cookie, id } = await withUser();
        const { studysetUUID } = await createSet(h, cookie);
        publish(h, id);
        const row = () => h.db.select().from(studyset).get()!;
        await ban(h, admin, id);
        expect(row()).toMatchObject({ isPublic: true, hiddenAt: null });

        const log = spyOn(console, 'log').mockImplementation(() => {});
        try {
            const res = await ban(h, admin, id, { hideSets: true });
            expect(await res.json()).toEqual({ status: 'banned', hidden: 1 });
            expect(log.mock.calls.flat().join()).toContain(studysetUUID);
        } finally {
            log.mockRestore();
        }
        expect(row()).toMatchObject({
            isPublic: false,
            hiddenAt: expect.any(Date),
        });
        await unban(h, admin, id);
        expect(row()).toMatchObject({
            isPublic: false,
            hiddenAt: expect.any(Date),
        });
    });

    test('banning again keeps the first time', async () => {
        const { h, admin, id } = await withUser();
        await ban(h, admin, id);
        const first = bannedAt(h, id);
        await Bun.sleep(5);
        expect((await ban(h, admin, id)).status).toBe(200);
        expect(bannedAt(h, id)).toEqual(first);
    });

    test('refuses admins, unknown users and a body without hideSets', async () => {
        const { h, admin, adminId, id } = await withUser();
        const self = await ban(h, admin, adminId);
        expect(self.status).toBe(403);
        expect(await self.json()).toMatchObject({ code: 'ADMIN_ACCOUNT' });
        expect((await ban(h, admin, 'nobody')).status).toBe(404);
        expect((await unban(h, admin, 'nobody')).status).toBe(404);
        expect((await ban(h, admin, id, {})).status).toBe(400);
        expect(bannedAt(h, id)).toBeNull();
        expect((await list(h, admin)).total).toBe(2);
    });

    test('the ban time never reaches a session response', async () => {
        const { h, cookie } = await withUser();
        const res = await apiGet(h, '/api/auth/get-session', { cookie });
        expect(res.status).toBe(200);
        expect(await res.text()).not.toMatch(/banned/i);
    });
});
