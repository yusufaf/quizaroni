import { ConfigError, parseBoolean } from '../config';
import { AUTH_BASE_PATH } from './auth';
import {
    type OIDC_PROVIDER_ID,
    SOCIAL_PROVIDER_IDS,
    type SocialProviderId,
} from './provider-ids';

type BuiltInProviderId = Exclude<SocialProviderId, typeof OIDC_PROVIDER_ID>;

export type SocialProviderConfig = { clientId: string; clientSecret: string };
export type OidcConfig = SocialProviderConfig & {
    /** Without a trailing slash, so adding or dropping one unlinks nobody. */
    issuer: string;
    name: string;
    trustEmail: boolean;
    allowSignUp: boolean;
};
export type SocialConfig = Partial<
    Record<BuiltInProviderId, SocialProviderConfig>
> & { oidc?: OidcConfig };

const ENV_NAMES = {
    google: ['QZ_GOOGLE_CLIENT_ID', 'QZ_GOOGLE_CLIENT_SECRET'],
    github: ['QZ_GITHUB_CLIENT_ID', 'QZ_GITHUB_CLIENT_SECRET'],
    microsoft: ['QZ_MICROSOFT_CLIENT_ID', 'QZ_MICROSOFT_CLIENT_SECRET'],
} as const satisfies Record<BuiltInProviderId, readonly [string, string]>;
const BUILT_IN_IDS = ['google', 'github', 'microsoft'] as const;

const OIDC_ENV = {
    issuer: 'QZ_OIDC_ISSUER',
    clientId: 'QZ_OIDC_CLIENT_ID',
    clientSecret: 'QZ_OIDC_CLIENT_SECRET',
    name: 'QZ_OIDC_NAME',
    trustEmail: 'QZ_OIDC_TRUST_EMAIL',
    allowSignUp: 'QZ_OIDC_ALLOW_SIGNUP',
} as const;
export const OIDC_DEFAULT_NAME = 'SSO';
export const OIDC_NAME_MAX = 40;

export const SOCIAL_ENV_VARS = [
    ...BUILT_IN_IDS.flatMap((id) => ENV_NAMES[id]),
    ...Object.values(OIDC_ENV),
];

const LABELS: Record<SocialProviderId, string> = {
    google: 'Google',
    github: 'GitHub',
    microsoft: 'Microsoft',
    oidc: 'OIDC',
};

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function parseIssuer(value: string): string {
    let url: URL | undefined;
    try {
        url = new URL(value);
    } catch {
        // Refused below.
    }
    if (
        !url ||
        (url.protocol !== 'https:' &&
            !(url.protocol === 'http:' && LOCAL_HOSTNAMES.has(url.hostname))) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
    ) {
        throw new ConfigError(
            `${OIDC_ENV.issuer} must be an https:// URL with no user name, query or fragment (http:// works on localhost only)`
        );
    }
    return url.href.replace(/[/#?]+$/, '');
}

function parseOidc(
    env: Record<string, string | undefined>,
    minAge: number
): OidcConfig | undefined {
    const read = (name: string) => env[name]?.trim() || undefined;
    const issuer = read(OIDC_ENV.issuer);
    const clientId = read(OIDC_ENV.clientId);
    const clientSecret = read(OIDC_ENV.clientSecret);
    if (!issuer && !clientId && !clientSecret) return undefined;
    if (!issuer || !clientId || !clientSecret) {
        throw new ConfigError(
            `${OIDC_ENV.issuer}, ${OIDC_ENV.clientId} and ${OIDC_ENV.clientSecret} must be set together`
        );
    }
    const flag = (source: string) => {
        const value = read(source);
        return value !== undefined && parseBoolean({ value, source });
    };
    const name = read(OIDC_ENV.name) ?? OIDC_DEFAULT_NAME;
    if (name.length > OIDC_NAME_MAX || /\p{Cc}/u.test(name)) {
        throw new ConfigError(
            `${OIDC_ENV.name} must be one line of at most ${OIDC_NAME_MAX} characters`
        );
    }
    const allowSignUp = flag(OIDC_ENV.allowSignUp);
    // Those accounts would start on the login page, which never asks for a
    // birth date, so every one of them would be refused.
    if (allowSignUp && minAge > 0) {
        throw new ConfigError(
            `${OIDC_ENV.allowSignUp} can't be used with QZ_MIN_AGE`
        );
    }
    return {
        issuer: parseIssuer(issuer),
        clientId,
        clientSecret,
        name,
        trustEmail: flag(OIDC_ENV.trustEmail),
        allowSignUp,
    };
}

// Errors name the variables, never the id or the secret.
export function parseSocialConfig(
    env: Record<string, string | undefined>,
    minAge = 0
): SocialConfig {
    const config: SocialConfig = {};
    for (const id of BUILT_IN_IDS) {
        const [idName, secretName] = ENV_NAMES[id];
        const clientId = env[idName]?.trim() || undefined;
        const clientSecret = env[secretName]?.trim() || undefined;
        if (clientId === undefined && clientSecret === undefined) continue;
        if (clientId === undefined || clientSecret === undefined) {
            throw new ConfigError(
                `${idName} and ${secretName} must be set together`
            );
        }
        config[id] = { clientId, clientSecret };
    }
    const oidc = parseOidc(env, minAge);
    if (oidc) config.oidc = oidc;
    return config;
}

export function socialProviderIds(config: SocialConfig): SocialProviderId[] {
    return SOCIAL_PROVIDER_IDS.filter((id) => config[id] !== undefined);
}

// The full URI is printed only for a configured public URL; otherwise the
// real one isn't known yet (it may come from the setup wizard or the bound port).
export function describeSocial(
    config: SocialConfig,
    configuredPublicUrl: string | undefined
): string {
    const ids = socialProviderIds(config);
    if (ids.length === 0) {
        return 'Sign-in with Google, GitHub, Microsoft or OIDC is not configured (QZ_GOOGLE_CLIENT_ID, QZ_GITHUB_CLIENT_ID, QZ_MICROSOFT_CLIENT_ID, QZ_OIDC_ISSUER).';
    }
    const uris = ids.map(
        (id) => `${configuredPublicUrl ?? ''}${AUTH_BASE_PATH}/callback/${id}`
    );
    const where = configuredPublicUrl
        ? 'Redirect URIs to register'
        : 'Redirect URIs to register, relative to the public URL';
    return `Sign-in providers: ${ids.map((id) => LABELS[id]).join(', ')}. ${where}: ${uris.join(', ')}`;
}

export function socialUrlWarning(
    config: SocialConfig,
    publicUrl: string
): string | undefined {
    if (socialProviderIds(config).length === 0) return undefined;
    let url: URL;
    try {
        url = new URL(publicUrl);
    } catch {
        return undefined;
    }
    if (url.protocol !== 'http:' || LOCAL_HOSTNAMES.has(url.hostname)) {
        return undefined;
    }
    return `Public URL ${publicUrl} is plain HTTP; sign-in providers expect an HTTPS redirect URI. Serve Quizaroni over HTTPS.`;
}
