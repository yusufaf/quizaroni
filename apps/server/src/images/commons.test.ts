import { describe, expect, test } from 'bun:test';
import {
    Commons,
    CommonsBusyError,
    CommonsError,
    type CommonsFetch,
    searchWords,
} from './commons';
import {
    busyReply,
    commonsPage,
    fakeCommons,
    imageReply,
    PAGE_ID,
    pagesReply,
} from './testing';

const T = 5_000;
const signal = () => AbortSignal.timeout(T);

function setup(fetch: CommonsFetch) {
    const clock = { now: 1_000_000 };
    const slept: number[] = [];
    const commons = new Commons({
        version: '1.2.3',
        fetch,
        now: () => clock.now,
        sleep: async (ms) => {
            slept.push(ms);
        },
    });
    return { commons, clock, slept };
}

const failureOf = (promise: Promise<unknown>) =>
    promise.then(
        () => {
            throw new Error('expected a failure');
        },
        (err: unknown) => err
    );

describe('searchWords', () => {
    test.each([
        ['T-cell receptor', 't-cell receptor'],
        ["Newton's 2nd law", "newton's 2nd law"],
        ['光合成 (植物)', '光合成 植物'],
        ['insource:/a.*b/', 'insource a. b'],
        ['cat -dog "x y"', 'cat dog x y'],
        ['C++', 'c++'],
        ["dog -'cat' -%x", "dog 'cat' %x"],
        ['?:/', ''],
    ])('%p becomes %p', (query, words) => {
        expect(searchWords(query)).toBe(words);
    });
});

