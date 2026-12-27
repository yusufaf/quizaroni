import { describe, expect, test } from 'bun:test';
import { crc32 } from 'node:zlib';
import { PNG_BYTES } from '../testing/files';
import {
    cornersPng,
    exifTiff,
    jpegExif,
    jpegSegment,
    latin1,
    orientationOnly,
    photoJpeg,
    plainJpeg,
    pngChunk,
    PRIVATE,
    withSegments,
} from '../testing/images';
import { type ImageType, stripImageMetadata } from './strip-metadata';

const JPEG = 'image/jpeg';
const PNG = 'image/png';
const GIF = 'image/gif';
const WEBP = 'image/webp';

const secret = latin1(PRIVATE);
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);

async function pixels(bytes: Uint8Array, autoOrient = true) {
    const image = new Bun.Image(bytes, { autoOrient });
    const png = await image.png().bytes();
    return `${image.width}x${image.height} ${Bun.hash(png)}`;
}

function riffChunk(type: string, body: Uint8Array): Buffer<ArrayBuffer> {
    const chunk = Buffer.alloc(8 + body.length + (body.length % 2));
    chunk.write(type, 0, 'latin1');
    chunk.writeUInt32LE(body.length, 4);
    chunk.set(body, 8);
    return chunk;
}

const webpFile = (...chunks: Uint8Array[]) =>
    riffChunk('RIFF', Buffer.concat([latin1('WEBP'), ...chunks]));

/** Every chunk in a WebP body, read by its sizes. */
function riffChunks(body: Buffer) {
    const chunks: { type: string; body: Buffer }[] = [];
    let at = 0;
    while (at < body.length) {
        const size = body.readUInt32LE(at + 4);
        chunks.push({
            type: body.toString('latin1', at, at + 4),
            body: body.subarray(at + 8, at + 8 + size),
        });
        at += 8 + size + (size % 2);
    }
    expect(at).toBe(body.length);
    return chunks;
}

function webpChunks(file: Buffer) {
    expect(file.readUInt32LE(4)).toBe(file.length - 8);
    return riffChunks(file.subarray(12));
}

const vp8x = (flags: number) =>
    riffChunk('VP8X', Buffer.from([flags, 0, 0, 0, 47, 0, 0, 31, 0, 0]));

async function plainWebp(): Promise<Buffer<ArrayBuffer>> {
    const image = new Bun.Image(cornersPng());
    return Buffer.from(await image.webp({ quality: 90 }).bytes());
}

/** The chunk of a simple WebP that holds the picture. */
const picture = async () => (await plainWebp()).subarray(12);

const EXIF_FLAG = 0x08;
const XMP_FLAG = 0x04;
const ANIMATION_FLAG = 0x02;

const extendedWebp = async (...exif: Buffer[]) =>
    webpFile(
        vp8x(EXIF_FLAG | XMP_FLAG),
        await picture(),
        ...exif.map((tiff) => riffChunk('EXIF', tiff)),
        riffChunk('XMP ', latin1(`<x>${PRIVATE}</x>`))
    );

async function animatedWebp(): Promise<Buffer<ArrayBuffer>> {
    const image = await picture();
    const frameHead = Buffer.alloc(16, 1);
    return webpFile(
        vp8x(ANIMATION_FLAG),
        riffChunk('ANIM', Buffer.alloc(6)),
        riffChunk(
            'ANMF',
            Buffer.concat([
                frameHead,
                image,
                // Odd-sized, so the frame's pad byte has to be right too.
                riffChunk('XMP ', latin1(`${PRIVATE}!!`)),
            ])
        ),
        riffChunk('ANMF', Buffer.concat([frameHead, image]))
    );
}

const pngWith = (...chunks: Uint8Array[]) => {
    const png = cornersPng();
    return Buffer.concat([png.subarray(0, 33), ...chunks, png.subarray(33)]);
};

const taggedPng = () =>
    Buffer.concat([
        pngWith(
            pngChunk('tEXt', latin1(`Author\0${PRIVATE}`)),
            pngChunk('iTXt', latin1(`XML\0\0\0\0\0${PRIVATE}`)),
            pngChunk('eXIf', exifTiff(6))
        ),
        secret,
    ]);

