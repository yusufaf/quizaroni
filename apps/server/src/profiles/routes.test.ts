import { afterEach, describe, expect, test } from 'bun:test';
import {
    type OwnPublicProfile,
    profileAboutProblem,
} from '@quizaroni/shared-types';
import { eq } from 'drizzle-orm';
import type { ProfilesSetting } from '../config';
import { provisionedAccount, publicProfile, studyset } from '../db/schema';
import { teacherOf, userIdOf } from '../testing/classes';
import {
    CONTENT,
    personOf,
    putProfile,
    turnOn,
} from '../testing/profiles';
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
import { addListedSet, okJson } from '../testing/studysets';

let current: RouteHarness | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

async function start(
    profiles: ProfilesSetting = 'everyone',
    o: { publish?: boolean; classes?: boolean } = {}
): Promise<RouteHarness> {
    current = await createRouteHarness({ profiles, ...o });
    return current;
}

type Answer = { profile: OwnPublicProfile };

const own = async (h: RouteHarness, cookie: string) =>
    (await okJson<Answer>(apiGet(h, '/api/public-profile', { cookie })))
        .profile;

const turnOff = (h: RouteHarness, cookie: string) =>
    apiRequest(h, '/api/public-profile/turn-off', { cookie });

const isPublic = async (h: RouteHarness, username: string) =>
    (await apiGet(h, `/api/public/profiles/${username}`)).status === 200;

const refusal = async (res: Promise<Response>) => {
    const r = await res;
    return [r.status, ((await r.json()) as { availability?: string }).availability];
};

describe('who can call it', () => {
    test('only someone signed in', async () => {
        const h = await start();
        expect((await apiGet(h, '/api/public-profile')).status).toBe(401);
        expect((await putProfile(h, '', CONTENT)).status).toBe(401);
        for (const action of ['turn-on', 'turn-off']) {
            const res = await apiRequest(h, `/api/public-profile/${action}`, {
                body: CONTENT,
            });
            expect(res.status).toBe(401);
        }
    });
});

describe('turning it on and off', () => {
    test('starts empty and off', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        expect(await own(h, ada.cookie)).toEqual({
            availability: 'ok',
            enabled: false,
            everEnabled: false,
            about: '',
            favoriteSubject: null,
            favoritePasta: null,
            pinnedSets: [],
        });
        expect(await isPublic(h, 'ada')).toBe(false);
    });

    test('saving keeps it off', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        const { profile } = await okJson<Answer>(
            putProfile(h, ada.cookie, { ...CONTENT, about: '  two\n\n lines ' })
        );
        expect(profile).toMatchObject({
            about: 'two lines',
            favoriteSubject: 'history',
            favoritePasta: 'farfalle',
            enabled: false,
            everEnabled: false,
        });
        expect(await isPublic(h, 'ada')).toBe(false);
    });

    test('turning it on saves what came with it', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        await okJson(putProfile(h, ada.cookie, { ...CONTENT, about: 'old' }));
        const { profile } = await okJson<Answer>(
            turnOn(h, ada.cookie, { about: 'new' })
        );
        expect(profile).toMatchObject({
            about: 'new',
            enabled: true,
            everEnabled: true,
        });
        expect(await isPublic(h, 'ada')).toBe(true);
    });

    test('a later save keeps it on', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        await okJson(turnOn(h, ada.cookie));
        const { profile } = await okJson<Answer>(
            putProfile(h, ada.cookie, { ...CONTENT, about: 'changed' })
        );
        expect(profile).toMatchObject({ about: 'changed', enabled: true });
    });

    test('turning it off keeps what was saved and that it was on once', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        await okJson(turnOn(h, ada.cookie));
        const first = h.db.select().from(publicProfile).get()?.firstEnabledAt;
        const { profile } = await okJson<Answer>(turnOff(h, ada.cookie));
        expect(profile).toMatchObject({
            ...CONTENT,
            favoriteSubject: 'history',
            favoritePasta: 'farfalle',
            enabled: false,
            everEnabled: true,
        });
        expect(await isPublic(h, 'ada')).toBe(false);
        await okJson(turnOn(h, ada.cookie));
        expect(h.db.select().from(publicProfile).get()?.firstEnabledAt).toEqual(
            first!
        );
    });

    test('turning off one that was never saved does nothing', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        const { profile } = await okJson<Answer>(turnOff(h, ada.cookie));
        expect(profile.enabled).toBe(false);
        expect(h.db.select().from(publicProfile).all()).toEqual([]);
    });

    test("changes nobody else's", async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        const bob = await personOf(h, 'bob');
        await okJson(turnOn(h, ada.cookie));
        await okJson(turnOn(h, bob.cookie));
        await okJson(turnOff(h, ada.cookie));
        expect(await isPublic(h, 'ada')).toBe(false);
        expect(await isPublic(h, 'bob')).toBe(true);
    });
});

