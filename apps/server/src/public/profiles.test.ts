import { afterEach, describe, expect, test } from 'bun:test';
import type {
    ExploreFeedResponse,
    ProfileSetsResponse,
    PublicProfile,
} from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import {
    provisionedAccount,
    publicProfile,
    studyset,
    user,
    userProfile,
} from '../db/schema';
import { drawAvatar } from '../profiles/avatar';
import {
    authorOf,
    CONTENT,
    type Person,
    personOf,
    turnOn,
} from '../testing/profiles';
import {
    apiGet,
    apiRequest,
    createRouteHarness,
    type RouteHarness,
} from '../testing/route-harness';
import { installFixtureShell } from '../testing/shell-fixture';
import { addListedSet, okJson } from '../testing/studysets';
import { EXPLORE_INDEX_MAX, loadIndex } from './explore';

let current: RouteHarness | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

async function start(
    o: Parameters<typeof createRouteHarness>[0] = {}
): Promise<RouteHarness> {
    current = await createRouteHarness({ profiles: 'everyone', ...o });
    return current;
}

const PROFILES = '/api/public/profiles';

const profileOf = async (h: RouteHarness, username: string) =>
    (
        await okJson<{ profile: PublicProfile }>(
            apiGet(h, `${PROFILES}/${username}`)
        )
    ).profile;

const setsOf = (h: RouteHarness, username: string, query = '') =>
    okJson<ProfileSetsResponse>(
        apiGet(h, `${PROFILES}/${username}/sets${query}`)
    );

const pickAvatar = (h: RouteHarness, person: Person, preset = 'lorelei-3') =>
    okJson(
        apiRequest(h, '/api/users/update-metadata', {
            cookie: person.cookie,
            body: {
                updates: {
                    avatar: {
                        type: 'dicebear',
                        value: 'data:image/svg+xml;utf8,<svg>stored</svg>',
                        preset,
                    },
                },
            },
        })
    );

describe('a profile', () => {
    test('shows exactly what it should', async () => {
        const h = await start();
        const ada = await authorOf(h, 'Ada_L', { sets: 3, pinned: 1 });
        await pickAvatar(h, ada);
        const profile = await profileOf(h, 'ada_l');
        expect(profile).toEqual({
            username: 'Ada_L',
            hasAvatar: true,
            about: CONTENT.about,
            favoriteSubject: 'history',
            favoritePasta: 'farfalle',
            setCount: 3,
            pinnedSets: [expect.objectContaining({ title: 'Ada_L 0' })],
        });
    });

    test('works without anything filled in', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        await okJson(
            turnOn(h, ada.cookie, {
                about: '',
                favoriteSubject: null,
                favoritePasta: null,
            } as never)
        );
        expect(await profileOf(h, 'ada')).toEqual({
            username: 'ada',
            hasAvatar: false,
            about: '',
            favoriteSubject: null,
            favoritePasta: null,
            setCount: 0,
            pinnedSets: [],
        });
        expect(await setsOf(h, 'ada')).toEqual({
            items: [],
            nextCursor: null,
            total: 0,
        });
    });

    test('is under the new name after a rename, not the old one', async () => {
        const h = await start();
        const ada = await authorOf(h, 'turtles');
        await okJson(
            apiRequest(h, '/api/users/update-username', {
                cookie: ada.cookie,
                body: { username: 'pasta' },
            })
        );
        expect((await apiGet(h, `${PROFILES}/turtles`)).status).toBe(404);
        expect((await profileOf(h, 'pasta')).username).toBe('pasta');
        expect((await setsOf(h, 'pasta')).items[0]?.username).toBe('pasta');
    });

    test('shows for an account that already had a reserved name', async () => {
        const h = await start();
        const q = await personOf(h, 'starter');
        h.db.update(userProfile)
            .set({ username: 'quizaroni' })
            .where(eq(userProfile.userId, q.id))
            .run();
        await okJson(turnOn(h, q.cookie));
        expect((await profileOf(h, 'quizaroni')).username).toBe('quizaroni');
    });
});

