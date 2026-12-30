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
        accountSubject: ({ profile }) => {
            if (!profile.sub) throw new Error('The provider sent no subject');
            return `${oidc.issuer}#${profile.sub}`;
        },
        // Fills in a missing claim only. An explicit false stands, or anyone
        // able to edit their email at the provider could enter the account
        // that has it here, the admin's included.
        mapProfileToUser: (profile) =>
            oidc.trustEmail && profile.email_verified === undefined
                ? { emailVerified: true }
                : {},
    };
}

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
    return { ...plugin, init };
}
