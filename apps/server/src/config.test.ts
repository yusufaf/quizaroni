import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import {
    ConfigError,
    cookieWarning,
    DEFAULT_HOST,
    DEFAULT_PORT,
    defaultPublicUrl,
    hasAdminEnv,
    loadConfig,
    normalizeEmail,
    normalizePublicUrl,
    parseAdminBootstrap,
    passwordLengthOk,
    resolvePublicUrl,
    urlHost,
    USAGE,
} from './config';

const CWD = resolve('/x');

function configError(fn: () => unknown): ConfigError {
    try {
        fn();
    } catch (err) {
        expect(err).toBeInstanceOf(ConfigError);
        return err as ConfigError;
    }
    throw new Error('expected a ConfigError');
}

describe('loadConfig', () => {
    test('uses defaults with no flags or env', () => {
        const config = loadConfig([], {}, CWD);
        expect(config).toEqual({
            dataDir: resolve(CWD, 'data'),
            port: DEFAULT_PORT,
            portExplicit: false,
            host: DEFAULT_HOST,
            publicUrl: undefined,
            webDir: resolve(import.meta.dir, '../../web/dist'),
            trustProxy: false,
            insecureCookies: false,
            aiChat: true,
            imageSearch: false,
            textbooks: false,
            driveBackup: false,
            publish: true,
            profiles: 'everyone',
            minAge: 0,
            classes: false,
            stream: false,
            leaderboards: false,
            storageQuotaBytes: 1_000_000_000,
            maxSets: 1000,
            maxPublishedSets: 100,
            openBrowser: false,
        });
    });

    test('reads each setting from QZ_* env vars', () => {
        const config = loadConfig(
            [],
            {
                QZ_DATA_DIR: 'env-data',
                QZ_PORT: '9001',
                QZ_HOST: '0.0.0.0',
                QZ_PUBLIC_URL: 'https://env.example.com',
                QZ_WEB_DIR: 'env-web',
            },
            CWD
        );
        expect(config).toEqual({
            dataDir: resolve(CWD, 'env-data'),
            port: 9001,
            portExplicit: true,
            host: '0.0.0.0',
            publicUrl: 'https://env.example.com',
            webDir: resolve(CWD, 'env-web'),
            trustProxy: false,
            insecureCookies: false,
            aiChat: true,
            imageSearch: false,
            textbooks: false,
            driveBackup: false,
            publish: true,
            profiles: 'everyone',
            minAge: 0,
            classes: false,
            stream: false,
            leaderboards: false,
            storageQuotaBytes: 1_000_000_000,
            maxSets: 1000,
            maxPublishedSets: 100,
            openBrowser: false,
        });
    });

    test('flags win over env vars', () => {
        const config = loadConfig(
            [
                '--data-dir',
                'flag-data',
                '--port',
                '9002',
                '--host',
                '10.0.0.1',
                '--public-url',
                'https://flag.example.com',
                '--web-dir',
                'flag-web',
            ],
            {
                QZ_DATA_DIR: 'env-data',
                QZ_PORT: '9001',
                QZ_HOST: '0.0.0.0',
                QZ_PUBLIC_URL: 'https://env.example.com',
                QZ_WEB_DIR: 'env-web',
            },
            CWD
        );
        expect(config).toEqual({
            dataDir: resolve(CWD, 'flag-data'),
            port: 9002,
            portExplicit: true,
            host: '10.0.0.1',
            publicUrl: 'https://flag.example.com',
            webDir: resolve(CWD, 'flag-web'),
            trustProxy: false,
            insecureCookies: false,
            aiChat: true,
            imageSearch: false,
            textbooks: false,
            driveBackup: false,
            publish: true,
            profiles: 'everyone',
            minAge: 0,
            classes: false,
            stream: false,
            leaderboards: false,
            storageQuotaBytes: 1_000_000_000,
            maxSets: 1000,
            maxPublishedSets: 100,
            openBrowser: false,
        });
    });

    test('treats empty env vars as unset', () => {
        const config = loadConfig(
            [],
            {
                QZ_DATA_DIR: '',
                QZ_PORT: '',
                QZ_HOST: '',
                QZ_PUBLIC_URL: '',
                QZ_WEB_DIR: '',
                QZ_TRUST_PROXY: '',
                QZ_INSECURE_COOKIES: '',
                QZ_AI_CHAT: '',
                QZ_PUBLISH: '',
                QZ_PROFILES: '',
                QZ_CLASSES: '',
                QZ_STREAM: '',
                QZ_STORAGE_QUOTA_MB: '',
                QZ_MAX_SETS: '',
                QZ_MAX_PUBLISHED_SETS: '',
                QZ_OPEN_BROWSER: '',
            },
            CWD
        );
        expect(config).toEqual(loadConfig([], {}, CWD));
    });

    test('portExplicit is false when no port is given', () => {
        expect(loadConfig([], {}, CWD).portExplicit).toBe(false);
    });

    test('portExplicit is true for --port and for QZ_PORT', () => {
        expect(loadConfig(['--port', '8080'], {}, CWD).portExplicit).toBe(true);
        expect(loadConfig([], { QZ_PORT: '8080' }, CWD).portExplicit).toBe(
            true
        );
    });

    test('resolves a relative data dir against cwd and keeps an absolute one', () => {
        expect(loadConfig(['--data-dir', './d'], {}, CWD).dataDir).toBe(
            resolve(CWD, 'd')
        );
        const absolute = resolve('/elsewhere/data');
        expect(loadConfig(['--data-dir', absolute], {}, CWD).dataDir).toBe(
            absolute
        );
    });

    test.each([['abc'], ['70000'], ['0x10'], ['1.5']])(
        'rejects --port %s',
        (port) => {
            configError(() => loadConfig(['--port', port], {}, CWD));
        }
    );

    test('rejects a negative port that reaches validation', () => {
        configError(() => loadConfig(['--port=-1'], {}, CWD));
    });

    test('allows port 0 for an OS-assigned port', () => {
        expect(loadConfig(['--port', '0'], {}, CWD).port).toBe(0);
    });

    test.each([[['--port', '-1']], [['--port']], [['foo']], [['--nope']]])(
        'turns argument parse failure %j into a ConfigError',
        (argv) => {
            configError(() => loadConfig(argv, {}, CWD));
        }
    );

    test.each([
        ['ftp://x'],
        ['not a url'],
        ['https://x/sub'],
        ['https://x/?a=1'],
        ['https://x/#h'],
    ])('rejects --public-url %s', (url) => {
        configError(() => loadConfig(['--public-url', url], {}, CWD));
    });

    test('normalises a public URL to its origin', () => {
        expect(
            loadConfig(['--public-url', 'https://quiz.example.com/'], {}, CWD)
                .publicUrl
        ).toBe('https://quiz.example.com');
    });

    test('names the source of an invalid value in the error message', () => {
        expect(
            configError(() => loadConfig(['--port', 'abc'], {}, CWD)).message
        ).toContain('--port');
        expect(
            configError(() => loadConfig([], { QZ_PORT: 'abc' }, CWD)).message
        ).toContain('QZ_PORT');
        expect(
            configError(() => loadConfig(['--public-url', 'ftp://x'], {}, CWD))
                .message
        ).toContain('--public-url');
        expect(
            configError(() => loadConfig([], { QZ_PUBLIC_URL: 'ftp://x' }, CWD))
                .message
        ).toContain('QZ_PUBLIC_URL');
    });

    test('rejects empty flag values', () => {
        expect(
            configError(() => loadConfig(['--data-dir='], {}, CWD)).message
        ).toContain('--data-dir');
        expect(
            configError(() => loadConfig(['--data-dir', ''], {}, CWD)).message
        ).toContain('--data-dir');
        expect(
            configError(() => loadConfig(['--host='], {}, CWD)).message
        ).toContain('--host');
    });
});

