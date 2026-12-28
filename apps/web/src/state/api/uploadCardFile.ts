import type { CardFileMetadata } from '@quizaroni/shared-types';
import type { Card, Part, UUID } from 'shared/types';
import {
    BASE_API_URL,
    completeMultipartUpload,
    fetchJson,
    getCommonPostRequestProps,
    getMultipartSignedUploadUrls,
    HttpError,
    initiateMultipartUpload,
    isHttpStatus,
} from './apiClient';

const FILE_CHUNK_SIZE = 10_000_000; // 10 MB

/** An upload the server may still be holding one of the user's slots for. */
export type OpenUpload = {
    key: string;
    uploadId: string;
    /** Its last step was sent, so the file may be on the card already. */
    completing?: boolean;
};

type Target = {
    studysetUUID?: UUID;
    cardUUID?: UUID;
    association: 'term' | 'definition';
};

type Options = {
    /** An upload an earlier try left open. */
    resume?: OpenUpload;
    /** Called with what to resume after a failure; undefined for nothing. */
    onOpen?: (upload: OpenUpload | undefined) => void;
};

type UploadedFile = Awaited<ReturnType<typeof completeMultipartUpload>>;

const uploadParts = async (
    file: File,
    signedURLs: Record<number, string>
): Promise<Part[]> => {
    const responses = await Promise.all(
        Object.keys(signedURLs).map((indexStr) => {
            const index = parseInt(indexStr);
            const url = signedURLs[index];
            if (!url) {
                throw new Error(`Missing signed upload URL for part ${index}`);
            }
            return fetch(url, {
                method: 'PUT',
                body: file.slice(
                    index * FILE_CHUNK_SIZE,
                    (index + 1) * FILE_CHUNK_SIZE
                ),
            });
        })
    );
    return Promise.all(
        responses.map(async (response, index) => {
            if (!response.ok) {
                const body = await response.text().catch(() => '');
                throw new HttpError(
                    response.status,
                    'Part upload failed',
                    body
                );
            }
            const ETag = response.headers.get('ETag');
            if (!ETag) throw new Error('Part upload failed');
            return { ETag, PartNumber: index + 1 };
        })
    );
};

const transfer = async (
    file: File,
    { studysetUUID, cardUUID, association }: Target,
    { key, uploadId }: OpenUpload,
    onOpen: NonNullable<Options['onOpen']>
): Promise<UploadedFile> => {
    const { signedURLs } = await getMultipartSignedUploadUrls({
        key,
        numParts: Math.ceil(file.size / FILE_CHUNK_SIZE),
        uploadId,
    });
    const parts = await uploadParts(file, signedURLs);
    onOpen({ key, uploadId, completing: true });
    return completeMultipartUpload({
        association,
        cardUUID,
        fileName: file.name,
        key,
        parts,
        studysetUUID,
        uploadId,
    });
};

/** The file with this key on the stored card, if the server has it. */
const findStored = async (
    { studysetUUID, cardUUID }: Target,
    key: string
): Promise<CardFileMetadata | undefined> => {
    try {
        const { studyset } = await fetchJson<{
            studyset?: { cards?: Card[] };
        }>(`${BASE_API_URL}/studysets/get-studyset`, {
            ...(await getCommonPostRequestProps()),
            body: JSON.stringify({ studysetUUID }),
        });
        return studyset?.cards
            ?.find((card) => card.cardUUID === cardUUID)
            ?.files.find((stored) => stored.key === key);
    } catch (error) {
        if (isHttpStatus(error, 404)) return undefined;
        throw error;
    }
};

// The server drops an upload once its last step has run, whether it kept the
// file or refused it. With no answer, or a proxy's 5xx, it could be either, so
// the upload is kept and the next try finds out. A 409 leaves it running.
const isOver = (error: unknown) =>
    error instanceof HttpError && error.status < 500 && error.status !== 409;

/**
 * Uploads a file and adds it to a stored card. To try again after a failure,
 * pass the last upload `onOpen` was given as `resume`: that neither adds the
 * file twice nor takes another of the user's upload slots.
 */
export const uploadCardFile = async (
    file: File,
    target: Target,
    { resume, onOpen = () => {} }: Options = {}
): Promise<UploadedFile> => {
    const attempt = async (upload: OpenUpload) => {
        let isCompleting = false;
        try {
            return await transfer(file, target, upload, (next) => {
                isCompleting = true;
                onOpen(next);
            });
        } catch (error) {
            const isLost = upload === resume && isHttpStatus(error, 404);
            if (isCompleting && isOver(error) && !isLost) onOpen(undefined);
            throw error;
        }
    };

    if (resume) {
        try {
            return await attempt(resume);
        } catch (error) {
            if (!isHttpStatus(error, 404)) throw error;
        }
        // The server doesn't have the upload any more. That alone doesn't say
        // whether the file was added.
        if (resume.completing) {
            const stored = await findStored(target, resume.key);
            if (stored) return { ...stored, attached: true };
        }
        onOpen(undefined);
    }

    const { key, uploadId = '' } = await initiateMultipartUpload({
        studysetUUID: target.studysetUUID,
        fileName: file.name,
        contentType: file.type,
        size: file.size,
    });
    const upload = { key, uploadId };
    onOpen(upload);
    return attempt(upload);
};