describe('the trophy case', () => {
    test('comes in order and stays out of the list below it', async () => {
        const h = await start();
        const ada = await authorOf(h, 'ada', { sets: 4 });
        const [s0, s1, s2, s3] = ada.sets as [string, string, string, string];
        await okJson(turnOn(h, ada.cookie, { pinnedSets: [s2, s0] }));
        const ids = (items: { studysetUUID: string }[]) =>
            items.map((item) => item.studysetUUID);
        expect(ids((await profileOf(h, 'ada')).pinnedSets)).toEqual([s2, s0]);
        const list = await setsOf(h, 'ada');
        expect(ids(list.items)).toEqual([s3, s1]);
        expect(list.total).toBe(2);
        expect((await profileOf(h, 'ada')).setCount).toBe(4);
    });

    // Written straight to the row: none of these can be saved.
    test.each([
        ['unpublished', { isPublic: false }],
        ['hidden', { hiddenAt: new Date() }],
        ['shared by link only', { isPublic: false, shareToken: 'a'.repeat(32) }],
    ])('never shows a set that is %s', async (_name, change) => {
        const h = await start();
        const ada = await authorOf(h, 'ada', { sets: 2, pinned: 1 });
        h.db.update(studyset)
            .set(change)
            .where(eq(studyset.studysetUUID, ada.sets[0]!))
            .run();
        expect(await profileOf(h, 'ada')).toMatchObject({
            pinnedSets: [],
            setCount: 1,
        });
        const list = JSON.stringify(await setsOf(h, 'ada'));
        expect(list).not.toContain(ada.sets[0]!);
    });

    test("never shows someone else's set", async () => {
        const h = await start();
        const ada = await authorOf(h, 'ada');
        const bob = await personOf(h, 'bob');
        const theirs = addListedSet(h.db, bob.id);
        h.db.update(publicProfile)
            .set({ pinnedSets: [theirs] })
            .where(eq(publicProfile.userId, ada.id))
            .run();
        expect((await profileOf(h, 'ada')).pinnedSets).toEqual([]);
    });
});

describe('the list of sets', () => {
    test('pages through all of them, newest first', async () => {
        const h = await start();
        const ada = await authorOf(h, 'ada', { sets: 5 });
        await authorOf(h, 'bob', { sets: 2 });
        const seen: string[] = [];
        let cursor: string | null = '';
        for (let page = 0; cursor !== null; page++) {
            expect(page).toBeLessThan(5);
            const answer: ProfileSetsResponse = await setsOf(
                h,
                'ADA',
                `?limit=2${cursor && `&cursor=${cursor}`}`
            );
            expect(answer.total).toBe(5);
            seen.push(...answer.items.map((item) => item.studysetUUID));
            cursor = answer.nextCursor;
        }
        expect(seen).toEqual(ada.sets.toReversed());
    });

    test('refuses a bad limit and a cursor from elsewhere', async () => {
        const h = await start();
        await authorOf(h, 'ada', { sets: 3 });
        await authorOf(h, 'bob', { sets: 3 });
        const status = async (path: string) =>
            (await apiGet(h, `/api/public${path}`)).status;
        const { nextCursor } = await setsOf(h, 'ada', '?limit=1');
        expect(await status('/profiles/ada/sets?limit=0')).toBe(400);
        expect(await status('/profiles/ada/sets?cursor=x')).toBe(400);
        expect(
            await status(`/profiles/bob/sets?cursor=${nextCursor}`)
        ).toBe(400);
        expect(await status(`/explore?cursor=${nextCursor}`)).toBe(400);
        expect(await status(`/profiles/ada/sets?cursor=${nextCursor}`)).toBe(
            200
        );
    });

    test('still has sets older than the newest 5,000 on the server', async () => {
        const h = await start();
        const ada = await authorOf(h, 'ada', { sets: 1 });
        const bob = await personOf(h, 'bob');
        const row = h.db
            .select()
            .from(studyset)
            .where(eq(studyset.studysetUUID, ada.sets[0]!))
            .get()!;
        const newer = Array.from({ length: EXPLORE_INDEX_MAX + 1 }, (_, i) => ({
            ...row,
            studysetUUID: `bulk-${i}`,
            ownerId: bob.id,
            cards: [],
            publishedAt: new Date(Date.UTC(2026, 11, 1) + i),
        }));
        h.db.transaction((tx) => {
            for (let i = 0; i < newer.length; i += 500) {
                tx.insert(studyset).values(newer.slice(i, i + 500)).run();
            }
        });
        const inFeed = loadIndex(h.db).entries.map((e) => e.studysetUUID);
        expect(inFeed).not.toContain(ada.sets[0]!);
        expect((await setsOf(h, 'ada')).items).toHaveLength(1);
    }, 20_000);
});

