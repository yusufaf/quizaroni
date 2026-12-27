import { crc32 } from 'node:zlib';
import type { SniffedType } from './sniff';

// Removes location, camera details, comments and other hidden data from an
// image without touching the picture: the parts on an allowlist are copied as
// they are and everything else is left out, so a new kind of metadata can't
// slip through. Nothing is decoded or compressed again.

export type ImageType = Extract<SniffedType, `image/${string}`>;

export const isImageType = (type: SniffedType | undefined): type is ImageType =>
    type?.startsWith('image/') ?? false;

/**
 * Never throws, and cleaning a clean image changes nothing. A damaged image
 * comes back as the parts that could be read.
 */
export function stripImageMetadata(
    bytes: Uint8Array,
    type: ImageType
): Buffer<ArrayBuffer> {
    const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    switch (type) {
        case 'image/jpeg':
            return stripJpeg(input);
        case 'image/png':
            return stripPng(input);
        case 'image/gif':
            return stripGif(input);
        case 'image/webp':
            return stripWebp(input);
    }
}

// Room for an orientation block slightly larger than the one it replaces, a
// GIF trailer or a WebP pad byte.
const SLACK = 64;

// One buffer for the whole result: a file can hold millions of tiny parts, and
// a Buffer for each would cost seconds and a gigabyte.
class Output {
    readonly bytes: Buffer<ArrayBuffer>;
    length = 0;

    constructor(private readonly input: Buffer) {
        this.bytes = Buffer.alloc(input.length + SLACK);
    }

    keep(from: number, to: number): void {
        const end = Math.min(to, this.input.length);
        if (end - from > 64) {
            this.input.copy(this.bytes, this.length, from, end);
            this.length += end - from;
            return;
        }
        for (let i = from; i < end; i++) {
            this.bytes[this.length++] = this.input[i]!;
        }
    }

    write(part: Uint8Array): void {
        this.bytes.set(part, this.length);
        this.length += part.length;
    }

    done(): Buffer<ArrayBuffer> {
        return this.bytes.subarray(0, this.length);
    }
}

const latin1 = (text: string) => Buffer.from(text, 'latin1');

// Chunk names are compared as numbers, for the same reason as Output.
const code = (name: string) => latin1(name).readUInt32BE(0);
const codes = (...names: string[]): ReadonlySet<number> =>
    new Set(names.map(code));

const has = (bytes: Buffer, at: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
        if (bytes[at + i] !== text.charCodeAt(i)) return false;
    }
    return true;
};

// Phones store a photo as the sensor saw it and turn it with this EXIF tag, so
// it's the one tag that has to survive. Viewers use the first EXIF block, so
// callers ignore any later one.

const EXIF_ID = 'Exif\0\0';
const ORIENTATION_TAG = 0x0112;
const TYPE_SHORT = 3;

/** The orientation in an EXIF block, unless it's missing or 1 (upright). */
export function readOrientation(exif: Buffer): number | undefined {
    const tiff = has(exif, 0, EXIF_ID) ? exif.subarray(6) : exif;
    if (tiff.length < 8) return undefined;
    const littleEndian = has(tiff, 0, 'II');
    if (!littleEndian && !has(tiff, 0, 'MM')) return undefined;
    const u16 = (at: number) =>
        littleEndian ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at);
    const ifd = littleEndian ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
    if (ifd + 2 > tiff.length) return undefined;
    const count = u16(ifd);
    for (let i = 0; i < count; i++) {
        const at = ifd + 2 + i * 12;
        if (at + 12 > tiff.length) return undefined;
        if (u16(at) !== ORIENTATION_TAG) continue;
        const value = u16(at + 8);
        const valid = u16(at + 2) === TYPE_SHORT && value >= 2 && value <= 8;
        return valid ? value : undefined;
    }
    return undefined;
}

const TIFF_BYTES = 26;

/** An EXIF block that holds the orientation and nothing else. */
function orientationTiff(value: number): Buffer {
    const tiff = Buffer.alloc(TIFF_BYTES);
    tiff.write('MM\0*', 0, 'latin1');
    tiff.writeUInt32BE(8, 4);
    tiff.writeUInt16BE(1, 8);
    tiff.writeUInt16BE(ORIENTATION_TAG, 10);
    tiff.writeUInt16BE(TYPE_SHORT, 12);
    tiff.writeUInt32BE(1, 14);
    tiff.writeUInt16BE(value, 18);
    return tiff;
}

const SOS = 0xda;
const EOI = 0xd9;
const APP0 = 0xe0;
const APP1 = 0xe1;
const APP2 = 0xe2;
const APP14 = 0xee;
const JFIF_BYTES = 16;

const isFrameOrTable = (marker: number) =>
    (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8) ||
    (marker >= SOS && marker <= 0xdd);