const GIF_START = Buffer.concat([
    latin1('GIF89a'),
    Buffer.from([2, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255]),
]);
const GIF_LOOP = Buffer.concat([
    Buffer.from([0x21, 0xff, 11]),
    latin1('NETSCAPE2.0'),
    Buffer.from([3, 1, 0, 0, 0]),
]);
/** Timing, then a two-pixel picture; `data` is its first data byte. */
const gifFrame = (data: number) =>
    Buffer.concat([
        Buffer.from('21f904000a000000', 'hex'),
        Buffer.from('2c000000000200010000', 'hex'),
        Buffer.from([2, 2, data, 0x0a, 0]),
    ]);
const GIF_END = Buffer.from([0x3b]);
const GIF_COMMENT = Buffer.concat([
    Buffer.from([0x21, 0xfe, PRIVATE.length]),
    secret,
    Buffer.from([0]),
]);
const GIF_XMP = Buffer.concat([
    Buffer.from([0x21, 0xff, 11]),
    latin1('XMP DataXMP'),
    Buffer.from([PRIVATE.length]),
    secret,
    Buffer.from([0]),
]);

const plainGif = () =>
    Buffer.concat([
        GIF_START,
        GIF_LOOP,
        gifFrame(0x44),
        gifFrame(0x4c),
        GIF_END,
    ]);
const taggedGif = () =>
    Buffer.concat([
        GIF_START,
        GIF_COMMENT,
        GIF_LOOP,
        gifFrame(0x44),
        GIF_XMP,
        gifFrame(0x4c),
        GIF_END,
        secret,
    ]);

describe('JPEG', () => {
    test('loses everything private and still shows upright', async () => {
        const photo = await photoJpeg();
        expect(photo.includes(secret)).toBe(true);
        const clean = stripImageMetadata(photo, JPEG);
        expect(clean.includes(secret)).toBe(false);
        expect(clean).toEqual(
            withSegments(await plainJpeg(), jpegExif(orientationOnly(6)))
        );
        expect(await pixels(clean)).toBe(await pixels(photo));
        expect(await pixels(clean)).not.toBe(await pixels(clean, false));
    });

    test('reads a little-endian orientation', async () => {
        const clean = stripImageMetadata(
            await photoJpeg(exifTiff(8, true)),
            JPEG
        );
        expect(clean).toEqual(
            withSegments(await plainJpeg(), jpegExif(orientationOnly(8)))
        );
    });

    test.each([[1], [undefined], [9]])(
        'orientation %p leaves no EXIF',
        async (orientation) => {
            const photo = await photoJpeg(exifTiff(orientation));
            expect(stripImageMetadata(photo, JPEG)).toEqual(await plainJpeg());
        }
    );

    test('only the first EXIF block sets the orientation', async () => {
        const twice = async (first: number, second: number) =>
            withSegments(
                await plainJpeg(),
                jpegExif(exifTiff(first)),
                jpegExif(exifTiff(second))
            );
        const upright = await twice(1, 6);
        expect(stripImageMetadata(upright, JPEG)).toEqual(await plainJpeg());
        expect(await pixels(await plainJpeg())).toBe(await pixels(upright));
        expect(stripImageMetadata(await twice(6, 1), JPEG)).toEqual(
            withSegments(await plainJpeg(), jpegExif(orientationOnly(6)))
        );
    });

    test('keeps the colour profile and the Adobe segment', async () => {
        const jpeg = withSegments(
            await plainJpeg(),
            jpegSegment(0xe2, latin1('ICC_PROFILE\0\x01\x01profile')),
            jpegSegment(0xee, latin1('Adobe\0\x64\0\0\0\0\x01'))
        );
        expect(stripImageMetadata(jpeg, JPEG)).toEqual(jpeg);
    });

    test('drops the thumbnail inside a JFIF segment', () => {
        const jfif = (size: number, thumbnail: Buffer) =>
            Buffer.concat([
                Buffer.from([0xff, 0xd8]),
                jpegSegment(
                    0xe0,
                    Buffer.concat([
                        latin1('JFIF\0\x01\x01\0\0\x01\0\x01'),
                        Buffer.from([size, size]),
                        thumbnail,
                    ])
                ),
                Buffer.from([0xff, 0xd9]),
            ]);
        expect(stripImageMetadata(jfif(2, Buffer.alloc(12, 7)), JPEG)).toEqual(
            jfif(0, Buffer.alloc(0))
        );
    });

    test('keeps every scan of a progressive photo', async () => {
        const jpeg = await plainJpeg(true);
        const photo = withSegments(jpeg, jpegExif(exifTiff()));
        expect(stripImageMetadata(photo, JPEG)).toEqual(jpeg);
    });
});

