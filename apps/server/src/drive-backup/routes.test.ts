import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { fakeTransport } from '../auth/testing';
import { driveBackup, user } from '../db/schema';
import {
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    apiGet,
    apiRequest,
    createRouteHarness,
    PUBLIC_URL,
    type RouteHarness,
    signIn,
    signUp,
} from '../testing/route-harness';
import { createSet, okJson, studysetPost } from '../testing/studysets';
import { banUser, unbanUser } from '../users/ban';
import { updateMetadata } from '../users/profile';
import { FOLDER_NAME, KEEP_FILES, STATE_TTL_MS } from './backups';
import { DAY_MS, WEEK_MS } from './retry';
import { apiError, CLIENT, fakeGoogle, REFRESH_TOKEN } from './testing';

let h: RouteHarness | undefined;
const errors = spyOn(console, 'error').mockImplementation(() => {});
afterEach(async () => {
    await h?.driveBackups.stop();
    h?.close();
    h = undefined;
    errors.mockClear();
});

async function setup(o: { enabled?: boolean; maxBytes?: number } = {}) {
    const google = fakeGoogle();
    const mail = fakeTransport();
    const clock = { at: Date.parse('2026-11-01T10:00:00.000Z') };
    h = await createRouteHarness({
        mailTransport: mail.transport,
        drive: {
            google: o.enabled === false ? undefined : CLIENT,
            fetch: google.fetch,
            now: () => new Date(clock.at),
            maxBytes: o.maxBytes,
        },
    });
    const harness = h;
    const account = await signUp(harness);
    const { cookie } = account;
    const { studysetUUID } = await createSet(harness, cookie);
    const userId = harness.db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, account.email))
        .get()!.id;

    const s = {
        ...account,
        h: harness,
        google,
        mail,
        clock,
        userId,
        view: () =>
            okJson(
                studysetPost(harness, '/update-studyset', {
                    cookie,
                    body: {
                        studysetUUID,
                        updates: { lastViewed: '2026-11-05T10:00:00.000Z' },
                    },
                })
            ),
        async edit(term: string) {
            await okJson(
                studysetPost(harness, '/update-studyset', {
                    cookie,
                    body: {
                        studysetUUID,
                        updates: {
                            cards: [{ cardUUID: 'c1', term, files: [] }],
                        },
                    },
                })
            );
        },
        async state(as = cookie) {
            const res = await apiRequest(harness, '/api/drive-backup/connect', {
                cookie: as,
            });
            const { url } = (await res.json()) as { url: string };
            return new URL(url).searchParams.get('state')!;
        },
        async callback(query: Record<string, string>, as = cookie) {
            const res = await apiGet(
                harness,
                `/api/drive-backup/callback?${new URLSearchParams(query)}`,
                { cookie: as }
            );
            expect(res.status).toBe(302);
            const to = res.headers.get('location')!;
            expect(to).toStartWith(`${PUBLIC_URL}/settings?tab=Account&drive=`);
            return to.split('drive=')[1];
        },
        async connect() {
            const result = await s.callback({
                state: await s.state(),
                code: 'code',
            });
            await harness.driveBackups.idle();
            await harness.mailer.flush();
            return result;
        },
        async later(ms: number) {
            clock.at += ms;
            harness.driveBackups.runDue();
            await harness.driveBackups.idle();
            await harness.mailer.flush();
        },
        row: () =>
            harness.db
                .select()
                .from(driveBackup)
                .where(eq(driveBackup.userId, userId))
                .get(),
        status: () => harness.driveBackups.status(userId),
        post: (path: string) =>
            apiRequest(harness, `/api/drive-backup/${path}`, { cookie }),
        problems: () => mail.sent.filter((m) => m.subject.includes('stopped')),
    };
    await s.edit('bonjour');
    return s;
}

describe('while off', () => {
    test('says so in status and answers 404 elsewhere', async () => {
        const s = await setup({ enabled: false });
        const status = await apiGet(s.h, '/api/drive-backup/status');
        expect(await status.json()).toEqual({ enabled: false });
        expect((await s.post('connect')).status).toBe(404);
        const callback = await apiGet(s.h, '/api/drive-backup/callback');
        expect(callback.status).toBe(404);
    });
});

