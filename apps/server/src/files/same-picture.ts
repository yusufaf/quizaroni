import { type ImageType, readOrientation } from './strip-metadata';

// Checks the cleaner's work before a stored image is replaced for good. It
// reads the files with its own code on purpose: sharing the cleaner's would
// repeat the cleaner's mistakes.

/** `unreadable`: the original can't be decoded, so nothing can be said. */
export type Comparison = 'same' | 'different' | 'unreadable';

// This and the garbage collection after each decode keep clean-photos under
// about 400 MB. In a larger image only the compressed data is compared.
const MAX_DECODED_PIXELS = 16_000_000;

/** Whether a cleaned image still looks the same as the original. */
export async function comparePictures(
    before: Buffer,
    after: Buffer,
    type: ImageType
): Promise<Comparison> {
    const parts = drawnParts(before, type);
    if (drawnParts(after, type).hash !== parts.hash) return 'different';
    // Bun.Image sees the first frame of an animation at most.
    if (parts.animated) return 'same';
    let pixels: string;
    try {
        pixels = await decodedHash(before, type);
    } catch (err) {
        const { code } = err as { code?: string };
        return code === 'ERR_IMAGE_TOO_MANY_PIXELS' ? 'same' : 'unreadable';
    }
    try {
        const same = (await decodedHash(after, type)) === pixels;
        return same ? 'same' : 'different';
    } catch {
        return 'different';
    }
}

async function decodedHash(bytes: Buffer, type: ImageType): Promise<string> {
    try {
        return await encodeAndHash(bytes, type);
    } finally {
        // Otherwise this output is still in memory during the next decode.
        Bun.gc(true);
    }
}

async function encodeAndHash(bytes: Buffer, type: ImageType): Promise<string> {
    const image = new Bun.Image(bytes, { maxPixels: MAX_DECODED_PIXELS });
    const encoded =
        type === 'image/jpeg'
            ? image.jpeg({ quality: 100 })
            : image.png({ compressionLevel: 0 });
    return Bun.SHA256.hash(await encoded.bytes(), 'hex');
}

type Hasher = Bun.CryptoHasher;
/** Adds the parts that decide how the picture looks, and says what it found. */
type Walker = (
    bytes: Buffer,
    hash: Hasher
) => { animated: boolean; orientation?: number };

function drawnParts(bytes: Buffer, type: ImageType) {
    const hash = new Bun.CryptoHasher('sha256');
    const { animated, orientation = 1 } = WALKERS[type](bytes, hash);
    hash.update(`orientation ${orientation}`);
    return { hash: hash.digest('hex'), animated };
}

const WALKERS: Record<ImageType, Walker> = {
    'image/jpeg': walkJpeg,
    'image/png': walkPng,
    'image/webp': walkWebp,
    'image/gif': walkGif,
};

const text = (bytes: Buffer, at: number, length: number) =>
    bytes.toString('latin1', at, at + length);

/** Viewers use the first EXIF block only. */
class FirstExif {
    orientation: number | undefined;
    private seen = false;

    read(exif: Buffer): void {
        if (!this.seen) this.orientation = readOrientation(exif);
        this.seen = true;
    }
}

function walkJpeg(bytes: Buffer, hash: Hasher) {
    const exif = new FirstExif();
    let at = 2;
    while (at + 4 <= bytes.length) {
        const marker = bytes[at + 1]!;
        if (bytes[at] !== 0xff || marker === 0xff) {
            at++;
            continue;
        }
        if (marker === 0xd9) break;
        if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xd8)) {
            at += 2;
            continue;
        }
        const end = at + 2 + bytes.readUInt16BE(at + 2);
        if (end < at + 4 || end > bytes.length) break;
        const id = text(bytes, at + 4, 12);
        const frame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8;
        const table = marker >= 0xda && marker <= 0xdd;
        const adobe = marker === 0xee && id.startsWith('Adobe');
        const profile = marker === 0xe2 && id === 'ICC_PROFILE\0';
        if (frame || table || adobe || profile) {
            hash.update(bytes.subarray(at, end));
        } else if (marker === 0xe1 && id.startsWith('Exif\0\0')) {
            exif.read(bytes.subarray(at + 4, end));
        }
        at = end;
        if (marker === 0xda) {
            at = nextMarker(bytes, end);
            hash.update(bytes.subarray(end, at));
        }
    }
    return { animated: false, orientation: exif.orientation };
}