describe('the avatar', () => {
    test('is drawn from the preset, never the stored picture', async () => {
        const h = await start();
        const ada = await authorOf(h, 'ada');
        await pickAvatar(h, ada);
        const res = await apiGet(h, `${PROFILES}/ADA/avatar`);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe(
            'image/svg+xml; charset=utf-8'
        );
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('content-security-policy')).toContain('sandbox');
        const svg = await res.text();
        expect(svg).toBe(drawAvatar(ada.id, 'lorelei-3'));
        expect(svg).not.toContain('stored');
    });

    test('goes when a picture is saved without naming its preset', async () => {
        const h = await start();
        const ada = await authorOf(h, 'ada');
        await pickAvatar(h, ada);
        expect((await profileOf(h, 'ada')).hasAvatar).toBe(true);
        // As a web app from before presets were saved does.
        await okJson(
            apiRequest(h, '/api/users/update-metadata', {
                cookie: ada.cookie,
                body: {
                    updates: { avatar: { type: 'dicebear', value: 'data:,x' } },
                },
            })
        );
        expect((await profileOf(h, 'ada')).hasAvatar).toBe(false);
    });

    test('is missing without a preset', async () => {
        const h = await start();
        const ada = await authorOf(h, 'ada');
        expect((await apiGet(h, `${PROFILES}/ada/avatar`)).status).toBe(404);
        await pickAvatar(h, ada, 'lorelei-99');
        expect((await apiGet(h, `${PROFILES}/ada/avatar`)).status).toBe(404);
        expect((await profileOf(h, 'ada')).hasAvatar).toBe(false);
    });
});

// Every public answer that can name an author, while the profile is visible.
async function everyAnswer(h: RouteHarness, ada: { sets: string[] }) {
    const json = async (path: string) =>
        (await apiGet(h, `/api/public${path}`)).json();
    return {
        explore: (await json('/explore')) as ExploreFeedResponse,
        featured: (await json('/explore?featured=1')) as ExploreFeedResponse,
        set: (await json(`/studyset/${ada.sets[0]}`)) as {
            studyset: { username: string; authorProfile?: unknown };
        },
        profile: await apiGet(h, `${PROFILES}/ada`),
        sets: await apiGet(h, `${PROFILES}/ada/sets`),
        avatar: await apiGet(h, `${PROFILES}/ada/avatar`),
    };
}

async function visibleAda(h: RouteHarness) {
    const ada = await authorOf(h, 'ada', { sets: 2 });
    await pickAvatar(h, ada);
    h.db.update(studyset).set({ featuredAt: new Date() }).run();
    return ada;
}

const linksOf = (a: Awaited<ReturnType<typeof everyAnswer>>) => [
    ...a.explore.items.map((item) => item.authorProfile),
    ...a.featured.items.map((item) => item.authorProfile),
    a.set.studyset.authorProfile,
];

const statusesOf = (a: Awaited<ReturnType<typeof everyAnswer>>) => [
    a.profile.status,
    a.sets.status,
    a.avatar.status,
];

