import { describe, expect, test } from 'bun:test';
import { ConfigError, USAGE } from '../config';
import {
    describeSocial,
    OIDC_NAME_MAX,
    parseSocialConfig,
    SOCIAL_ENV_VARS,
    socialProviderIds,
    socialUrlWarning,
} from './social-config';

const ID = 'client-id-abc';
// Built at runtime so secret scanners don't flag this fake secret.
const SECRET = ['s3cret', 'VALUE', 'xyz'].join('-');

const google = { QZ_GOOGLE_CLIENT_ID: ID, QZ_GOOGLE_CLIENT_SECRET: SECRET };
const github = { QZ_GITHUB_CLIENT_ID: ID, QZ_GITHUB_CLIENT_SECRET: SECRET };

const microsoft = {
    QZ_MICROSOFT_CLIENT_ID: ID,
    QZ_MICROSOFT_CLIENT_SECRET: SECRET,
};

function configError(
    env: Record<string, string | undefined>,
    minAge?: number
): ConfigError {
    try {
        parseSocialConfig(env, minAge);
    } catch (err) {
        if (err instanceof ConfigError) return err;
        throw err;
    }
    throw new Error('expected a ConfigError');
}

describe('parseSocialConfig', () => {
    test('returns no providers when nothing is set', () => {
        expect(parseSocialConfig({})).toEqual({});
    });

    test('treats empty and blank values as unset', () => {
        const env = Object.fromEntries(
            SOCIAL_ENV_VARS.map((n, i) => [n, i % 2 ? '' : '   '])
        );
        expect(parseSocialConfig(env)).toEqual({});
    });

    test('reads each provider on its own', () => {
        expect(parseSocialConfig(google)).toEqual({
            google: { clientId: ID, clientSecret: SECRET },
        });
        expect(parseSocialConfig(github)).toEqual({
            github: { clientId: ID, clientSecret: SECRET },
        });
        expect(parseSocialConfig(microsoft)).toEqual({
            microsoft: { clientId: ID, clientSecret: SECRET },
        });
        expect(
            socialProviderIds(
                parseSocialConfig({ ...microsoft, ...google, ...github })
            )
        ).toEqual(['google', 'github', 'microsoft']);
    });

    test('trims values', () => {
        expect(
            parseSocialConfig({
                QZ_GOOGLE_CLIENT_ID: `  ${ID}\n`,
                QZ_GOOGLE_CLIENT_SECRET: ` ${SECRET} `,
            })
        ).toEqual({ google: { clientId: ID, clientSecret: SECRET } });
    });

    test('requires the id and secret together', () => {
        expect(configError({ QZ_GOOGLE_CLIENT_ID: ID }).message).toBe(
            'QZ_GOOGLE_CLIENT_ID and QZ_GOOGLE_CLIENT_SECRET must be set together'
        );
        expect(configError({ QZ_GITHUB_CLIENT_SECRET: SECRET }).message).toBe(
            'QZ_GITHUB_CLIENT_ID and QZ_GITHUB_CLIENT_SECRET must be set together'
        );
    });

    test('a half-set provider fails even when the other is complete', () => {
        expect(
            configError({ ...github, QZ_GOOGLE_CLIENT_ID: ID }).message
        ).toContain('QZ_GOOGLE_CLIENT_ID');
    });

    test('no error message contains the id or the secret', () => {
        const cases: Record<string, string | undefined>[] = [
            { QZ_GOOGLE_CLIENT_ID: ID },
            { QZ_GOOGLE_CLIENT_SECRET: SECRET },
            { QZ_GITHUB_CLIENT_ID: ID },
            { QZ_GITHUB_CLIENT_SECRET: SECRET },
            { QZ_MICROSOFT_CLIENT_ID: ID },
            { QZ_MICROSOFT_CLIENT_SECRET: SECRET },
        ];
        for (const env of cases) {
            const { message } = configError(env);
            expect(message).not.toContain(ID);
            expect(message).not.toContain(SECRET);
        }
    });
});

