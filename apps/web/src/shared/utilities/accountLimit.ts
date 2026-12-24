import type { AccountLimitCode } from '@quizaroni/shared-types';
import { HttpError } from 'state/api/apiClient';

const MESSAGES = {
    STORAGE_QUOTA: 'errors.storageFull',
    SET_LIMIT: 'errors.tooManySets',
} as const satisfies Record<AccountLimitCode, string>;

/** The message for a write refused by an account limit; undefined for any other error. */
export const accountLimitMessage = (error: unknown) => {
    if (!(error instanceof HttpError) || error.status !== 413) return undefined;
    let code: unknown;
    try {
        code = (JSON.parse(error.body) as { code?: unknown } | null)?.code;
    } catch {
        return undefined;
    }
    return code === 'STORAGE_QUOTA' || code === 'SET_LIMIT'
        ? MESSAGES[code]
        : undefined;
};