describe('when it is not available', () => {
    test('without a username, it can be saved but not turned on', async () => {
        const h = await start();
        const { cookie } = await signUp(h);
        expect((await own(h, cookie)).availability).toBe('needs_username');
        expect(await refusal(turnOn(h, cookie))).toEqual([
            403,
            'needs_username',
        ]);
        expect(h.db.select().from(publicProfile).all()).toEqual([]);
        await okJson(putProfile(h, cookie, CONTENT));
    });

    test('once taken down, it can be changed and turned off but not on', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        await okJson(turnOn(h, ada.cookie));
        h.db.update(publicProfile).set({ hiddenAt: new Date() }).run();
        expect(await own(h, ada.cookie)).toMatchObject({
            availability: 'taken_down',
            enabled: true,
        });
        await okJson(putProfile(h, ada.cookie, { ...CONTENT, about: 'new' }));
        expect(await isPublic(h, 'ada')).toBe(false);
        await okJson(turnOff(h, ada.cookie));
        expect(await refusal(turnOn(h, ada.cookie))).toEqual([
            403,
            'taken_down',
        ]);
        expect((await own(h, ada.cookie)).enabled).toBe(false);
    });

    test('an account a teacher made can neither save nor turn it on', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        h.db.insert(provisionedAccount)
            .values({ userId: ada.id, createdAt: new Date() })
            .run();
        expect((await own(h, ada.cookie)).availability).toBe('made_by_teacher');
        expect(await refusal(putProfile(h, ada.cookie, CONTENT))).toEqual([
            403,
            'made_by_teacher',
        ]);
        expect(await refusal(turnOn(h, ada.cookie))).toEqual([
            403,
            'made_by_teacher',
        ]);
    });

    test('with teachers only, a teacher can and anyone else cannot', async () => {
        const h = await start('teachers', { classes: true });
        const admin = await signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
        const ada = await personOf(h, 'ada');
        const teacher = await teacherOf(h, admin);
        await okJson(
            apiRequest(h, '/api/users/update-username', {
                cookie: teacher.cookie,
                body: { username: 'teach' },
            })
        );
        expect(await refusal(turnOn(h, ada.cookie))).toEqual([
            403,
            'teachers_only',
        ]);
        await okJson(turnOn(h, teacher.cookie));
        expect(await isPublic(h, 'teach')).toBe(true);
    });

    test.each([
        ['off', {}],
        ['everyone', { publish: false }],
        ['teachers', { classes: false }],
    ] as const)('with %s and %p nobody can', async (setting, o) => {
        const h = await start(setting, o);
        const ada = await personOf(h, 'ada');
        expect((await own(h, ada.cookie)).availability).toBe('server_off');
        expect(await refusal(putProfile(h, ada.cookie, CONTENT))).toEqual([
            403,
            'server_off',
        ]);
        expect(await refusal(turnOn(h, ada.cookie))).toEqual([
            403,
            'server_off',
        ]);
        await okJson(turnOff(h, ada.cookie));
    });
});

