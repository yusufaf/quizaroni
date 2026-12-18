// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { HttpError } from './apiClient';
import {
    FEEDBACK_STATUS_KEY,
    useFeedbackEnabled,
    useSendFeedback,
} from './feedbackAPI';

let isAuthenticated = true;
vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'u1' }, isAuthenticated }),
}));

const respond = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

function renderWithClient<T>(hook: () => T) {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return { client, ...renderHook(hook, { wrapper }) };
}

afterEach(() => {
    isAuthenticated = true;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('useFeedbackEnabled', () => {
    it('is false while the status loads, then follows the server', async () => {
        const fetch = vi
            .fn()
            .mockResolvedValue(respond(200, { enabled: true }));
        vi.stubGlobal('fetch', fetch);
        const { result } = renderWithClient(() => useFeedbackEnabled());
        expect(result.current).toBe(false);
        await waitFor(() => expect(result.current).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe('/api/feedback/status');
    });

    it('is false when the server has no feedback address', async () => {
        const fetch = vi
            .fn()
            .mockResolvedValue(respond(200, { enabled: false }));
        vi.stubGlobal('fetch', fetch);
        const { result, client } = renderWithClient(() => useFeedbackEnabled());
        await waitFor(() =>
            expect(client.getQueryState(FEEDBACK_STATUS_KEY)?.status).toBe(
                'success'
            )
        );
        expect(result.current).toBe(false);
    });

    it('is false when the status request fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(respond(500, { message: 'x' }))
        );
        const { result, client } = renderWithClient(() => useFeedbackEnabled());
        await waitFor(() =>
            expect(client.getQueryState(FEEDBACK_STATUS_KEY)?.status).toBe(
                'error'
            )
        );
        expect(result.current).toBe(false);
    });

    it('asks nothing while signed out', async () => {
        isAuthenticated = false;
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        const { result } = renderWithClient(() => useFeedbackEnabled());
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(result.current).toBe(false);
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('useSendFeedback', () => {
    it('posts the message', async () => {
        const fetch = vi.fn().mockResolvedValue(respond(200, { ok: true }));
        vi.stubGlobal('fetch', fetch);
        const { result } = renderWithClient(() => useSendFeedback());
        await act(() => result.current.mutateAsync('The timer is too fast.'));
        const [url, init] = fetch.mock.calls[0]!;
        expect(url).toBe('/api/feedback');
        expect(init).toMatchObject({
            method: 'POST',
            credentials: 'same-origin',
            body: JSON.stringify({ message: 'The timer is too fast.' }),
        });
    });

    it('rejects with the status when the server limits it', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(respond(429, { message: 'x' }))
        );
        const { result } = renderWithClient(() => useSendFeedback());
        let error: unknown;
        await act(async () => {
            try {
                await result.current.mutateAsync('Hi');
            } catch (err) {
                error = err;
            }
        });
        expect(error).toBeInstanceOf(HttpError);
        expect((error as HttpError).status).toBe(429);
    });
});
