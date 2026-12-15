import { urlHost } from './config';

/** The default port and the next ones, tried in turn when the port wasn't given. */
export const PORT_TRIES = 10;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Bun.serve throws this for a taken port, and also for an address it can't bind. */
export function isAddrInUse(err: unknown): boolean {
    return (err as { code?: unknown } | null)?.code === 'EADDRINUSE';
}

export function listenWithFallback<T>(
    port: number,
    tries: number,
    serve: (port: number) => T
): { server: T; port: number } {
    let firstError: unknown;
    for (let i = 0; i < tries && port + i <= 65535; i++) {
        try {
            return { server: serve(port + i), port: port + i };
        } catch (err) {
            if (!isAddrInUse(err)) throw err;
            if (i === 0) firstError = err;
        }
    }
    // The first error names the port that was asked for.
    throw firstError;
}

/** The URL is the binary's own origin on one of the ports it may bind, not a proxy in front of it. */
export function followsBoundPort(url: string, basePort: number): boolean {
    let u: URL;
    try {
        u = new URL(url);
    } catch {
        return false;
    }
    if (u.protocol !== 'http:' || !LOOPBACK_HOSTS.has(u.hostname)) return false;
    const port = u.port === '' ? 80 : Number(u.port);
    return port >= basePort && port < basePort + PORT_TRIES;
}

export function portFallbackAllowed(o: {
    portExplicit: boolean;
    opensBrowser: boolean;
    /** OAuth redirect URIs are registered for one port. */
    socialConfigured: boolean;
    configuredPublicUrl: string | undefined;
    storedPublicUrl: string | undefined;
    basePort: number;
}): boolean {
    return (
        !o.portExplicit &&
        o.opensBrowser &&
        !o.socialConfigured &&
        o.configuredPublicUrl === undefined &&
        (o.storedPublicUrl === undefined ||
            followsBoundPort(o.storedPublicUrl, o.basePort))
    );
}

/**
 * Whether a stored own-origin URL follows the port bound now: on a run that may
 * fall back, and on the standalone binary with no port given, whose earlier runs
 * may have fallen back. Any other run leaves it alone: it may sit behind a port
 * mapping, where the stored port is the outside one.
 */
export function storedUrlFollowsPort(o: {
    autoPort: boolean;
    standalone: boolean;
    portExplicit: boolean;
}): boolean {
    return o.autoPort || (o.standalone && !o.portExplicit);
}

/**
 * The setup wizard stores the origin it was opened at. When `followsPort`
 * (see storedUrlFollowsPort), that origin follows whichever port this run bound.
 */
export function storedPublicUrlFor(
    stored: string | undefined,
    followsPort: boolean,
    basePort: number,
    port: number
): string | undefined {
    if (!followsPort || stored === undefined) return stored;
    if (!followsBoundPort(stored, basePort)) return stored;
    const u = new URL(stored);
    u.port = String(port);
    return u.origin;
}

export function bindServer<T>(o: {
    host: string;
    port: number;
    autoPort: boolean;
    serve: (port: number) => T;
}): { server: T; notice: string | undefined } {
    try {
        const bound = listenWithFallback(
            o.port,
            o.autoPort ? PORT_TRIES : 1,
            o.serve
        );
        return {
            server: bound.server,
            notice:
                bound.port === o.port
                    ? undefined
                    : `Port ${o.port} is in use, so Quizaroni is using port ${bound.port} instead.`,
        };
    } catch (err) {
        const tried =
            o.autoPort && isAddrInUse(err)
                ? ` Also tried ports ${o.port + 1}-${Math.min(o.port + PORT_TRIES - 1, 65535)}.`
                : '';
        throw new Error(
            `Could not listen on ${urlHost(o.host)}:${o.port}: ${(err as Error).message}${tried}`
        );
    }
}
