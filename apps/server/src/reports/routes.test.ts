import { afterEach, describe, expect, test } from 'bun:test';
import { REPORT_DETAILS_MAX_CHARS } from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import { studyset, studysetReport, user } from '../db/schema';
import {
    apiRequest,
    createRouteHarness,
    type RouteHarness,
    signUp,
} from '../testing/route-harness';
import { addListedSet, addUser } from '../testing/studysets';

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

async function setup(o: Parameters<typeof createRouteHarness>[0] = {}) {
    h = await createRouteHarness(o);
    const owner = addUser(h.db, 'owner');
    return { h, owner, id: addListedSet(h.db, owner) };
}

const send = (h: RouteHarness, cookie: string | undefined, body: unknown) =>
    apiRequest(h, '/api/reports', { cookie, body });

const rows = (h: RouteHarness) => h.db.select().from(studysetReport).all();

describe('POST /api/reports', () => {
    test('stores a report, trimming its details', async () => {
        const { h, id } = await setup();
        const { cookie } = await signUp(h);
        const res = await send(h, cookie, {
            studysetUUID: id,
            reason: 'copyright',
            details: '  Copied from a textbook. ',
        });
        expect(res.status).toBe(200);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ status: 'reported' });
        expect(rows(h)).toMatchObject([
            {
                studysetUUID: id,
                reason: 'copyright',
                details: 'Copied from a textbook.',
            },
        ]);
    });

    test.each([
        ['missing', {}],
        ['blank', { details: '  \n ' }],
    ])('%s details are stored as none', async (_label, extra) => {
        const { h, id } = await setup();
        const { cookie } = await signUp(h);
        const body = { studysetUUID: id, reason: 'spam', ...extra };
        expect((await send(h, cookie, body)).status).toBe(200);
        expect(rows(h)[0]?.details).toBeNull();
    });

    test('a set opened by its share link is reported under its own id', async () => {
        const { h, id } = await setup();
        const { cookie } = await signUp(h);
        const token = 'ab'.repeat(16);
        const setRow = (change: Partial<typeof studyset.$inferInsert>) =>
            h.db.update(studyset).set(change).run();
        const report = () =>
            send(h, cookie, { studysetUUID: token, reason: 'spam' });

        expect((await report()).status).toBe(404);
        setRow({ shareToken: token, isPublic: false });
        const byId = await send(h, cookie, { studysetUUID: id, reason: 'spam' });
        expect(byId.status).toBe(404);
        expect(await (await report()).json()).toEqual({ status: 'reported' });
        expect(rows(h).map((r) => r.studysetUUID)).toEqual([id]);
        // The same set through the other address is still the same report.
        setRow({ isPublic: true });
        const again = await send(h, cookie, { studysetUUID: id, reason: 'spam' });
        expect(await again.json()).toEqual({ status: 'already_reported' });
    });

    test('a second report by the same user changes nothing', async () => {
        const { h, id } = await setup();
        const { cookie } = await signUp(h);
        await send(h, cookie, { studysetUUID: id, reason: 'spam' });
        const res = await send(h, cookie, {
            studysetUUID: id,
            reason: 'other',
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ status: 'already_reported' });
        expect(rows(h).map((r) => r.reason)).toEqual(['spam']);
    });

    test('needs a session', async () => {
        const { h, id } = await setup();
        const res = await send(h, undefined, {
            studysetUUID: id,
            reason: 'spam',
        });
        expect(res.status).toBe(401);
        expect(rows(h)).toEqual([]);
    });

    test('answers 404 to everyone while publishing is off', async () => {
        const { h, id } = await setup({ publish: false });
        const { cookie } = await signUp(h);
        const body = { studysetUUID: id, reason: 'spam' };
        expect((await send(h, cookie, body)).status).toBe(404);
        expect((await send(h, undefined, body)).status).toBe(404);
    });

    test('answers 404 for a set that is not listed', async () => {
        const { h, owner } = await setup();
        const { cookie } = await signUp(h);
        const hidden = addListedSet(h.db, owner, { isPublic: false });
        for (const studysetUUID of [hidden, UNKNOWN_ID]) {
            const res = await send(h, cookie, { studysetUUID, reason: 'spam' });
            expect(res.status).toBe(404);
        }
    });

    test('refuses a report on your own set', async () => {
        const { h } = await setup();
        const { cookie, email } = await signUp(h);
        const me = h.db
            .select({ id: user.id })
            .from(user)
            .where(eq(user.email, email))
            .get()!;
        const studysetUUID = addListedSet(h.db, me.id);
        const res = await send(h, cookie, { studysetUUID, reason: 'spam' });
        expect(res.status).toBe(403);
        expect(rows(h)).toEqual([]);
    });

    test.each([
        ['an unknown reason', { reason: 'boring' }],
        ['a missing reason', { reason: undefined }],
        ['an id that is not one', { studysetUUID: '../x' }],
        [
            'details over the cap',
            { details: 'a'.repeat(REPORT_DETAILS_MAX_CHARS + 1) },
        ],
        ['an extra field', { reporterId: 'someone' }],
    ])('rejects %s', async (_label, change) => {
        const { h, id } = await setup();
        const { cookie } = await signUp(h);
        const res = await send(h, cookie, {
            studysetUUID: id,
            reason: 'spam',
            ...change,
        });
        expect(res.status).toBe(400);
        expect(rows(h)).toEqual([]);
    });

    test('rejects invalid JSON', async () => {
        const { h } = await setup();
        const { cookie } = await signUp(h);
        const res = await apiRequest(h, '/api/reports', {
            cookie,
            rawBody: '{not json',
        });
        expect(res.status).toBe(400);
    });

    test('limits each user, counting only reports that were stored', async () => {
        const { h, owner, id } = await setup({
            reports: { userLimit: { windowMs: 60_000, max: 2 } },
        });
        const { cookie } = await signUp(h);
        const reportBy = (c: string, studysetUUID: string) =>
            send(h, c, { studysetUUID, reason: 'spam' });
        const [second, third] = [
            addListedSet(h.db, owner),
            addListedSet(h.db, owner),
        ];
        expect((await reportBy(cookie, id)).status).toBe(200);
        // Neither a repeat nor an unknown set uses a slot.
        expect((await reportBy(cookie, id)).status).toBe(200);
        expect((await reportBy(cookie, UNKNOWN_ID)).status).toBe(404);
        expect((await reportBy(cookie, second)).status).toBe(200);

        const limited = await reportBy(cookie, third);
        expect(limited.status).toBe(429);
        expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);

        const other = await signUp(h);
        expect((await reportBy(other.cookie, third)).status).toBe(200);
    });
});
