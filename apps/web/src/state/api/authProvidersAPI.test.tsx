// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useAgeCheck, useAuthProviders } from './authProvidersAPI';

const respond = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

const renderWith = <T,>(useHook: () => T) => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(useHook, { wrapper });
};
const render = () => renderWith(useAuthProviders);

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('useAuthProviders', () => {
    it('is undefined while loading, then follows the server', async () => {
        const fetch = vi.fn().mockResolvedValue(
            respond(200, {
                providers: ['google', 'github'],
                registrationOpen: true,
            })
        );
        vi.stubGlobal('fetch', fetch);
        const { result } = render();
        expect(result.current).toBeUndefined();
        await waitFor(() =>
            expect(result.current).toEqual({
                providers: ['google', 'github'],
                registrationOpen: true,
                ageCheck: 'off',
            })
        );
        expect(fetch.mock.calls[0]![0]).toBe('/api/auth/providers');
    });

    it('passes on the OIDC name and sign-up rule', async () => {
        const answer = {
            providers: ['oidc'],
            registrationOpen: false,
            ageCheck: 'off',
            oidcName: 'School login',
            oidcSignUp: true,
        };
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(200, answer)));
        const { result } = render();
        await waitFor(() => expect(result.current).toEqual(answer));
    });

    it('drops providers this version does not know', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(
                respond(200, {
                    providers: ['gitlab', 'github'],
                    registrationOpen: false,
                })
            )
        );
        const { result } = render();
        await waitFor(() =>
            expect(result.current).toEqual({
                providers: ['github'],
                registrationOpen: false,
                ageCheck: 'off',
            })
        );
    });

    it.each([
        ['a failed request', () => respond(500, { message: 'x' })],
        ['a malformed answer', () => respond(200, { providers: 'google' })],
    ])('stays undefined after %s', async (_name, make) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const fetch = vi.fn().mockImplementation(async () => make());
        vi.stubGlobal('fetch', fetch);
        const { result } = render();
        await waitFor(() => expect(fetch).toHaveBeenCalled());
        await new Promise((r) => setTimeout(r, 20));
        expect(result.current).toBeUndefined();
    });
});

describe('useAgeCheck', () => {
    const answer = (ageCheck?: string) =>
        respond(200, { providers: [], registrationOpen: true, ageCheck });
    const stubFetch = (...responses: (() => Response)[]) => {
        const fetch = vi.fn();
        for (const make of responses) {
            fetch.mockImplementationOnce(async () => make());
        }
        vi.stubGlobal('fetch', fetch);
        return fetch;
    };

    it.each([
        ['off', 'off'],
        ['needed', 'needed'],
        ['passed', 'passed'],
        ['failed', 'failed'],
        [undefined, 'off'],
        ['something-new', 'off'],
    ])('the answer %s gives %s', async (sent, status) => {
        stubFetch(() => answer(sent));
        const { result } = renderWith(useAgeCheck);
        expect(result.current.status).toBe('loading');
        await waitFor(() => expect(result.current.status).toBe(status));
    });

    it('records an answer without asking the server again', async () => {
        const fetch = stubFetch(() => answer('needed'));
        const { result } = renderWith(useAgeCheck);
        await waitFor(() => expect(result.current.status).toBe('needed'));
        await act(() => result.current.record(true));
        await waitFor(() => expect(result.current.status).toBe('passed'));
        await act(() => result.current.record(false));
        await waitFor(() => expect(result.current.status).toBe('failed'));
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('refresh asks the server again', async () => {
        stubFetch(
            () => answer('passed'),
            () => answer('needed')
        );
        const { result } = renderWith(useAgeCheck);
        await waitFor(() => expect(result.current.status).toBe('passed'));
        await act(() => result.current.refresh());
        await waitFor(() => expect(result.current.status).toBe('needed'));
    });

    it('is off after a failure, and never loading again', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        stubFetch(
            () => respond(500, {}),
            () => answer('needed')
        );
        const seen: string[] = [];
        const { result } = renderWith(() => {
            const check = useAgeCheck();
            seen.push(check.status);
            return check;
        });
        await waitFor(() => expect(result.current.status).toBe('off'));
        await act(() => result.current.refresh());
        await waitFor(() => expect(result.current.status).toBe('needed'));
        expect(seen.lastIndexOf('loading')).toBeLessThan(seen.indexOf('off'));
    });
});
