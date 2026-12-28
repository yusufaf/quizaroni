// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { UUID } from 'shared/types';
import { HttpError } from './apiClient';
import { type OpenUpload, uploadCardFile } from './uploadCardFile';

type Reply = { status?: number; body?: unknown } | Error;

/**
 * A server with one card. `complete` stores the file, unless a queued reply
 * takes its place; a reply with `landed` stores it and then loses the answer.
 */
const server = () => {
    const stored: { key: string; name: string }[] = [];
    const sessions = new Set<string>();
    const queue: Record<string, { reply: Reply; landed?: boolean }[]> = {};
    const calls: string[] = [];
    let started = 0;

    const answer = (reply: Reply) => {
        if (reply instanceof Error) throw reply;
        return new Response(JSON.stringify(reply.body ?? {}), {
            status: reply.status ?? 200,
            headers: { ETag: '"e"' },
        });
    };
    const notFound = { status: 404, body: { message: 'Upload not found' } };

    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
        const step = url.includes('upload-part')
            ? 'part'
            : url.split('/').at(-1)!;
        calls.push(step);
        const queued = queue[step]?.shift();
        const body =
            typeof init.body === 'string'
                ? (JSON.parse(init.body) as Record<string, string>)
                : {};
        const uploadId = body.uploadId ?? '';
        if (step === 'complete-multipart-upload') {
            const known = sessions.has(uploadId);
            if (known && (!queued || queued.landed)) {
                stored.push({ key: body.key!, name: body.fileName! });
            }
            // The upload ends whether or not the file was kept.
            const reached =
                !queued || queued.landed || !(queued.reply instanceof Error);
            if (reached) sessions.delete(uploadId);
            if (queued) return answer(queued.reply);
            return answer(
                known
                    ? { body: { ...stored.at(-1), attached: true } }
                    : notFound
            );
        }
        if (queued) return answer(queued.reply);
        if (step === 'initiate-multipart-upload') {
            started += 1;
            sessions.add(`u${started}`);
            return answer({
                body: { key: `set/${started}`, uploadId: `u${started}` },
            });
        }
        if (step === 'get-multipart-signed-upload-urls') {
            return answer(
                sessions.has(uploadId)
                    ? { body: { signedURLs: { 0: '/upload-part/x/1' } } }
                    : notFound
            );
        }
        if (step === 'get-studyset') {
            return answer({
                body: {
                    studyset: { cards: [{ cardUUID: 'card', files: stored }] },
                },
            });
        }
        return answer({});
    });

    return {
        stored,
        sessions,
        next: (step: string, reply: Reply, landed = false) =>
            (queue[step] ??= []).push({ reply, landed }),
        count: (step: string) => calls.filter((call) => call === step).length,
    };
};

const START = 'initiate-multipart-upload';
const COMPLETE = 'complete-multipart-upload';
const GET_URLS = 'get-multipart-signed-upload-urls';

const file = new File([new Uint8Array([1, 2, 3])], 'cat.png', {
    type: 'image/png',
});
const target = {
    studysetUUID: 'set' as UUID,
    cardUUID: 'card' as UUID,
    association: 'term' as const,
};

let open: OpenUpload | undefined;
const upload = () =>
    uploadCardFile(file, target, {
        resume: open,
        onOpen: (next) => {
            open = next;
        },
    });

let api: ReturnType<typeof server>;
beforeEach(() => {
    open = undefined;
    api = server();
});

describe('uploadCardFile', () => {
    it('uploads a file and says it was attached', async () => {
        expect(await upload()).toMatchObject({
            key: 'set/1',
            name: 'cat.png',
            attached: true,
        });
        expect(api.stored).toHaveLength(1);
    });

    it('resumes an upload whose part failed', async () => {
        api.next('part', { status: 500 });
        await expect(upload()).rejects.toMatchObject({ status: 500 });
        expect(open).toEqual({ key: 'set/1', uploadId: 'u1' });

        await upload();
        expect(api.count(START)).toBe(1);
        expect(api.stored).toHaveLength(1);
    });

    it('starts again when the upload is gone before its last step', async () => {
        api.next('part', new TypeError('offline'));
        await expect(upload()).rejects.toThrow('offline');
        api.sessions.clear();

        await upload();
        expect(api.count(START)).toBe(2);
        expect(api.count('get-studyset')).toBe(0);
        expect(api.stored).toHaveLength(1);
    });

    it.each([413, 404])(
        'does not take a file refused with %i as added',
        async (status) => {
            api.next(COMPLETE, { status });
            await expect(upload()).rejects.toMatchObject({ status });
            expect(open).toBeUndefined();

            api.next(COMPLETE, { status });
            await expect(upload()).rejects.toMatchObject({ status });
            expect(api.count(START)).toBe(2);
            expect(api.stored).toHaveLength(0);
        }
    );

    it('keeps an upload that is still completing', async () => {
        api.next(COMPLETE, { status: 409 });
        await expect(upload()).rejects.toMatchObject({ status: 409 });
        expect(open).toMatchObject({ uploadId: 'u1' });
    });

    describe.each([
        ['no answer', new TypeError('lost')],
        ["a proxy's 502", { status: 502 }],
    ] as [string, Reply][])('after %s to the last step', (_name, reply) => {
        it('finds the file on the card if it was added', async () => {
            api.next(COMPLETE, reply, true);
            await expect(upload()).rejects.toThrow();
            expect(open).toMatchObject({ completing: true });

            expect(await upload()).toMatchObject({
                key: 'set/1',
                attached: true,
            });
            expect(api.count(START)).toBe(1);
            expect(api.stored).toHaveLength(1);
        });

        it('uploads it again if it was not', async () => {
            api.next(COMPLETE, reply);
            await expect(upload()).rejects.toThrow();
            api.sessions.clear();

            await upload();
            expect(api.count(START)).toBe(2);
            expect(api.stored).toHaveLength(1);
        });

        it('keeps the upload if the card cannot be checked', async () => {
            api.next(COMPLETE, reply, true);
            await expect(upload()).rejects.toThrow();
            api.next('get-studyset', { status: 503 });
            await expect(upload()).rejects.toBeInstanceOf(HttpError);
            expect(open).toMatchObject({ completing: true });

            await upload();
            expect(api.stored).toHaveLength(1);
        });
    });

    it('clears a resumed upload that is refused', async () => {
        api.next(GET_URLS, { status: 500 });
        await expect(upload()).rejects.toThrow();
        expect(open).toBeDefined();
        api.next(COMPLETE, { status: 413 });
        await expect(upload()).rejects.toMatchObject({ status: 413 });
        expect(open).toBeUndefined();
    });
});