describe('PNG', () => {
    test('keeps only the picture and its orientation', () => {
        const clean = stripImageMetadata(taggedPng(), PNG);
        expect(clean).toEqual(pngWith(pngChunk('eXIf', orientationOnly(6))));
        const at = clean.indexOf('eXIf', 0, 'latin1');
        expect(clean.readUInt32BE(at - 4)).toBe(26);
        expect(clean.readUInt32BE(at + 30)).toBe(
            crc32(clean.subarray(at, at + 30))
        );
    });

    test('keeps the colour profile and animation frames', () => {
        const png = pngWith(
            pngChunk('iCCP', latin1('name\0\0profile')),
            pngChunk('acTL', Buffer.from([0, 0, 0, 2, 0, 0, 0, 0])),
            pngChunk('fcTL', Buffer.alloc(26, 1)),
            pngChunk('fdAT', Buffer.alloc(9, 2))
        );
        expect(stripImageMetadata(png, PNG)).toEqual(png);
    });

    test('only the first EXIF block sets the orientation', () => {
        const twice = (first: number, second: number) =>
            pngWith(
                pngChunk('eXIf', exifTiff(first)),
                pngChunk('eXIf', exifTiff(second))
            );
        expect(stripImageMetadata(twice(1, 6), PNG)).toEqual(cornersPng());
        expect(stripImageMetadata(twice(6, 1), PNG)).toEqual(
            pngWith(pngChunk('eXIf', orientationOnly(6)))
        );
    });
});

describe('WebP', () => {
    test('keeps only the picture and its orientation', async () => {
        const photo = await extendedWebp(exifTiff(6));
        const clean = stripImageMetadata(photo, WEBP);
        expect(clean).toEqual(
            webpFile(
                vp8x(EXIF_FLAG),
                await picture(),
                riffChunk('EXIF', orientationOnly(6))
            )
        );
        expect(await pixels(clean)).toBe(await pixels(photo));
    });

    test('has no EXIF or XMP flag once both are gone', async () => {
        expect(stripImageMetadata(await extendedWebp(), WEBP)).toEqual(
            webpFile(vp8x(0), await picture())
        );
    });

    test('only the first EXIF block sets the orientation', async () => {
        const clean = async (first: number, second: number) =>
            webpChunks(
                stripImageMetadata(
                    await extendedWebp(exifTiff(first), exifTiff(second)),
                    WEBP
                )
            );
        expect((await clean(1, 6)).some((c) => c.type === 'EXIF')).toBe(false);
        expect((await clean(6, 1)).at(-1)).toEqual({
            type: 'EXIF',
            body: orientationOnly(6),
        });
    });

    test('drops metadata inside a frame and keeps every frame', async () => {
        const animated = await animatedWebp();
        const clean = stripImageMetadata(animated, WEBP);
        expect(clean.includes(secret)).toBe(false);
        const chunks = webpChunks(clean);
        expect(chunks.map((c) => c.type)).toEqual([
            'VP8X',
            'ANIM',
            'ANMF',
            'ANMF',
        ]);
        const [image] = riffChunks(await picture());
        for (const frame of chunks.slice(2)) {
            expect(frame.body.subarray(0, 16)).toEqual(Buffer.alloc(16, 1));
            expect(riffChunks(frame.body.subarray(16))).toEqual([image!]);
        }
    });

    test('drops bytes after the end', async () => {
        const webp = await plainWebp();
        expect(stripImageMetadata(Buffer.concat([webp, secret]), WEBP)).toEqual(
            webp
        );
    });
});

describe('GIF', () => {
    test('drops comments and XMP, and keeps the loop and every frame', () => {
        expect(stripImageMetadata(taggedGif(), GIF)).toEqual(plainGif());
    });

    test('keeps a colour profile and drops text viewers never show', () => {
        const extension = (label: number, head: Buffer) =>
            Buffer.concat([
                Buffer.from([0x21, label, head.length]),
                head,
                Buffer.from([secret.length]),
                secret,
                Buffer.from([0]),
            ]);
        const profile = extension(0xff, latin1('ICCRGBG1012'));
        const plainText = extension(0x01, Buffer.alloc(12));
        const gif = (...extensions: Buffer[]) =>
            Buffer.concat([GIF_START, ...extensions, gifFrame(0x44), GIF_END]);
        expect(stripImageMetadata(gif(profile, plainText), GIF)).toEqual(
            gif(profile)
        );
    });

    test('a cut-off picture keeps the part that arrived', () => {
        const cut = plainGif().subarray(0, -3);
        // One data byte is left, so its block says one, then ends.
        expect(stripImageMetadata(cut, GIF)).toEqual(
            Buffer.concat([
                cut.subarray(0, -2),
                Buffer.from([1, cut.at(-1)!, 0, 0x3b]),
            ])
        );
    });
});