describe('proxy trust and insecure cookies', () => {
    test('read true from env or flags, case-insensitively', () => {
        expect(loadConfig([], { QZ_TRUST_PROXY: 'TRUE' }, CWD).trustProxy).toBe(
            true
        );
        expect(loadConfig(['--trust-proxy', '1'], {}, CWD).trustProxy).toBe(
            true
        );
        expect(
            loadConfig([], { QZ_INSECURE_COOKIES: ' yes ' }, CWD)
                .insecureCookies
        ).toBe(true);
    });

    test('read false values', () => {
        expect(
            loadConfig([], { QZ_INSECURE_COOKIES: 'no' }, CWD).insecureCookies
        ).toBe(false);
        expect(
            loadConfig(['--trust-proxy', 'False'], { QZ_TRUST_PROXY: '1' }, CWD)
                .trustProxy
        ).toBe(false);
        expect(loadConfig([], { QZ_TRUST_PROXY: '0' }, CWD).trustProxy).toBe(
            false
        );
    });

    test('reject a value that is not a boolean, naming the source', () => {
        expect(
            configError(() => loadConfig([], { QZ_TRUST_PROXY: 'maybe' }, CWD))
                .message
        ).toContain('QZ_TRUST_PROXY');
        expect(
            configError(() =>
                loadConfig(['--insecure-cookies', 'sure'], {}, CWD)
            ).message
        ).toContain('--insecure-cookies');
    });

    test('reject an empty flag', () => {
        expect(
            configError(() => loadConfig(['--insecure-cookies', ''], {}, CWD))
                .message
        ).toContain('--insecure-cookies');
    });
});

