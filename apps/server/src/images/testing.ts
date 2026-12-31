import { PNG_BYTES } from '../testing/files';

// Test helpers only.

export const PAGE_ID = 304872;

/** A page as Wikimedia Commons sends it. */
export const commonsPage = (
    meta: Record<string, string> = {},
    over: Record<string, unknown> = {},
    info: Record<string, unknown> = {}
) => ({
    pageid: PAGE_ID,
    ns: 6,
    title: 'File:Calvin cycle.svg',
    index: 1,
    imageinfo: [
        {
            thumburl:
                'https://thumb.wikimedia.org/a/960px-Calvin.png?utm_source=x',
            thumbwidth: 960,
            thumbheight: 720,
            descriptionurl:
                'https://commons.wikimedia.org/wiki/File:Calvin_cycle.svg',
            extmetadata: Object.fromEntries(
                Object.entries({
                    License: 'cc-by-sa-4.0',
                    LicenseShortName: 'CC BY-SA 4.0',
                    LicenseUrl:
                        'https://creativecommons.org/licenses/by-sa/4.0',
                    Artist: '<a href="//x">Ada</a>',
                    Categories: 'CC-BY-SA-4.0|Calvin cycle',
                    ...meta,
                }).map(([name, value]) => [name, { value }])
            ),
            ...info,
        },
    ],
    ...over,
});

export const pagesReply = (pages: unknown[], next?: number) =>
    Response.json({
        ...(next && { continue: { gsroffset: next } }),
        query: { pages },
    });

export const busyReply = () =>
    Response.json({ error: { code: 'cirrussearch-too-busy-error' } });

export const imageReply = (bytes: Uint8Array = PNG_BYTES) =>
    new Response(new Uint8Array(bytes));

/** Answers with each reply in turn, then keeps giving the last one. */
export function fakeCommons(
    ...replies: ((
        url: URL,
        init: RequestInit
    ) => Response | Promise<Response>)[]
) {
    const calls: { url: URL; init: RequestInit }[] = [];
    const fetch = async (url: URL, init: RequestInit) => {
        const reply = replies[Math.min(calls.length, replies.length - 1)]!;
        calls.push({ url, init });
        return reply(url, init);
    };
    return { calls, fetch };
}
