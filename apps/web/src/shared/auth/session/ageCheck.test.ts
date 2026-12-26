// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { submitAgeCheck } from './sessionClient';

const stubFetch = (body: unknown, status = 200) => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
};

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('submitAgeCheck', () => {
    it('sends the month and year in the body, never in the URL', async () => {
        const fetchMock = stubFetch({ passed: true });
        expect(await submitAgeCheck({ year: 1990, month: 5 })).toBe(true);
        const [path, init] = fetchMock.mock.calls[0]!;
        expect(path).toBe('/api/auth/age-check');
        expect(init?.method).toBe('POST');
        expect(JSON.parse(String(init?.body))).toEqual({
            year: 1990,
            month: 5,
        });
    });

    it.each([{ passed: false }, { passed: 'true' }, {}, null])(
        'is false for %j',
        async (body) => {
            stubFetch(body);
            expect(await submitAgeCheck({ year: 1990, month: 5 })).toBe(false);
        }
    );

    it('throws the server code when it refuses the answer', async () => {
        stubFetch({ code: 'INVALID_BIRTH_DATE' }, 400);
        await expect(
            submitAgeCheck({ year: 1990, month: 5 })
        ).rejects.toMatchObject({ status: 400, code: 'INVALID_BIRTH_DATE' });
    });
});