describe('account limits', () => {
    test('read from env and flags, and the flag wins', () => {
        const env = {
            QZ_STORAGE_QUOTA_MB: '250',
            QZ_MAX_SETS: '40',
            QZ_MAX_PUBLISHED_SETS: '30',
        };
        const fromEnv = loadConfig([], env, CWD);
        expect(fromEnv.storageQuotaBytes).toBe(250_000_000);
        expect(fromEnv.maxSets).toBe(40);
        expect(fromEnv.maxPublishedSets).toBe(30);
        const fromFlags = loadConfig(
            [
                '--storage-quota-mb',
                '5',
                '--max-sets',
                '7',
                '--max-published-sets',
                '6',
            ],
            env,
            CWD
        );
        expect(fromFlags.storageQuotaBytes).toBe(5_000_000);
        expect(fromFlags.maxSets).toBe(7);
        expect(fromFlags.maxPublishedSets).toBe(6);
    });

    test('0 turns a limit off', () => {
        const config = loadConfig(
            [],
            {
                QZ_STORAGE_QUOTA_MB: '0',
                QZ_MAX_SETS: '0',
                QZ_MAX_PUBLISHED_SETS: '0',
            },
            CWD
        );
        expect(config.storageQuotaBytes).toBe(0);
        expect(config.maxSets).toBe(0);
        expect(config.maxPublishedSets).toBe(0);
    });

    test.each([['-1'], ['1.5'], ['abc'], ['1000000001']])(
        'reject %s, naming the source',
        (value) => {
            expect(
                configError(() =>
                    loadConfig([], { QZ_STORAGE_QUOTA_MB: value }, CWD)
                ).message
            ).toContain('QZ_STORAGE_QUOTA_MB');
            expect(
                configError(() =>
                    loadConfig([`--max-sets=${value}`], {}, CWD)
                ).message
            ).toContain('--max-sets');
            expect(
                configError(() =>
                    loadConfig([], { QZ_MAX_PUBLISHED_SETS: value }, CWD)
                ).message
            ).toContain('QZ_MAX_PUBLISHED_SETS');
        }
    );

    test('are in the usage text', () => {
        expect(USAGE).toContain('QZ_STORAGE_QUOTA_MB');
        expect(USAGE).toContain('QZ_MAX_SETS');
        expect(USAGE).toContain('QZ_MAX_PUBLISHED_SETS');
    });
});

describe('cookieWarning', () => {
    test('warns about a plain-HTTP public URL without the opt-in', () => {
        expect(cookieWarning('http://192.168.1.10:8080', false)).toContain(
            'QZ_INSECURE_COOKIES'
        );
    });

    test('warns about the opt-in on an HTTPS public URL', () => {
        expect(cookieWarning('https://x.example', true)).toContain(
            'QZ_INSECURE_COOKIES'
        );
    });

    test('is silent when the cookie setting fits the URL', () => {
        expect(cookieWarning('https://x.example', false)).toBeUndefined();
        expect(cookieWarning('http://192.168.1.10:8080', true)).toBeUndefined();
    });
});

describe('defaultPublicUrl', () => {
    test('uses localhost for loopback and wildcard hosts', () => {
        expect(defaultPublicUrl('127.0.0.1', 8080)).toBe(
            'http://localhost:8080'
        );
        expect(defaultPublicUrl('0.0.0.0', 8080)).toBe('http://localhost:8080');
        expect(defaultPublicUrl('::1', 9000)).toBe('http://localhost:9000');
    });

    test('uses a non-local host as is, bracketing IPv6', () => {
        expect(defaultPublicUrl('192.168.1.5', 9000)).toBe(
            'http://192.168.1.5:9000'
        );
        expect(defaultPublicUrl('fe80::1', 9000)).toBe('http://[fe80::1]:9000');
    });
});

