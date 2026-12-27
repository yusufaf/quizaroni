import { crc32, deflateSync } from 'node:zlib';

// Test helpers only: images carrying the metadata a phone or an editor adds.

/** In every metadata field below, so a test can search for it. */
export const PRIVATE = 'PRIVATE';

export const latin1 = (text: string) => Buffer.from(text, 'latin1');

/** A TIFF block with a camera make and GPS, and an orientation if given. */
export function exifTiff(
    orientation?: number,
    littleEndian = false
): Buffer<ArrayBuffer> {
    const make = latin1(`${PRIVATE}-camera\0`);
    const entries = orientation === undefined ? 2 : 3;
    const gpsAt = 8 + 2 + entries * 12 + 4;
    const makeAt = gpsAt + 2 + 12 + 4;
    const tiff = Buffer.alloc(makeAt + make.length);
    const u16 = (value: number, at: number) =>
        littleEndian
            ? tiff.writeUInt16LE(value, at)
            : tiff.writeUInt16BE(value, at);
    const u32 = (value: number, at: number) =>
        littleEndian
            ? tiff.writeUInt32LE(value, at)
            : tiff.writeUInt32BE(value, at);
    const entry = (at: number, tag: number, type: number, count: number) => {
        u16(tag, at);
        u16(type, at + 2);
        u32(count, at + 4);
        return at + 8;
    };
    tiff.write(littleEndian ? 'II' : 'MM', 0, 'latin1');
    u16(42, 2);
    u32(8, 4);
    u16(entries, 8);
    let at = 10;
    u32(makeAt, entry(at, 0x010f, 2, make.length));
    at += 12;
    if (orientation !== undefined) {
        u16(orientation, entry(at, 0x0112, 3, 1));
        at += 12;
    }
    u32(gpsAt, entry(at, 0x8825, 4, 1));
    u16(1, gpsAt);
    tiff.write('N', entry(gpsAt + 2, 0x0001, 2, 2), 'latin1');
    make.copy(tiff, makeAt);
    return tiff;
}

/** The block that keeps a photo upright, and nothing else. */
export function orientationOnly(value: number): Buffer<ArrayBuffer> {
    const tiff = Buffer.from(
        '4d4d002a00000008' +
            '0001' +
            '0112000300000001' +
            '00000000' +
            '00000000',
        'hex'
    );
    tiff[19] = value;
    return tiff;
}

export const jpegSegment = (marker: number, body: Uint8Array) =>
    Buffer.concat([
        Buffer.from([0xff, marker, (body.length + 2) >> 8, body.length + 2]),
        body,
    ]);

export const jpegExif = (tiff: Uint8Array) =>
    jpegSegment(0xe1, Buffer.concat([latin1('Exif\0\0'), tiff]));

export function pngChunk(type: string, body: Uint8Array): Buffer<ArrayBuffer> {
    const chunk = Buffer.alloc(body.length + 12);
    chunk.writeUInt32BE(body.length, 0);
    chunk.write(type, 4, 'latin1');
    chunk.set(body, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
    return chunk;
}

/** 48x32 with a different colour in each corner, so any turn shows. */
export function cornersPng(): Buffer<ArrayBuffer> {
    const [width, height] = [48, 32];
    const rows = Buffer.alloc((width * 3 + 1) * height);
    let at = 0;
    for (let y = 0; y < height; y++) {
        at++;
        for (let x = 0; x < width; x++) {
            rows[at++] = x < width / 2 ? 230 : 20;
            rows[at++] = y < height / 2 ? 230 : 20;
            rows[at++] = 90;
        }
    }
    const header = Buffer.from('00000000000000000802000000', 'hex');
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', header),
        pngChunk('IDAT', deflateSync(rows)),
        pngChunk('IEND', new Uint8Array()),
    ]);
}

export async function plainJpeg(
    progressive = false
): Promise<Buffer<ArrayBuffer>> {
    const image = new Bun.Image(cornersPng());
    return Buffer.from(await image.jpeg({ quality: 90, progressive }).bytes());
}

/** Adds segments right after a JPEG's start marker. */
export const withSegments = (jpeg: Buffer, ...segments: Uint8Array[]) =>
    Buffer.concat([jpeg.subarray(0, 2), ...segments, jpeg.subarray(2)]);

/** A phone photo: stored sideways, with GPS, XMP, a comment and extra data. */
export async function photoJpeg(
    tiff = exifTiff(6)
): Promise<Buffer<ArrayBuffer>> {
    return Buffer.concat([
        withSegments(
            await plainJpeg(),
            jpegExif(tiff),
            jpegSegment(
                0xe1,
                latin1(`http://ns.adobe.com/xap/1.0/\0<x>${PRIVATE}</x>`)
            ),
            jpegSegment(0xfe, latin1(`${PRIVATE} comment`))
        ),
        latin1(`${PRIVATE} motion video`),
    ]);
}
