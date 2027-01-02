// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { publicAvatarUrl } from './publicProfileAPI';
import { useUpdateUserMetadata } from './usersAPI';

afterEach(() => vi.unstubAllGlobals());

it('a new picture gets a new address, other settings keep it', async () => {
    vi.stubGlobal(
        'fetch',
        vi.fn(
            async () =>
                new Response(JSON.stringify({ message: 'ok' }), {
                    headers: { 'Content-Type': 'application/json' },
                })
        )
    );
    const client = new QueryClient();
    const { result } = renderHook(() => useUpdateUserMetadata(), {
        wrapper: ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={client}>
                {children}
            </QueryClientProvider>
        ),
    });
    const save = (updates: Parameters<typeof result.current.mutate>[0]) =>
        act(() => result.current.mutateAsync(updates));
    const before = publicAvatarUrl('turtles');
    await save({ updates: { shuffle: true } } as Parameters<typeof save>[0]);
    expect(publicAvatarUrl('turtles')).toBe(before);
    await save({
        updates: { avatar: { type: 'dicebear', value: 'data:,' } },
    });
    expect(publicAvatarUrl('turtles')).not.toBe(before);
});