describe('urlHost', () => {
    test('brackets IPv6 hosts once and leaves others alone', () => {
        expect(urlHost('::1')).toBe('[::1]');
        expect(urlHost('[::1]')).toBe('[::1]');
        expect(urlHost('0.0.0.0')).toBe('0.0.0.0');
        expect(urlHost('localhost')).toBe('localhost');
    });
});

describe('parseAdminBootstrap', () => {
    const PASSWORD = 'correct-horse-1';

    test('returns undefined when no admin var is set', () => {
        expect(parseAdminBootstrap({})).toBeUndefined();
        expect(
            parseAdminBootstrap({
                QZ_ADMIN_EMAIL: '',
                QZ_ADMIN_PASSWORD: '',
                QZ_REGISTRATION_MODE: '',
                QZ_TEACHER_POLICY: '',
            })
        ).toBeUndefined();
    });

    test('lowercases the email and applies the secure defaults', () => {
        expect(
            parseAdminBootstrap({
                QZ_ADMIN_EMAIL: ' Admin@Example.COM ',
                QZ_ADMIN_PASSWORD: PASSWORD,
            })
        ).toEqual({
            email: 'admin@example.com',
            password: PASSWORD,
            registrationMode: 'invite_only',
            teacherPolicy: 'admin_approved',
        });
    });

    test('honours an explicit registration mode and teacher policy', () => {
        expect(
            parseAdminBootstrap({
                QZ_ADMIN_EMAIL: 'admin@example.com',
                QZ_ADMIN_PASSWORD: PASSWORD,
                QZ_REGISTRATION_MODE: 'open',
                QZ_TEACHER_POLICY: 'self_declared',
            })
        ).toMatchObject({
            registrationMode: 'open',
            teacherPolicy: 'self_declared',
        });
    });

    test.each([
        [{ QZ_ADMIN_EMAIL: 'admin@example.com' }, 'must be set together'],
        [{ QZ_ADMIN_PASSWORD: PASSWORD }, 'must be set together'],
    ])('rejects a half-set admin %j', (env, text) => {
        expect(configError(() => parseAdminBootstrap(env)).message).toContain(
            text
        );
    });

    test('rejects an invalid email, naming the var', () => {
        const message = configError(() =>
            parseAdminBootstrap({
                QZ_ADMIN_EMAIL: 'josé@example.com',
                QZ_ADMIN_PASSWORD: PASSWORD,
            })
        ).message;
        expect(message).toContain('QZ_ADMIN_EMAIL');
    });

    test.each([['short'], ['x'.repeat(129)]])(
        'rejects a password of the wrong length without echoing it',
        (password) => {
            const message = configError(() =>
                parseAdminBootstrap({
                    QZ_ADMIN_EMAIL: 'admin@example.com',
                    QZ_ADMIN_PASSWORD: password,
                })
            ).message;
            expect(message).toContain('QZ_ADMIN_PASSWORD');
            expect(message).not.toContain(password);
        }
    );

    test.each([
        ['QZ_REGISTRATION_MODE', 'everyone'],
        ['QZ_TEACHER_POLICY', 'anyone'],
    ])('rejects an unknown %s', (name, value) => {
        const message = configError(() =>
            parseAdminBootstrap({
                QZ_ADMIN_EMAIL: 'admin@example.com',
                QZ_ADMIN_PASSWORD: PASSWORD,
                [name]: value,
            })
        ).message;
        expect(message).toContain(name);
        expect(message).toContain(value);
    });

    test.each([['QZ_REGISTRATION_MODE', 'open'], ['QZ_TEACHER_POLICY', 'self_declared']])(
        'rejects %s without the admin vars',
        (name, value) => {
            expect(
                configError(() => parseAdminBootstrap({ [name]: value }))
                    .message
            ).toContain('only used with QZ_ADMIN_EMAIL/QZ_ADMIN_PASSWORD');
        }
    );
});

