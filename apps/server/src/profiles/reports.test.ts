import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { heldUsername, profileReport, studyset, user } from '../db/schema';
import { fakeTransport } from '../auth/testing';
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
import { authorOf, type Person, personOf, turnOn } from '../testing/profiles';
import { okJson } from '../testing/studysets';
import { placeholderEmail } from '../users/placeholder-email';
import { deleteAccountData } from '../users/delete-account';
import type { ReportedProfileView } from './reports';

let h: RouteHarness;
afterEach(() => h?.close());

const start = async (o: Parameters<typeof createRouteHarness>[0] = {}) => {
    h = await createRouteHarness({ profiles: 'everyone', ...o });
};

const report = (
    cookie: string | undefined,
    username: string,
    extra: Record<string, unknown> = {}
) =>
    apiRequest(h, '/api/reports/profile', {
        cookie,
        body: { username, reason: 'offensive', ...extra },
    });

const admin = () => signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);

const act = async (action: string, person: Person, username: string | null) =>
    apiRequest(h, `/api/admin/profile-reports/${person.id}/${action}`, {
        cookie: await admin(),
        body: { username },
    });

const allowAgain = async (person: Person) =>
    apiRequest(h, `/api/admin/users/${person.id}/allow-profile`, {
        cookie: await admin(),
        body: {},
    });

const queue = async () =>
    (
        await okJson<{ reports: ReportedProfileView[] }>(
            apiGet(h, '/api/admin/profile-reports', { cookie: await admin() })
        )
    ).reports;

const rename = async (person: { cookie: string }, username: string) =>
    (
        await apiRequest(h, '/api/users/update-username', {
            cookie: person.cookie,
            body: { username },
        })
    ).status;

const isOpen = async (username: string) =>
    (await apiGet(h, `/api/public/profiles/${username}`, {})).status === 200;

const names = () =>
    h.db
        .select()
        .from(heldUsername)
        .all()
        .map((row) => `${row.name}:${row.blocked ? 'blocked' : 'held'}`)
        .sort();

const TAKEN = 409;

describe('POST /api/reports/profile', () => {
    test('keeps the username and about text as they were', async () => {
        await start();
        const ada = await authorOf(h, 'Ada');
        const { cookie } = await signUp(h);
        const res = await report(cookie, 'ada', { details: '  Rude. ' });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ status: 'reported' });
        await okJson(turnOn(h, ada.cookie, { about: 'Nothing to see.' }));
        expect(await rename(ada, 'pasta')).toBe(200);
        expect(h.db.select().from(profileReport).all()).toMatchObject([
            {
                userId: ada.id,
                username: 'Ada',
                about: 'I make history sets.',
                reason: 'offensive',
                details: 'Rude.',
            },
        ]);
    });

    test('a second report by the same person changes nothing', async () => {
        await start();
        await authorOf(h, 'ada');
        const { cookie } = await signUp(h);
        await report(cookie, 'ada');
        const again = await report(cookie, 'ada', { reason: 'spam' });
        expect(await again.json()).toEqual({ status: 'already_reported' });
        expect(h.db.select().from(profileReport).all()).toMatchObject([
            { reason: 'offensive' },
        ]);
    });

    test('refuses your own profile and signed-out visitors', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        expect((await report(ada.cookie, 'ada')).status).toBe(403);
        expect((await report(undefined, 'ada')).status).toBe(401);
        expect(h.db.select().from(profileReport).all()).toEqual([]);
    });

    test('a profile that is off looks like a missing one', async () => {
        await start();
        await personOf(h, 'ada');
        const { cookie } = await signUp(h);
        const off = await report(cookie, 'ada');
        const missing = await report(cookie, 'nobody');
        expect([off.status, missing.status]).toEqual([404, 404]);
        expect(await off.text()).toBe(await missing.text());
    });

    test('is closed while profiles are off', async () => {
        await start({ profiles: 'off' });
        const { cookie } = await signUp(h);
        expect((await report(cookie, 'ada')).status).toBe(404);
    });

    test.each([
        ['a reason only sets have', { reason: 'copyright' }],
        ['a name no account can have', { username: '../x' }],
        ['an unknown field', { extra: 1 }],
    ])('refuses %s', async (_label, extra) => {
        await start();
        const { cookie } = await signUp(h);
        expect((await report(cookie, 'ada', extra)).status).toBe(400);
    });

    test('shares one limit with reports of sets', async () => {
        await start({ reports: { userLimit: { windowMs: 60_000, max: 1 } } });
        const ada = await authorOf(h, 'ada');
        const { cookie } = await signUp(h);
        await okJson(
            apiRequest(h, '/api/reports', {
                cookie,
                body: { studysetUUID: ada.sets[0], reason: 'spam' },
            })
        );
        expect((await report(cookie, 'ada')).status).toBe(429);
    });

    test('emails the operator about the first report only', async () => {
        const mail = fakeTransport();
        await start({
            mailTransport: mail.transport,
            reports: { notifyTo: 'ops@example.org' },
        });
        await authorOf(h, 'ada');
        for (const details of ['First', 'Second']) {
            const { cookie } = await signUp(h);
            await okJson(report(cookie, 'ada', { details }));
        }
        await Bun.sleep(0);
        const sent = mail.sent.filter((m) => m.to === 'ops@example.org');
        expect(sent.map((m) => m.subject)).toEqual([
            'A public profile was reported on Quizaroni',
        ]);
        expect(sent[0]?.text).toContain('Username: ada');
        expect(sent[0]?.text).toContain('http://localhost/u/ada');
        expect(sent[0]?.text).toContain('About me: I make history sets.');
        expect(sent[0]?.text).toContain('Details: First');
    });
});