describe('connecting', () => {
    test('asks for offline access to its own files only', async () => {
        const s = await setup();
        const res = await okJson<{ url: string }>(s.post('connect'));
        const url = new URL(res.url);
        expect(url.origin).toBe('https://accounts.google.com');
        expect(Object.fromEntries(url.searchParams)).toMatchObject({
            client_id: 'client-id',
            redirect_uri: `${PUBLIC_URL}/api/drive-backup/callback`,
            scope: 'https://www.googleapis.com/auth/drive.file',
            access_type: 'offline',
            prompt: 'consent',
        });
    });

    test('backs up right away, encrypts the token and sends a notice', async () => {
        const s = await setup();
        expect(await s.connect()).toBe('connected');
        expect(s.google.files()).toHaveLength(1);
        expect(s.row()!.refreshTokenEnc).not.toContain(REFRESH_TOKEN);
        expect(s.mail.sent.map((m) => m.to)).toEqual([s.email]);
        expect(s.status()).toMatchObject({
            connected: true,
            email: 'me@gmail.example',
            lastSuccessAt: '2026-11-01T10:00:00.000Z',
            problem: null,
        });
    });

    test('works when Google keeps the email address to itself', async () => {
        const s = await setup();
        s.google.account = { permissionId: 'g1' };
        expect(await s.connect()).toBe('connected');
        expect(s.status().email).toBeNull();
    });

    test('takes a state once, in time, and only from its own user', async () => {
        const s = await setup();
        const other = await signUp(s.h);
        const state = await s.state();
        const query = { state, code: 'code' };
        expect(await s.callback(query, other.cookie)).toBe('expired');
        expect(await s.callback(query, '')).toBe('expired');
        expect(await s.callback({ code: 'code' })).toBe('expired');
        expect(await s.callback(query)).toBe('connected');
        expect(await s.callback(query)).toBe('expired');

        const late = await s.state();
        s.clock.at += STATE_TTL_MS;
        expect(await s.callback({ state: late, code: 'code' })).toBe('expired');
    });

    test('saves nothing when the user or Google says no', async () => {
        const s = await setup();
        expect(
            await s.callback({
                state: await s.state(),
                error: 'access_denied',
            })
        ).toBe('cancelled');
        s.google.tokenReply = { ...s.google.tokenReply, scope: 'openid' };
        expect(await s.connect()).toBe('permission');
        s.google.tokenReply = { access_token: 'a', scope: undefined };
        expect(await s.connect()).toBe('permission');
        const { refresh_token: _, ...noRefresh } = fakeGoogle().tokenReply;
        s.google.tokenReply = noRefresh;
        expect(await s.connect()).toBe('failed');
        expect(s.row()).toBeUndefined();
    });

    test('needs a session and a password of the user’s own', async () => {
        const s = await setup();
        const anonymous = await apiRequest(s.h, '/api/drive-backup/connect');
        expect(anonymous.status).toBe(401);
        const state = await s.state();
        s.h.db.update(user).set({ mustChangePassword: true }).run();
        expect((await s.post('connect')).status).toBe(403);
        expect(await s.callback({ state, code: 'code' })).toBe('failed');
    });
});

describe('backing up', () => {
    test('uploads the same sets as Download Data', async () => {
        const s = await setup();
        await s.connect();
        const download = await okJson<{ format: string; studysets: unknown }>(
            apiRequest(s.h, '/api/users/download-user-data', {
                cookie: s.cookie,
                body: { includeStudysets: true },
            })
        );
        const [file] = s.google.files();
        const saved = JSON.parse(file!.content!);
        expect(file!.name).toBe('quizaroni-data-2026-11-01.json');
        expect(s.google.folders()[0]!.name).toBe(FOLDER_NAME);
        expect(saved.format).toBe(download.format);
        expect(saved.studysets).toEqual(download.studysets);
    });

    test('uploads after a card edit, not after viewing or a settings change', async () => {
        const s = await setup();
        await s.connect();
        updateMetadata(s.h.db, s.userId, { fontSize: 20 });
        await s.view();
        const refreshes = s.google.bodies.length;
        await s.later(WEEK_MS);
        expect(s.google.uploads()).toBe(1);
        // The token is still used, or Google would drop it.
        expect(s.google.bodies.length).toBe(refreshes + 1);
        expect(s.status().lastSuccessAt).toBe('2026-11-08T10:00:00.000Z');

        await s.edit('merci');
        await s.later(WEEK_MS);
        expect(s.google.files().map((f) => f.name)).toEqual([
            'quizaroni-data-2026-11-01.json',
            'quizaroni-data-2026-11-15.json',
        ]);
    });

    test.each(['trashed', 'deleted'])(
        'uploads again into a new folder when both were %s',
        async (how) => {
            const s = await setup();
            await s.connect();
            if (how === 'deleted') s.google.items.clear();
            else for (const i of s.google.items.values()) i.trashed = true;
            await s.later(WEEK_MS);
            const live = [...s.google.items].filter(([, i]) => !i.trashed);
            const folder = live.find(([, i]) => i.folder)!;
            const file = live.find(([, i]) => !i.folder)!;
            expect(live).toHaveLength(2);
            expect(file[1].parent).toBe(folder[0]);
        }
    );

    test('replaces the file of the same day', async () => {
        const s = await setup();
        await s.connect();
        await s.edit('merci');
        expect((await s.post('run')).status).toBe(202);
        await s.h.driveBackups.idle();
        expect(s.google.files()).toHaveLength(1);
        expect(s.google.files()[0]!.content).toContain('merci');
    });

    test('keeps the newest files, and retries a delete that failed', async () => {
        const s = await setup();
        await s.connect();
        s.google.intercept = (call) =>
            call.startsWith('DELETE')
                ? apiError(500, 'backendError')
                : undefined;
        for (let i = 0; i < KEEP_FILES; i++) {
            await s.edit(`term ${i}`);
            await s.later(WEEK_MS);
        }
        expect(s.google.files()).toHaveLength(KEEP_FILES + 1);
        expect(s.status().problem).toBeNull();
        s.google.intercept = undefined;
        await s.edit('last');
        await s.later(WEEK_MS);
        expect(s.google.files()).toHaveLength(KEEP_FILES);
        expect(s.row()!.files).toHaveLength(KEEP_FILES);
    });
});

