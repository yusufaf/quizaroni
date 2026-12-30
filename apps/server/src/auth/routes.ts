import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie, setCookie } from 'hono/cookie';
import type { Db } from '../db';
import { parseBirthMonth } from './age-check';
import { type AuthHandle, CLIENT_IP_HEADER, registrationOpen } from './auth';
import { pickClientIp, socketIp } from './client-ip';
import type { SocialProviderId } from './provider-ids';
import type { OidcConfig } from './social-config';

// Only the endpoints the web app uses; everything else under /api/auth falls
// through to the /api 404 so endpoints like update-user stay unreachable.
// Reset links point at the web app, so Better Auth's GET /reset-password/:token
// redirect isn't needed. The social routes are added per configured provider.
export const AUTH_ROUTES = [
    ['GET', '/get-session'],
    ['POST', '/sign-in/email'],
    ['POST', '/sign-up/email'],
    ['POST', '/sign-out'],
    ['POST', '/request-password-reset'],
    ['POST', '/reset-password'],
    ['POST', '/delete-user'],
    ['POST', '/change-password'],
] as const;

const BODY_LIMIT_BYTES = 16 * 1024;

type Env = { Variables: { clientIp: string | undefined } };

function socialRoutes(
    providers: readonly SocialProviderId[]
): readonly (readonly [string, string])[] {
    if (providers.length === 0) return [];
    return [
        ['POST', '/sign-in/social'],
        ...providers.map((id) => ['GET', `/callback/${id}`] as const),
    ];
}

export function authRoutes(deps: {
    db: Db;
    auth: AuthHandle;
    trustProxy: boolean;
    social?: readonly SocialProviderId[];
    oidc?: Pick<OidcConfig, 'name' | 'allowSignUp'>;
}): Hono<Env> {
    const routes = new Hono<Env>();
    let warnedUntrustedProxy = false;

    // Before bodyLimit: it may replace c.req.raw, and Bun's requestIP returns
    // null for a copied Request.
    routes.use('*', async (c, next) => {
        const forwardedFor = c.req.header('x-forwarded-for');
        if (!deps.trustProxy && forwardedFor && !warnedUntrustedProxy) {
            warnedUntrustedProxy = true;
            console.warn(
                'A request carried X-Forwarded-For, but QZ_TRUST_PROXY is off, so all clients behind that proxy share one sign-in rate limit. Set QZ_TRUST_PROXY=true if a reverse proxy fronts Quizaroni.'
            );
        }
        c.set(
            'clientIp',
            pickClientIp(socketIp(c), forwardedFor, deps.trustProxy)
        );
        return next();
    });

    routes.post(
        '*',
        bodyLimit({
            maxSize: BODY_LIMIT_BYTES,
            onError: (c) => c.json({ message: 'Payload too large' }, 413),
        })
    );

    // What the sign-in and sign-up pages need to decide which buttons to show.
    routes.get('/providers', (c) => {
        c.header('Cache-Control', 'no-store');
        const { ageCheck } = deps.auth();
        return c.json({
            providers: [...(deps.social ?? [])],
            registrationOpen: registrationOpen(deps.db),
            ageCheck: ageCheck.status(getCookie(c, ageCheck.cookieName)),
            ...(deps.oidc && {
                oidcName: deps.oidc.name,
                oidcSignUp: deps.oidc.allowSignUp,
            }),
        });
    });

    routes.post('/age-check', async (c) => {
        c.header('Cache-Control', 'no-store');
        const { ageCheck } = deps.auth();
        const status = ageCheck.status(getCookie(c, ageCheck.cookieName));
        if (status === 'off') return c.json({ message: 'Not found' }, 404);
        // No second try, and no new cookie that would restart the day.
        if (status === 'failed') return c.json({ passed: false });
        // Caught here so that nothing about the answer reaches the error log.
        const body: unknown = await c.req.json().catch(() => undefined);
        const birth = parseBirthMonth(body, new Date());
        if (!birth) {
            return c.json(
                {
                    code: 'INVALID_BIRTH_DATE',
                    message: 'Enter a valid birth month and year.',
                },
                400
            );
        }
        const { passed, value, maxAge } = ageCheck.answer(birth);
        setCookie(c, ageCheck.cookieName, value, ageCheck.cookieOptions(maxAge));
        return c.json({ passed });
    });

    for (const [method, path] of [
        ...AUTH_ROUTES,
        ...socialRoutes(deps.social ?? []),
    ]) {
        routes.on(method, path, (c) => {
            const { auth, publicUrl } = deps.auth();
            const headers = new Headers(c.req.raw.headers);
            headers.delete(CLIENT_IP_HEADER);
            const ip = c.get('clientIp');
            if (ip) headers.set(CLIENT_IP_HEADER, ip);
            // The API guard accepted this as same-origin; without the rewrite
            // Better Auth would compare against the internal request URL.
            if (
                headers.get('origin') === 'null' &&
                headers.get('sec-fetch-site') === 'same-origin'
            ) {
                headers.set('origin', publicUrl);
            }
            return auth.handler(new Request(c.req.raw, { headers }));
        });
    }

    return routes;
}
