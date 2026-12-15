import { describe, expect, test } from 'bun:test';
import { createServer } from 'node:net';
import {
    bindServer,
    followsBoundPort,
    isAddrInUse,
    listenWithFallback,
    PORT_TRIES,
    portFallbackAllowed,
    storedPublicUrlFor,
    storedUrlFollowsPort,
} from './listen';

function inUse(port: number): Error {
    return Object.assign(new Error(`port ${port} in use`), {
        code: 'EADDRINUSE',
    });
}

/** A fake serve that fails for the given ports and records every call. */
function fakeServe(taken: Iterable<number>, code = 'EADDRINUSE') {
    const takenSet = new Set(taken);
    const calls: number[] = [];
    const serve = (port: number) => {
        calls.push(port);
        if (takenSet.has(port)) {
            throw code === 'EADDRINUSE'
                ? inUse(port)
                : Object.assign(new Error(`port ${port}: ${code}`), { code });
        }
        return { port };
    };
    return { serve, calls };
}

const range = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => from + i);

describe('listenWithFallback', () => {
    test('binds the first port when it is free', () => {
        const { serve, calls } = fakeServe([]);
        expect(listenWithFallback(8080, PORT_TRIES, serve)).toEqual({
            server: { port: 8080 },
            port: 8080,
        });
        expect(calls).toEqual([8080]);
    });

    test('tries the next ports while they are in use', () => {
        const { serve, calls } = fakeServe([8080, 8081]);
        expect(listenWithFallback(8080, PORT_TRIES, serve).port).toBe(8082);
        expect(calls).toEqual([8080, 8081, 8082]);
    });

    test('throws the first error when every try is taken', () => {
        const { serve, calls } = fakeServe(range(8080, PORT_TRIES));
        expect(() => listenWithFallback(8080, PORT_TRIES, serve)).toThrow(
            'port 8080 in use'
        );
        expect(calls).toHaveLength(PORT_TRIES);
    });

    test('rethrows any other error without retrying', () => {
        const { serve, calls } = fakeServe([8080], 'EACCES');
        expect(() => listenWithFallback(8080, PORT_TRIES, serve)).toThrow(
            'EACCES'
        );
        expect(calls).toEqual([8080]);
    });

    test('tries only the given port when tries is 1', () => {
        const { serve, calls } = fakeServe([8080]);
        expect(() => listenWithFallback(8080, 1, serve)).toThrow(
            'port 8080 in use'
        );
        expect(calls).toEqual([8080]);
    });

    test('stops at port 65535', () => {
        const { serve, calls } = fakeServe([65534, 65535]);
        expect(() => listenWithFallback(65534, PORT_TRIES, serve)).toThrow(
            'port 65534 in use'
        );
        expect(calls).toEqual([65534, 65535]);
    });
});

describe('isAddrInUse', () => {
    test('recognizes the error Bun.serve throws for a taken port', async () => {
        const holder = createServer();
        await new Promise<void>((done) =>
            holder.listen(0, '127.0.0.1', () => done())
        );
        try {
            const { port } = holder.address() as { port: number };
            let caught: unknown;
            try {
                void Bun.serve({
                    hostname: '127.0.0.1',
                    port,
                    fetch: () => new Response(),
                }).stop(true);
            } catch (err) {
                caught = err;
            }
            expect(isAddrInUse(caught)).toBe(true);
        } finally {
            holder.close();
        }
    });

    test('is false for other errors and non-errors', () => {
        expect(
            isAddrInUse(Object.assign(new Error('x'), { code: 'EACCES' }))
        ).toBe(false);
        expect(isAddrInUse(new Error('x'))).toBe(false);
        expect(isAddrInUse(undefined)).toBe(false);
        expect(isAddrInUse(null)).toBe(false);
    });
});

describe('followsBoundPort', () => {
    test.each([
        'http://localhost:8080',
        'http://127.0.0.1:8081',
        'http://[::1]:8089',
    ])('is true for the binary’s own origin %s', (url) => {
        expect(followsBoundPort(url, 8080)).toBe(true);
    });

    test.each([
        'http://localhost',
        'http://localhost:3000',
        'http://localhost:8090',
        'https://localhost:8080',
        'http://quiz.lan:8080',
        'not a url',
    ])('is false for %s', (url) => {
        expect(followsBoundPort(url, 8080)).toBe(false);
    });
});