describe('problems', () => {
    test('stops and asks to reconnect when Google access is gone', async () => {
        const s = await setup();
        await s.connect();
        s.google.intercept = (call) =>
            call === 'POST /token'
                ? Response.json({ error: 'invalid_grant' }, { status: 400 })
                : undefined;
        await s.later(WEEK_MS);
        expect(s.status()).toMatchObject({
            problem: 'reconnect',
            nextAttemptAt: null,
        });
        expect(s.problems()).toHaveLength(1);
        expect((await s.post('run')).status).toBe(409);

        s.google.intercept = undefined;
        await s.connect();
        expect(s.status().problem).toBeNull();
        // The same Drive goes on with its files.
        expect(s.google.folders()).toHaveLength(1);
    });

    test('keeps a token it cannot open for two weeks, then asks to reconnect', async () => {
        const s = await setup();
        await s.connect();
        const { refreshTokenEnc } = s.row()!;
        const setToken = (value: string | null) =>
            s.h.db.update(driveBackup).set({ refreshTokenEnc: value }).run();
        setToken('x');
        await s.later(WEEK_MS);
        expect(s.row()!.refreshTokenEnc).toBe('x');
        expect(s.problems()).toHaveLength(0);
        // The operator puts the right secret back.
        setToken(refreshTokenEnc);
        await s.later(DAY_MS);
        expect(s.status()).toMatchObject({ problem: null, retrying: false });

        setToken('x');
        await s.later(WEEK_MS);
        for (let day = 0; day < 8; day++) await s.later(DAY_MS);
        expect(s.status().problem).toBe('reconnect');
        expect(s.row()!.refreshTokenEnc).toBeNull();
        expect(s.problems()).toHaveLength(1);
    });

    test('a reconnect after a long break starts with a clean slate', async () => {
        const s = await setup();
        await s.connect();
        s.h.driveBackups.suspend(s.userId);
        // The mail about the break itself goes out in the background.
        await s.h.mailer.flush();
        expect(s.problems()).toHaveLength(1);
        s.clock.at += 5 * WEEK_MS;
        s.google.intercept = (call) =>
            call.startsWith('PUT') ? apiError(500, 'backendError') : undefined;
        await s.edit('merci');
        await s.connect();
        expect(s.status()).toMatchObject({ problem: null, retrying: true });
        expect(s.problems()).toHaveLength(1);
    });

    test('mails once while Drive is full, and again after a success', async () => {
        const s = await setup();
        await s.connect();
        const full = (call: string) =>
            call.startsWith('PUT')
                ? apiError(403, 'storageQuotaExceeded')
                : undefined;
        s.google.intercept = full;
        await s.edit('merci');
        await s.later(WEEK_MS);
        await s.later(DAY_MS);
        expect(s.status().problem).toBe('drive_full');
        expect(s.problems()).toHaveLength(1);

        s.google.intercept = undefined;
        await s.later(DAY_MS);
        expect(s.status().problem).toBeNull();
        s.google.intercept = full;
        await s.edit('au revoir');
        await s.later(WEEK_MS);
        expect(s.problems()).toHaveLength(2);
    });

    test('never uploads a file the import page would refuse', async () => {
        const s = await setup({ maxBytes: 10 });
        await s.connect();
        expect(s.google.uploads()).toBe(0);
        expect(s.status().problem).toBe('too_large');
    });

    test('tells the user after two weeks of failures, not before', async () => {
        const s = await setup();
        await s.connect();
        s.google.intercept = () => Promise.reject(new Error('offline'));
        await s.later(WEEK_MS);
        expect(s.status()).toMatchObject({ problem: null, retrying: true });
        for (let day = 0; day < 8; day++) await s.later(DAY_MS);
        expect(s.status().problem).toBe('stale');
        expect(s.problems()).toHaveLength(1);
        const logged = JSON.stringify(errors.mock.calls);
        expect(logged).not.toContain(REFRESH_TOKEN);
        expect(logged).not.toContain(s.email);
    });
});