describe('search', () => {
    test('asks for images with an identified request and reads the answer', async () => {
        const upstream = fakeCommons(() =>
            pagesReply(
                [
                    commonsPage({}, { pageid: 2, index: 2 }),
                    commonsPage({}, { pageid: 1, index: 1 }),
                ],
                20
            )
        );
        const { commons } = setup(upstream.fetch);
        const page = await commons.search('calvin', undefined, T);
        expect(page.nextCursor).toBe('20');
        expect(page.images.map((i) => i.pageId)).toEqual([1, 2]);
        expect(page.images[0]).toEqual({
            pageId: 1,
            title: 'Calvin cycle',
            imageUrl: 'https://thumb.wikimedia.org/a/960px-Calvin.png',
            width: 960,
            height: 720,
            credit: {
                provider: 'wikimedia',
                title: 'Calvin cycle',
                author: 'Ada',
                license: 'CC BY-SA 4.0',
                licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
                sourceUrl:
                    'https://commons.wikimedia.org/wiki/File:Calvin_cycle.svg',
            },
        });
        const { url, init } = upstream.calls[0]!;
        expect(url.host).toBe('commons.wikimedia.org');
        expect(url.searchParams.get('gsrsearch')).toBe(
            'calvin filetype:bitmap|drawing'
        );
        expect(init.redirect).toBe('error');
        expect(init.headers).toEqual({
            'User-Agent':
                'Quizaroni/1.2.3 (https://github.com/yusufaf/quizaroni)',
        });
    });

    test('leaves out images it may not use or cannot credit', async () => {
        const pages = [
            commonsPage({ License: 'cc-by-nc-4.0' }),
            commonsPage({ Artist: '' }),
            commonsPage({}, { ns: 0 }),
            commonsPage({}, {}, { thumburl: 'https://evil.example/a.png' }),
            commonsPage({}, {}, { descriptionurl: 'https://evil.example/' }),
            commonsPage({}, { imageinfo: undefined }),
        ];
        const { commons } = setup(fakeCommons(() => pagesReply(pages)).fetch);
        expect(await commons.search('x', undefined, T)).toEqual({ images: [] });
    });

    test('sends AND, OR and NOT as plain words', async () => {
        const upstream = fakeCommons(() => pagesReply([]));
        const { commons } = setup(upstream.fetch);
        await commons.search(searchWords('cat NOT dog'), undefined, T);
        expect(upstream.calls[0]!.url.searchParams.get('gsrsearch')).toBe(
            'cat not dog filetype:bitmap|drawing'
        );
    });

    describe('animated only', () => {
        const gif = (info: Record<string, unknown> = {}, frames?: unknown) =>
            commonsPage(
                {},
                {},
                {
                    width: 800,
                    height: 800,
                    size: 1_000_000,
                    metadata: [{ name: 'frameCount', value: frames ?? 25 }],
                    ...info,
                }
            );

        test('asks for GIFs and their frames, apart from other searches', async () => {
            const upstream = fakeCommons(() => pagesReply([gif()]));
            const { commons } = setup(upstream.fetch);
            await commons.search('heart', undefined, T);
            const page = await commons.search('heart', undefined, T, true);
            expect(page.images).toHaveLength(1);
            expect(upstream.calls).toHaveLength(2);
            const params = upstream.calls[1]!.url.searchParams;
            expect(params.get('gsrsearch')).toBe('heart filemime:image/gif');
            expect(params.get('iiprop')).toBe('url|size|extmetadata|metadata');
        });

        test.each([
            ['a still', gif({}, 1), 0],
            ['no frame count', gif({ metadata: null }), 0],
            ['one that is scaled to a still', gif({ width: 8000 }), 0],
            ['one too large to import', gif({ size: 10_000_001 }), 0],
            ['one too large even scaled', gif({ width: 1200, size: 2e7 }), 0],
            [
                'a large one that scales down',
                gif({ width: 3000, size: 2e7 }),
                1,
            ],
        ])('%s', async (_, page, count) => {
            const { commons } = setup(
                fakeCommons(() => pagesReply([page])).fetch
            );
            const { images } = await commons.search('x', undefined, T, true);
            expect(images).toHaveLength(count);
        });
    });

    test('reads an answer without results', async () => {
        const { commons } = setup(
            fakeCommons(() => Response.json({ batchcomplete: true })).fetch
        );
        expect(await commons.search('x', undefined, T)).toEqual({ images: [] });
    });

    test('shares and caches identical searches for an hour', async () => {
        const upstream = fakeCommons(() => pagesReply([commonsPage()]));
        const { commons, clock } = setup(upstream.fetch);
        await Promise.all([
            commons.search('cell', undefined, T),
            commons.search('cell', '0', T),
        ]);
        expect(upstream.calls).toHaveLength(1);
        await commons.search('cell', '20', T);
        expect(upstream.calls).toHaveLength(2);
        clock.now += 60 * 60 * 1000;
        await commons.search('cell', undefined, T);
        expect(upstream.calls).toHaveLength(3);
    });
});

describe('busy answers', () => {
    test('tries again, and does not cache the failure', async () => {
        const upstream = fakeCommons(
            ...Array.from({ length: 5 }, () => busyReply),
            () => pagesReply([commonsPage()])
        );
        const { commons, slept } = setup(upstream.fetch);
        const page = await commons.search('x', undefined, T);
        expect(page.images).toHaveLength(1);
        expect(slept).toEqual([300, 600, 900, 1200, 1500]);
    });

    test('gives up after six tries, and the next search starts over', async () => {
        const upstream = fakeCommons(busyReply);
        const { commons } = setup(upstream.fetch);
        expect(
            await failureOf(commons.search('x', undefined, T))
        ).toBeInstanceOf(CommonsBusyError);
        expect(upstream.calls).toHaveLength(6);
        await failureOf(commons.search('x', undefined, T));
        expect(upstream.calls).toHaveLength(12);
    });

    test('Retry-After pauses every request until it has passed', async () => {
        const upstream = fakeCommons(
            () =>
                new Response(null, {
                    status: 429,
                    headers: { 'Retry-After': '30' },
                }),
            () => pagesReply([commonsPage()])
        );
        const { commons, clock } = setup(upstream.fetch);
        const first = await failureOf(commons.search('a', undefined, T));
        expect((first as CommonsBusyError).retryAfterSeconds).toBe(30);
        clock.now += 10_000;
        const second = await failureOf(commons.search('b', undefined, T));
        expect((second as CommonsBusyError).retryAfterSeconds).toBe(20);
        expect(upstream.calls).toHaveLength(1);
        clock.now += 20_000;
        await commons.search('b', undefined, T);
        expect(upstream.calls).toHaveLength(2);
    });

    test('a rate limit pauses every request instead of trying again', async () => {
        for (const reply of [
            () => new Response(null, { status: 429 }),
            () => Response.json({ error: { code: 'ratelimited' } }),
        ]) {
            const upstream = fakeCommons(reply);
            const { commons } = setup(upstream.fetch);
            await failureOf(commons.search('a', undefined, T));
            await failureOf(commons.search('b', undefined, T));
            expect(upstream.calls).toHaveLength(1);
        }
    });

    test('says busy when time runs out between tries', async () => {
        const commons = new Commons({
            version: '1',
            fetch: fakeCommons(busyReply).fetch,
        });
        expect(
            await failureOf(commons.search('x', undefined, 50))
        ).toBeInstanceOf(CommonsBusyError);
    });

    test('other failures are not retried', async () => {
        for (const reply of [
            () => new Response(null, { status: 500 }),
            () => new Response('<html>'),
            () => Response.json({ error: { code: 'badvalue' } }),
            () => Promise.reject(new TypeError('redirect')),
        ]) {
            const upstream = fakeCommons(reply);
            const { commons } = setup(upstream.fetch);
            expect(
                await failureOf(commons.search('x', undefined, T))
            ).toBeInstanceOf(CommonsError);
            expect(upstream.calls).toHaveLength(1);
        }
    });
});

