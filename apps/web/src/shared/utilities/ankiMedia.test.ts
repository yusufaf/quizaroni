// @vitest-environment jsdom
import type { CardFileMetadata } from '@quizaroni/shared-types';
import { describe, expect, it } from 'vite-plus/test';
import {
    mediaEntries,
    mp3Bytes,
    packageOf,
    pngBytes,
    proto,
    svgBytes,
    zstd,
} from '../../testing/ankiPackage';
import {
    cardMediaBytes,
    type MediaFile,
    mediaRefs,
    openMedia,
    readMediaList,
    refLabel,
} from './ankiMedia';
import { jsonBytes } from './importSets';
import { randomUUID } from './uuid';

const json = (value: unknown) =>
    new TextEncoder().encode(JSON.stringify(value));

const readBytes = (file: File) =>
    new Promise<Uint8Array>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
            resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
    });

const opened = (result: unknown): MediaFile => {
    expect(result).toBeTypeOf('object');
    return result as MediaFile;
};

const same = (a: Uint8Array, b: Uint8Array) =>
    Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

const FORMATS = ['legacy', 'current'] as const;

describe('mediaRefs', () => {
    it.each([
        ['double quotes', '<img src="a b.png">', ['a b.png']],
        ['single quotes', "<img class='x' src='a.png'/>", ['a.png']],
        ['no quotes', '<img src=a.png>', ['a.png']],
        ['an entity', '<img src="a&amp;b.png">', ['a&b.png']],
        ['an entity in a sound', '[sound:a&amp;b.mp3]', ['a&b.mp3']],
        ['a percent escape', '<img src="a%20b.png">', ['a%20b.png']],
        ['a decomposed name', '<img src="cafe\u0301.png">', ['caf\u00e9.png']],
        ['only data-src', '<img data-src="a.png">', []],
        ['data-src before src', '<img data-src="a" src="b">', ['b']],
        ['an empty src', '<img src="">', []],
        [
            'several, one repeated',
            '[sound:1.mp3]<img src="p.png">[sound:2.mp3][sound:1.mp3]',
            ['1.mp3', 'p.png', '2.mp3'],
        ],
    ])('reads %s', (_name, html, expected) => {
        expect(mediaRefs(html)).toEqual(expected);
    });
});

describe('refLabel', () => {
    it.each([
        ['a.png', 'a.png'],
        [`data:image/png;base64,${'A'.repeat(500)}`, 'image/png'],
        ['https://example.com/pics/cat.jpg?size=2', 'cat.jpg'],
        ['//example.com/', 'example.com'],
        ['x'.repeat(200), 'x'.repeat(80)],
    ])('shortens %s', (ref, label) => {
        expect(refLabel(ref)).toBe(label);
    });
});

describe('readMediaList', () => {
    it('reads a JSON list', async () => {
        const list = await readMediaList(
            json({ 0: 'a.png', 1: 5, 2: 'cafe\u0301.png', 3: 'a.png' })
        );
        expect([...list]).toEqual([
            ['a.png', { entry: '0' }],
            ['caf\u00e9.png', { entry: '2' }],
        ]);
    });

    it('reads a compressed protobuf list', async () => {
        const list = await readMediaList(
            zstd(
                proto([
                    [
                        1,
                        proto([
                            [1, 'a.png'],
                            [2, 70],
                        ]),
                    ],
                    [
                        1,
                        proto([
                            [1, 'b.png'],
                            [255, 9],
                        ]),
                    ],
                ])
            )
        );
        expect(list.get('a.png')).toEqual({ entry: '0', size: 70 });
        expect(list.get('b.png')).toEqual({ entry: '9', size: undefined });
    });

    it('takes __proto__ as a name', async () => {
        const list = await readMediaList(json({ 0: '__proto__' }));
        expect(list.get('__proto__')).toEqual({ entry: '0' });
    });

    it.each([
        ['text', new TextEncoder().encode('nope')],
        ['null', json(null)],
        ['damaged zstd', new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 1, 2])],
    ])('is empty for %s', async (_name, raw) => {
        expect((await readMediaList(raw)).size).toBe(0);
    });

    it('reads a list of 100,000 files without slowing down', async () => {
        const entry = proto([[1, 'a.png']]);
        const raw = zstd(
            proto(Array.from({ length: 100_000 }, () => [1, entry]))
        );
        const start = performance.now();
        await readMediaList(raw);
        expect(performance.now() - start).toBeLessThan(3000);
    });
});