describe('the admin queue', () => {
    test('shows what was reported and what is there now, and not by whom', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        const reporters = [await signUp(h), await signUp(h), await signUp(h)];
        await okJson(report(reporters[0]!.cookie, 'ada', { details: 'Rude' }));
        await okJson(report(reporters[1]!.cookie, 'ada'));
        await okJson(turnOn(h, ada.cookie, { about: 'Now polite.' }));
        await rename(ada, 'pasta');
        await okJson(report(reporters[2]!.cookie, 'pasta', { reason: 'spam' }));
        await okJson(
            apiRequest(h, '/api/public-profile/turn-off', {
                cookie: ada.cookie,
                body: {},
            })
        );
        const reports = await queue();
        expect(reports).toHaveLength(1);
        expect(reports[0]).toMatchObject({
            user: { id: ada.id, username: 'pasta', isAdmin: false },
            profile: {
                about: 'Now polite.',
                enabled: false,
                takenDown: false,
            },
            reportCount: 3,
            reasons: [
                { reason: 'offensive', count: 2 },
                { reason: 'spam', count: 1 },
            ],
            details: [{ reason: 'offensive', text: 'Rude' }],
        });
        expect(reports[0]!.reported).toHaveLength(2);
        expect(reports[0]!.reported).toContainEqual({
            username: 'ada',
            about: 'I make history sets.',
        });
        const text = JSON.stringify(reports);
        for (const { email } of reporters) expect(text).not.toContain(email);
    });

    test('dismissing closes the reports and leaves the profile', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        await report((await signUp(h)).cookie, 'ada');
        expect((await act('dismiss', ada, 'ada')).status).toBe(200);
        expect(await queue()).toEqual([]);
        expect(await isOpen('ada')).toBe(true);
        expect((await act('dismiss', ada, 'ada')).status).toBe(404);
    });

    test('only admins get in', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        const list = await apiGet(h, '/api/admin/profile-reports', {
            cookie: ada.cookie,
        });
        expect(list.status).toBe(403);
        for (const path of [
            `/api/admin/profile-reports/${ada.id}/take-down`,
            `/api/admin/profile-reports/${ada.id}/remove-username`,
            `/api/admin/profile-reports/${ada.id}/dismiss`,
            `/api/admin/users/${ada.id}/allow-profile`,
        ]) {
            const res = await apiRequest(h, path, {
                cookie: ada.cookie,
                body: { username: 'ada' },
            });
            expect(res.status).toBe(403);
        }
        expect(await isOpen('ada')).toBe(true);
    });

    test('deleting the reported account or the reporter deletes the report', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        const bob = await authorOf(h, 'bob');
        await report(bob.cookie, 'ada');
        await report(ada.cookie, 'bob');
        deleteAccountData(h.db, ada.id);
        expect(h.db.select().from(profileReport).all()).toEqual([]);
    });
});