describe('limits', () => {
    test('stays under 180 requests a minute, retries included', async () => {
        const upstream = fakeCommons(() => pagesReply([commonsPage()]));
        const { commons, clock, slept } = setup(upstream.fetch);
        for (let i = 0; i < 180; i++) await commons.lookup(PAGE_ID, signal());
        const err = await failureOf(commons.lookup(PAGE_ID, signal()));
        expect((err as CommonsBusyError).retryAfterSeconds).toBe(60);
        expect(upstream.calls).toHaveLength(180);
        // Trying again can't help until the minute has passed.
        expect(slept).toEqual([]);
        clock.now += 60_000;
        await commons.lookup(PAGE_ID, signal());
        expect(upstream.calls).toHaveLength(181);
    });

    test('keeps a third of the budget for first tries', async () => {
        const upstream = fakeCommons(busyReply);
        const { commons } = setup(upstream.fetch);
        for (let i = 0; i < 30; i++) {
            await failureOf(commons.lookup(PAGE_ID, signal()));
        }
        // 20 lookups used six tries each, the other 10 only one.
        expect(upstream.calls).toHaveLength(130);
    });

    test('runs three at once and refuses beyond the queue', async () => {
        let open: () => void = () => {};
        const gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        const upstream = fakeCommons(async () => {
            await gate;
            return pagesReply([commonsPage()]);
        });
        const { commons } = setup(upstream.fetch);
        const leaving = new AbortController();
        const running = Array.from({ length: 22 }, () =>
            commons.lookup(PAGE_ID, signal())
        );
        const left = failureOf(commons.lookup(PAGE_ID, leaving.signal));
        await Bun.sleep(1);
        expect(upstream.calls).toHaveLength(3);
        expect(
            await failureOf(commons.lookup(PAGE_ID, signal()))
        ).toBeInstanceOf(CommonsBusyError);
        leaving.abort();
        await left;
        open();
        await Promise.all(running);
        expect(upstream.calls).toHaveLength(22);
        // Every slot was given back.
        await commons.lookup(PAGE_ID, signal());
    });

    test('a search stops at its deadline', async () => {
        const upstream = fakeCommons(
            (_url, init) =>
                new Promise((_resolve, reject) => {
                    init.signal!.addEventListener('abort', () =>
                        reject(init.signal!.reason)
                    );
                })
        );
        const { commons } = setup(upstream.fetch);
        const err = await failureOf(commons.search('x', undefined, 20));
        expect((err as Error).name).toBe('TimeoutError');
    });
});

