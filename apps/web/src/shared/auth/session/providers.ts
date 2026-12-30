export const SOCIAL_PROVIDERS = [
    'google',
    'github',
    'microsoft',
    'oidc',
] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

const NAMES: Record<Exclude<SocialProvider, 'oidc'>, string> = {
    google: 'Google',
    github: 'GitHub',
    microsoft: 'Microsoft',
};

/** The name on a provider's button. OIDC's is chosen by the server's owner. */
export const providerName = (
    id: SocialProvider,
    server: { oidcName?: string } | undefined
): string => (id === 'oidc' ? (server?.oidcName ?? 'SSO') : NAMES[id]);
