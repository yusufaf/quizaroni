import { genericOAuth, type GenericOAuthConfig } from 'better-auth/plugins';
import { OIDC_PROVIDER_ID } from './provider-ids';
import type { OidcConfig } from './social-config';

export const OIDC_DISCOVERY_TIMEOUT_MS = 5000;

function providerConfig(oidc: OidcConfig): GenericOAuthConfig {
    return {
        providerId: OIDC_PROVIDER_ID,
        name: oidc.name,
        clientId: oidc.clientId,
        clientSecret: oidc.clientSecret,
        discoveryUrl: `${oidc.issuer}/.well-known/openid-configuration`,
        requireIdTokenVerification: true,
        scopes: ['openid', 'profile', 'email'],
        pkce: true,
        // Without allowSignUp, sign-up must be asked for, as with the other
        // providers.
        disableImplicitSignUp: !oidc.allowSignUp,
        // `sub` is unique only within one issuer, so after QZ_OIDC_ISSUER
        // changes, a bare one could sign someone in as another person. An
        // issuer never holds a "#".
        accountSubject: ({ profile, tokens }) => {
            // Without one, the plugin falls back to the userinfo answer and
            // checks no signature, audience or nonce.
            if (!tokens.idToken) throw new Error('The provider sent no ID token');
            if (!profile.sub) throw new Error('The provider sent no subject');
            return `${oidc.issuer}#${profile.sub}`;
        },
        // Trust fills in a missing claim only. An explicit false stands, or
        // anyone able to choose their email at the provider could enter the
        // account that has it here, the admin's included. Always set, because
        // the plugin would also take a claim named `emailVerified`.
        mapProfileToUser: ({ email_verified: claim }) => ({
            emailVerified:
                claim === undefined
                    ? oidc.trustEmail
                    : claim === true || claim === 'true',
        }),
    };
}

const SIGN_IN_PATHS: (string | undefined)[] = [
    '/sign-in/social',
    '/callback/:id',
];

/**
 * Better Auth's generic OAuth plugin fetches the discovery document while it
 * starts, with no time limit, and every request waits for that. A provider that
 * hangs would take password sign-in and all sessions down with it, so after
 * `timeoutMs` start-up goes on with the provider marked pending, as the plugin
 * itself does after a failed fetch. It then tries again on the next sign-in.
 */
export function oidcPlugin(
    oidc: OidcConfig,
    timeoutMs = OIDC_DISCOVERY_TIMEOUT_MS
) {
    const config = providerConfig(oidc);
    const plugin = genericOAuth({ config: [config] });
    type Init = typeof plugin.init;
    const init = async (ctx: Parameters<Init>[0]) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const pending = new Promise<Awaited<ReturnType<Init>>>((resolve) => {
            timer = setTimeout(() => {
                console.warn(
                    '[auth] The OIDC provider did not answer in time. Trying again at the next sign-in with it.'
                );
                resolve({
                    context: {
                        socialProviders: ctx.socialProviders,
                        genericOAuthPendingDiscovery: new Map([
                            [config.providerId, config],
                        ]),
                    },
                });
            }, timeoutMs);
        });
        try {
            return await Promise.race([plugin.init(ctx), pending]);
        } finally {
            clearTimeout(timer);
        }
    };
    return {
        ...plugin,
        init,
        hooks: {
            // The plugin would try again on any auth request that names the
            // provider, past the sign-in rate limit.
            before: plugin.hooks.before.map((hook) => ({
                ...hook,
                matcher: (ctx: Parameters<typeof hook.matcher>[0]) =>
                    SIGN_IN_PATHS.includes(ctx.path) && hook.matcher(ctx),
            })),
        },
    };
}