const fixtures: [
    string,
    ImageType,
    () => Buffer | Promise<Buffer<ArrayBuffer>>,
][] = [
    ['JPEG', JPEG, () => photoJpeg()],
    ['PNG', PNG, taggedPng],
    ['WebP', WEBP, () => extendedWebp(exifTiff(6))],
    ['animated WebP', WEBP, animatedWebp],
    ['GIF', GIF, taggedGif],
];

describe('any image', () => {
    test.each<[string, ImageType, () => Uint8Array | Promise<Uint8Array>]>([
        ['JPEG', JPEG, () => plainJpeg()],
        ['PNG', PNG, () => PNG_BYTES],
        ['WebP', WEBP, plainWebp],
        ['GIF', GIF, plainGif],
    ])('a clean %s is unchanged', async (_name, type, make) => {
        const bytes = Buffer.from(await make());
        expect(stripImageMetadata(bytes, type)).toEqual(bytes);
    });

    test.each(fixtures)(
        'a %s cut anywhere is cleaned once and for all',
        async (_name, type, make) => {
            const bytes = await make();
            for (let length = 0; length <= bytes.length; length++) {
                const once = stripImageMetadata(
                    bytes.subarray(0, length),
                    type
                );
                if (once.includes(secret)) {
                    throw new Error(`metadata left at ${length}`);
                }
                if (!stripImageMetadata(once, type).equals(once)) {
                    throw new Error(`a second pass changed ${length}`);
                }
            }
        }
    );

    test.each(fixtures)(
        'random damage to a %s never throws',
        async (_name, type, make) => {
            const bytes = await make();
            // Seeded, so a failure repeats.
            let seed = 713;
            const random = (below: number) => {
                seed = (seed * 48271) % 0x7fffffff;
                return seed % below;
            };
            for (let round = 0; round < 3000; round++) {
                const damaged = Buffer.from(bytes);
                for (let i = 0; i < 4; i++) {
                    damaged[random(damaged.length)] = random(256);
                }
                stripImageMetadata(damaged, type);
            }
        }
    );
});

describe('files built to be slow', () => {
    const SIZE = 25_000_000;
    const repeated = (head: Buffer, unit: Buffer) =>
        Buffer.concat([head, Buffer.alloc(SIZE - head.length, unit)]);
    const riff = (bytes: Buffer) => {
        bytes.write('RIFF', 0, 'latin1');
        bytes.writeUInt32LE(bytes.length - 8, 4);
        bytes.write('WEBP', 8, 'latin1');
        return bytes;
    };
    const nestedFrames = () => {
        const bytes = riff(Buffer.alloc(2_000_000));
        for (let at = 12, i = 0; i < 60_000; i++, at += 24) {
            bytes.write('ANMF', at, 'latin1');
            bytes.writeUInt32LE(bytes.length - at - 8, at + 4);
        }
        return bytes;
    };

    test.each<[string, ImageType, () => Buffer]>([
        ['WebP frames in frames', WEBP, nestedFrames],
        [
            'empty WebP chunks',
            WEBP,
            () => riff(repeated(Buffer.alloc(12), latin1('VP8 \0\0\0\0'))),
        ],
        [
            'empty JPEG segments',
            JPEG,
            () =>
                repeated(
                    Buffer.from([0xff, 0xd8]),
                    Buffer.from([0xff, 0xdd, 0, 2])
                ),
        ],
        [
            'empty GIF extensions',
            GIF,
            () => repeated(GIF_START, Buffer.from([0x21, 0xf9, 0])),
        ],
        [
            'empty PNG chunks',
            PNG,
            () => repeated(PNG_HEAD, latin1('\0\0\0\0IDAT\0\0\0\0')),
        ],
    ])('%s', (_name, type, make) => {
        const bytes = make();
        const start = performance.now();
        stripImageMetadata(bytes, type);
        expect(performance.now() - start).toBeLessThan(2000);
    });
});