function stripJpeg(input: Buffer): Buffer<ArrayBuffer> {
    const out = new Output(input);
    out.keep(0, 2);
    let seenExif = false;
    let at = 2;
    while (at < input.length) {
        if (input[at] !== 0xff) at = input.indexOf(0xff, at);
        if (at === -1 || at + 1 >= input.length) break;
        const marker = input[at + 1]!;
        if (marker === 0xff) {
            at++;
            continue;
        }
        if (marker === EOI) {
            // Anything after the end is another file: a motion photo's video,
            // or a second picture with its own location. That includes the
            // extra layer of an HDR photo, which then shows as a normal one.
            out.keep(at, at + 2);
            break;
        }
        // Stuffed or stray bytes, and markers that have no length.
        if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xd8)) {
            at += 2;
            continue;
        }
        if (at + 4 > input.length) break;
        const length = input.readUInt16BE(at + 2);
        const body = at + 4;
        const end = at + 2 + length;
        if (length < 2 || end > input.length) break;
        if (
            isFrameOrTable(marker) ||
            (marker === APP2 &&
                length >= 14 &&
                has(input, body, 'ICC_PROFILE\0')) ||
            (marker === APP14 && length >= 7 && has(input, body, 'Adobe'))
        ) {
            out.keep(at, end);
        } else if (
            marker === APP0 &&
            length >= JFIF_BYTES &&
            has(input, body, 'JFIF\0')
        ) {
            // Without the thumbnail: its size (two bytes) is set to nothing.
            out.write(Buffer.from([0xff, APP0, 0, JFIF_BYTES]));
            out.keep(body, body + JFIF_BYTES - 4);
            out.write(Buffer.from([0, 0]));
        } else if (
            marker === APP1 &&
            !seenExif &&
            length >= 8 &&
            has(input, body, EXIF_ID)
        ) {
            seenExif = true;
            const orientation = readOrientation(input.subarray(body, end));
            if (orientation) {
                const size = 2 + EXIF_ID.length + TIFF_BYTES;
                out.write(Buffer.from([0xff, APP1, 0, size]));
                out.write(latin1(EXIF_ID));
                out.write(orientationTiff(orientation));
            }
        }
        at = end;
        if (marker === SOS) {
            at = scanEnd(input, end);
            out.keep(end, at);
        }
    }
    return out.done();
}

/** Where the next marker after a scan's compressed data starts. */
function scanEnd(input: Buffer, from: number): number {
    let at = from;
    for (;;) {
        if (input[at] !== 0xff) at = input.indexOf(0xff, at);
        if (at === -1 || at + 1 >= input.length) return input.length;
        const next = input[at + 1]!;
        if (next === 0xff) at++;
        else if (next < 0xc0 || (next >= 0xd0 && next <= 0xd7)) at += 2;
        else return at;
    }
}

// The picture, its colours and its animation.
const PNG_CHUNKS = codes(
    'IHDR',
    'PLTE',
    'IDAT',
    'IEND',
    'tRNS',
    'bKGD',
    'hIST',
    'pHYs',
    'cHRM',
    'gAMA',
    'iCCP',
    'sBIT',
    'sRGB',
    'cICP',
    'mDCV',
    'cLLI',
    'mDCv',
    'cLLi',
    'acTL',
    'fcTL',
    'fdAT'
);
const PNG_EXIF = code('eXIf');
const PNG_END = code('IEND');

function stripPng(input: Buffer): Buffer<ArrayBuffer> {
    const out = new Output(input);
    out.keep(0, 8);
    let seenExif = false;
    let at = 8;
    while (at + 8 <= input.length) {
        const end = at + 12 + input.readUInt32BE(at);
        const type = input.readUInt32BE(at + 4);
        if (PNG_CHUNKS.has(type)) {
            out.keep(at, end);
        } else if (type === PNG_EXIF && !seenExif && end <= input.length) {
            seenExif = true;
            const orientation = readOrientation(
                input.subarray(at + 8, end - 4)
            );
            if (orientation) {
                const chunk = Buffer.alloc(12 + TIFF_BYTES);
                chunk.writeUInt32BE(TIFF_BYTES, 0);
                chunk.writeUInt32BE(PNG_EXIF, 4);
                orientationTiff(orientation).copy(chunk, 8);
                const crcAt = 8 + TIFF_BYTES;
                chunk.writeUInt32BE(crc32(chunk.subarray(4, crcAt)), crcAt);
                out.write(chunk);
            }
        }
        if (type === PNG_END) break;
        at = end;
    }
    return out.done();
}

const GIF_IMAGE = 0x2c;
const GIF_EXTENSION = 0x21;
const GIF_BLOCKS_END = Buffer.from([0]);
const GIF_TRAILER = Buffer.from([0x3b]);

const gifTableBytes = (flags: number) =>
    flags & 0x80 ? 3 << ((flags & 7) + 1) : 0;

