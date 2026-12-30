import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vite-plus/test';
import { AuthRequestError } from 'shared/auth/session/sessionClient';
import { authErrorMessage, oauthErrorMessage } from './authErrorMessage';

const t = ((key: string) => key) as unknown as TFunction<'auth'>;

describe('oauthErrorMessage', () => {
    it.each([
        ['account_not_linked', 'errors.accountNotLinked'],
        ['signup_disabled', 'errors.noLinkedAccount'],
        ['SOCIAL_EMAIL_UNVERIFIED', 'errors.socialEmailUnverified'],
        ['SOCIAL_EMAIL_INVALID', 'errors.socialNoEmail'],
        ['email_not_found', 'errors.socialNoEmail'],
        ['access_denied', 'errors.socialCancelled'],
        ['REGISTRATION_CLOSED', 'errors.registrationClosed'],
        ['INVITE_INVALID', 'errors.inviteInvalid'],
        ['AGE_CHECK_REQUIRED', 'errors.birthDate'],
        ['ACCOUNT_BANNED', 'errors.accountBanned'],
    ])('maps %s', (code, key) => {
        expect(oauthErrorMessage(code, t)).toBe(key);
    });

    it.each([
        'state_mismatch',
        'invalid_code',
        'something_new',
        '',
        'constructor',
        '__proto__',
        'toString',
        'hasOwnProperty',
    ])('falls back to the generic message for %j', (code) => {
        expect(oauthErrorMessage(code, t)).toBe('errors.socialFailed');
    });
});

describe('authErrorMessage', () => {
    it('blames the provider, not the connection, when the provider is down', () => {
        const err = new AuthRequestError(404, 'x', 'PROVIDER_NOT_FOUND');
        expect(authErrorMessage(err, t)).toBe('errors.socialFailed');
    });

    it('does not read inherited keys as error codes', () => {
        for (const code of ['constructor', '__proto__', 'toString']) {
            const err = new AuthRequestError(403, 'x', code);
            expect(authErrorMessage(err, t)).toBe('errors.forbidden');
        }
    });

    it.each([
        [403, 'AGE_CHECK_REQUIRED'],
        [400, 'INVALID_BIRTH_DATE'],
    ])('maps %i %s to the birth date message', (status, code) => {
        const err = new AuthRequestError(status, 'x', code);
        expect(authErrorMessage(err, t)).toBe('errors.birthDate');
    });

    it('says that an account is banned', () => {
        const err = new AuthRequestError(403, 'x', 'ACCOUNT_BANNED');
        expect(authErrorMessage(err, t)).toBe('errors.accountBanned');
    });

    it('still maps a known code', () => {
        const err = new AuthRequestError(403, 'x', 'REGISTRATION_CLOSED');
        expect(authErrorMessage(err, t)).toBe('errors.registrationClosed');
    });
});
