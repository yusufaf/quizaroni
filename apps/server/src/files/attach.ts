import { readFileSync, statSync, writeFileSync } from 'node:fs';
import type { ImageCredit } from '@quizaroni/shared-types';
import type { Db } from '../db';
import type { AccountQuota } from '../studysets/quota';
import { attachCardFile, ownedRow } from '../studysets/store';
import { fileURL, MAX_CARD_FILE_BYTES } from './keys';
import { withReadInfo } from './file-info';
import { SNIFF_BYTES, type SniffedType, sniffContentType } from './sniff';
import type { FileStore } from './store';
import { isImageType, stripImageMetadata } from './strip-metadata';

export type StoredCardFile = {
    name: string;
    key: string;
    size: number;
    signedURL: string;
    uploadedAt: string;
    contentType: SniffedType;
};

export type StoreResult =
    | {
          status: 'ok';
          file: StoredCardFile;
          /**
           * False when the card isn't in the stored set (yet), so the editor
           * knows its next save is what adds the file.
           */
          attached: boolean;
      }
    | { status: 'too_large' | 'unsupported' | 'not_found' };

/** Moves a staged file into place and adds it to its card. */
export async function storeCardFile(
    {
        db,
        files,
        quota,
    }: { db: Db; files: FileStore; quota: AccountQuota },
    o: {
        userId: string;
        key: string;
        stagedPath: string;
        name: string;
        cardUUID: unknown;
        association: unknown;
        credit?: ImageCredit;
        /** Checked last, right before anything is stored. */
        signal?: AbortSignal;
    }
): Promise<StoreResult> {
    const { userId, key, stagedPath, cardUUID, association } = o;
    // The bytes on disk decide the size and the type.
    let size = statSync(stagedPath).size;
    if (size > MAX_CARD_FILE_BYTES) return { status: 'too_large' };
    const head = new Uint8Array(
        await Bun.file(stagedPath).slice(0, SNIFF_BYTES).arrayBuffer()
    );
    const contentType = sniffContentType(head);
    if (!contentType) return { status: 'unsupported' };
    if (isImageType(contentType)) {
        const cleaned = stripImageMetadata(
            readFileSync(stagedPath),
            contentType
        );
        writeFileSync(stagedPath, cleaned);
        size = cleaned.length;
    }
    o.signal?.throwIfAborted();
    // Nothing awaits between this and storing the file, so uploads finishing
    // together can't pass it together. A retry replaces its own file.
    quota.assertStorage(db, userId, size - files.fileBytes(key));
    files.place(stagedPath, key);

    const setId = key.split('/')[0]!;
    const uploadedAt = new Date().toISOString();
    const file = {
        name: o.name,
        key,
        size,
        signedURL: fileURL(key),
        uploadedAt,
        contentType,
    };
    let attached = false;
    try {
        if (
            typeof cardUUID === 'string' &&
            (association === 'term' || association === 'definition')
        ) {
            // In the key order a save uses, so sending it back is no change.
            const cardFile = withReadInfo({
                ...file,
                association,
                ...(o.credit && { credit: o.credit }),
            });
            const result = attachCardFile(
                db,
                userId,
                setId,
                cardUUID,
                cardFile
            );
            if (result === 'not_found') {
                files.remove(key);
                return { status: 'not_found' };
            }
            attached = result === 'attached';
        } else if (!ownedRow(db, userId, setId)) {
            files.remove(key);
            return { status: 'not_found' };
        }
    } catch (err) {
        files.remove(key);
        throw err;
    }
    return { status: 'ok', file, attached };
}