describe('hasAdminEnv', () => {
    test('is false when every admin var is empty or missing', () => {
        expect(hasAdminEnv({})).toBe(false);
        expect(hasAdminEnv({ QZ_ADMIN_EMAIL: '', QZ_PORT: '1' })).toBe(false);
    });

    test('is true when any admin var is set', () => {
        expect(hasAdminEnv({ QZ_TEACHER_POLICY: 'self_declared' })).toBe(true);
    });
});

describe('passwordLengthOk', () => {
    test('allows 8 to 128 UTF-16 code units', () => {
        expect(passwordLengthOk('x'.repeat(7))).toBe(false);
        expect(passwordLengthOk('x'.repeat(8))).toBe(true);
        expect(passwordLengthOk('x'.repeat(128))).toBe(true);
        expect(passwordLengthOk('x'.repeat(129))).toBe(false);
    });

    test('counts an emoji as two units, like Better Auth', () => {
        expect(passwordLengthOk('😀'.repeat(64))).toBe(true);
        expect(passwordLengthOk('😀'.repeat(65))).toBe(false);
    });
});

describe('normalizeEmail', () => {
    test('trims and lowercases a valid address', () => {
        expect(normalizeEmail('  First.Last+tag@Example.COM ')).toBe(
            'first.last+tag@example.com'
        );
    });

    test.each([
        ['josé@example.com'],
        ['admin.@example.com'],
        ['a!b@example.com'],
        ['admin@my_host.example.com'],
        ['admin@example.c0m'],
        ['no-at-sign'],
        [`${'a'.repeat(243)}@example.com`],
    ])('rejects %s', (value) => {
        expect(normalizeEmail(value)).toBeUndefined();
    });
});

describe('normalizePublicUrl', () => {
    test('returns the origin, dropping a trailing slash', () => {
        expect(normalizePublicUrl('https://quiz.example.com/')).toBe(
            'https://quiz.example.com'
        );
    });

    test.each([['https://x/sub'], ['ftp://x'], ['garbage'], ['']])(
        'rejects %s',
        (value) => {
            expect(normalizePublicUrl(value)).toBeUndefined();
        }
    );
});

describe('resolvePublicUrl', () => {
    test('prefers the configured URL, then the stored one, then the default', () => {
        const base = { host: '127.0.0.1', port: 8080 };
        expect(
            resolvePublicUrl({
                ...base,
                configured: 'https://a.example',
                stored: 'https://b.example',
            })
        ).toBe('https://a.example');
        expect(resolvePublicUrl({ ...base, stored: 'https://b.example' })).toBe(
            'https://b.example'
        );
        expect(resolvePublicUrl(base)).toBe('http://localhost:8080');
    });
});

describe('image search toggle', () => {
    test('is off by default and can be turned on from env or flags', () => {
        expect(loadConfig([], {}, CWD).imageSearch).toBe(false);
        expect(
            loadConfig([], { QZ_IMAGE_SEARCH: 'true' }, CWD).imageSearch
        ).toBe(true);
        expect(
            loadConfig(['--image-search', 'true'], {}, CWD).imageSearch
        ).toBe(true);
    });
});

describe('textbooks toggle', () => {
    test('is off by default and can be turned on from env or flags', () => {
        expect(loadConfig([], {}, CWD).textbooks).toBe(false);
        expect(loadConfig([], { QZ_TEXTBOOKS: 'true' }, CWD).textbooks).toBe(
            true
        );
        expect(loadConfig(['--textbooks', 'true'], {}, CWD).textbooks).toBe(
            true
        );
    });
});

describe('Drive backup toggle', () => {
    test('is off by default and can be turned on from env or flags', () => {
        expect(loadConfig([], {}, CWD).driveBackup).toBe(false);
        expect(
            loadConfig([], { QZ_DRIVE_BACKUP: 'true' }, CWD).driveBackup
        ).toBe(true);
        expect(
            loadConfig(['--drive-backup', 'true'], {}, CWD).driveBackup
        ).toBe(true);
    });
});

describe('AI chat toggle', () => {
    test('is on by default', () => {
        expect(loadConfig([], {}, CWD).aiChat).toBe(true);
    });

    test('can be turned off from env or flags', () => {
        expect(loadConfig([], { QZ_AI_CHAT: 'no' }, CWD).aiChat).toBe(false);
        expect(loadConfig(['--ai-chat', 'false'], {}, CWD).aiChat).toBe(false);
        expect(
            loadConfig(['--ai-chat', 'true'], { QZ_AI_CHAT: '0' }, CWD).aiChat
        ).toBe(true);
    });

    test('rejects a value that is not a boolean, naming the source', () => {
        expect(
            configError(() => loadConfig([], { QZ_AI_CHAT: 'maybe' }, CWD))
                .message
        ).toContain('QZ_AI_CHAT');
    });
});

