import { isHttpStatus } from 'state/api/apiClient';
import { accountLimitMessage } from './accountLimit';

/** The message for a public set that couldn't be saved. */
export const copyErrorKey = (error: unknown) =>
    isHttpStatus(error, 404)
        ? 'save.unavailable'
        : (accountLimitMessage(error) ?? 'save.error');
