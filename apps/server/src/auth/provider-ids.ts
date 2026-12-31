// On their own, free of imports: auth.ts and the account code both need them.
export const MICROSOFT_PROVIDER_ID = 'microsoft';
export const OIDC_PROVIDER_ID = 'oidc';
export const SOCIAL_PROVIDER_IDS = [
    'google',
    'github',
    MICROSOFT_PROVIDER_ID,
    OIDC_PROVIDER_ID,
] as const;
export type SocialProviderId = (typeof SOCIAL_PROVIDER_IDS)[number];
