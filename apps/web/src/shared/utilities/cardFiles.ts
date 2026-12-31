import type { CardFileMetadata, CardSide } from 'shared/types';

type FileKind = 'image' | 'audio' | 'unsupported';

/** A file stored before types were recorded is an image. */
export const fileKind = ({
    contentType,
}: Pick<CardFileMetadata, 'contentType'>): FileKind => {
    if (!contentType || contentType.startsWith('image/')) return 'image';
    return contentType.startsWith('audio/') ? 'audio' : 'unsupported';
};

/** Without a stored type, only the name can tell. */
export const isGif = ({
    contentType,
    name,
}: Pick<CardFileMetadata, 'contentType' | 'name'>): boolean =>
    contentType ? contentType === 'image/gif' : /\.gif$/i.test(name);

export const filesOn = (
    files: CardFileMetadata[] | undefined,
    side: CardSide
): CardFileMetadata[] =>
    (files ?? []).filter((file) => file.association === side);

export const imagesOn = (
    files: CardFileMetadata[] | undefined,
    side: CardSide
): CardFileMetadata[] =>
    filesOn(files, side).filter((file) => fileKind(file) === 'image');

export const clipsOn = (
    files: CardFileMetadata[] | undefined,
    side: CardSide
): CardFileMetadata[] =>
    filesOn(files, side).filter((file) => fileKind(file) === 'audio');