describe('parseSocialConfig: OIDC', () => {
    const oidc = {
        QZ_OIDC_ISSUER: 'https://id.example.org/realms/quiz',
        QZ_OIDC_CLIENT_ID: ID,
        QZ_OIDC_CLIENT_SECRET: SECRET,
    };

    test('is off by default in every way that widens access', () => {
        expect(parseSocialConfig(oidc)).toEqual({
            oidc: {
                issuer: 'https://id.example.org/realms/quiz',
                clientId: ID,
                clientSecret: SECRET,
                name: 'SSO',
                trustEmail: false,
                allowSignUp: false,
            },
        });
    });

    test('reads the name and flags; a blank name keeps the default', () => {
        const parsed = parseSocialConfig({
            ...oidc,
            QZ_OIDC_NAME: '  School login ',
            QZ_OIDC_TRUST_EMAIL: 'true',
            QZ_OIDC_ALLOW_SIGNUP: 'yes',
        }).oidc;
        expect(parsed).toMatchObject({
            name: 'School login',
            trustEmail: true,
            allowSignUp: true,
        });
        expect(
            parseSocialConfig({ ...oidc, QZ_OIDC_NAME: '   ' }).oidc?.name
        ).toBe('SSO');
    });

    test('the issuer, id and secret go together', () => {
        for (const missing of Object.keys(oidc)) {
            const { message } = configError({ ...oidc, [missing]: '' });
            expect(message).toContain('must be set together');
            expect(message).not.toContain(ID);
            expect(message).not.toContain(SECRET);
        }
    });

    test.each([
        ['https://id.example.org', 'https://id.example.org'],
        ['https://ID.example.org/a/', 'https://id.example.org/a'],
        ['http://localhost:8080/realms/q', 'http://localhost:8080/realms/q'],
        ['http://127.0.0.1:8080', 'http://127.0.0.1:8080'],
        ['http://[::1]:8080', 'http://[::1]:8080'],
    ])('accepts the issuer %s', (value, issuer) => {
        expect(
            parseSocialConfig({ ...oidc, QZ_OIDC_ISSUER: value }).oidc?.issuer
        ).toBe(issuer);
    });

    test.each([
        'id.example.org',
        'http://id.example.org',
        'http://localhost.example.org',
        'ftp://localhost',
        'https://id.example.org/?a=b',
        'https://id.example.org/#a',
        'https://user:pw@id.example.org',
    ])('refuses the issuer %s', (value) => {
        expect(configError({ ...oidc, QZ_OIDC_ISSUER: value }).message).toContain(
            'QZ_OIDC_ISSUER must be'
        );
    });

    test('refuses a long or multi-line name and a flag that is not one', () => {
        for (const QZ_OIDC_NAME of ['x'.repeat(OIDC_NAME_MAX + 1), 'a\nb']) {
            expect(configError({ ...oidc, QZ_OIDC_NAME }).message).toContain(
                'QZ_OIDC_NAME'
            );
        }
        expect(
            configError({ ...oidc, QZ_OIDC_TRUST_EMAIL: 'maybe' }).message
        ).toContain('QZ_OIDC_TRUST_EMAIL');
    });

    test('allowing sign-up needs the age check off', () => {
        const env = { ...oidc, QZ_OIDC_ALLOW_SIGNUP: 'true' };
        expect(configError(env, 13).message).toContain('QZ_MIN_AGE');
        expect(parseSocialConfig(env, 0).oidc?.allowSignUp).toBe(true);
        expect(parseSocialConfig(oidc, 13).oidc?.allowSignUp).toBe(false);
    });

    test('its redirect URI is in the startup line', () => {
        const text = describeSocial(
            parseSocialConfig(oidc),
            'https://quiz.example.org'
        );
        expect(text).toContain(
            'https://quiz.example.org/api/auth/callback/oidc'
        );
        expect(text).not.toContain(SECRET);
    });
});

describe('describeSocial', () => {
    test('says when no provider is set', () => {
        expect(describeSocial({}, undefined)).toContain('not configured');
    });

    test('lists full redirect URIs when the public URL is configured', () => {
        const text = describeSocial(
            parseSocialConfig({ ...google, ...github }),
            'https://quiz.example.org'
        );
        expect(text).toContain('Google, GitHub');
        expect(text).toContain(
            'https://quiz.example.org/api/auth/callback/google'
        );
        expect(text).toContain(
            'https://quiz.example.org/api/auth/callback/github'
        );
    });

    test('prints relative paths when the public URL is not configured', () => {
        const text = describeSocial(parseSocialConfig(google), undefined);
        expect(text).toContain('/api/auth/callback/google');
        expect(text).not.toContain('http');
    });

    test('never prints the id or the secret', () => {
        const text = describeSocial(parseSocialConfig(google), undefined);
        expect(text).not.toContain(ID);
        expect(text).not.toContain(SECRET);
    });
});

describe('socialUrlWarning', () => {
    const cfg = parseSocialConfig(google);

    test('warns about a plain-HTTP public URL that is not localhost', () => {
        expect(socialUrlWarning(cfg, 'http://quiz.example.org')).toContain(
            'HTTPS'
        );
    });

    test('stays quiet for HTTPS, localhost, or no providers', () => {
        expect(
            socialUrlWarning(cfg, 'https://quiz.example.org')
        ).toBeUndefined();
        expect(socialUrlWarning(cfg, 'http://localhost:8080')).toBeUndefined();
        expect(socialUrlWarning(cfg, 'http://127.0.0.1:8080')).toBeUndefined();
        expect(socialUrlWarning(cfg, 'http://[::1]:8080')).toBeUndefined();
        expect(socialUrlWarning({}, 'http://quiz.example.org')).toBeUndefined();
    });
});

test('USAGE lists the sign-in settings', () => {
    for (const name of SOCIAL_ENV_VARS) expect(USAGE).toContain(name);
});