describe.each(FORMATS)('openMedia, %s package', (format) => {
    const open = (
        files: [string, Uint8Array][],
        refs: string[],
        change: (entries: Record<string, Uint8Array>) => void = () => {}
    ) => {
        const entries = mediaEntries(files, format);
        change(entries);
        return openMedia(packageOf(entries), new Set(refs));
    };

    it('reads files back unchanged', async () => {
        const png = pngBytes(700_000);
        const mp3 = mp3Bytes(90);
        const media = await open(
            [
                ['a.png', png],
                ['b.mp3', mp3],
            ],
            ['a.png', 'b.mp3']
        );
        const image = opened(media.get('a.png'));
        expect(image).toMatchObject({
            name: 'a.png',
            contentType: 'image/png',
            size: 700_000,
        });
        const file = await image.read();
        expect(file.name).toBe('a.png');
        expect(file.type).toBe('image/png');
        expect(same(await readBytes(file), png)).toBe(true);
        const audio = opened(media.get('b.mp3'));
        expect(audio.contentType).toBe('audio/mpeg');
        expect(same(await readBytes(await audio.read()), mp3)).toBe(true);
    });

    it('finds percent-encoded and decomposed names', async () => {
        const media = await open(
            [
                ['a b.png', pngBytes()],
                ['cafe\u0301.png', pngBytes()],
            ],
            ['a b.png', 'a%20b.png', 'cafe%CC%81.png', '100%.png']
        );
        expect(opened(media.get('a b.png')).name).toBe('a b.png');
        expect(opened(media.get('a%20b.png')).name).toBe('a b.png');
        expect(opened(media.get('cafe%CC%81.png')).name).toBe('caf\u00e9.png');
        expect(media.get('100%.png')).toBe('missing');
    });

    it('says why a file cannot be used', async () => {
        const media = await open(
            [
                ['fake.png', svgBytes()],
                ['empty.png', new Uint8Array()],
                ['big.png', pngBytes(25_000_001)],
                ['gone.png', pngBytes()],
            ],
            [
                'fake.png',
                'empty.png',
                'big.png',
                'gone.png',
                'unlisted.png',
                'https://example.com/a.png',
                'DATA:image/png;base64,AAAA',
            ],
            (entries) => {
                delete entries['3'];
            }
        );
        expect(Object.fromEntries(media)).toEqual({
            'fake.png': 'unsupported',
            'empty.png': 'empty',
            'big.png': 'tooLarge',
            'gone.png': 'missing',
            'unlisted.png': 'missing',
            'https://example.com/a.png': 'notInPackage',
            'DATA:image/png;base64,AAAA': 'notInPackage',
        });
    });

    it('opens a file larger than a batch', async () => {
        const media = await open(
            [
                ['a.png', pngBytes()],
                ['large.png', pngBytes(17 * 1024 * 1024)],
                ['b.png', pngBytes()],
            ],
            ['a.png', 'large.png', 'b.png']
        );
        ['a.png', 'large.png', 'b.png'].forEach((name) =>
            opened(media.get(name))
        );
    });

    it('treats every file as missing without a list', async () => {
        const media = await open([['a.png', pngBytes()]], ['a.png'], (e) => {
            delete e.media;
        });
        expect(media.get('a.png')).toBe('missing');
    });
});

describe('openMedia, damaged files', () => {
    it('keeps the other files when one entry cannot be unzipped', async () => {
        const bytes = packageOf(
            mediaEntries(
                [
                    ['a.png', pngBytes()],
                    ['bad.png', pngBytes()],
                    ['c.png', pngBytes()],
                ],
                'legacy'
            )
        );
        // Give entry "1" an unknown compression method in the directory.
        const view = new DataView(bytes.buffer, bytes.byteOffset);
        for (let at = 0; at < bytes.length - 46; at++) {
            if (
                view.getUint32(at, true) === 0x02014b50 &&
                view.getUint16(at + 28, true) === 1 &&
                bytes[at + 46] === '1'.charCodeAt(0)
            ) {
                view.setUint16(at + 10, 99, true);
            }
        }
        const media = await openMedia(
            bytes,
            new Set(['a.png', 'bad.png', 'c.png'])
        );
        opened(media.get('a.png'));
        opened(media.get('c.png'));
        expect(media.get('bad.png')).toBe('unreadable');
    });

    it('reports a file that is not zstd, and throws on a cut one', async () => {
        const entries = mediaEntries(
            [
                ['bad.png', pngBytes()],
                ['cut.png', pngBytes(400_000)],
            ],
            'current'
        );
        entries['0'] = pngBytes();
        entries['1'] = (entries['1'] as Uint8Array).slice(0, 300_000);
        const media = await openMedia(
            packageOf(entries),
            new Set(['bad.png', 'cut.png'])
        );
        expect(media.get('bad.png')).toBe('unreadable');
        await expect(opened(media.get('cut.png')).read()).rejects.toThrow();
    });
});

describe('cardMediaBytes', () => {
    it('covers what the server stores for each file', () => {
        const key = `${randomUUID()}/${randomUUID()}`;
        const stored: CardFileMetadata = {
            key,
            name: 'écran.png',
            signedURL: `/api/files/${key}`,
            size: 1234,
            uploadedAt: new Date().toISOString(),
            contentType: 'image/png',
            association: 'definition',
        };
        const file: MediaFile = {
            name: 'écran.png',
            size: 1234,
            contentType: 'image/png',
            read: () => Promise.reject(new Error('unused')),
        };
        const bytes = cardMediaBytes([
            { side: 'definition', file },
            { side: 'definition', file },
        ]);
        expect(bytes).toBeGreaterThanOrEqual(2 * (jsonBytes(stored) + 1));
    });
});
