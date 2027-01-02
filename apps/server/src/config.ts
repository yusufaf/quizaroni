import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

export type ServerConfig = {
    dataDir: string;
    port: number;
    /** --port or QZ_PORT was given; only then is a taken port fatal. */
    portExplicit: boolean;
    host: string;
    /** Set only when given explicitly; otherwise derive it from the bound port with `defaultPublicUrl`. */
    publicUrl: string | undefined;
    /** undefined: serve the web app embedded in the standalone binary. */
    webDir: string | undefined;
    trustProxy: boolean;
    insecureCookies: boolean;
    aiChat: boolean;
    imageSearch: boolean;
    textbooks: boolean;
    driveBackup: boolean;
    publish: boolean;
    /** Who can have a public profile, before the other settings are applied (profiles/access.ts). */
    profiles: ProfilesSetting;
    /** Youngest age that can sign up, in years; 0 means nobody is asked. */
    minAge: number;
    classes: boolean;
    stream: boolean;
    leaderboards: boolean;
    /** Card images and audio per account, in bytes; 0 means no limit. */
    storageQuotaBytes: number;
    /** Study sets per account; 0 means no limit. */
    maxSets: number;
    /** Study sets per account on Explore; 0 means no limit. */
    maxPublishedSets: number;
    openBrowser: boolean;
};

/** Defaults that differ between running from source and the standalone binary. */
export type ConfigDefaults = {
    dataDir: string;
    webDir: string | undefined;
    openBrowser: boolean;
};

export class ConfigError extends Error {}

export const DEFAULT_PORT = 8080;
export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_STORAGE_QUOTA_MB = 1000;
export const DEFAULT_MAX_SETS = 1000;
export const DEFAULT_MAX_PUBLISHED_SETS = 100;
const BYTES_PER_MB = 1_000_000;
const MAX_LIMIT = 1_000_000_000;
const MAX_MIN_AGE = 99;
const DEFAULT_DATA_DIR = 'data';
const DEV_DEFAULTS: ConfigDefaults = {
    dataDir: DEFAULT_DATA_DIR,
    webDir: resolve(import.meta.dir, '../../web/dist'),
    openBrowser: false,
};
export const PROFILES_SETTINGS = ['off', 'teachers', 'everyone'] as const;
export type ProfilesSetting = (typeof PROFILES_SETTINGS)[number];
export const DEFAULT_PROFILES: ProfilesSetting = 'everyone';
const LOCAL_HOSTS = new Set(['127.0.0.1', '0.0.0.0', '::', '::1', 'localhost']);