describe('ending the connection', () => {
    // Holds the upload until released, so something can happen meanwhile.
    async function midUpload() {
        const s = await setup();
        await s.connect();
        await s.edit('merci');
        const reached = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        s.google.intercept = async (call) => {
            if (!call.startsWith('PUT')) return undefined;
            reached.resolve();
            await release.promise;
            return undefined;
        };
        s.clock.at += WEEK_MS;
        s.h.driveBackups.runDue();
        await reached.promise;
        return {
            s,
            async finish() {
                s.google.intercept = undefined;
                release.resolve();
                await s.h.driveBackups.idle();
            },
        };
    }

    test('disconnect forgets the token and leaves the files', async () => {
        const { s, finish } = await midUpload();
        const res = await okJson<{ connected: boolean }>(s.post('disconnect'));
        expect(res.connected).toBe(false);
        await finish();
        expect(s.row()).toBeUndefined();
        expect(s.google.files()).toHaveLength(1);
        expect(s.google.calls.join()).not.toContain('revoke');
    });

    test('a new connection gets nothing from an older run', async () => {
        const { s, finish } = await midUpload();
        s.google.account = { permissionId: 'g2' };
        const result = await s.callback({
            state: await s.state(),
            code: 'code',
        });
        expect(result).toBe('connected');
        await finish();
        expect(s.row()).toMatchObject({ googleAccountId: 'g2', status: 'ok' });
        expect(s.row()!.files).toHaveLength(1);
        expect(s.google.folders()).toHaveLength(2);
    });

    test('deleting the account mid-backup leaves no row', async () => {
        const { s, finish } = await midUpload();
        const res = await apiRequest(s.h, '/api/auth/delete-user', {
            cookie: s.cookie,
            body: { password: s.password },
        });
        expect(res.status).toBe(200);
        await finish();
        expect(s.row()).toBeUndefined();
    });

    test('a ban stops a running backup, and the unban lets it run again', async () => {
        const { s, finish } = await midUpload();
        const admin = await signIn(s.h, ADMIN_EMAIL, ADMIN_PASSWORD);
        const before = s.row();
        const res = await apiRequest(s.h, `/api/admin/users/${s.userId}/ban`, {
            cookie: admin,
            body: { hideSets: false },
        });
        expect(res.status).toBe(200);
        await finish();
        expect(s.row()).toEqual(before);
        unbanUser(s.h.db, s.userId);
        await s.later(0);
        expect(s.row()!.lastSuccessAt!.getTime()).toBe(s.clock.at);
    });

    test('waits while the user is banned and resumes after', async () => {
        const s = await setup();
        await s.connect();
        await s.edit('salut');
        banUser(s.h.db, s.userId, { hideSets: true });
        const before = s.row();
        await s.later(WEEK_MS + DAY_MS);
        expect(s.row()).toEqual(before);
        unbanUser(s.h.db, s.userId);
        await s.later(0);
        expect(s.row()!.lastSuccessAt!.getTime()).toBeGreaterThan(
            before!.lastSuccessAt!.getTime()
        );
    });

    test('changing the password ends it and tells the user', async () => {
        const s = await setup();
        await s.connect();
        const pending = await s.state();
        const res = await apiRequest(s.h, '/api/auth/change-password', {
            cookie: s.cookie,
            body: {
                currentPassword: s.password,
                newPassword: 'another-password-1',
            },
        });
        expect(res.status).toBe(200);
        await s.h.mailer.flush();
        expect(s.row()).toMatchObject({
            refreshTokenEnc: null,
            nextAttemptAt: null,
        });
        expect(s.status().problem).toBe('reconnect');
        expect(s.problems()).toHaveLength(1);
        // Also a connect that was waiting on Google's page.
        expect(await s.callback({ state: pending, code: 'code' })).toBe(
            'expired'
        );
    });

    test('resetting the password ends it too', async () => {
        const s = await setup();
        await s.connect();
        await apiRequest(s.h, '/api/auth/request-password-reset', {
            body: { email: s.email },
        });
        await s.h.mailer.flush();
        const token = s.mail.sent
            .map((m) => /reset-password\?token=([^\s&]+)/.exec(m.text)?.[1])
            .find(Boolean)!;
        const res = await apiRequest(s.h, '/api/auth/reset-password', {
            body: {
                token: decodeURIComponent(token),
                newPassword: 'another-password-1',
            },
        });
        expect(res.status).toBe(200);
        expect(s.row()!.refreshTokenEnc).toBeNull();
    });
});