describe('taking a profile down', () => {
    test('hides it, closes its reports and leaves the name on the sets', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        await report((await signUp(h)).cookie, 'ada');
        expect((await act('take-down', ada, 'ada')).status).toBe(200);
        expect(await isOpen('ada')).toBe(false);
        expect((await turnOn(h, ada.cookie)).status).toBe(403);
        expect(await queue()).toEqual([]);
        expect(h.db.select().from(studyset).all()).toMatchObject([
            { username: 'ada', isPublic: true },
        ]);
        expect(names()).toEqual(['ada:blocked']);
    });

    test('once given up, the name is gone for good, for its owner too', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        await act('take-down', ada, 'ada');
        // Another way to write the same name isn't giving it up.
        expect(await rename(ada, 'ADA')).toBe(200);
        expect(await rename(ada, 'pasta')).toBe(200);
        expect(await rename(ada, 'ada')).toBe(TAKEN);
        expect(await rename(await signUp(h), 'ada')).toBe(TAKEN);
        deleteAccountData(h.db, ada.id);
        expect(await rename(await signUp(h), 'Ada')).toBe(TAKEN);
        // The name it had when it went was never reported.
        expect(await rename(await signUp(h), 'pasta')).toBe(200);
    });

    test('renaming first does not save the reported name', async () => {
        await start();
        const ada = await authorOf(h, 'rude');
        await report((await signUp(h)).cookie, 'rude');
        await rename(ada, 'nice');
        expect((await act('take-down', ada, 'rude')).status).toBe(409);
        expect(names()).toEqual(['rude:held']);
        expect((await act('take-down', ada, 'nice')).status).toBe(200);
        expect(names()).toEqual(['nice:blocked', 'rude:blocked']);
        expect(await rename(ada, 'rude')).toBe(TAKEN);
    });

    test('a name someone else has by now is left alone', async () => {
        await start();
        const ada = await authorOf(h, 'one');
        await report((await signUp(h)).cookie, 'one');
        for (const name of ['two', 'three', 'four', 'five']) {
            await rename(ada, name);
        }
        const bob = await authorOf(h, 'one');
        expect(await rename(bob, 'bob')).toBe(200);
        expect((await act('take-down', ada, 'five')).status).toBe(200);
        expect(names()).toContain('one:held');
        expect(await rename(bob, 'one')).toBe(200);
    });

    test('needs an account that saved a profile', async () => {
        await start();
        const ada = await personOf(h, 'ada');
        expect((await act('take-down', ada, 'ada')).status).toBe(404);
        const nobody = { ...ada, id: 'nobody' };
        expect((await act('take-down', nobody, 'ada')).status).toBe(404);
    });
});