describe('publishing toggle', () => {
    test('is on by default', () => {
        expect(loadConfig([], {}, CWD).publish).toBe(true);
    });

    test('can be turned off from env or flags', () => {
        expect(loadConfig([], { QZ_PUBLISH: 'no' }, CWD).publish).toBe(false);
        expect(loadConfig(['--publish', 'false'], {}, CWD).publish).toBe(false);
        expect(
            loadConfig(['--publish', 'true'], { QZ_PUBLISH: '0' }, CWD).publish
        ).toBe(true);
    });

    test('rejects a value that is not a boolean, naming the source', () => {
        expect(
            configError(() => loadConfig([], { QZ_PUBLISH: 'maybe' }, CWD))
                .message
        ).toContain('QZ_PUBLISH');
    });
});

describe('minimum age', () => {
    test('is off by default', () => {
        expect(loadConfig([], {}, CWD).minAge).toBe(0);
    });

    test('is read from env, and a flag wins', () => {
        const env = { QZ_MIN_AGE: '13' };
        expect(loadConfig([], env, CWD).minAge).toBe(13);
        expect(loadConfig(['--min-age', '16'], env, CWD).minAge).toBe(16);
        expect(loadConfig(['--min-age', '0'], env, CWD).minAge).toBe(0);
    });

    test.each(['-1', '1.5', 'abc', '100'])(
        'rejects %p, naming the source',
        (value) => {
            const { message } = configError(() =>
                loadConfig([], { QZ_MIN_AGE: value }, CWD)
            );
            expect(message).toBe(
                `QZ_MIN_AGE must be a whole number from 0 to 99, 0 for off (got "${value}")`
            );
        }
    );
});

describe('profiles setting', () => {
    test('is everyone by default', () => {
        expect(loadConfig([], {}, CWD).profiles).toBe('everyone');
    });

    test('can be set from env or flags, flags winning', () => {
        expect(loadConfig([], { QZ_PROFILES: ' Teachers ' }, CWD).profiles).toBe('teachers');
        expect(loadConfig(['--profiles', 'everyone'], {}, CWD).profiles).toBe('everyone');
        expect(
            loadConfig(['--profiles', 'off'], { QZ_PROFILES: 'everyone' }, CWD).profiles
        ).toBe('off');
    });

    test.each(['true', 'students'])('rejects %p, naming the source', (value) => {
        expect(
            configError(() => loadConfig([], { QZ_PROFILES: value }, CWD)).message
        ).toBe(`QZ_PROFILES must be one of off, teachers, everyone (got "${value}")`);
    });
});

describe('classes toggle', () => {
    test('is off by default', () => {
        expect(loadConfig([], {}, CWD).classes).toBe(false);
    });

    test('can be turned on from env or flags', () => {
        expect(loadConfig([], { QZ_CLASSES: 'yes' }, CWD).classes).toBe(true);
        expect(loadConfig(['--classes', 'true'], {}, CWD).classes).toBe(true);
        expect(
            loadConfig(['--classes', 'false'], { QZ_CLASSES: '1' }, CWD).classes
        ).toBe(false);
    });

    test('rejects a value that is not a boolean, naming the source', () => {
        expect(
            configError(() => loadConfig([], { QZ_CLASSES: 'maybe' }, CWD))
                .message
        ).toContain('QZ_CLASSES');
    });
});

describe('stream toggle', () => {
    test('is off by default', () => {
        expect(loadConfig([], {}, CWD).stream).toBe(false);
    });

    test('can be turned on from env or flags, flags winning', () => {
        expect(loadConfig([], { QZ_STREAM: 'true' }, CWD).stream).toBe(true);
        expect(loadConfig(['--stream', 'yes'], {}, CWD).stream).toBe(true);
        expect(
            loadConfig(['--stream', 'false'], { QZ_STREAM: '1' }, CWD).stream
        ).toBe(false);
    });

    test('rejects a value that is not a boolean, naming the source', () => {
        expect(
            configError(() => loadConfig([], { QZ_STREAM: 'maybe' }, CWD))
                .message
        ).toContain('QZ_STREAM');
    });
});

