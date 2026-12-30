import { afterEach, describe, expect, test } from 'bun:test';
import { getSetting, putSetting, SETTING } from '../settings';
import { latin1, PRIVATE } from '../testing/images';
import {
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    apiGet,
    apiPut,
    createRouteHarness,
    type RouteHarness,
    signIn,
    signUp,
} from '../testing/route-harness';
import { MAX_LOGO_BYTES } from './branding';

let h: RouteHarness;
afterEach(() => h.close());

async function setup() {
    h = await createRouteHarness();
    return signIn(h, ADMIN_EMAIL, ADMIN_PASSWORD);
}

const read = async () => (await apiGet(h, '/api/instance/branding')).json();

const putRaw = (raw: string, cookie?: string) =>
    apiPut(h, '/api/admin/branding', Buffer.from(raw), {
        cookie,
        headers: { 'Content-Type': 'application/json' },
    });
const put = (body: unknown, cookie?: string) =>
    putRaw(JSON.stringify(body), cookie);

const PNG_1PX = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
);
// A WebP whose one image chunk brings the file to exactly `size` bytes.
function webp(size: number): Buffer {
    const bytes = Buffer.alloc(size);
    bytes.write('RIFF', 0, 'latin1');
    bytes.writeUInt32LE(size - 8, 4);
    bytes.write('WEBPVP8L', 8, 'latin1');
    bytes.writeUInt32LE(size - 20, 16);
    bytes[20] = 0x2f;
    return bytes;
}
const base64 = (bytes: Buffer) => bytes.toString('base64');
const NAME = 'XYZ School District';
const EMPTY = { name: null, logo: null };

describe('GET /api/instance/branding', () => {
    test('is empty by default and needs no account', async () => {
        await setup();
        const res = await apiGet(h, '/api/instance/branding');
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-cache');
        expect(await res.json()).toEqual(EMPTY);
    });

    test('answers 304 until the branding changes', async () => {
        const admin = await setup();
        const first = await apiGet(h, '/api/instance/branding');
        const headers = { 'If-None-Match': first.headers.get('etag')! };
        const again = () => apiGet(h, '/api/instance/branding', { headers });
        expect((await again()).status).toBe(304);
        await put({ name: NAME }, admin);
        expect((await again()).status).toBe(200);
    });

    test.each(['not json', '[]', '{"name":"X","logo":"https://x.test/a.png"}'])(
        'reads unusable stored data as no branding: %s',
        async (stored) => {
            await setup();
            putSetting(h.db, SETTING.branding, stored, new Date());
            expect(await read()).toEqual(EMPTY);
        }
    );
});

describe('PUT /api/admin/branding', () => {
    test('is for admins only', async () => {
        await setup();
        const { cookie } = await signUp(h);
        expect((await put({ name: NAME })).status).toBe(401);
        expect((await put({ name: NAME }, cookie)).status).toBe(403);
        expect(await read()).toEqual(EMPTY);
    });

    test('tidies the spaces in a name', async () => {
        const admin = await setup();
        const res = await put({ name: '  XYZ   School District ' }, admin);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ name: NAME, logo: null });
        expect(await read()).toEqual({ name: NAME, logo: null });
    });

    test.each([
        '',
        'null',
        '[]',
        '{}',
        '{',
        '{"logo":null}',
        '{"name":"X","x":1}',
    ])('refuses a malformed body and changes nothing: %s', async (raw) => {
        const admin = await setup();
        await put({ name: NAME }, admin);
        expect((await putRaw(raw, admin)).status).toBe(400);
        expect(await read()).toEqual({ name: NAME, logo: null });
    });

    test.each([
        'X'.repeat(61),
        'A\nB',
        'A\u202eB',
        'A\u2066B',
        '\u200b',
        '\u200d',
        'A\u200c',
    ])('refuses the name %j', async (name) => {
        const admin = await setup();
        expect((await put({ name }, admin)).status).toBe(400);
    });

    // Persian and Hindi spellings, and a joined emoji.
    test.each(['مدرسه\u200cها', 'क्\u200dष', '👩\u200d🏫 School'])(
        'keeps the joiners in the name %j',
        async (name) => {
            const admin = await setup();
            expect((await put({ name }, admin)).status).toBe(200);
            expect(await read()).toEqual({ name, logo: null });
        }
    );

    test('a blank name clears the branding', async () => {
        const admin = await setup();
        await put({ name: NAME }, admin);
        expect((await put({ name: ' ' }, admin)).status).toBe(200);
        expect(await read()).toEqual(EMPTY);
    });

    test('keeps, removes and requires a name for a logo', async () => {
        const admin = await setup();
        const logo = `data:image/png;base64,${base64(PNG_1PX)}`;
        const saved = await put({ name: NAME, logo: base64(PNG_1PX) }, admin);
        expect(await saved.json()).toEqual({ name: NAME, logo });

        await put({ name: 'Renamed' }, admin);
        expect(await read()).toEqual({ name: 'Renamed', logo });

        expect((await put({ name: '' }, admin)).status).toBe(400);
        expect(await read()).toEqual({ name: 'Renamed', logo });

        await put({ name: 'Renamed', logo: null }, admin);
        expect(await read()).toEqual({ name: 'Renamed', logo: null });
    });

    test.each([
        ['an SVG', base64(latin1('<svg xmlns="http://www.w3.org/2000/svg"/>'))],
        ['a GIF', base64(latin1('GIF89a\x01\x00\x01\x00\x00\x00\x00;'))],
        ['text', base64(latin1('hello there'))],
        ['nothing', ''],
        ['a data URL', `data:image/png;base64,${base64(PNG_1PX)}`],
        ['bad base64', '%%%'],
    ])('refuses %s as a logo', async (_, logo) => {
        const admin = await setup();
        const res = await put({ name: NAME, logo }, admin);
        expect(res.status).toBe(400);
        expect(await read()).toEqual(EMPTY);
    });

    test('takes a logo of exactly the limit and not a byte more', async () => {
        const admin = await setup();
        const send = (size: number) =>
            put({ name: NAME, logo: base64(webp(size)) }, admin);
        expect((await send(MAX_LOGO_BYTES)).status).toBe(200);
        // Chunks are padded to an even length, so the next size is two more.
        expect((await send(MAX_LOGO_BYTES + 2)).status).toBe(400);
    });

    test('refuses a body over the request limit', async () => {
        const admin = await setup();
        const res = await put({ name: NAME, logo: 'A'.repeat(300_000) }, admin);
        expect(res.status).toBe(413);
    });

    test('removes hidden data from the logo', async () => {
        const admin = await setup();
        const comment = latin1(`Comment\0${PRIVATE}`);
        const chunk = Buffer.alloc(12 + comment.length);
        chunk.writeUInt32BE(comment.length, 0);
        chunk.write('tEXt', 4, 'latin1');
        comment.copy(chunk, 8);
        chunk.writeUInt32BE(
            Bun.hash.crc32(chunk.subarray(4, -4)),
            chunk.length - 4
        );
        // After the 8-byte signature and the 25-byte IHDR chunk.
        const tagged = Buffer.concat([
            PNG_1PX.subarray(0, 33),
            chunk,
            PNG_1PX.subarray(33),
        ]);
        const res = await put({ name: NAME, logo: base64(tagged) }, admin);
        expect(res.status).toBe(200);
        const stored = JSON.parse(getSetting(h.db, SETTING.branding)!);
        const bytes = Buffer.from(stored.logo.split(',')[1], 'base64');
        expect(bytes.includes(PRIVATE)).toBe(false);
        expect(bytes.equals(PNG_1PX)).toBe(true);
    });
});
