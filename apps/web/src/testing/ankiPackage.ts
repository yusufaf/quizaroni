import { zipSync } from 'fflate';
import * as zlib from 'node:zlib';
import type { CardMedia, MediaFile } from 'shared/utilities/ankiMedia';

// @types/node 20 doesn't declare zstdCompressSync; Node 22.15+ has it.
export const zstd = (bytes: Uint8Array): Uint8Array =>
    new Uint8Array(
        (
            zlib as unknown as {
                zstdCompressSync(b: Uint8Array): Uint8Array;
            }
        ).zstdCompressSync(bytes)
    );

/** Encodes a protobuf message of varint, string and bytes fields. */
export const proto = (
    entries: [field: number, value: number | string | Uint8Array][]
): Uint8Array => {
    const chunks: Uint8Array[] = [];
    const varint = (value: number) => {
        const bytes: number[] = [];
        let rest = value;
        while (rest >= 0x80) {
            bytes.push((rest % 0x80) | 0x80);
            rest = Math.floor(rest / 0x80);
        }
        bytes.push(rest);
        chunks.push(new Uint8Array(bytes));
    };
    entries.forEach(([field, value]) => {
        if (typeof value === 'number') {
            varint(field * 8);
            varint(value);
            return;
        }
        const encoded =
            typeof value === 'string' ? new TextEncoder().encode(value) : value;
        varint(field * 8 + 2);
        varint(encoded.length);
        chunks.push(encoded);
    });
    return new Uint8Array(Buffer.concat(chunks));
};

export type PackedFile = [name: string, data: Uint8Array];

/** The zip entries of a package's media: JSON list, or current and zstd. */
export const mediaEntries = (
    files: PackedFile[],
    format: 'legacy' | 'current'
): Record<string, Uint8Array> => {
    const legacy = format === 'legacy';
    const list = legacy
        ? new TextEncoder().encode(
              JSON.stringify(
                  Object.fromEntries(files.map(([name], i) => [i, name]))
              )
          )
        : zstd(
              proto(
                  files.map(([name, data]) => [
                      1,
                      proto([
                          [1, name],
                          ...(data.length > 0
                              ? [[2, data.length] as [number, number]]
                              : []),
                      ]),
                  ])
              )
          );
    return {
        media: list,
        ...Object.fromEntries(
            files.map(([, data], i) => [String(i), legacy ? data : zstd(data)])
        ),
    };
};

/** Zips entries without compressing them, as Anki does. */
export const packageOf = (entries: Record<string, Uint8Array>): Uint8Array =>
    zipSync(entries, { level: 0 });

const withHead = (head: number[], size: number) => {
    const bytes = new Uint8Array(size);
    let seed = 1;
    for (let i = 0; i < size; i++) {
        seed = (seed * 48271) % 2147483647;
        bytes[i] = seed;
    }
    bytes.set(head);
    return bytes;
};

export const pngBytes = (size = 64) =>
    withHead([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], size);
export const mp3Bytes = (size = 64) => withHead([0x49, 0x44, 0x33, 4], size);
export const svgBytes = () =>
    new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

/** A file already found in a package, for tests that don't open one. */
export const mediaFile = (
    name: string,
    read: MediaFile['read'] = () =>
        Promise.resolve(new File([pngBytes() as BlobPart], name))
): MediaFile => ({ name, contentType: 'image/png', size: 64, read });

export const cardMedia = (
    side: CardMedia['side'],
    ...names: string[]
): CardMedia[] => names.map((name) => ({ side, file: mediaFile(name) }));