describe('a profile nobody may see', () => {
    test.each([
        [
            'turned off',
            (h: RouteHarness) =>
                h.db.update(publicProfile).set({ enabled: false }).run(),
        ],
        [
            'taken down',
            (h: RouteHarness) =>
                h.db.update(publicProfile).set({ hiddenAt: new Date() }).run(),
        ],
        [
            'of a banned account',
            (h: RouteHarness) =>
                h.db.update(user).set({ bannedAt: new Date() }).run(),
        ],
        [
            'of an account a teacher made',
            (h: RouteHarness, id: string) =>
                h.db
                    .insert(provisionedAccount)
                    .values({ userId: id, createdAt: new Date() })
                    .run(),
        ],
    ])('%s looks the same as none', async (_name, change) => {
        const h = await start();
        const ada = await visibleAda(h);
        const link = { username: 'ada', hasAvatar: true };
        const before = await everyAnswer(h, ada);
        expect(linksOf(before)).toEqual([link, link, link, link, link]);
        expect(statusesOf(before)).toEqual([200, 200, 200]);

        change(h, ada.id);
        const after = await everyAnswer(h, ada);
        expect(linksOf(after)).toEqual(Array(5).fill(undefined));
        expect(after.set.studyset.username).toBe('ada');
        expect(statusesOf(after)).toEqual([404, 404, 404]);
        const missing = await apiGet(h, `${PROFILES}/nobody`);
        expect(await after.profile.text()).toBe(await missing.text());
        expect([...after.profile.headers]).toEqual([...missing.headers]);
    });

    test.each([
        ['off', {}],
        ['teachers', { classes: true }],
        ['teachers', { classes: false }],
    ] as const)('with the setting %s and %p', async (profiles, o) => {
        const h = await start({ profiles, ...o });
        const ada = await personOf(h, 'ada');
        const sets = [addListedSet(h.db, ada.id), addListedSet(h.db, ada.id)];
        h.db.update(studyset).set({ username: 'ada', featuredAt: new Date() }).run();
        h.db.insert(publicProfile)
            .values({
                userId: ada.id,
                enabled: true,
                about: '',
                pinnedSets: [],
                updatedAt: new Date(),
            })
            .run();
        const answers = await everyAnswer(h, { sets });
        expect(linksOf(answers)).toEqual(Array(5).fill(undefined));
        expect(statusesOf(answers)).toEqual([404, 404, 404]);
    });
});

test('no answer has an account id, email or real name in it', async () => {
    const h = await start();
    const ada = await visibleAda(h);
    h.db.update(user)
        .set({ name: 'Ada Lovelace-King' })
        .where(eq(user.id, ada.id))
        .run();
    const paths = [
        '/explore',
        '/explore?limit=1',
        '/explore?featured=1',
        `/studyset/${ada.sets[0]}`,
        '/profiles/ada',
        '/profiles/ada/sets',
        '/profiles/ada/sets?limit=1',
        '/profiles/ada/avatar',
    ];
    for (const path of paths) {
        const res = await apiGet(h, `/api/public${path}`);
        expect(res.status).toBe(200);
        const text = await res.text();
        const cursor = /"nextCursor":"([^"]+)"/.exec(text)?.[1] ?? '';
        if (path.includes('limit=1')) expect(cursor).not.toBe('');
        const all =
            JSON.stringify([...res.headers]) +
            text +
            Buffer.from(cursor, 'base64url').toString();
        for (const secret of [ada.id, ada.email, 'Lovelace']) {
            expect(all).not.toContain(secret);
        }
    }
});

describe('the page', () => {
    test.each([
        '/u/ada',
        '/u/ada/',
        '/U/ada',
        '/U/ada/',
        '/u/nobody',
        '/u/some.thing',
        '/u',
        '/%75/ada',
    ])('%s is the same empty shell, kept out of search', async (path) => {
        const h = await start();
        installFixtureShell(h);
        await authorOf(h, 'ada');
        const res = await apiGet(h, path);
        expect(res.status).toBe(200);
        expect(res.headers.get('x-robots-tag')).toBe('noindex');
        const html = await res.text();
        expect(html).toContain('name="robots" content="noindex"');
        expect(html).not.toMatch(/rel="canonical"|property="og:(title|url)"/);
        expect(html).not.toContain(CONTENT.about);
        expect(html).toBe(await (await apiGet(h, '/u/nobody')).text());
    });

    test('is not in the sitemap', async () => {
        const h = await start();
        const ada = await authorOf(h, 'ada');
        const xml = await (await apiGet(h, '/sitemap.xml')).text();
        expect(xml).toContain(`/view/${ada.sets[0]}`);
        expect(xml).not.toContain('/u/');
    });
});