/** Timing and transparency, how often an animation loops, and its colours. */
function keepsGifExtension(input: Buffer, at: number): boolean {
    const label = input[at + 1];
    if (label === 0xf9) return true;
    return (
        label === 0xff &&
        input[at + 2] === 11 &&
        (has(input, at + 3, 'NETSCAPE2.0') ||
            has(input, at + 3, 'ANIMEXTS1.0') ||
            has(input, at + 3, 'ICCRGBG1012'))
    );
}

function stripGif(input: Buffer): Buffer<ArrayBuffer> {
    const out = new Output(input);
    let at = 13 + gifTableBytes(input[10] ?? 0);
    out.keep(0, at);
    // Cut off inside the header or colour table: there is no image to end.
    if (at > input.length) return out.done();
    while (at < input.length) {
        let blocks: number;
        let keep = true;
        if (input[at] === GIF_IMAGE) {
            blocks = at + 11 + gifTableBytes(input[at + 9] ?? 0);
        } else if (input[at] === GIF_EXTENSION) {
            blocks = at + 2;
            keep = keepsGifExtension(input, at);
        } else {
            break;
        }
        if (blocks > input.length) break;
        let last = blocks;
        let end = blocks;
        while (end < input.length && input[end] !== 0) {
            last = end;
            end += input[end]! + 1;
        }
        if (keep) {
            out.keep(at, end);
            if (end > input.length) {
                // Cut off inside a data block: shorten it to what is there, so
                // the trailer isn't read as image data.
                const left = input.length - last - 1;
                if (left > 0) out.bytes[out.length - left - 1] = left;
                else out.length--;
            }
            out.write(GIF_BLOCKS_END);
        }
        at = end + 1;
    }
    out.write(GIF_TRAILER);
    return out.done();
}

const WEBP_FRAME_CHUNKS = codes('VP8 ', 'VP8L', 'ALPH');
const WEBP_CHUNKS = codes(
    'VP8X',
    'VP8 ',
    'VP8L',
    'ALPH',
    'ANIM',
    'ANMF',
    'ICCP'
);
const WEBP_VP8X = code('VP8X');
const WEBP_FRAME = code('ANMF');
const WEBP_EXIF = code('EXIF');
const WEBP_EXIF_FLAG = 0x08;
const WEBP_XMP_FLAG = 0x04;

/** Fills in the size of the chunk that starts at `start`, and pads it. */
function endWebpChunk(out: Output, start: number): void {
    const size = out.length - start - 8;
    out.bytes.writeUInt32LE(size, start + 4);
    if (size % 2) out.bytes[out.length++] = 0;
}

/** Copies the allowed chunks and returns the orientation found on the way. */
function copyWebpChunks(
    input: Buffer,
    from: number,
    to: number,
    allowed: ReadonlySet<number>,
    out: Output
): number | undefined {
    let orientation: number | undefined;
    let seenExif = false;
    let at = from;
    while (at + 8 <= to) {
        const type = input.readUInt32BE(at);
        const size = input.readUInt32LE(at + 4);
        const end = Math.min(at + 8 + size, to);
        if (allowed.has(type)) {
            const start = out.length;
            if (type === WEBP_FRAME) {
                // Frames can't hold frames, so this goes one level deep.
                const frame = Math.min(at + 24, end);
                out.keep(at, frame);
                copyWebpChunks(input, frame, end, WEBP_FRAME_CHUNKS, out);
            } else {
                out.keep(at, end);
            }
            endWebpChunk(out, start);
        } else if (type === WEBP_EXIF && !seenExif) {
            seenExif = true;
            orientation = readOrientation(input.subarray(at + 8, end));
        }
        at += 8 + size + (size % 2);
    }
    return orientation;
}

function stripWebp(input: Buffer): Buffer<ArrayBuffer> {
    const out = new Output(input);
    out.keep(0, 12);
    if (input.length < 12) return out.done();
    const to = Math.min(8 + input.readUInt32LE(4), input.length);
    const orientation = copyWebpChunks(input, 12, to, WEBP_CHUNKS, out);
    const flagsAt = 20;
    // Only the extended format has flags, and only it can hold EXIF.
    if (out.length > flagsAt && out.bytes.readUInt32BE(12) === WEBP_VP8X) {
        const flags = out.bytes[flagsAt]! & ~(WEBP_EXIF_FLAG | WEBP_XMP_FLAG);
        out.bytes[flagsAt] = flags | (orientation ? WEBP_EXIF_FLAG : 0);
        if (orientation) {
            const start = out.length;
            out.write(latin1('EXIF\0\0\0\0'));
            out.write(orientationTiff(orientation));
            endWebpChunk(out, start);
        }
    }
    endWebpChunk(out, 0);
    return out.done();
}