export const USAGE = `Usage: quizaroni-server [command] [options]

Commands:
  healthcheck          Exit 0 if the server on --host/--port (QZ_HOST/QZ_PORT) reports healthy, else 1
  feature <set>        Feature a public set on Explore (--clear to unfeature)
  hide <set>           Take a set down: off Explore, its share link turned off, and its owner can't publish or share it again (--clear to undo, --owner for all of its owner's public sets)
  unpublish <set>      Make a set private: off Explore, and its share link turned off; its owner can publish or share it again
                       <set> is a study set id or its /view/ link
  import ...           Move the hosted Quizaroni into an empty data directory (server stopped)
  clean-photos         Remove location and other hidden data from images stored before version 0.13.0 (server stopped)
  claim-links          Make password reset links for accounts without a password
                       Run "<command> --help" for a command's options

Options (each can also be set with the QZ_* environment variable shown):
  --data-dir <path>    Directory for the database and all stored files (QZ_DATA_DIR, default ./data; the standalone binary uses a quizaroni-data folder next to it if one exists, else the OS app-data folder)
  --port <number>      Port to listen on, 0 for any free port (QZ_PORT, default ${DEFAULT_PORT}; the standalone binary tries the next ports when it is taken)
  --host <address>     Address to bind to (QZ_HOST, default ${DEFAULT_HOST})
  --public-url <url>   Public origin users reach the server at (QZ_PUBLIC_URL)
  --web-dir <path>     Directory holding the built web app (QZ_WEB_DIR, default: the app built into the binary, else ../web/dist)
  --trust-proxy <bool>  Trust X-Forwarded-For from one reverse proxy in front of the server (QZ_TRUST_PROXY, default false)
  --insecure-cookies <bool>  Allow session cookies over plain HTTP, for a trusted LAN without HTTPS (QZ_INSECURE_COOKIES, default false)
  --ai-chat <bool>     Let signed-in users chat with an AI provider through this server, using their own API key (QZ_AI_CHAT, default true)
  --image-search <bool>  Let signed-in users search Wikimedia Commons for free images and add them to cards, still in development (QZ_IMAGE_SEARCH, default false)
  --textbooks <bool>   Let users make study sets from free open textbooks; anyone can read the textbook pages (QZ_TEXTBOOKS, default false)
  --drive-backup <bool>  Let users back up their study sets to their own Google Drive every week; needs QZ_GOOGLE_CLIENT_ID and QZ_GOOGLE_CLIENT_SECRET (QZ_DRIVE_BACKUP, default false)
  --publish <bool>     Let users publish sets to Explore and share them by public link; off hides published sets until it's on again (QZ_PUBLISH, default true)
  --profiles <who>     Who can turn on a public profile page with their sets on Explore: off, teachers or everyone; needs --publish, and teachers also needs --classes and admin-approved teachers (QZ_PROFILES, default ${DEFAULT_PROFILES})
  --min-age <number>   Ask for birth month and year at sign-up and refuse anyone younger than this, 0 for off (QZ_MIN_AGE, default 0)
  --classes <bool>     Turn on classrooms, still in development: teacher roles and approvals (QZ_CLASSES, default false)
  --stream <bool>      Turn on the class stream, still in development: posts, comments and live updates; needs --classes (QZ_STREAM, default false)
  --leaderboards <bool>  Turn on class leaderboards, still in development: students can join a ranking of who studies most; needs --classes (QZ_LEADERBOARDS, default false)
  --storage-quota-mb <number>  Card images and audio each account can store, in MB, 0 for no limit (QZ_STORAGE_QUOTA_MB, default ${DEFAULT_STORAGE_QUOTA_MB})
  --max-sets <number>  Study sets each account can have, 0 for no limit (QZ_MAX_SETS, default ${DEFAULT_MAX_SETS})
  --max-published-sets <number>  Study sets each account can have on Explore, 0 for no limit (QZ_MAX_PUBLISHED_SETS, default ${DEFAULT_MAX_PUBLISHED_SETS})
  --open-browser <bool>  Open the app in a browser once started (QZ_OPEN_BROWSER, default true for the standalone binary on a desktop, else false)
  --help               Show this help

Headless setup (env only, used only while setup is incomplete):
  QZ_ADMIN_EMAIL        Email of the instance admin to create instead of running the setup wizard
  QZ_ADMIN_PASSWORD     Password for that admin, 8-128 characters
  QZ_REGISTRATION_MODE  open or invite_only (default invite_only)
  QZ_TEACHER_POLICY     admin_approved or self_declared (default admin_approved)

Email (env only, optional; without it, reset and invite messages go to the admin outbox):
  QZ_SMTP_HOST          SMTP server hostname or IP address (no URL, no port)
  QZ_SMTP_PORT          SMTP port (default 465 for tls, 587 for starttls, 25 for none)
  QZ_SMTP_SECURITY      tls, starttls or none (default tls on port 465, otherwise starttls)
  QZ_SMTP_USER          SMTP user name, set together with QZ_SMTP_PASSWORD
  QZ_SMTP_PASSWORD      SMTP password
  QZ_SMTP_FROM          Sender address, as address or "Name <address>"
  QZ_SIGNUP_NOTIFY_EMAIL
                        Address to email when someone creates an account (needs SMTP; off when unset)
  QZ_FEEDBACK_EMAIL     Address that gets feedback users send from the app; replies go to the user (needs SMTP; off when unset)
  QZ_REPORT_NOTIFY_EMAIL
                        Address to email when someone reports a public set, a public profile or an image from image search (needs SMTP; off when unset)

Sign in with Google, GitHub or Microsoft (env only, optional; each provider needs both its id and its secret):
  QZ_GOOGLE_CLIENT_ID      OAuth client id from Google Cloud Console
  QZ_GOOGLE_CLIENT_SECRET  Its client secret; register <public URL>/api/auth/callback/google as a redirect URI
  QZ_GITHUB_CLIENT_ID      Client id of a GitHub OAuth App
  QZ_GITHUB_CLIENT_SECRET  Its client secret; set <public URL>/api/auth/callback/github as the callback URL
  QZ_MICROSOFT_CLIENT_ID      Application (client) id of a Microsoft Entra app registration
  QZ_MICROSOFT_CLIENT_SECRET  Its client secret; register <public URL>/api/auth/callback/microsoft as a redirect URI
                           New accounts can sign up with them only while registration is open. An existing
                           account links only if its email is verified (the admin and imported accounts), and
                           never to Microsoft

Single sign-on with your own OpenID Connect provider (env only, optional):
  QZ_OIDC_ISSUER         Issuer URL of the provider, https:// (http:// on localhost only)
  QZ_OIDC_CLIENT_ID      Client id Quizaroni has there
  QZ_OIDC_CLIENT_SECRET  Its client secret; register <public URL>/api/auth/callback/oidc as a redirect URI
  QZ_OIDC_NAME           Name on the sign-in button (default SSO)
  QZ_OIDC_TRUST_EMAIL    Treat an email as verified when the provider doesn't say (default false). Only for
                         providers where people can't choose their own email
  QZ_OIDC_ALLOW_SIGNUP   Give anyone the provider accepts an account, even while registration is
                         invite-only (default false). Can't be used with QZ_MIN_AGE`;

