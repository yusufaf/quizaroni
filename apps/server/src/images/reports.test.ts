import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { fakeTransport } from '../auth/testing';
import { reportedImage, user } from '../db/schema';
import { FixedWindowLimiter } from '../http/rate-limit';
import {
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    apiGet,
    apiRequest,
    cookieFrom,
    createRouteHarness,
    type RouteHarness,
    signUp,
} from '../testing/route-harness';
import { createSet, okJson } from '../testing/studysets';
import type { ImageDeps } from './routes';
import {
    commonsPage,
    fakeCommons,
    imageReply,
    PAGE_ID,
    pagesReply,
} from './testing';

const OPS = 'ops@example.com';
const OTHER_PAGE = 7;

let h: RouteHarness | undefined;
afterEach(() => {
    h?.close();
    h = undefined;
});

const twoImages = () =>
    pagesReply(
        [commonsPage(), commonsPage({}, { pageid: OTHER_PAGE, index: 2 })],
        20
    );

async function setup(images: Partial<ImageDeps> = {}, notifyTo?: string) {
    const upstream = fakeCommons(twoImages);
    const { transport, sent } = fakeTransport();
    h = await createRouteHarness({
        images: { enabled: true, fetch: upstream.fetch, ...images },
        reports: { notifyTo },
        mailTransport: transport,
    });
    const harness = h;
    const { cookie } = await signUp(harness);
    const admin = cookieFrom(
        await apiRequest(harness, '/api/auth/sign-in/email', {
            body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
        })
    );
    return {
        h: harness,
        cookie,
        sent,
        upstream,
        report: (pageId: unknown, as: string | undefined = cookie) =>
            apiRequest(harness, '/api/images/report', {
                cookie: as,
                body: { pageId },
            }),
        search: () =>
            okJson<{
                images: { pageId: number }[];
                hidden?: boolean;
                nextCursor?: string;
            }>(apiGet(harness, '/api/images/search?q=leaf', { cookie })),
        decide: (pageId: number | string, action: 'hide' | 'show') =>
            apiRequest(
                harness,
                `/api/admin/image-reports/${pageId}/${action}`,
                { cookie: admin }
            ),
        list: async () =>
            (
                await okJson<{ images: { pageId: number; state: string }[] }>(
                    apiGet(harness, '/api/admin/image-reports', {
                        cookie: admin,
                    })
                )
            ).images,
        rows: () => harness.db.select().from(reportedImage).all(),
    };
}

// notify() sends on a later tick.
const settle = () => Bun.sleep(20);

describe('POST /api/images/report', () => {
    test('hides the image at once, from a search already cached too', async () => {
        const s = await setup();
        const before = await s.search();
        expect(before.images.map((i) => i.pageId)).toEqual([
            PAGE_ID,
            OTHER_PAGE,
        ]);
        expect(before.hidden).toBeUndefined();

        const res = await s.report(PAGE_ID);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ status: 'reported' });

        const after = await s.search();
        expect(after.images.map((i) => i.pageId)).toEqual([OTHER_PAGE]);
        expect(after.hidden).toBe(true);
        expect(after.nextCursor).toBe('20');
        expect(s.upstream.calls).toHaveLength(1);
    });

    test('keeps the way to more results when it hides a whole page', async () => {
        const s = await setup();
        await s.report(PAGE_ID);
        await s.report(OTHER_PAGE);
        expect(await s.search()).toEqual({
            images: [],
            hidden: true,
            nextCursor: '20',
        });
    });

    test('the first of two reports at once is the one kept', async () => {
        const s = await setup();
        const other = await signUp(s.h);
        const both = await Promise.all([
            s.report(PAGE_ID),
            s.report(PAGE_ID, other.cookie),
        ]);
        expect(both.map((res) => res.status)).toEqual([200, 200]);
        expect(s.rows()).toHaveLength(1);
    });

    test('needs an account, image search and a page id', async () => {
        const s = await setup();
        const anonymous = await apiRequest(s.h, '/api/images/report', {
            body: { pageId: PAGE_ID },
        });
        expect(anonymous.status).toBe(401);
        for (const bad of [undefined, 0, -1, 1.5, '7', null]) {
            expect((await s.report(bad)).status).toBe(400);
        }
        expect(s.rows()).toEqual([]);
        s.h.close();
        h = undefined;
        const off = await setup({ enabled: false });
        expect((await off.report(PAGE_ID)).status).toBe(404);
    });

    test('is limited, but a repeated report does not count', async () => {
        const s = await setup({
            reportLimiter: new FixedWindowLimiter({ windowMs: 60_000, max: 2 }),
        });
        for (const id of [1, 1, 1, 2]) {
            expect((await s.report(id)).status).toBe(200);
        }
        const res = await s.report(3);
        expect(res.status).toBe(429);
        expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
        expect(s.rows()).toHaveLength(2);
    });

    test('stays when the reporter deletes their account', async () => {
        const s = await setup();
        await s.report(PAGE_ID);
        const { reporterId } = s.rows()[0]!;
        expect(reporterId).not.toBeNull();
        s.h.db.delete(user).where(eq(user.id, reporterId!)).run();
        expect(s.rows()).toMatchObject([
            { pageId: PAGE_ID, reporterId: null, state: 'reported' },
        ]);
    });
});

