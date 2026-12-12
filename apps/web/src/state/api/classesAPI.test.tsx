// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
    type ClassDetail,
    useAddClassSets,
    useAssignmentProgress,
    useCreateAssignment,
    useCreateClassInvite,
    useDeleteAssignment,
    useLeaveClass,
    useRegenerateJoinCode,
    useRemoveClassSet,
} from './classesAPI';

vi.mock('shared/auth/session/SessionProvider', () => ({
    useSession: () => ({ user: { id: 'u1' }, isAuthenticated: true }),
}));

vi.mock('./teacherAPI', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./teacherAPI')>()),
    useClassesEnabled: () => true,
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

const ASSIGNMENT = {
    id: 'a1',
    classId: 'c1',
    className: 'Biology',
    studysetUUID: '11111111-1111-4111-8111-111111111111',
    setTitle: 'Cells',
    title: 'Quiz',
    dueAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    createdByViewer: true,
    completedByViewer: false,
};

// Every assignments query (the class tab and the Due list) shares this prefix.
const ASSIGNMENTS_PREFIX = ['classes', 'u1', 'assignments'];

const invalidated = (client: QueryClient) =>
    vi.spyOn(client, 'invalidateQueries');

describe('assignments', () => {
    it('creating posts the assignment and refreshes assignment lists', async () => {
        const fetch = vi
            .fn()
            .mockResolvedValue(respond(201, { assignment: ASSIGNMENT }));
        vi.stubGlobal('fetch', fetch);
        const { client, result } = renderWith(() => useCreateAssignment('c1'));
        const spy = invalidated(client);
        const input = {
            studysetUUID: ASSIGNMENT.studysetUUID,
            title: 'Quiz',
            dueAt: '2026-12-10T17:00:00.000Z',
        };
        act(() => result.current.mutate(input));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toEqual(ASSIGNMENT);
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c1/assignments');
        expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual(input);
        expect(spy).toHaveBeenCalledWith({ queryKey: ASSIGNMENTS_PREFIX });
    });

    it('deleting sends DELETE and refreshes assignment lists', async () => {
        const fetch = vi.fn().mockResolvedValue(respond(200, { ok: true }));
        vi.stubGlobal('fetch', fetch);
        const { client, result } = renderWith(() => useDeleteAssignment('c1'));
        const spy = invalidated(client);
        act(() => result.current.mutate('a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe('/api/classes/c1/assignments/a1');
        expect(fetch.mock.calls[0]![1].method).toBe('DELETE');
        expect(spy).toHaveBeenCalledWith({ queryKey: ASSIGNMENTS_PREFIX });
    });

    it('sharing or unsharing a set refreshes assignment lists', async () => {
        vi.stubGlobal(
            'fetch',
            // A Response body reads once; each call gets its own.
            vi.fn(async () => respond(200, { sets: [], removed: true }))
        );
        const add = renderWith(() => useAddClassSets('c1'));
        const addSpy = invalidated(add.client);
        act(() => add.result.current.mutate([ASSIGNMENT.studysetUUID]));
        await waitFor(() => expect(add.result.current.isSuccess).toBe(true));
        expect(addSpy).toHaveBeenCalledWith({ queryKey: ASSIGNMENTS_PREFIX });

        const remove = renderWith(() => useRemoveClassSet('c1'));
        const removeSpy = invalidated(remove.client);
        act(() => remove.result.current.mutate(ASSIGNMENT.studysetUUID));
        await waitFor(() => expect(remove.result.current.isSuccess).toBe(true));
        expect(removeSpy).toHaveBeenCalledWith({
            queryKey: ASSIGNMENTS_PREFIX,
        });
    });

    it('reads an assignment without completedByViewer as not completed', async () => {
        const { completedByViewer: _, ...older } = ASSIGNMENT;
        vi.stubGlobal(
            'fetch',
            vi
                .fn()
                .mockResolvedValue(
                    respond(200, { assignment: older, students: [] })
                )
        );
        const { result } = renderWith(() => useAssignmentProgress('c1', 'a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data?.assignment.completedByViewer).toBe(false);
    });

    it('parses a server from before missed cards and emails', async () => {
        const student = {
            userId: 's1',
            name: 'Ada',
            status: 'completed',
            bestAccuracy: 75,
            timeSpentSeconds: 120,
            late: false,
            completedAt: '2026-12-02T10:00:00.000Z',
            lastActivityAt: '2026-12-02T10:00:00.000Z',
        };
        const fetch = vi
            .fn()
            .mockResolvedValue(
                respond(200, { assignment: ASSIGNMENT, students: [student] })
            );
        vi.stubGlobal('fetch', fetch);
        const { result } = renderWith(() => useAssignmentProgress('c1', 'a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(fetch.mock.calls[0]![0]).toBe(
            '/api/classes/c1/assignments/a1/progress'
        );
        expect(result.current.data?.students).toEqual([
            { ...student, email: '' },
        ]);
        expect(result.current.data?.missedCards).toEqual([]);
    });

    it('loads missed cards and student emails', async () => {
        const student = {
            userId: 's1',
            name: 'Ada',
            email: 'ada@example.com',
            status: 'in_progress',
            bestAccuracy: null,
            timeSpentSeconds: 60,
            late: false,
            completedAt: null,
            lastActivityAt: '2026-12-02T10:00:00.000Z',
        };
        const missedCards = [
            {
                cardUUID: 'c1',
                prompt: 'Mitosis',
                deleted: true,
                missedBy: 1,
                misses: 2,
                answers: 3,
            },
        ];
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(
                respond(200, {
                    assignment: ASSIGNMENT,
                    students: [student],
                    missedCards,
                })
            )
        );
        const { result } = renderWith(() => useAssignmentProgress('c1', 'a1'));
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data?.students).toEqual([student]);
        expect(result.current.data?.missedCards).toEqual(missedCards);
    });
});