const ENV_NAMES = {
    'data-dir': 'QZ_DATA_DIR',
    port: 'QZ_PORT',
    host: 'QZ_HOST',
    'public-url': 'QZ_PUBLIC_URL',
    'web-dir': 'QZ_WEB_DIR',
    'trust-proxy': 'QZ_TRUST_PROXY',
    'insecure-cookies': 'QZ_INSECURE_COOKIES',
    'ai-chat': 'QZ_AI_CHAT',
    'image-search': 'QZ_IMAGE_SEARCH',
    textbooks: 'QZ_TEXTBOOKS',
    'drive-backup': 'QZ_DRIVE_BACKUP',
    publish: 'QZ_PUBLISH',
    profiles: 'QZ_PROFILES',
    'min-age': 'QZ_MIN_AGE',
    classes: 'QZ_CLASSES',
    stream: 'QZ_STREAM',
    leaderboards: 'QZ_LEADERBOARDS',
    'storage-quota-mb': 'QZ_STORAGE_QUOTA_MB',
    'max-sets': 'QZ_MAX_SETS',
    'max-published-sets': 'QZ_MAX_PUBLISHED_SETS',
    'open-browser': 'QZ_OPEN_BROWSER',
} as const;

type OptionName = keyof typeof ENV_NAMES;

type Setting = { value: string; source: string };