describe('what it accepts', () => {
    test.each([
        ['nothing', {}],
        ['a missing field', { about: '' }],
        ['an unknown field', { ...CONTENT, enabled: true }],
        ['a made-up subject', { ...CONTENT, favoriteSubject: 'magic' }],
        ['a made-up pasta', { ...CONTENT, favoritePasta: 'pizza' }],
        ['four pinned sets', { ...CONTENT, pinnedSets: ['a', 'b', 'c', 'd'] }],
        ['an about that is no text', { ...CONTENT, about: 7 }],
    ])('not %s', async (_name, body) => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        expect((await putProfile(h, ada.cookie, body)).status).toBe(400);
        expect(h.db.select().from(publicProfile).all()).toEqual([]);
    });

    test.each([
        ['x'.repeat(161), 'too_long'],
        ['write me at ada@example.com', 'email'],
        ['see https://example.com', 'link'],
    ])('not the about text %p', async (about, aboutProblem) => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        for (const res of [
            await putProfile(h, ada.cookie, { ...CONTENT, about }),
            await turnOn(h, ada.cookie, { about }),
        ]) {
            expect(res.status).toBe(400);
            expect(await res.json()).toMatchObject({ aboutProblem });
        }
        expect(h.db.select().from(publicProfile).all()).toEqual([]);
    });

    test('nothing picked and nothing written', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        const empty = {
            about: '',
            favoriteSubject: null,
            favoritePasta: null,
            pinnedSets: [],
        };
        const { profile } = await okJson<Answer>(
            turnOn(h, ada.cookie, empty as never)
        );
        expect(profile).toMatchObject(empty);
    });
});

describe('links and emails in the about text', () => {
    test.each([
        'www.example.com',
        'find me on example.com/ada',
        'Example.COM',
        'discord.gg/abc',
        'youtu.be/abc',
        't.me/ada',
        'text wa.me/15551234567',
        'instagr.am/ada',
        'ftp://files',
        'my site: ada-sets.io.',
    ])('%p is a link', (text) => {
        expect(profileAboutProblem(text)).toBe('link');
    });

    test.each(['a@b.co', 'ada.l+x@school.example.org'])(
        '%p is an email',
        (text) => {
            expect(profileAboutProblem(text)).toBe('email');
        }
    );

    test.each([
        'I love math.It is fun',
        'Node.js, e.g. for fun',
        'Biology @ night, chemistry by day',
        'Sets for A.P. U.S. History...',
        'Mathe.Immer.',
        'I like math.And/or history',
        'Ask.Me anything',
        '9/10 would study again: 3.14',
        'me.community',
        'x'.repeat(160),
    ])('%p is fine', (text) => {
        expect(profileAboutProblem(text)).toBeUndefined();
    });
});

describe('the trophy case', () => {
    test('keeps its order and drops what it cannot show', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        const bob = await personOf(h, 'bob');
        const [a, b] = [addListedSet(h.db, ada.id), addListedSet(h.db, ada.id)];
        const theirs = addListedSet(h.db, bob.id);
        const hidden = addListedSet(h.db, ada.id, { isPublic: false });
        const save = async (pinnedSets: string[]) =>
            (
                await okJson<Answer>(
                    putProfile(h, ada.cookie, { ...CONTENT, pinnedSets })
                )
            ).profile.pinnedSets;
        expect(await save([b, a])).toEqual([b, a]);
        expect(await save([a, a, b])).toEqual([a, b]);
        expect(await save([theirs, a])).toEqual([a]);
        expect(await save([hidden, 'nonsense', b])).toEqual([b]);
        expect(h.db.select().from(publicProfile).get()?.pinnedSets).toEqual([b]);
    });

    test('leaves out a set that left Explore since', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        const [a, b] = [addListedSet(h.db, ada.id), addListedSet(h.db, ada.id)];
        await okJson(turnOn(h, ada.cookie, { pinnedSets: [a, b] }));
        h.db.update(studyset)
            .set({ isPublic: false })
            .where(eq(studyset.studysetUUID, a))
            .run();
        expect((await own(h, ada.cookie)).pinnedSets).toEqual([b]);
    });
});

describe('the account download', () => {
    const download = (h: RouteHarness, cookie: string) =>
        okJson<Record<string, unknown>>(
            apiRequest(h, '/api/users/download-user-data', { cookie })
        );

    test('has the profile once there is one', async () => {
        const h = await start();
        const ada = await personOf(h, 'ada');
        expect(await download(h, ada.cookie)).not.toHaveProperty(
            'publicProfile'
        );
        const set = addListedSet(h.db, userIdOf(h, ada.email));
        await okJson(turnOn(h, ada.cookie, { pinnedSets: [set] }));
        expect((await download(h, ada.cookie)).publicProfile).toEqual({
            ...CONTENT,
            pinnedSets: [set],
            enabled: true,
            updatedAt: expect.any(String),
        });
    });
});