describe('allowing a profile again', () => {
    test('brings it back and lifts the blocks', async () => {
        await start();
        const ada = await authorOf(h, 'rude');
        await report((await signUp(h)).cookie, 'rude');
        await rename(ada, 'nice');
        await act('take-down', ada, 'nice');
        expect((await allowAgain(ada)).status).toBe(200);
        expect(await isOpen('nice')).toBe(true);
        // The old name waits for its owner, as it did before.
        expect(names()).toEqual(['rude:held']);
        expect(await rename(await signUp(h), 'rude')).toBe(TAKEN);
        expect(await rename(ada, 'rude')).toBe(200);
    });

    test('does not open one its owner turned off', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        await act('take-down', ada, 'ada');
        await okJson(
            apiRequest(h, '/api/public-profile/turn-off', {
                cookie: ada.cookie,
                body: {},
            })
        );
        await okJson(allowAgain(ada));
        expect(await isOpen('ada')).toBe(false);
        expect((await turnOn(h, ada.cookie)).status).toBe(200);
    });

    test('holds no more than three old names', async () => {
        await start();
        const ada = await authorOf(h, 'one');
        await act('take-down', ada, 'one');
        for (const name of ['two', 'three', 'four', 'five']) {
            await rename(ada, name);
        }
        await okJson(allowAgain(ada));
        expect(names()).toEqual(['four:held', 'three:held', 'two:held']);
    });

    test('is refused where nothing was taken down', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        expect((await allowAgain(ada)).status).toBe(404);
    });

    test('the users list says which profiles are down', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        const down = async () => {
            const { users } = await okJson<{
                users: { id: string; profileTakenDown: boolean }[];
            }>(apiGet(h, '/api/admin/users', { cookie: await admin() }));
            return users.filter((u) => u.profileTakenDown).map((u) => u.id);
        };
        expect(await down()).toEqual([]);
        await act('take-down', ada, 'ada');
        expect(await down()).toEqual([ada.id]);
    });
});

describe('removing a username', () => {
    test('sets go back to Anonymous and the profile turns off', async () => {
        await start();
        const ada = await authorOf(h, 'rude');
        await report((await signUp(h)).cookie, 'rude');
        expect((await act('remove-username', ada, 'rude')).status).toBe(200);
        expect(await queue()).toEqual([]);
        expect(h.db.select().from(studyset).all()).toMatchObject([
            { username: null, isPublic: true },
        ]);
        expect(await rename(ada, 'rude')).toBe(TAKEN);
        // Choosing a new name must not publish the profile again.
        expect(await rename(ada, 'nice')).toBe(200);
        expect(await isOpen('nice')).toBe(false);
        expect((await turnOn(h, ada.cookie)).status).toBe(200);
        expect(await isOpen('nice')).toBe(true);
    });

    test('the name stays blocked when the profile is allowed again', async () => {
        await start();
        const ada = await authorOf(h, 'rude');
        await act('take-down', ada, 'rude');
        await act('remove-username', ada, 'rude');
        await okJson(allowAgain(ada));
        expect(names()).toEqual(['rude:blocked']);
        expect(await rename(ada, 'rude')).toBe(TAKEN);
        deleteAccountData(h.db, ada.id);
        expect(await rename(await signUp(h), 'rude')).toBe(TAKEN);
    });

    test('a reported name the person still holds is blocked as well', async () => {
        await start();
        const ada = await authorOf(h, 'rude');
        await report((await signUp(h)).cookie, 'rude');
        await rename(ada, 'ruder');
        expect((await act('remove-username', ada, 'rude')).status).toBe(409);
        expect((await act('remove-username', ada, 'ruder')).status).toBe(200);
        expect(await rename(ada, 'rude')).toBe(TAKEN);
        expect(await rename(ada, 'ruder')).toBe(TAKEN);
    });

    test('is refused for an account that signs in with it', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        h.db
            .update(user)
            .set({ email: placeholderEmail(ada.id) })
            .where(eq(user.id, ada.id))
            .run();
        const res = await act('remove-username', ada, 'ada');
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ code: 'USERNAME_NEEDED' });
        expect(await isOpen('ada')).toBe(true);
    });

    test('is refused for an admin and for an account without one', async () => {
        await start();
        const ada = await authorOf(h, 'ada');
        h.db
            .update(user)
            .set({ role: 'admin' })
            .where(eq(user.id, ada.id))
            .run();
        const res = await act('remove-username', ada, 'ada');
        expect(await res.json()).toMatchObject({ code: 'ADMIN_ACCOUNT' });
        const bob = { ...(await signUp(h)), id: '', username: '' };
        bob.id = h.db
            .select({ id: user.id })
            .from(user)
            .where(eq(user.email, bob.email))
            .get()!.id;
        expect((await act('remove-username', bob, null)).status).toBe(404);
    });
});