export function urlHost(host: string): string {
    return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

export function defaultPublicUrl(host: string, port: number): string {
    return `http://${LOCAL_HOSTS.has(host) ? 'localhost' : urlHost(host)}:${port}`;
}

function parseFlags(argv: string[]): Partial<Record<OptionName, string>> {
    try {
        const { values } = parseArgs({
            args: argv,
            strict: true,
            allowPositionals: false,
            options: {
                'data-dir': { type: 'string' },
                port: { type: 'string' },
                host: { type: 'string' },
                'public-url': { type: 'string' },
                'web-dir': { type: 'string' },
                'trust-proxy': { type: 'string' },
                'insecure-cookies': { type: 'string' },
                'ai-chat': { type: 'string' },
                'image-search': { type: 'string' },
                textbooks: { type: 'string' },
                'drive-backup': { type: 'string' },
                publish: { type: 'string' },
                profiles: { type: 'string' },
                'min-age': { type: 'string' },
                classes: { type: 'string' },
                stream: { type: 'string' },
                leaderboards: { type: 'string' },
                'storage-quota-mb': { type: 'string' },
                'max-sets': { type: 'string' },
                'max-published-sets': { type: 'string' },
                'open-browser': { type: 'string' },
                help: { type: 'boolean' },
            },
        });
        return values;
    } catch (err) {
        const code = (err as { code?: unknown }).code;
        if (typeof code === 'string' && code.startsWith('ERR_PARSE_ARGS_')) {
            throw new ConfigError((err as Error).message);
        }
        throw err;
    }
}

function parsePort({ value, source }: Setting): number {
    const port = Number(value);
    if (!/^\d+$/.test(value) || port > 65535) {
        throw new ConfigError(
            `${source} must be an integer 0-65535 (got "${value}")`
        );
    }
    return port;
}

function parseLimit({ value, source }: Setting): number {
    const limit = Number(value);
    if (!/^\d+$/.test(value) || limit > MAX_LIMIT) {
        throw new ConfigError(
            `${source} must be a whole number up to ${MAX_LIMIT}, 0 for no limit (got "${value}")`
        );
    }
    return limit;
}

function parseMinAge({ value, source }: Setting): number {
    const age = Number(value);
    if (!/^\d+$/.test(value) || age > MAX_MIN_AGE) {
        throw new ConfigError(
            `${source} must be a whole number from 0 to ${MAX_MIN_AGE}, 0 for off (got "${value}")`
        );
    }
    return age;
}

function parseProfiles({ value, source }: Setting): ProfilesSetting {
    const normalized = value.trim().toLowerCase();
    const known = PROFILES_SETTINGS.find((name) => name === normalized);
    if (known) return known;
    throw new ConfigError(
        `${source} must be one of ${PROFILES_SETTINGS.join(', ')} (got "${value}")`
    );
}

const TRUE_VALUES = new Set(['true', '1', 'yes']);
const FALSE_VALUES = new Set(['false', '0', 'no']);

export function parseBoolean({ value, source }: Setting): boolean {
    const normalized = value.trim().toLowerCase();
    if (TRUE_VALUES.has(normalized)) return true;
    if (FALSE_VALUES.has(normalized)) return false;
    throw new ConfigError(`${source} must be true or false (got "${value}")`);
}

export function cookieWarning(
    publicUrl: string,
    insecureCookies: boolean
): string | undefined {
    const https = publicUrl.startsWith('https:');
    if (!https && !insecureCookies) {
        return `Public URL ${publicUrl} is plain HTTP, but session cookies are Secure: browsers keep them only over HTTPS (and on localhost in Chrome and Firefox). Serve Quizaroni over HTTPS, or set QZ_INSECURE_COOKIES=true on a trusted LAN.`;
    }
    if (https && insecureCookies) {
        return 'QZ_INSECURE_COOKIES is set but the public URL is HTTPS; session cookies will not be marked Secure.';
    }
    return undefined;
}

export function normalizePublicUrl(value: string): string | undefined {
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return undefined;
    }
    if (
        (url.protocol !== 'http:' && url.protocol !== 'https:') ||
        url.pathname !== '/' ||
        url.search ||
        url.hash
    ) {
        return undefined;
    }
    return url.origin;
}

function parsePublicUrl({ value, source }: Setting): string {
    const origin = normalizePublicUrl(value);
    if (origin === undefined) {
        throw new ConfigError(
            `${source} must be an http(s) origin with no path (got "${value}")`
        );
    }
    return origin;
}