describe('importing a reported image', () => {
    const importOf = async (s: Awaited<ReturnType<typeof setup>>) => {
        const { studysetUUID } = await createSet(s.h, s.cookie);
        return apiRequest(s.h, '/api/images/import', {
            cookie: s.cookie,
            body: {
                pageId: PAGE_ID,
                importId: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
                studysetUUID,
                cardUUID: 'c1',
                association: 'term',
            },
        });
    };

    test('is refused without asking Commons', async () => {
        const s = await setup();
        await s.report(PAGE_ID);
        expect((await importOf(s)).status).toBe(404);
        expect(s.upstream.calls).toHaveLength(0);
    });

    test('is refused when the report comes during the download', async () => {
        let report = async () => {};
        const upstream = fakeCommons(
            () => pagesReply([commonsPage()]),
            async () => {
                await report();
                return imageReply();
            }
        );
        const s = await setup({ fetch: upstream.fetch });
        report = async () => {
            await s.report(PAGE_ID);
        };
        expect((await importOf(s)).status).toBe(404);
        expect(upstream.calls).toHaveLength(2);
    });
});

describe('admin decisions', () => {
    test('show again brings it back, and a new report does not hide it', async () => {
        const s = await setup();
        await s.report(PAGE_ID);
        const res = await s.decide(PAGE_ID, 'show');
        expect(await res.json()).toEqual({ status: 'allowed' });
        expect((await s.search()).images).toHaveLength(2);

        expect(await (await s.report(PAGE_ID)).json()).toEqual({
            status: 'allowed',
        });
        expect((await s.search()).images).toHaveLength(2);
        expect(await s.list()).toMatchObject([
            { pageId: PAGE_ID, state: 'allowed' },
        ]);
    });

    test('either decision can be changed', async () => {
        const s = await setup();
        await s.report(PAGE_ID);
        for (const [action, state, shown] of [
            ['hide', 'hidden', 1],
            ['show', 'allowed', 2],
            ['hide', 'hidden', 1],
        ] as const) {
            expect(await (await s.decide(PAGE_ID, action)).json()).toEqual({
                status: state,
            });
            expect((await s.search()).images).toHaveLength(shown);
        }
    });

    test('images waiting for a decision come first, without the reporter', async () => {
        const s = await setup();
        for (const id of [1, 2, 3]) await s.report(id);
        await s.decide(3, 'hide');
        const images = await s.list();
        expect(images.map((i) => i.state)).toEqual([
            'reported',
            'reported',
            'hidden',
        ]);
        expect(Object.keys(images[0]!).sort()).toEqual([
            'pageId',
            'reportedAt',
            'state',
        ]);
    });

    test('the oldest waiting image is first, then the latest decision', async () => {
        const s = await setup();
        const at = (n: number) => new Date(1_800_000_000_000 + n);
        s.h.db
            .insert(reportedImage)
            .values([
                { pageId: 1, state: 'reported', createdAt: at(2) },
                {
                    pageId: 2,
                    state: 'hidden',
                    createdAt: at(1),
                    decidedAt: at(9),
                },
                { pageId: 3, state: 'reported', createdAt: at(1) },
                {
                    pageId: 4,
                    state: 'allowed',
                    createdAt: at(3),
                    decidedAt: at(8),
                },
            ])
            .run();
        expect((await s.list()).map((i) => i.pageId)).toEqual([3, 1, 2, 4]);
    });

    test('an image just decided on stays listed among many others', async () => {
        const s = await setup();
        s.h.db
            .insert(reportedImage)
            .values(
                Array.from({ length: 250 }, (_, i) => ({
                    pageId: i + 1,
                    state: 'reported' as const,
                    createdAt: new Date(1_800_000_000_000 + i),
                }))
            )
            .run();
        await s.decide(1, 'hide');
        const images = await s.list();
        expect(images).toHaveLength(201);
        expect(images.at(-1)).toMatchObject({ pageId: 1, state: 'hidden' });
    });

    test('need an admin and a reported image', async () => {
        const s = await setup();
        await s.report(PAGE_ID);
        for (const path of ['/hide', '/show']) {
            const res = await apiRequest(
                s.h,
                `/api/admin/image-reports/${PAGE_ID}${path}`,
                { cookie: s.cookie }
            );
            expect(res.status).toBe(403);
        }
        const list = await apiGet(s.h, '/api/admin/image-reports', {
            cookie: s.cookie,
        });
        expect(list.status).toBe(403);
        expect((await s.decide(99, 'hide')).status).toBe(404);
        expect((await s.decide('x', 'hide')).status).toBe(404);
    });

    test('work while image search is off', async () => {
        const s = await setup({ enabled: false });
        s.h.db
            .insert(reportedImage)
            .values({ pageId: 5, state: 'reported', createdAt: new Date() })
            .run();
        expect(await s.list()).toHaveLength(1);
        expect((await s.decide(5, 'show')).status).toBe(200);
    });
});

describe('image report emails', () => {
    test('go out for the first report only, without the reporter', async () => {
        const s = await setup({}, OPS);
        await s.report(PAGE_ID);
        await s.report(PAGE_ID);
        await settle();
        expect(s.sent).toHaveLength(1);
        expect(s.sent[0]!.to).toBe(OPS);
        expect(s.sent[0]!.text).toContain(`?curid=${PAGE_ID}`);
        const reporter = s.h.db
            .select()
            .from(user)
            .where(eq(user.id, s.rows()[0]!.reporterId!))
            .get()!;
        expect(s.sent[0]!.text).not.toContain(reporter.email);
    });
});
