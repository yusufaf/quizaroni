import { type ImageCredit, readImageCredit } from '@quizaroni/shared-types';
import { isPlainObject, type JsonObject } from '../users/metadata';
import { CARD_FILE_TYPES, type SniffedType } from './sniff';

/** What the server knows about a stored file beyond what the editor sends. */
export type FileInfo = { contentType?: SniffedType; credit?: ImageCredit };

const readContentType = (value: unknown): SniffedType | undefined =>
    CARD_FILE_TYPES.find((type) => type === value);

/** For views that rebuild a file field by field: adds nothing when absent. */
export function fileInfoOf(file: JsonObject): FileInfo {
    const contentType = readContentType(file.contentType);
    const credit = readImageCredit(file.credit);
    return { ...(contentType && { contentType }), ...(credit && { credit }) };
}

/** A name for viewers who may not see the owner's file name. */
export function sharedFileName(file: JsonObject): string {
    const side = file.association === 'term' ? 'Term' : 'Definition';
    const isAudio = readContentType(file.contentType)?.startsWith('audio/');
    return `${side} ${isAudio ? 'audio' : 'image'}`;
}

/** The file with only a type and credit that are safe to show. */
export function withReadInfo(file: JsonObject, stored?: FileInfo): JsonObject {
    if (
        !stored &&
        !Object.hasOwn(file, 'credit') &&
        !Object.hasOwn(file, 'contentType')
    ) {
        return file;
    }
    // Always the last keys, in one order, so cards that are the same also
    // compare the same.
    const { contentType: _contentType, credit: _credit, ...rest } = file;
    const { contentType, credit } = { ...fileInfoOf(file), ...stored };
    return {
        ...rest,
        ...(contentType && { contentType }),
        ...(credit && { credit }),
    };
}

/** Every stored type and credit, by file key. */
export function infoByKey(cards: JsonObject[]): Map<string, FileInfo> {
    const infos = new Map<string, FileInfo>();
    for (const card of cards) {
        if (!isPlainObject(card) || !Array.isArray(card.files)) continue;
        for (const file of card.files) {
            if (!isPlainObject(file) || typeof file.key !== 'string') continue;
            const info = fileInfoOf(file);
            if (Object.keys(info).length > 0) infos.set(file.key, info);
        }
    }
    return infos;
}

/**
 * Cards from a client, with types and credits it can be trusted on. A stored
 * one always wins: an app cached from before a field drops it on save, a clip
 * without its type would show as a broken image, and an image whose licence
 * asks for credit must never lose it.
 */
export function restoreFileInfo(
    cards: JsonObject[],
    stored: Map<string, FileInfo>
): JsonObject[] {
    return cards.map((card) => {
        if (!isPlainObject(card) || !Array.isArray(card.files)) return card;
        return {
            ...card,
            files: card.files.map((file: unknown) =>
                isPlainObject(file)
                    ? withReadInfo(file, stored.get(file.key as string))
                    : file
            ),
        };
    });
}
