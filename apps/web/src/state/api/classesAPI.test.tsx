// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useLeaveClass } from './classesAPI';

const respond = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

const renderLeave = () => {
    const client = new QueryClient({
        defaultOptions: { mutations: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(() => useLeaveClass('c1'), { wrapper });
};

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('useLeaveClass', () => {
    it('posts to the class’s leave route', async () => {
        const fetch = vi.fn().mockResolvedValue(respond(200, { ok: true }));
        vi.stubGlobal('fetch', fetch);
        const { result } = renderLeave();
        act(() => result.current.mutate());
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c1/leave');
    });

    it('counts a 404 as left: the user is already out of the class', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(respond(404, { message: 'Not found' }))
        );
        const { result } = renderLeave();
        act(() => result.current.mutate());
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
    });

    it('fails on any other error', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(respond(409, { message: 'Owner' }))
        );
        const { result } = renderLeave();
        act(() => result.current.mutate());
        await waitFor(() => expect(result.current.isError).toBe(true));
    });
});
