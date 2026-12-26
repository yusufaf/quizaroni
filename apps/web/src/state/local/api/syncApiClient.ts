import {
    BASE_API_URL,
    fetchJson,
    getCommonPostRequestProps,
    UNKNOWN_REVISION,
} from 'state/api/apiClient';
import type {
    ActivityBatch,
    ActivityBatchResult,
    ActivityScope,
    AnswerBatch,
    AnswerBatchResult,
    CardProgressChanges,
    CardProgressPush,
    CardProgressPushResult,
} from '@quizaroni/shared-types';
import { validate } from 'shared/validation';
import {
    ActivityBatchResultSchema,
    ActivityScopeSchema,
    AnswerBatchResultSchema,
    BaseResponseSchema,
    CardProgressChangesSchema,
    CardProgressPushResultSchema,
    CreateStudysetResponseSchema,
    GetAllStudysetsResponseSchema,
    UpdateStudysetResponseSchema,
} from 'shared/schemas';
import type { Studyset, UUID } from 'shared/types';

// A request that never settles would hold up every sync behind it (#644). Long
// enough for a full-size set (512 KB each way) at about 70 kbit/s.
export const SYNC_REQUEST_TIMEOUT_MS = 120_000;

const syncFetch = (url: string, init: RequestInit) =>
    fetchJson(url, {
        ...init,
        signal: AbortSignal.timeout(SYNC_REQUEST_TIMEOUT_MS),
    });

/**
 * API client for syncing local changes to the backend.
 * These are direct API calls (not React Query hooks) for use by the SyncEngine.
 */

export const syncApiClient = {
    /**
     * Create a new studyset on the server
     */
    async createStudyset(studyset: Studyset): Promise<unknown> {
        const data = await syncFetch(
            `${BASE_API_URL}/studysets/create-studyset`,
            {
                ...(await getCommonPostRequestProps()),
                body: JSON.stringify({ studyset }),
            }
        );
        return validate({
            schema: CreateStudysetResponseSchema,
            data,
            type: 'response',
            context: 'SyncCreateStudyset',
        });
    },

    /**
     * Update an existing studyset on the server
     */
    async updateStudyset(
        studysetUUID: UUID,
        updates: Record<string, unknown>
    ): Promise<unknown> {
        const data = await syncFetch(
            `${BASE_API_URL}/studysets/update-studyset`,
            {
                ...(await getCommonPostRequestProps()),
                body: JSON.stringify({
                    studysetUUID,
                    updates,
                    isMetadataUpdate: false,
                    baseRevision: updates.revision ?? UNKNOWN_REVISION,
                }),
            }
        );
        return validate({
            schema: UpdateStudysetResponseSchema,
            data,
            type: 'response',
            context: 'SyncUpdateStudyset',
        });
    },

    /**
     * Delete a studyset from the server
     */
    async deleteStudyset(studysetUUID: UUID): Promise<unknown> {
        const data = await syncFetch(
            `${BASE_API_URL}/studysets/delete-studyset`,
            {
                ...(await getCommonPostRequestProps()),
                body: JSON.stringify({ studysetUUID }),
            }
        );
        return validate({
            schema: BaseResponseSchema,
            data,
            type: 'response',
            context: 'SyncDeleteStudyset',
        });
    },

    /**
     * Fetch all studysets from the server (for initial sync)
     */
    async getAllStudysets(): Promise<Studyset[]> {
        const data = await syncFetch(
            `${BASE_API_URL}/studysets/get-all-studysets`,
            {
                ...(await getCommonPostRequestProps()),
            }
        );
        const validated = validate({
            schema: GetAllStudysetsResponseSchema,
            data,
            type: 'response',
            context: 'SyncGetAllStudysets',
        });
        return (validated as { studysets: Studyset[] }).studysets ?? [];
    },

    /**
     * Update user metadata on the server
     */
    async updateUserMetadata(
        updates: Record<string, unknown>
    ): Promise<unknown> {
        const data = await syncFetch(`${BASE_API_URL}/users/update-metadata`, {
            ...(await getCommonPostRequestProps()),
            body: JSON.stringify({ updates }),
        });
        return validate({
            schema: BaseResponseSchema,
            data,
            type: 'response',
            context: 'SyncUpdateUserMetadata',
        });
    },

    /**
     * Upload queued assignment answers. Idempotent: rows carry client ids.
     */
    async uploadAnswers(batch: AnswerBatch): Promise<AnswerBatchResult> {
        const data = await syncFetch(
            `${BASE_API_URL}/classes/assignments/sync`,
            {
                ...(await getCommonPostRequestProps()),
                body: JSON.stringify(batch),
            }
        );
        return validate({
            schema: AnswerBatchResultSchema,
            data,
            type: 'response',
            context: 'SyncUploadAnswers',
            reThrow: true,
        });
    },

    /**
     * The sets whose study counts on a leaderboard the user joined
     */
    async getActivityScope(): Promise<ActivityScope> {
        const data = await syncFetch(`${BASE_API_URL}/activity/scope`, {
            credentials: 'same-origin',
        });
        return validate({
            schema: ActivityScopeSchema,
            data,
            type: 'response',
            context: 'SyncGetActivityScope',
            reThrow: true,
        });
    },

    /**
     * Upload study for leaderboards. Idempotent: rows only grow.
     */
    async uploadActivity(batch: ActivityBatch): Promise<ActivityBatchResult> {
        const data = await syncFetch(`${BASE_API_URL}/activity`, {
            ...(await getCommonPostRequestProps()),
            body: JSON.stringify(batch),
        });
        return validate({
            schema: ActivityBatchResultSchema,
            data,
            type: 'response',
            context: 'SyncUploadActivity',
            reThrow: true,
        });
    },

    /**
     * Upload changed card progress and queued set resets (#289)
     */
    async pushCardProgress(
        batch: CardProgressPush
    ): Promise<CardProgressPushResult> {
        const data = await syncFetch(`${BASE_API_URL}/progress/sync`, {
            ...(await getCommonPostRequestProps()),
            body: JSON.stringify(batch),
        });
        return validate({
            schema: CardProgressPushResultSchema,
            data,
            type: 'response',
            context: 'SyncPushCardProgress',
            reThrow: true,
        });
    },

    /**
     * One page of card progress changed after the cursor `since` (#289)
     */
    async getCardProgressChanges(since: number): Promise<CardProgressChanges> {
        const data = await syncFetch(
            `${BASE_API_URL}/progress/changes?since=${since}`,
            { credentials: 'same-origin' }
        );
        return validate({
            schema: CardProgressChangesSchema,
            data,
            type: 'response',
            context: 'SyncGetCardProgressChanges',
            reThrow: true,
        });
    },
};
