import { describe, expect, test } from 'bun:test';
import {
    animatedWebp,
    cornersPng,
    exifTiff,
    extendedWebp,
    GIF_END,
    GIF_START,
    gifFrame,
    hugePng,
    jpegExif,
    jpegSegment,
    latin1,
    photoJpeg,
    plainGif,
    plainJpeg,
    plainWebp,
    pngChunk,
    pngWith,
    riffChunk,
    taggedGif,
    taggedPng,
    webpFile,
    withSegments,
} from '../testing/images';
import { comparePictures } from './same-picture';
import { type ImageType, stripImageMetadata } from './strip-metadata';

const JPEG = 'image/jpeg';
const PNG = 'image/png';
const GIF = 'image/gif';
const WEBP = 'image/webp';

type Make = () => Buffer | Promise<Buffer>;

/** The same bytes with the one at `at` changed. */
function changed(bytes: Buffer, at: number): Buffer {
    const copy = Buffer.from(bytes);
    copy[at]! ^= 1;
    return copy;
}

const animatedPng = (frames: number) =>
    pngWith(
        pngChunk('acTL', Buffer.from([0, 0, 0, 2, 0, 0, 0, 0])),
        ...Array.from({ length: frames }, (_, i) =>
            pngChunk('fdAT', Buffer.alloc(9, i))
        ),
        pngChunk('tEXt', latin1('Author\0me'))
    );

// Not valid, because only the extended format holds EXIF, but it opens.
const simpleWebpWithExif = async () =>
    webpFile(
        (await plainWebp()).subarray(12),
        riffChunk('EXIF', exifTiff(6))
    );

describe('a cleaned image looks the same', () => {
    test.each<[string, ImageType, Make]>([
        ['photo', JPEG, () => photoJpeg()],
        ['PNG', PNG, taggedPng],
        ['WebP', WEBP, () => extendedWebp(exifTiff(6))],
        ['WebP with EXIF it cannot hold', WEBP, simpleWebpWithExif],
        ['animated WebP', WEBP, animatedWebp],
        ['animated PNG', PNG, () => animatedPng(2)],
        ['animated GIF', GIF, taggedGif],
        [
            'GIF cut off in its last picture',
            GIF,
            () => taggedGif().subarray(0, taggedGif().lastIndexOf(0x4c) + 1),
        ],
        ['PNG too large to decode', PNG, hugePng],
    ])('%s', async (_name, type, make) => {
        const before = await make();
        const after = stripImageMetadata(before, type);
        expect(after.equals(before)).toBe(false);
        expect(await comparePictures(before, after, type)).toBe('same');
    });
});

describe('a changed image is noticed', () => {
    test.each<[string, ImageType, Make, Make]>([
        [
            'second GIF frame',
            GIF,
            plainGif,
            () => changed(plainGif(), plainGif().lastIndexOf(0x4c)),
        ],
        [
            'GIF without its loop',
            GIF,
            plainGif,
            () =>
                Buffer.concat([
                    GIF_START,
                    gifFrame(0x44),
                    gifFrame(0x4c),
                    GIF_END,
                ]),
        ],
        [
            'GIF without its colour profile',
            GIF,
            () =>
                Buffer.concat([
                    GIF_START,
                    Buffer.from([0x21, 0xff, 11]),
                    latin1('ICCRGBG1012'),
                    Buffer.from([1, 7, 0]),
                    gifFrame(0x44),
                    GIF_END,
                ]),
            () => Buffer.concat([GIF_START, gifFrame(0x44), GIF_END]),
        ],
        [
            'second WebP frame',
            WEBP,
            animatedWebp,
            async () => {
                const webp = await animatedWebp();
                return changed(webp, webp.length - 9);
            },
        ],
        [
            'missing PNG frame',
            PNG,
            () => animatedPng(2),
            () => animatedPng(1),
        ],
        [
            'one byte of a photo',
            JPEG,
            () => plainJpeg(),
            async () => {
                const jpeg = await plainJpeg();
                return changed(jpeg, jpeg.length - 20);
            },
        ],
        [
            'turned photo',
            JPEG,
            async () => withSegments(await plainJpeg(), jpegExif(exifTiff(6))),
            () => plainJpeg(),
        ],
        [
            'turned PNG',
            PNG,
            () => pngWith(pngChunk('eXIf', exifTiff(6))),
            cornersPng,
        ],
        [
            'turned WebP',
            WEBP,
            () => extendedWebp(exifTiff(6)),
            () => extendedWebp(),
        ],
        [
            'photo without its colour profile',
            JPEG,
            async () =>
                withSegments(
                    await plainJpeg(),
                    jpegSegment(0xe2, latin1('ICC_PROFILE\0\x01\x01profile'))
                ),
            () => plainJpeg(),
        ],
        [
            'one byte of a PNG too large to decode',
            PNG,
            hugePng,
            () => changed(hugePng(), 200_000),
        ],
    ])('%s', async (_name, type, before, after) => {
        expect(await comparePictures(await before(), await after(), type)).toBe(
            'different'
        );
    });
});

test('an image that never opened is unreadable', async () => {
    const junk = Buffer.concat([
        cornersPng().subarray(0, 33),
        latin1('nothing a decoder understands'),
    ]);
    expect(await comparePictures(junk, junk, PNG)).toBe('unreadable');
});
