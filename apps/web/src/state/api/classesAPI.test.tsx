// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
    type ClassDetail,
    useCreateClassInvite,
    useLeaveClass,
    useRegenerateJoinCode,
} from './classesAPI';

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'u1' }, isAuthenticated: true }),
}));

const respond = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });

const renderWith = <T,>(hook: () => T) => {
    const client = new QueryClient({
        defaultOptions: { mutations: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return { client, ...renderHook(hook, { wrapper }) };
};

const renderLeave = () => renderWith(() => useLeaveClass('c1'));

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

const CLASS: ClassDetail = {
    id: 'c1',
    name: 'Biology',
    role: 'owner',
    memberCount: 2,
    joinCode: 'ABCDEFGH',
    joinCodeEnabled: true,
    joinCodeExpiresAt: null,
};

describe('join controls', () => {
    it('regenerating updates the cached class', async () => {
        const fresh = { ...CLASS, joinCode: 'BBBBBBBB' };
        const fetch = vi.fn().mockResolvedValue(respond(200, { class: fresh }));
        vi.stubGlobal('fetch', fetch);
        const { client, result } = renderWith(() =>
            useRegenerateJoinCode('c1')
        );
        client.setQueryData(['classes', 'u1', 'class', 'c1'], CLASS);
        act(() => result.current.mutate());
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c1/join-code');
        expect(client.getQueryData(['classes', 'u1', 'class', 'c1'])).toEqual(
            fresh
        );
    });

    it('creating an invite returns its token', async () => {
        const invite = {
            id: 'i1',
            role: 'student',
            uses: 0,
            maxUses: null,
            status: 'active',
            createdAt: '2026-12-01T10:00:00.000Z',
            expiresAt: null,
        };
        const fetch = vi
            .fn()
            .mockResolvedValue(respond(201, { invite, token: 'tok' }));
        vi.stubGlobal('fetch', fetch);
        const { result } = renderWith(() => useCreateClassInvite('c1'));
        let token = '';
        await act(async () => {
            ({ token } = await result.current.mutateAsync({
                role: 'student',
                expiresInDays: null,
                maxUses: null,
            }));
        });
        expect(token).toBe('tok');
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c1/invites');
        expect(JSON.parse(fetch.mock.calls[0]![1].body as string)).toEqual({
            role: 'student',
            expiresInDays: null,
            maxUses: null,
        });
    });
});