export function resolvePublicUrl(o: {
    configured?: string;
    stored?: string;
    host: string;
    port: number;
}): string {
    return o.configured ?? o.stored ?? defaultPublicUrl(o.host, o.port);
}

export const REGISTRATION_MODES = ['open', 'invite_only'] as const;
export const TEACHER_POLICIES = ['admin_approved', 'self_declared'] as const;
export type RegistrationMode = (typeof REGISTRATION_MODES)[number];
export type TeacherPolicy = (typeof TEACHER_POLICIES)[number];

export function isRegistrationMode(value: string): value is RegistrationMode {
    return (REGISTRATION_MODES as readonly string[]).includes(value);
}

export function isTeacherPolicy(value: string): value is TeacherPolicy {
    return (TEACHER_POLICIES as readonly string[]).includes(value);
}

// zod 4's email regex (zod/v4/core/regexes.js), which Better Auth's sign-in checks
// emails against: an address it rejects could never log in.
const EMAIL_PATTERN =
    /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
const EMAIL_MAX = 254;

export function normalizeEmail(value: string): string | undefined {
    const email = value.trim().toLowerCase();
    return email.length <= EMAIL_MAX && EMAIL_PATTERN.test(email)
        ? email
        : undefined;
}

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

// UTF-16 code units, not code points: Better Auth rejects sign-in when
// password.length exceeds 128.
export function passwordLengthOk(password: string): boolean {
    return password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX;
}

export type AdminBootstrap = {
    email: string;
    password: string;
    registrationMode: RegistrationMode;
    teacherPolicy: TeacherPolicy;
};

export const ADMIN_ENV_VARS = [
    'QZ_ADMIN_EMAIL',
    'QZ_ADMIN_PASSWORD',
    'QZ_REGISTRATION_MODE',
    'QZ_TEACHER_POLICY',
] as const;

export function hasAdminEnv(env: Record<string, string | undefined>): boolean {
    return ADMIN_ENV_VARS.some((name) => Boolean(env[name]));
}

export function parseAdminBootstrap(
    env: Record<string, string | undefined>
): AdminBootstrap | undefined {
    const rawEmail = env.QZ_ADMIN_EMAIL || undefined;
    const password = env.QZ_ADMIN_PASSWORD || undefined;
    const mode = env.QZ_REGISTRATION_MODE || undefined;
    const policy = env.QZ_TEACHER_POLICY || undefined;

    if (rawEmail === undefined && password === undefined) {
        if (mode !== undefined || policy !== undefined) {
            throw new ConfigError(
                'QZ_REGISTRATION_MODE and QZ_TEACHER_POLICY are only used with QZ_ADMIN_EMAIL/QZ_ADMIN_PASSWORD'
            );
        }
        return undefined;
    }
    if (rawEmail === undefined || password === undefined) {
        throw new ConfigError(
            'QZ_ADMIN_EMAIL and QZ_ADMIN_PASSWORD must be set together'
        );
    }
    const email = normalizeEmail(rawEmail);
    if (email === undefined) {
        throw new ConfigError(
            `QZ_ADMIN_EMAIL must be a valid email address (got "${rawEmail}")`
        );
    }
    if (!passwordLengthOk(password)) {
        throw new ConfigError(
            `QZ_ADMIN_PASSWORD must be ${PASSWORD_MIN}-${PASSWORD_MAX} characters`
        );
    }
    if (mode !== undefined && !isRegistrationMode(mode)) {
        throw new ConfigError(
            `QZ_REGISTRATION_MODE must be one of ${REGISTRATION_MODES.join(', ')} (got "${mode}")`
        );
    }
    if (policy !== undefined && !isTeacherPolicy(policy)) {
        throw new ConfigError(
            `QZ_TEACHER_POLICY must be one of ${TEACHER_POLICIES.join(', ')} (got "${policy}")`
        );
    }
    return {
        email,
        password,
        registrationMode: mode ?? 'invite_only',
        teacherPolicy: policy ?? 'admin_approved',
    };
}