describe('lookup and download', () => {
    test('does not return another page than the one asked for', async () => {
        const { commons } = setup(
            fakeCommons(() => pagesReply([commonsPage()])).fetch
        );
        expect(await commons.lookup(7, signal())).toBeUndefined();
        expect(await commons.lookup(PAGE_ID, signal())).toBeDefined();
    });

    test('reports a connection lost during a download', async () => {
        const upstream = fakeCommons(
            () => pagesReply([commonsPage()]),
            () =>
                new Response(
                    new ReadableStream({
                        pull: (controller) =>
                            controller.error(new TypeError('reset')),
                    })
                )
        );
        const { commons } = setup(upstream.fetch);
        const image = (await commons.lookup(PAGE_ID, signal()))!;
        expect(
            await failureOf(commons.download(image, signal()))
        ).toBeInstanceOf(CommonsError);
    });

    test('stops a download that is too large', async () => {
        const upstream = fakeCommons(
            () => pagesReply([commonsPage()]),
            () => imageReply(new Uint8Array(10_000_001))
        );
        const { commons } = setup(upstream.fetch);
        const image = (await commons.lookup(PAGE_ID, signal()))!;
        expect(
            await failureOf(commons.download(image, signal()))
        ).toBeInstanceOf(CommonsError);
    });
});

describe('the adult image filter', () => {
    const ADULT = { Categories: 'Erotic photography' };
    const NUDE = { Categories: 'Nude women' };
    const pagesOf = (...labels: Record<string, string>[]) =>
        labels.map((meta, i) =>
            commonsPage(meta, { pageid: i + 1, index: i + 1 })
        );
    const searchOf = (pages: unknown[], animated = false) =>
        setup(fakeCommons(() => pagesReply(pages, 20)).fetch).commons.search(
            'x',
            undefined,
            T,
            animated
        );

    test('asks Commons for the labels it reads', async () => {
        const upstream = fakeCommons(() => pagesReply([commonsPage()]));
        const { commons } = setup(upstream.fetch);
        await commons.search('x', undefined, T);
        await commons.lookup(PAGE_ID, signal());
        for (const { url } of upstream.calls) {
            expect(url.searchParams.get('iiextmetadatafilter')).toContain(
                '|Categories|ImageDescription|ObjectName'
            );
        }
    });

    test('leaves out hidden images and says so', async () => {
        const page = await searchOf(pagesOf({}, ADULT, NUDE));
        expect(page.images.map((i) => i.pageId)).toEqual([1]);
        expect(page.hidden).toBe(true);
        expect(page.nextCursor).toBe('20');
        expect((await searchOf(pagesOf({}))).hidden).toBeUndefined();
    });

    test('says nothing about images it could not show anyway', async () => {
        const page = await searchOf(
            pagesOf({}, { ...ADULT, License: 'cc-by-nc-4.0' })
        );
        expect(page.hidden).toBeUndefined();
    });

    test('hides an image without labels', async () => {
        const page = await searchOf(pagesOf({ Categories: '' }));
        expect(page).toMatchObject({ images: [], hidden: true });
    });

    test('filters animated searches', async () => {
        const gif = commonsPage(
            ADULT,
            {},
            {
                width: 100,
                height: 100,
                size: 1000,
                metadata: [{ name: 'frameCount', value: 9 }],
            }
        );
        const page = await searchOf([gif], true);
        expect(page).toMatchObject({ images: [], hidden: true });
    });

    test('ends a search only when a whole page is sexual', async () => {
        const five = Array.from({ length: 5 }, () => ADULT);
        expect((await searchOf(pagesOf(...five))).nextCursor).toBeUndefined();
        for (const labels of [five.slice(1), [...five, {}], [...five, NUDE]]) {
            expect((await searchOf(pagesOf(...labels))).nextCursor).toBe('20');
        }
    });

    test('lookup refuses what a search hides', async () => {
        const { commons } = setup(
            fakeCommons(() => pagesReply([commonsPage(NUDE)])).fetch
        );
        expect(await commons.lookup(PAGE_ID, signal())).toBeUndefined();
    });
});