/** Where a scan's compressed data ends. */
function nextMarker(bytes: Buffer, from: number): number {
    let at = bytes.indexOf(0xff, from);
    while (at !== -1 && at + 1 < bytes.length) {
        const next = bytes[at + 1]!;
        const inData = next < 0xc0 || (next >= 0xd0 && next <= 0xd7);
        if (next !== 0xff && !inData) return at;
        at = bytes.indexOf(0xff, inData ? at + 2 : at + 1);
    }
    return bytes.length;
}

const PNG_DRAWN = new Set([
    'IHDR',
    'PLTE',
    'tRNS',
    'IDAT',
    'acTL',
    'fcTL',
    'fdAT',
    'iCCP',
    'sRGB',
    'gAMA',
    'cHRM',
    'cICP',
]);

function walkPng(bytes: Buffer, hash: Hasher) {
    const exif = new FirstExif();
    let animated = false;
    let at = 8;
    while (at + 8 <= bytes.length) {
        const size = bytes.readUInt32BE(at);
        const name = text(bytes, at + 4, 4);
        const body = bytes.subarray(at + 8, at + 8 + size);
        if (PNG_DRAWN.has(name)) hash.update(name).update(body);
        if (name === 'eXIf') exif.read(body);
        if (name === 'acTL') animated = true;
        if (name === 'IEND') break;
        at += 12 + size;
    }
    return { animated, orientation: exif.orientation };
}

const WEBP_DRAWN = new Set(['VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ICCP']);
const WEBP_FRAME_HEAD = 16;

function walkWebp(bytes: Buffer, hash: Hasher) {
    if (bytes.length < 12) return { animated: false };
    const exif = new FirstExif();
    // Only the extended format holds EXIF; elsewhere it doesn't count.
    const extended = text(bytes, 12, 4) === 'VP8X';
    let animated = false;
    const walk = (from: number, to: number, inFrame: boolean) => {
        let at = from;
        while (at + 8 <= to) {
            const name = text(bytes, at, 4);
            const size = bytes.readUInt32LE(at + 4);
            const start = at + 8;
            const end = Math.min(start + size, to);
            const body = bytes.subarray(start, end);
            if (WEBP_DRAWN.has(name)) {
                hash.update(name).update(body);
            } else if (!inFrame && name === 'ANMF') {
                animated = true;
                hash.update(name).update(body.subarray(0, WEBP_FRAME_HEAD));
                walk(start + WEBP_FRAME_HEAD, end, true);
            } else if (!inFrame && name === 'VP8X') {
                // The canvas size; the flags before it name the metadata too.
                hash.update(name).update(body.subarray(4, 10));
            } else if (!inFrame && name === 'EXIF' && extended) {
                exif.read(body);
            }
            at = start + size + (size % 2);
        }
    };
    walk(12, Math.min(8 + bytes.readUInt32LE(4), bytes.length), false);
    return { animated, orientation: exif.orientation };
}

const gifTableBytes = (flags: number) =>
    flags & 0x80 ? 3 << ((flags & 7) + 1) : 0;

// How often it loops, and its colour profile.
const GIF_DRAWN = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0', 'ICCRGBG1012']);

function walkGif(bytes: Buffer, hash: Hasher) {
    let at = 13 + gifTableBytes(bytes[10] ?? 0);
    hash.update(bytes.subarray(0, at));
    while (at < bytes.length) {
        const start = at;
        const image = bytes[at] === 0x2c;
        if (image) at += 11 + gifTableBytes(bytes[at + 9] ?? 0);
        else if (bytes[at] === 0x21) at += 2;
        else break;
        if (at > bytes.length) break;
        const label = bytes[start + 1];
        const drawn =
            image ||
            label === 0xf9 ||
            (label === 0xff && GIF_DRAWN.has(text(bytes, start + 3, 11)));
        if (drawn) hash.update(bytes.subarray(start, at));
        // Only the data in the blocks: the cleaner repairs the lengths and the
        // end mark of a GIF that was cut off.
        while (at < bytes.length && bytes[at] !== 0) {
            const next = at + 1 + bytes[at]!;
            if (drawn) hash.update(bytes.subarray(at + 1, next));
            at = next;
        }
        at++;
    }
    return { animated: true };
}