describe('portFallbackAllowed', () => {
    const base = {
        portExplicit: false,
        opensBrowser: true,
        socialConfigured: false,
        configuredPublicUrl: undefined,
        storedPublicUrl: undefined,
        basePort: 8080,
    };

    test('allows fallback for a default-port binary that opens a browser', () => {
        expect(portFallbackAllowed(base)).toBe(true);
    });

    test('allows fallback when the stored URL is the binary’s own origin', () => {
        expect(
            portFallbackAllowed({
                ...base,
                storedPublicUrl: 'http://localhost:8080',
            })
        ).toBe(true);
    });

    test.each([
        ['an explicit port', { portExplicit: true }],
        ['no browser', { opensBrowser: false }],
        ['social sign-in', { socialConfigured: true }],
        [
            'a configured public URL',
            { configuredPublicUrl: 'http://localhost:8080' },
        ],
        ['a stored https URL', { storedPublicUrl: 'https://quiz.example.org' }],
        ['a stored proxy URL', { storedPublicUrl: 'http://localhost:3000' }],
    ])('refuses fallback with %s', (_, change) => {
        expect(portFallbackAllowed({ ...base, ...change })).toBe(false);
    });
});

describe('storedPublicUrlFor', () => {
    test('moves a stored own-origin URL to the bound port', () => {
        expect(
            storedPublicUrlFor('http://localhost:8080', true, 8080, 8081)
        ).toBe('http://localhost:8081');
        expect(
            storedPublicUrlFor('http://127.0.0.1:8083', true, 8080, 8080)
        ).toBe('http://127.0.0.1:8080');
    });

    test('moves a URL stored during a fallback run back to 8080', () => {
        expect(
            storedPublicUrlFor('http://localhost:8081', true, 8080, 8080)
        ).toBe('http://localhost:8080');
    });

    test('leaves other URLs alone', () => {
        expect(
            storedPublicUrlFor('http://localhost:3000', true, 8080, 8081)
        ).toBe('http://localhost:3000');
        expect(
            storedPublicUrlFor('https://quiz.example.org', true, 8080, 8081)
        ).toBe('https://quiz.example.org');
    });

    test('leaves the URL alone when it does not follow the port', () => {
        expect(
            storedPublicUrlFor('http://localhost:8081', false, 8080, 8080)
        ).toBe('http://localhost:8081');
    });

    test('keeps no URL as no URL', () => {
        expect(storedPublicUrlFor(undefined, true, 8080, 8081)).toBeUndefined();
    });
});

describe('storedUrlFollowsPort', () => {
    test('follows on a run that may fall back', () => {
        expect(
            storedUrlFollowsPort({
                autoPort: true,
                standalone: false,
                portExplicit: false,
            })
        ).toBe(true);
    });

    test('follows on the standalone binary with no port given', () => {
        expect(
            storedUrlFollowsPort({
                autoPort: false,
                standalone: true,
                portExplicit: false,
            })
        ).toBe(true);
    });

    test('does not follow on the standalone binary with a given port', () => {
        expect(
            storedUrlFollowsPort({
                autoPort: false,
                standalone: true,
                portExplicit: true,
            })
        ).toBe(false);
    });

    test('does not follow on a source run that cannot fall back', () => {
        expect(
            storedUrlFollowsPort({
                autoPort: false,
                standalone: false,
                portExplicit: false,
            })
        ).toBe(false);
    });
});

describe('bindServer', () => {
    test('has no notice when the port is free', () => {
        const { serve } = fakeServe([]);
        expect(
            bindServer({ host: '127.0.0.1', port: 8080, autoPort: true, serve })
        ).toEqual({ server: { port: 8080 }, notice: undefined });
    });

    test('names both ports when it falls back', () => {
        const { serve } = fakeServe([8080]);
        expect(
            bindServer({ host: '127.0.0.1', port: 8080, autoPort: true, serve })
                .notice
        ).toBe('Port 8080 is in use, so Quizaroni is using port 8081 instead.');
    });

    test('names the requested port and the ports it tried', () => {
        const { serve } = fakeServe(range(8080, PORT_TRIES));
        expect(() =>
            bindServer({ host: '127.0.0.1', port: 8080, autoPort: true, serve })
        ).toThrow(
            /^Could not listen on 127\.0\.0\.1:8080: .* Also tried ports 8081-8089\.$/
        );
    });

    test('does not mention other ports when the port was given', () => {
        const { serve, calls } = fakeServe([8080]);
        let message = '';
        try {
            bindServer({
                host: '127.0.0.1',
                port: 8080,
                autoPort: false,
                serve,
            });
        } catch (err) {
            message = (err as Error).message;
        }
        expect(message).toBe(
            'Could not listen on 127.0.0.1:8080: port 8080 in use'
        );
        expect(calls).toEqual([8080]);
    });

    test('does not mention other ports for another error', () => {
        const { serve } = fakeServe([8080], 'EACCES');
        let message = '';
        try {
            bindServer({ host: '::1', port: 8080, autoPort: true, serve });
        } catch (err) {
            message = (err as Error).message;
        }
        expect(message).toBe(
            'Could not listen on [::1]:8080: port 8080: EACCES'
        );
    });
});
