import type { CardFileMetadata, CardSide } from 'shared/types';

type FileKind = 'image' | 'audio' | 'unsupported';

/** A file stored before types were recorded is an image. */
export const fileKind = ({
    contentType,
}: Pick<CardFileMetadata, 'contentType'>): FileKind => {
    if (!contentType || contentType.startsWith('image/')) return 'image';
    return contentType.startsWith('audio/') ? 'audio' : 'unsupported';
};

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