describe('leaderboards toggle', () => {
    test('is off by default', () => {
        expect(loadConfig([], {}, CWD).leaderboards).toBe(false);
    });

    test('can be turned on from env or flags, flags winning', () => {
        expect(loadConfig([], { QZ_LEADERBOARDS: 'true' }, CWD).leaderboards).toBe(true);
        expect(loadConfig(['--leaderboards', 'yes'], {}, CWD).leaderboards).toBe(true);
        expect(
            loadConfig(['--leaderboards', 'false'], { QZ_LEADERBOARDS: '1' }, CWD).leaderboards
        ).toBe(false);
    });

    test('rejects a value that is not a boolean, naming the source', () => {
        expect(
            configError(() => loadConfig([], { QZ_LEADERBOARDS: 'maybe' }, CWD))
                .message
        ).toContain('QZ_LEADERBOARDS');
    });
});

describe('binary defaults', () => {
    const binary = {
        dataDir: resolve('/app/data'),
        webDir: undefined,
        openBrowser: true,
    };

    test('apply when nothing is set', () => {
        const config = loadConfig([], {}, CWD, binary);
        expect(config.dataDir).toBe(resolve('/app/data'));
        expect(config.webDir).toBeUndefined();
        expect(config.openBrowser).toBe(true);
    });

    test('give way to flags, resolved against cwd', () => {
        const config = loadConfig(
            ['--web-dir', 'w', '--data-dir', 'd'],
            {},
            CWD,
            binary
        );
        expect(config.webDir).toBe(resolve(CWD, 'w'));
        expect(config.dataDir).toBe(resolve(CWD, 'd'));
    });
});

describe('browser launch', () => {
    test('is off by default outside the binary', () => {
        expect(loadConfig([], {}, CWD).openBrowser).toBe(false);
    });

    test('can be set from env or flags', () => {
        const binary = { dataDir: CWD, webDir: undefined, openBrowser: true };
        expect(
            loadConfig(['--open-browser', 'false'], {}, CWD, binary).openBrowser
        ).toBe(false);
        expect(
            loadConfig([], { QZ_OPEN_BROWSER: 'no' }, CWD, binary).openBrowser
        ).toBe(false);
        expect(
            loadConfig(['--open-browser', 'true'], {}, CWD).openBrowser
        ).toBe(true);
    });

    test('rejects a value that is not a boolean, naming the source', () => {
        expect(
            configError(() => loadConfig(['--open-browser', 'maybe'], {}, CWD))
                .message
        ).toContain('--open-browser');
    });
});

describe('USAGE', () => {
    test('documents the headless setup vars', () => {
        expect(USAGE).toContain('QZ_ADMIN_EMAIL');
        expect(USAGE).toContain('QZ_REGISTRATION_MODE');
    });

    test('documents the proxy and cookie settings', () => {
        expect(USAGE).toContain('QZ_TRUST_PROXY');
        expect(USAGE).toContain('QZ_INSECURE_COOKIES');
    });

    test('documents the AI chat toggle', () => {
        expect(USAGE).toContain('QZ_AI_CHAT');
    });

    test('documents the publishing toggle', () => {
        expect(USAGE).toContain('QZ_PUBLISH');
    });

    test('documents the minimum age', () => {
        expect(USAGE).toContain('--min-age');
        expect(USAGE).toContain('QZ_MIN_AGE');
    });

    test('documents the profiles setting', () => {
        expect(USAGE).toContain('--profiles');
        expect(USAGE).toContain('QZ_PROFILES');
    });

    test('documents the classes toggle', () => {
        expect(USAGE).toContain('QZ_CLASSES');
    });

    test('documents the stream toggle', () => {
        expect(USAGE).toContain('--stream');
        expect(USAGE).toContain('QZ_STREAM');
    });

    test('documents the leaderboards toggle', () => {
        expect(USAGE).toContain('--leaderboards');
        expect(USAGE).toContain('QZ_LEADERBOARDS');
    });

    test('documents the browser launch setting', () => {
        expect(USAGE).toContain('--open-browser');
        expect(USAGE).toContain('QZ_OPEN_BROWSER');
    });

    test('documents the healthcheck command', () => {
        expect(USAGE).toContain('healthcheck');
    });
});
