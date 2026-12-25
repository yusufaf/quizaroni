import { DRIVE_SCOPE, type DriveFetch } from './google';

// Test helper only: Google's token and Drive endpoints, in memory.

export const CLIENT = { clientId: 'client-id', clientSecret: 'client-secret' };
export const ACCESS_TOKEN = 'access-token';
export const REFRESH_TOKEN = 'refresh-token';

type Item = {
    name: string;
    parent?: string;
    trashed: boolean;
    folder: boolean;
    content?: string;
};

const json = (body: unknown, status = 200) => Response.json(body, { status });
export const apiError = (status: number, reason: string) =>
    json({ error: { errors: [{ reason }] } }, status);

type FakeGoogle = {
    items: Map<string, Item>;
    calls: string[];
    bodies: string[];
    account: { permissionId: string; emailAddress?: string };
    tokenReply: Record<string, unknown>;
    /** Answers a call instead of the fake, when it returns something. */
    intercept?: (
        call: string
    ) => Response | undefined | Promise<Response | undefined>;
    files(): Item[];
    folders(): Item[];
    uploads(): number;
    fetch: DriveFetch;
};

export function fakeGoogle(): FakeGoogle {
    const items = new Map<string, Item>();
    const sessions = new Map<string, { id: string; item: Item }>();
    let ids = 0;
    const google: FakeGoogle = {
        items,
        calls: [],
        bodies: [],
        account: { permissionId: 'g1', emailAddress: 'me@gmail.example' },
        tokenReply: {
            access_token: ACCESS_TOKEN,
            refresh_token: REFRESH_TOKEN,
            scope: DRIVE_SCOPE,
        },
        files: () => [...items.values()].filter((i) => !i.folder),
        folders: () => [...items.values()].filter((i) => i.folder),
        uploads: () => google.calls.filter((c) => c.startsWith('PUT ')).length,
        fetch: async (address, init) => {
            const url = new URL(address);
            const method = init.method ?? 'GET';
            const call = `${method} ${url.pathname}`;
            google.calls.push(call);
            init.signal?.throwIfAborted();
            const early = await google.intercept?.(call);
            init.signal?.throwIfAborted();
            if (early) return early;

            if (url.host === 'oauth2.googleapis.com') {
                google.bodies.push(String(init.body));
                return json(google.tokenReply);
            }
            const auth = new Headers(init.headers).get('authorization');
            if (auth !== `Bearer ${ACCESS_TOKEN}`) {
                return apiError(401, 'authError');
            }
            if (url.pathname === '/drive/v3/about') {
                return json({ user: google.account });
            }
            const session = url.searchParams.get('upload_id');
            if (method === 'PUT' && session) {
                const { id, item } = sessions.get(session)!;
                items.set(id, {
                    ...item,
                    content: Buffer.from(init.body as Uint8Array).toString(),
                });
                return json({ id });
            }
            const id = url.pathname.split('/files/')[1];
            const known = id ? items.get(id) : undefined;
            if (id && !known) return apiError(404, 'notFound');
            if (method === 'GET') return json({ trashed: known!.trashed });
            if (method === 'DELETE') {
                items.delete(id!);
                return new Response(null, { status: 204 });
            }
            const meta = JSON.parse(String(init.body)) as {
                name: string;
                parents?: string[];
            };
            const target = id ?? `id${++ids}`;
            const item: Item = known ?? {
                name: meta.name,
                parent: meta.parents?.[0],
                trashed: false,
                folder: !url.pathname.startsWith('/upload/'),
            };
            if (item.folder) {
                items.set(target, item);
                return json({ id: target });
            }
            const key = `s${sessions.size}`;
            sessions.set(key, { id: target, item });
            return new Response(null, {
                headers: {
                    Location: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${key}`,
                },
            });
        },
    };
    return google;
}
