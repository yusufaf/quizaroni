// @vitest-environment jsdom
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vite-plus/test';
import { lazy, Suspense, useEffect } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    SessionProvider,
    useSession,
} from 'shared/auth/session/SessionProvider';
import AppRoutes from './AppRoutes';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));
vi.mock('views/Landing/Landing', () => ({ default: () => 'landing page' }));
vi.mock('views/Home/Home', () => ({ default: () => 'home page' }));
vi.mock('views/Import/Import', () => ({ default: () => 'import page' }));
vi.mock('views/ChangePassword/ChangePasswordForm', () => ({
    default: () => `change password, then ${useLocation().state?.from}`,
}));
vi.mock('views/NotFound/NotFound', () => ({ default: () => 'not found' }));

const renderAt = (path: string) => {
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('null', { status: 200 }))
    );
    render(
        <QueryClientProvider client={new QueryClient()}>
            <MemoryRouter initialEntries={[path]}>
                <SessionProvider>
                    <AppRoutes />
                </SessionProvider>
            </MemoryRouter>
        </QueryClientProvider>
    );
};

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('AppRoutes auth forms', () => {
    it('serves the built-in login form', async () => {
        renderAt('/login');
        expect(await screen.findByLabelText(/fields\.email/)).toBeTruthy();
    });

    it('serves the built-in sign-up form', async () => {
        renderAt('/signUp');
        expect(await screen.findByLabelText(/fields\.name/)).toBeTruthy();
    });

    it('keeps the sign-up form on screen when the providers request fails', async () => {
        renderAt('/signUp');
        const name = await screen.findByLabelText(/fields\.name/);
        await new Promise((r) => setTimeout(r, 100));
        expect(screen.getByLabelText(/fields\.name/)).toBe(name);
        const calls = vi
            .mocked(fetch)
            .mock.calls.filter(([url]) => url === '/api/auth/providers');
        expect(calls.length).toBeLessThanOrEqual(2);
    });

    it('has no Logto callback route', async () => {
        renderAt('/callback');
        expect(await screen.findByText('not found')).toBeTruthy();
    });

    it('serves the forgot-password form', async () => {
        renderAt('/forgot-password');
        expect(
            await screen.findByRole('button', { name: 'forgot.submit' })
        ).toBeTruthy();
    });

    it('serves the reset-password form', async () => {
        renderAt('/reset-password?token=abc');
        expect(
            await screen.findByRole('button', { name: 'reset.submit' })
        ).toBeTruthy();
    });
});

describe('returning to the page that asked for an account', () => {
    const json = (body: unknown) =>
        new Response(JSON.stringify(body), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });

    // Like the nav's streak badge: signing in adds code that is still loading
    // to a Suspense boundary already on screen, so React holds that render back
    // and the router's transition can commit before it.
    const renderApp = (path: string, mustChangePassword = false) => {
        const Badge = lazy(() => new Promise<never>(() => {}));
        const Nav = () => (
            <Suspense fallback={null}>
                nav
                {useSession().isAuthenticated && <Badge />}
            </Suspense>
        );
        const visited: string[] = [];
        const Trail = () => {
            const { pathname } = useLocation();
            useEffect(() => {
                visited.push(pathname);
            }, [pathname]);
            return null;
        };
        // In jsdom, window.event keeps a finished focus event, so React gives
        // every later update sync priority, which hides the race.
        vi.stubGlobal('event', undefined);
        const user = {
            id: 'u1',
            email: 'ada@example.com',
            name: 'Ada',
            mustChangePassword,
        };
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) =>
                json(/sign-(in|up)/.test(url) ? { token: 't', user } : null)
            )
        );
        render(
            <QueryClientProvider client={new QueryClient()}>
                <SessionProvider>
                    <MemoryRouter
                        initialEntries={[
                            { pathname: path, state: { from: '/import' } },
                        ]}
                    >
                        <Trail />
                        <Nav />
                        <AppRoutes />
                    </MemoryRouter>
                </SessionProvider>
            </QueryClientProvider>
        );
        return visited;
    };

    const fill = async (label: RegExp) =>
        fireEvent.change(await screen.findByLabelText(label), {
            target: { value: 'ada@example.com' },
        });

    beforeEach(() => localStorage.clear());

    it.each([
        [
            '/signUp',
            [
                /fields\.name/,
                /fields\.email/,
                /^fields\.password/,
                /fields\.confirmPassword/,
            ],
            'signup.submit',
        ],
        ['/login', [/fields\.email/, /fields\.password/], 'login.submit'],
    ])('goes straight from %s to it', async (path, labels, button) => {
        const visited = renderApp(path);
        for (const label of labels) await fill(label);
        fireEvent.click(screen.getByRole('button', { name: button }));

        expect(await screen.findByText(/(import|home) page/)).toBeTruthy();
        expect(visited).toEqual([path, '/import']);
    });

    it('changes a temporary password first', async () => {
        const visited = renderApp('/login', true);
        for (const label of [/fields\.email/, /fields\.password/]) {
            await fill(label);
        }
        fireEvent.click(screen.getByRole('button', { name: 'login.submit' }));

        expect(
            await screen.findByText('change password, then /import')
        ).toBeTruthy();
        expect(visited).toEqual(['/login', '/change-password']);
    });
});
