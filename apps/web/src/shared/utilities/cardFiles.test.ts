import { expect, it } from 'vite-plus/test';
import type { CardFileMetadata } from 'shared/types';
import { clipsOn, fileKind, imagesOn } from './cardFiles';

it.each([
    [undefined, 'image'],
    ['image/webp', 'image'],
    ['audio/wav', 'audio'],
    ['video/mp4', 'unsupported'],
    ['application/pdf', 'unsupported'],
])('a file of type %s is %s', (contentType, kind) => {
    expect(fileKind({ contentType })).toBe(kind);
});

it('sorts files by side and kind', () => {
    const file = (key: string, association: string, contentType?: string) =>
        ({ key, association, contentType }) as CardFileMetadata;
    const files = [
        file('old', 'term'),
        file('clip', 'term', 'audio/ogg'),
        file('video', 'term', 'video/mp4'),
        file('other', 'definition', 'audio/ogg'),
    ];
    expect(imagesOn(files, 'term').map((f) => f.key)).toEqual(['old']);
    expect(clipsOn(files, 'term').map((f) => f.key)).toEqual(['clip']);
    expect(clipsOn(undefined, 'term')).toEqual([]);
});
