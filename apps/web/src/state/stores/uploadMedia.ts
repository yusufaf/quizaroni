import type { UUID } from 'shared/types';
import { accountLimitMessage } from 'shared/utilities/accountLimit';
import type { MediaFailure, MediaJob } from 'shared/utilities/importSets';
import { HttpError, isHttpStatus } from 'state/api/apiClient';
import { uploadCardFile } from 'state/api/uploadCardFile';

// The server allows a user 10 open uploads, and the editor may need some.
const CARDS_AT_ONCE = 3;
const RETRY_WAITS = [1000, 3000];
// By then it's the connection or the server, not the files.
const MAX_FAILURES_IN_ROW = 5;

/** Shared by the sets of one run. */
export type UploadRun = {
    /** Why the rest of the run's files aren't tried. */
    stopped?: 'storageFull' | 'other';
    failuresInRow: number;
    added: number;
};

const mayPass = (error: unknown) =>
    !(error instanceof HttpError) ||
    error.status >= 500 ||
    // 404: the server lost the upload, for example in a restart.
    [404, 408, 409, 429].includes(error.status);

const failureOf = (error: unknown): MediaFailure => {
    if (isHttpStatus(error, 413)) {
        if (accountLimitMessage(error) === 'errors.storageFull') {
            return 'storageFull';
        }
        const { body } = error as HttpError;
        if (body.includes('Study set too large')) return 'setFull';
        // Any other 413 is from a proxy with its own, lower limit.
        return /(File|Part) too large/.test(body) ? 'tooLarge' : 'other';
    }
    if (isHttpStatus(error, 415)) return 'unsupported';
    // What the server answers once the set has been deleted.
    if (isHttpStatus(error, 403)) return 'gone';
    return 'other';
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const uploadJob = async (
    studysetUUID: UUID,
    job: MediaJob,
    run: UploadRun
): Promise<MediaJob | null> => {
    let file: File;
    try {
        file = await job.file.read();
    } catch {
        return { ...job, failure: 'unreadable' };
    }
    let { upload } = job;
    for (let attempt = 0; ; attempt++) {
        try {
            const { attached } = await uploadCardFile(
                file,
                {
                    studysetUUID,
                    cardUUID: job.cardUUID as UUID,
                    association: job.side,
                },
                {
                    resume: upload,
                    onOpen: (next) => {
                        upload = next;
                    },
                }
            );
            run.failuresInRow = 0;
            return attached ? null : { ...job, upload, failure: 'gone' };
        } catch (error) {
            const waitFor = RETRY_WAITS[attempt];
            if (waitFor !== undefined && mayPass(error) && !run.stopped) {
                await wait(waitFor);
                if (!run.stopped) continue;
            }
            const failure = failureOf(error);
            // A 413 is about this file only; the next may be smaller.
            if (failure === 'other' && !isHttpStatus(error, 413)) {
                run.failuresInRow += 1;
            } else {
                run.failuresInRow = 0;
            }
            if (
                // Every other file would be refused too.
                isHttpStatus(error, 401) ||
                run.failuresInRow >= MAX_FAILURES_IN_ROW
            ) {
                run.stopped ??= 'other';
            }
            return { ...job, upload, failure };
        }
    }
};

/**
 * Adds files to the cards of a stored set, a few cards at a time. A card's
 * files go one after another, since the server keeps them in the order they
 * arrive. Returns, for each job, the job to list or try again, or null if its
 * file was added.
 */
export const uploadMedia = async (
    studysetUUID: UUID,
    jobs: MediaJob[],
    run: UploadRun,
    onProgress: () => void
): Promise<(MediaJob | null)[]> => {
    const results: (MediaJob | null)[] = jobs.map(() => null);
    const cards = new Map<string, number[]>();
    jobs.forEach(({ cardUUID }, index) => {
        const indexes = cards.get(cardUUID);
        if (indexes) indexes.push(index);
        else cards.set(cardUUID, [index]);
    });
    const queue = [...cards.values()].values();
    let isSetFull = false;

    const work = async () => {
        for (const indexes of queue) {
            for (const index of indexes) {
                const job = jobs[index] as MediaJob;
                const skip = run.stopped ?? (isSetFull ? 'setFull' : undefined);
                if (skip) {
                    results[index] = { ...job, failure: skip };
                    onProgress();
                    continue;
                }
                const result = await uploadJob(studysetUUID, job, run);
                results[index] = result;
                if (!result) run.added += 1;
                if (result?.failure === 'setFull') isSetFull = true;
                if (result?.failure === 'storageFull') {
                    run.stopped = 'storageFull';
                }
                onProgress();
            }
        }
    };
    await Promise.all(Array.from({ length: CARDS_AT_ONCE }, work));
    return results;
};