// The one rule for where the data lives (flag > QZ_DATA_DIR > default), shared by
// the server and the tools that open its DB without needing the rest of the config.
export function resolveDataDir(
    flag: string | undefined,
    env: Record<string, string | undefined>,
    cwd: string,
    defaults: ConfigDefaults = DEV_DEFAULTS
): string {
    if (flag === '') throw new ConfigError('--data-dir must not be empty');
    return resolve(
        cwd,
        flag ?? (env[ENV_NAMES['data-dir']] || defaults.dataDir)
    );
}

export function loadConfig(
    argv: string[],
    env: Record<string, string | undefined>,
    cwd: string,
    defaults: ConfigDefaults = DEV_DEFAULTS
): ServerConfig {
    const flags = parseFlags(argv);

    const setting = (name: OptionName): Setting | undefined => {
        const flag = flags[name];
        if (flag !== undefined) {
            if (flag === '')
                throw new ConfigError(`--${name} must not be empty`);
            return { value: flag, source: `--${name}` };
        }
        const envName = ENV_NAMES[name];
        const fromEnv = env[envName];
        return fromEnv ? { value: fromEnv, source: envName } : undefined;
    };

    const portSetting = setting('port');
    const port = portSetting ? parsePort(portSetting) : DEFAULT_PORT;
    const host = setting('host')?.value ?? DEFAULT_HOST;
    const publicUrlSetting = setting('public-url');
    const publicUrl = publicUrlSetting
        ? parsePublicUrl(publicUrlSetting)
        : undefined;
    const webDir = setting('web-dir');
    const trustProxy = setting('trust-proxy');
    const insecureCookies = setting('insecure-cookies');
    const aiChat = setting('ai-chat');
    const imageSearch = setting('image-search');
    const textbooks = setting('textbooks');
    const driveBackup = setting('drive-backup');
    const publish = setting('publish');
    const profiles = setting('profiles');
    const minAge = setting('min-age');
    const classes = setting('classes');
    const stream = setting('stream');
    const leaderboards = setting('leaderboards');
    const storageQuotaMb = setting('storage-quota-mb');
    const maxSets = setting('max-sets');
    const maxPublishedSets = setting('max-published-sets');
    const openBrowser = setting('open-browser');

    return {
        dataDir: resolveDataDir(flags['data-dir'], env, cwd, defaults),
        port,
        portExplicit: portSetting !== undefined,
        host,
        publicUrl,
        webDir: webDir ? resolve(cwd, webDir.value) : defaults.webDir,
        trustProxy: trustProxy ? parseBoolean(trustProxy) : false,
        insecureCookies: insecureCookies
            ? parseBoolean(insecureCookies)
            : false,
        aiChat: aiChat ? parseBoolean(aiChat) : true,
        imageSearch: imageSearch ? parseBoolean(imageSearch) : false,
        textbooks: textbooks ? parseBoolean(textbooks) : false,
        driveBackup: driveBackup ? parseBoolean(driveBackup) : false,
        publish: publish ? parseBoolean(publish) : true,
        profiles: profiles ? parseProfiles(profiles) : DEFAULT_PROFILES,
        minAge: minAge ? parseMinAge(minAge) : 0,
        classes: classes ? parseBoolean(classes) : false,
        stream: stream ? parseBoolean(stream) : false,
        leaderboards: leaderboards ? parseBoolean(leaderboards) : false,
        storageQuotaBytes:
            (storageQuotaMb
                ? parseLimit(storageQuotaMb)
                : DEFAULT_STORAGE_QUOTA_MB) * BYTES_PER_MB,
        maxSets: maxSets ? parseLimit(maxSets) : DEFAULT_MAX_SETS,
        maxPublishedSets: maxPublishedSets
            ? parseLimit(maxPublishedSets)
            : DEFAULT_MAX_PUBLISHED_SETS,
        openBrowser: openBrowser
            ? parseBoolean(openBrowser)
            : defaults.openBrowser,
    };
}
