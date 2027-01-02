import type { OwnPublicProfile } from '@quizaroni/shared-types';
import { addListedSet, okJson } from './studysets';
import { userIdOf } from './classes';
import { apiPut, apiRequest, type RouteHarness, signUp } from './route-harness';

// Test helpers only, shared by the public profile route tests.

export const CONTENT = {
    about: 'I make history sets.',
    favoriteSubject: 'history',
    favoritePasta: 'farfalle',
    pinnedSets: [] as string[],
};

export type Person = {
    cookie: string;
    email: string;
    id: string;
    username: string;
};

export async function personOf(
    h: RouteHarness,
    username: string
): Promise<Person> {
    const account = await signUp(h);
    await okJson(
        apiRequest(h, '/api/users/update-username', {
            cookie: account.cookie,
            body: { username },
        })
    );
    return { ...account, id: userIdOf(h, account.email), username };
}

export const putProfile = (
    h: RouteHarness,
    cookie: string,
    content: unknown
) =>
    apiPut(
        h,
        '/api/public-profile',
        new TextEncoder().encode(JSON.stringify(content)),
        { cookie }
    );

export const turnOn = (
    h: RouteHarness,
    cookie: string,
    content: Partial<typeof CONTENT> = {}
) =>
    apiRequest(h, '/api/public-profile/turn-on', {
        cookie,
        body: { ...CONTENT, ...content },
    });

/** A person with a profile that is on and some sets on Explore, oldest first. */
export async function authorOf(
    h: RouteHarness,
    username: string,
    o: { sets?: number; pinned?: number } = {}
): Promise<Person & { sets: string[] }> {
    const person = await personOf(h, username);
    const sets = Array.from({ length: o.sets ?? 1 }, (_, i) =>
        addListedSet(h.db, person.id, {
            title: `${username} ${i}`,
            publishedAt: new Date(Date.UTC(2026, 10, 1 + i)),
        })
    );
    await okJson<{ profile: OwnPublicProfile }>(
        turnOn(h, person.cookie, { pinnedSets: sets.slice(0, o.pinned ?? 0) })
    );
    return { ...person, sets };
}
