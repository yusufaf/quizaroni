import { describe, expect, it } from 'vite-plus/test';
import { HttpError } from 'state/api/apiClient';
import { accountLimitMessage } from './accountLimit';

const refused = (body: unknown, status = 413) =>
    new HttpError(status, 'refused', JSON.stringify(body));

describe('accountLimitMessage', () => {
    it('names the limit the server refused for', () => {
        expect(accountLimitMessage(refused({ code: 'STORAGE_QUOTA' }))).toBe(
            'errors.storageFull'
        );
        expect(accountLimitMessage(refused({ code: 'SET_LIMIT' }))).toBe(
            'errors.tooManySets'
        );
    });

    it.each([
        ['a 413 without a code', refused({ message: 'File too large' })],
        ['an unknown code', refused({ code: 'toString' })],
        ['another status', refused({ code: 'SET_LIMIT' }, 409)],
        ['a body that is no object', refused(null)],
        ['a body that is no JSON', new HttpError(413, 'x', '<html>')],
        ['any other error', new Error('offline')],
        ['nothing', null],
    ])('is undefined for %s', (_name, error) => {
        expect(accountLimitMessage(error)).toBeUndefined();
    });
});
